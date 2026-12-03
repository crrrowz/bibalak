import type {
  FieldOptions,
  FieldSummary,
  NotetypePreset,
  TemplateSummary,
} from "@bibalak/ipc-types";
import { fieldNameProblem, type FieldNameProblem } from "@/lib/fieldName";
import { computeCompiledDigest } from "../simplePresetHelpers";

export interface DraftFieldRecord {
  key: string;
  savedOrd: number | null;
  name: string;
  options: FieldOptions;
}

export type FieldSaveOp =
  | { type: "remove"; ord: number; fieldKey: string }
  | { type: "rename"; ord: number; name: string; fieldKey: string }
  | { type: "add"; name: string; fieldKey: string }
  | { type: "reorder"; newOrder: number[] }
  | { type: "saveOptions"; ord: number; options: FieldOptions; fieldKey: string }
  | { type: "setSortField"; ord: number; fieldKey: string };

const DEFAULT_FIELD_OPTIONS: FieldOptions = {
  direction: "auto",
  font: "",
  size: 0,
  description: "",
  kind: "text",
};

function fieldOptionsEqual(a: FieldOptions, b: FieldOptions): boolean {
  return (
    a.direction === b.direction &&
    a.font === b.font &&
    a.size === b.size &&
    a.description === b.description &&
    a.kind === b.kind
  );
}

function pickUniqueTempName(takenLower: Set<string>, counter: number): string {
  let idx = counter;
  while (takenLower.has(`__bibalak_tmp_field_${idx}`)) {
    idx += 1;
  }
  const candidate = `__bibalak_tmp_field_${idx}`;
  takenLower.add(candidate);
  return candidate;
}

/**
 * Pure field-rename helpers mirroring `crates/bibalak-db/src/notetype/templates.rs`
 * and `crates/bibalak-core/src/notetype_preset.rs`.
 */
export function validateFieldName(name: string, otherNames: string[]): FieldNameProblem | null {
  return fieldNameProblem(name, otherNames);
}

/**
 * Rewrite `{{Field}}`, `{{#Field}}`, `{{^Field}}`, `{{/Field}}` and `{{filter:Field}}`
 * references case-insensitively while preserving surrounding whitespace inside `{{…}}`
 * and leaving special tokens like `{{FrontSide}}` untouched.
 *
 * Parity with Rust `rewrite_template_field` (`crates/bibalak-db/src/notetype/templates.rs`).
 */
export function rewriteTemplateField(
  templateStr: string,
  oldName: string,
  newName: string,
): string {
  const oldLower = oldName.toLowerCase();
  return templateStr.replace(/\{\{([^{}]+)\}\}/g, (full, inner: string) => {
    const trimmed = inner.trim();
    let prefixChar = "";
    let rest = trimmed;
    if (trimmed.startsWith("#")) {
      prefixChar = "#";
      rest = trimmed.slice(1);
    } else if (trimmed.startsWith("^")) {
      prefixChar = "^";
      rest = trimmed.slice(1);
    } else if (trimmed.startsWith("/")) {
      prefixChar = "/";
      rest = trimmed.slice(1);
    }

    const leadingWsLen = inner.length - inner.trimStart().length;
    const leadingWs = inner.slice(0, leadingWsLen);
    const trailingWsStart = inner.trimEnd().length;
    const trailingWs = inner.slice(trailingWsStart);

    const colonIdx = rest.lastIndexOf(":");
    if (colonIdx !== -1) {
      const filters = rest.slice(0, colonIdx + 1);
      const targetField = rest.slice(colonIdx + 1).trim();
      if (targetField.toLowerCase() === oldLower) {
        return `{{${leadingWs}${prefixChar}${filters}${newName}${trailingWs}}}`;
      }
      return full;
    }

    if (rest.trim().toLowerCase() === oldLower) {
      return `{{${leadingWs}${prefixChar}${newName}${trailingWs}}}`;
    }

    return full;
  });
}

/**
 * Update `keepsakePreset.slots` and refresh `compiledDigest` if it matched `oldTemplates`.
 *
 * Parity with Rust `rename_field_in_preset_config` (`crates/bibalak-core/src/notetype_preset.rs`).
 */
export function renameFieldInPreset(
  preset: NotetypePreset,
  oldName: string,
  newName: string,
  oldTemplates: TemplateSummary[],
  newTemplates: TemplateSummary[],
  css: string,
): NotetypePreset {
  const nextSlots: Record<string, string> = {};
  let changed = false;
  for (const [slot, mapped] of Object.entries(preset.slots)) {
    if (mapped === oldName) {
      nextSlots[slot] = newName;
      changed = true;
    } else {
      nextSlots[slot] = mapped;
    }
  }

  let nextDigest = preset.compiledDigest ?? null;
  if (nextDigest && nextDigest === computeCompiledDigest(oldTemplates, css)) {
    const updatedDigest = computeCompiledDigest(newTemplates, css);
    if (nextDigest !== updatedDigest) {
      nextDigest = updatedDigest;
      changed = true;
    }
  }

  if (!changed) {
    return preset;
  }

  return {
    ...preset,
    slots: nextSlots,
    compiledDigest: nextDigest,
  };
}

/**
 * Remove any `keepsakePreset.slots` entry pointing to `removedName`.
 *
 * Parity with Rust `remove_field_from_preset_config` (`crates/bibalak-core/src/notetype_preset.rs`).
 */
export function removeFieldFromPreset(preset: NotetypePreset, removedName: string): NotetypePreset {
  let changed = false;
  const nextSlots: Record<string, string> = {};
  for (const [slot, mapped] of Object.entries(preset.slots)) {
    if (mapped === removedName) {
      changed = true;
    } else {
      nextSlots[slot] = mapped;
    }
  }
  if (!changed) {
    return preset;
  }
  return {
    ...preset,
    slots: nextSlots,
  };
}

export function renameFieldInDraft<TPreset extends NotetypePreset | null>(params: {
  templates: TemplateSummary[];
  preset: TPreset;
  css: string;
  oldName: string;
  newName: string;
}): {
  templates: TemplateSummary[];
  preset: TPreset;
} {
  const { templates, preset, css, oldName, newName } = params;
  const nextTemplates = templates.map((tmpl) => ({
    ...tmpl,
    qfmt: rewriteTemplateField(tmpl.qfmt, oldName, newName),
    afmt: rewriteTemplateField(tmpl.afmt, oldName, newName),
  }));
  const nextPreset = (
    preset ? renameFieldInPreset(preset, oldName, newName, templates, nextTemplates, css) : preset
  ) as TPreset;
  return {
    templates: nextTemplates,
    preset: nextPreset,
  };
}

/**
 * Compile minimal server operations from `(savedFields, savedSortOrd)` ->
 * `(draftFields, draftSortKey)` in strict safe order:
 * `remove (desc) -> rename (topo + cycle break) -> add -> reorder -> saveOptions -> setSortField`.
 */
export function planFieldSaveOps(params: {
  savedFields: FieldSummary[];
  savedSortOrd: number;
  draftFields: DraftFieldRecord[];
  draftSortKey: string;
}): FieldSaveOp[] {
  const { savedFields, savedSortOrd, draftFields, draftSortKey } = params;
  if (draftFields.length === 0) return [];

  const ops: FieldSaveOp[] = [];
  let liveFields = savedFields.map((f, idx) => ({
    key: `saved:${idx}`,
    name: f.name,
    options: { ...f.options },
  }));
  let liveSortKey: string | null = liveFields[savedSortOrd]?.key ?? liveFields[0]?.key ?? null;

  const keptSavedKeys = new Set(draftFields.filter((d) => d.savedOrd !== null).map((d) => d.key));
  const removedFields = liveFields.filter((f) => !keptSavedKeys.has(f.key));

  // Rust refuses deleting the very last field when total field count would drop to 0.
  // If all saved fields are deleted and new ones added, keep one sacrificial saved field
  // until after new fields are added, then remove it.
  let sacrificialKey: string | null = null;
  if (keptSavedKeys.size === 0 && liveFields.length > 0) {
    sacrificialKey = liveFields[0]!.key;
  }

  for (let i = liveFields.length - 1; i >= 0; i -= 1) {
    const lf = liveFields[i]!;
    if (!keptSavedKeys.has(lf.key) && lf.key !== sacrificialKey) {
      ops.push({ type: "remove", ord: i, fieldKey: lf.key });
      liveFields.splice(i, 1);
      if (lf.key === liveSortKey) {
        liveSortKey = liveFields[0]?.key ?? null;
      }
    }
  }

  const takenLower = new Set<string>([
    ...liveFields.map((f) => f.name.toLowerCase()),
    ...draftFields.map((f) => f.name.trim().toLowerCase()),
  ]);
  let tempCounter = 0;

  if (sacrificialKey) {
    const sacrificialIdx = liveFields.findIndex((f) => f.key === sacrificialKey);
    if (sacrificialIdx !== -1) {
      const sacrificial = liveFields[sacrificialIdx]!;
      const collidesWithAdd = draftFields.some(
        (d) =>
          d.savedOrd === null && d.name.trim().toLowerCase() === sacrificial.name.toLowerCase(),
      );
      if (collidesWithAdd) {
        const tmpName = pickUniqueTempName(takenLower, tempCounter++);
        ops.push({ type: "rename", ord: sacrificialIdx, name: tmpName, fieldKey: sacrificial.key });
        sacrificial.name = tmpName;
      }
    }
  }

  // Rename surviving saved fields in dependency order, breaking swaps via temp name.
  const pendingRenames: Array<{ key: string; targetName: string }> = [];
  for (const df of draftFields) {
    if (df.savedOrd === null) continue;
    const live = liveFields.find((f) => f.key === df.key);
    const cleanTarget = df.name.trim();
    if (live && live.name !== cleanTarget) {
      pendingRenames.push({ key: df.key, targetName: cleanTarget });
    }
  }

  while (pendingRenames.length > 0) {
    const readyIdx = pendingRenames.findIndex((item) => {
      const targetLower = item.targetName.toLowerCase();
      return !liveFields.some((lf) => lf.key !== item.key && lf.name.toLowerCase() === targetLower);
    });

    if (readyIdx !== -1) {
      const item = pendingRenames.splice(readyIdx, 1)[0]!;
      const ord = liveFields.findIndex((lf) => lf.key === item.key);
      if (ord !== -1) {
        ops.push({ type: "rename", ord, name: item.targetName, fieldKey: item.key });
        liveFields[ord]!.name = item.targetName;
      }
    } else {
      const cycleItem = pendingRenames[0]!;
      const ord = liveFields.findIndex((lf) => lf.key === cycleItem.key);
      if (ord === -1) {
        pendingRenames.shift();
        continue;
      }
      const tmpName = pickUniqueTempName(takenLower, tempCounter++);
      ops.push({ type: "rename", ord, name: tmpName, fieldKey: cycleItem.key });
      liveFields[ord]!.name = tmpName;
    }
  }

  // Add new fields
  for (const df of draftFields) {
    if (df.savedOrd === null) {
      const cleanName = df.name.trim();
      ops.push({ type: "add", name: cleanName, fieldKey: df.key });
      liveFields.push({
        key: df.key,
        name: cleanName,
        options: { ...DEFAULT_FIELD_OPTIONS },
      });
    }
  }

  // Remove sacrificial saved field if all original fields were deleted
  if (sacrificialKey) {
    const idx = liveFields.findIndex((lf) => lf.key === sacrificialKey);
    if (idx !== -1) {
      ops.push({ type: "remove", ord: idx, fieldKey: sacrificialKey });
      liveFields.splice(idx, 1);
      if (sacrificialKey === liveSortKey) {
        liveSortKey = liveFields[0]?.key ?? null;
      }
    }
  } else if (removedFields.length > 0 && liveSortKey === null && liveFields.length > 0) {
    liveSortKey = liveFields[0]!.key;
  }

  // Reorder if key sequence differs
  const needsReorder =
    liveFields.length !== draftFields.length ||
    draftFields.some((df, idx) => liveFields[idx]?.key !== df.key);
  if (needsReorder) {
    const newOrder = draftFields.map((df) => liveFields.findIndex((lf) => lf.key === df.key));
    if (newOrder.every((o) => o >= 0)) {
      ops.push({ type: "reorder", newOrder });
      liveFields = newOrder.map((oldOrd) => liveFields[oldOrd]!);
    }
  }

  // Save changed options per ordinal
  draftFields.forEach((df, ord) => {
    const live = liveFields[ord];
    if (live && !fieldOptionsEqual(live.options, df.options)) {
      ops.push({
        type: "saveOptions",
        ord,
        options: { ...df.options },
        fieldKey: df.key,
      });
      live.options = { ...df.options };
    }
  });

  // Update sort field if desired field differs from server's tracked sort field
  const targetSortIdx = Math.max(
    0,
    draftFields.findIndex((df) => df.key === draftSortKey),
  );
  const targetSortKey = draftFields[targetSortIdx]?.key ?? null;
  if (targetSortKey && targetSortKey !== liveSortKey) {
    ops.push({ type: "setSortField", ord: targetSortIdx, fieldKey: targetSortKey });
  }

  return ops;
}

/**
 * Reconcile pending draft fields after `completedCount` ops executed before a failure,
 * mapping surviving/newly-added server fields to updated `saved:<ord>` keys so retries
 * never duplicate completed additions or lose pending edits.
 */
export function reconcilePartialFieldSave(params: {
  plannedOps: FieldSaveOp[];
  completedCount: number;
  savedFieldsBefore: FieldSummary[];
  refreshedFields: FieldSummary[];
  draftFields: DraftFieldRecord[];
  draftSortKey: string;
}): {
  draftFields: DraftFieldRecord[];
  draftSortKey: string;
} {
  const {
    plannedOps,
    completedCount,
    savedFieldsBefore,
    refreshedFields,
    draftFields,
    draftSortKey,
  } = params;

  let liveKeys = savedFieldsBefore.map((_, idx) => `saved:${idx}`);
  for (let i = 0; i < Math.min(completedCount, plannedOps.length); i += 1) {
    const op = plannedOps[i]!;
    switch (op.type) {
      case "remove":
        liveKeys.splice(op.ord, 1);
        break;
      case "add":
        liveKeys.push(op.fieldKey);
        break;
      case "reorder":
        liveKeys = op.newOrder.map((oldOrd) => liveKeys[oldOrd]!);
        break;
      case "rename":
      case "saveOptions":
      case "setSortField":
        break;
    }
  }

  const nextIdentityByOldKey = new Map<string, { key: string; savedOrd: number }>();
  refreshedFields.forEach((_, serverOrd) => {
    const oldKey = liveKeys[serverOrd];
    if (oldKey) {
      nextIdentityByOldKey.set(oldKey, { key: `saved:${serverOrd}`, savedOrd: serverOrd });
    }
  });

  const nextDraftFields = draftFields.map((df) => {
    const mapped = nextIdentityByOldKey.get(df.key);
    if (mapped) {
      return {
        ...df,
        key: mapped.key,
        savedOrd: mapped.savedOrd,
        options: { ...df.options },
      };
    }
    return {
      ...df,
      savedOrd: null,
      options: { ...df.options },
    };
  });

  const nextSortKey = nextIdentityByOldKey.get(draftSortKey)?.key ?? draftSortKey;
  return {
    draftFields: nextDraftFields,
    draftSortKey: nextSortKey,
  };
}
