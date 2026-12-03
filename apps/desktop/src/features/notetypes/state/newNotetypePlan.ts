import type {
  FieldKind,
  FieldOptions,
  LayoutCatalogEntry,
  NotetypeDetail,
  NotetypePreset,
} from "@bibalak/ipc-types";
import { createPresetForLayout, FALLBACK_LAYOUT_CATALOG } from "../simplePresetHelpers";
import { planFieldSaveOps, type DraftFieldRecord } from "./fieldOps";

export type NewNotetypeSource =
  | { kind: "layout"; entry: LayoutCatalogEntry }
  | { kind: "copy"; sourceId: number }
  | { kind: "io" }
  | { kind: "blank"; cardKind?: 0 | 1 };

export interface NewNotetypeFieldDraft {
  key: string;
  originOrd?: number | null;
  originalName?: string;
  name: string;
  kind: FieldKind;
}

export interface NewNotetypePlanField {
  originOrd?: number | null;
  originalName?: string;
  name: string;
  kind: FieldKind;
}

export interface NewNotetypePlanInput {
  source: NewNotetypeSource;
  name: string;
  fields: readonly NewNotetypePlanField[];
  layoutCatalog?: LayoutCatalogEntry[];
}

export interface NewNotetypePlan {
  sourceKind: NewNotetypeSource["kind"];
  source: NewNotetypeSource;
  name: string;
  fields: NewNotetypePlanField[];
  preset: NotetypePreset | null;
  initialTab: "design" | "code";
}

export interface NewNotetypeExecutionApi {
  createNotetype: (name: string, kind: number) => Promise<NotetypeDetail>;
  listStockNotetypes: () => Promise<string[]>;
  addStockNotetype: (index: number) => Promise<NotetypeDetail>;
  duplicateNotetype: (notetypeId: number, copyNameBase: string) => Promise<NotetypeDetail>;
  renameNotetype: (notetypeId: number, name: string) => Promise<void>;
  renameField: (notetypeId: number, ord: number, name: string) => Promise<void>;
  addField: (notetypeId: number, name: string) => Promise<void>;
  removeField: (notetypeId: number, ord: number) => Promise<void>;
  reorderFields: (notetypeId: number, order: number[]) => Promise<void>;
  saveFieldOptions: (notetypeId: number, ord: number, options: FieldOptions) => Promise<void>;
  saveNotetypePreset: (
    notetypeId: number,
    preset: NotetypePreset,
    confirmRemove?: boolean,
  ) => Promise<NotetypeDetail>;
  deleteNotetype: (notetypeId: number) => Promise<void>;
  getNotetype: (notetypeId: number) => Promise<NotetypeDetail | null>;
}

export interface NewNotetypeExecutionResult {
  detail: NotetypeDetail;
  initialTab: "design" | "code";
}

export type NotetypeNameError = "empty" | "duplicate" | null;

const DEFAULT_FIELD_OPTIONS: FieldOptions = {
  direction: "auto",
  font: "",
  size: 0,
  description: "",
  kind: "text",
};

/** Validate a proposed note-type name against existing names (case-insensitive). */
export function validateNotetypeName(
  name: string,
  existingNames: readonly string[],
): NotetypeNameError {
  const trimmed = name.trim();
  if (!trimmed) return "empty";
  const lower = trimmed.toLowerCase();
  if (existingNames.some((n) => n.trim().toLowerCase() === lower)) {
    return "duplicate";
  }
  return null;
}

/** Suggest a non-colliding note-type name based on `base`. */
export function suggestUniqueNotetypeName(base: string, existingNames: readonly string[]): string {
  const cleanBase = base.trim() || "Note Type";
  const existing = new Set(existingNames.map((n) => n.trim().toLowerCase()));
  if (!existing.has(cleanBase.toLowerCase())) return cleanBase;
  let suffix = 2;
  while (existing.has(`${cleanBase} ${suffix}`.toLowerCase())) {
    suffix += 1;
  }
  return `${cleanBase} ${suffix}`;
}

function remapPresetForRenamedFields(
  entry: LayoutCatalogEntry,
  fields: readonly NewNotetypePlanField[],
  catalog: LayoutCatalogEntry[],
): NotetypePreset {
  const preset = createPresetForLayout(entry.layout, catalog);
  const renameMap = new Map<string, string>();
  for (const f of fields) {
    if (f.originalName) {
      renameMap.set(f.originalName.trim().toLowerCase(), f.name.trim());
    }
  }
  const presentNames = new Map<string, string>(
    fields.map((f) => [f.name.trim().toLowerCase(), f.name.trim()]),
  );

  const slots: Record<string, string> = {};
  const usedTargets = new Set<string>();
  for (const slot of entry.slots) {
    const defLower = slot.defaultField.toLowerCase();
    const mapped = renameMap.get(defLower) ?? presentNames.get(defLower);
    if (mapped && !usedTargets.has(mapped.toLowerCase())) {
      slots[slot.id] = mapped;
      usedTargets.add(mapped.toLowerCase());
    } else if (slot.required) {
      const unused = fields.find(
        (f) => f.name.trim().length > 0 && !usedTargets.has(f.name.trim().toLowerCase()),
      );
      if (unused) {
        const clean = unused.name.trim();
        slots[slot.id] = clean;
        usedTargets.add(clean.toLowerCase());
      }
    }
  }

  return {
    ...preset,
    slots,
  };
}

/**
 * Pure planner constructing the exact field edits, preset mapping, and destination
 * tab (`design` vs `code`) for creating a new note type from any Step 1 source.
 */
export function buildNewNotetypePlan(input: NewNotetypePlanInput): NewNotetypePlan {
  const catalog = input.layoutCatalog ?? FALLBACK_LAYOUT_CATALOG;
  const cleanName = input.name.trim();
  const cleanFields: NewNotetypePlanField[] = input.fields.map((f) => ({
    ...(f.originOrd !== undefined ? { originOrd: f.originOrd } : {}),
    ...(f.originalName ? { originalName: f.originalName.trim() } : {}),
    name: f.name.trim(),
    kind: f.kind,
  }));

  if (input.source.kind === "layout") {
    const preset = remapPresetForRenamedFields(input.source.entry, cleanFields, catalog);
    return {
      sourceKind: "layout",
      source: input.source,
      name: cleanName,
      fields: cleanFields,
      preset,
      initialTab: "design",
    };
  }

  if (input.source.kind === "copy") {
    return {
      sourceKind: "copy",
      source: input.source,
      name: cleanName,
      fields: [],
      preset: null,
      initialTab: "design",
    };
  }

  return {
    sourceKind: input.source.kind,
    source: input.source,
    name: cleanName,
    fields: cleanFields,
    preset: null,
    initialTab: "code",
  };
}

async function syncTargetFields(
  notetypeId: number,
  currentDetail: NotetypeDetail,
  targetFields: readonly NewNotetypePlanField[],
  api: NewNotetypeExecutionApi,
): Promise<void> {
  if (targetFields.length === 0) return;

  const starterCount = currentDetail.fields.length;
  const draftFields: DraftFieldRecord[] = targetFields.map((tf, idx) => {
    const resolvedOrigin =
      tf.originOrd === undefined ? (idx < starterCount ? idx : null) : tf.originOrd;
    const savedOrd =
      resolvedOrigin !== null && resolvedOrigin >= 0 && resolvedOrigin < starterCount
        ? resolvedOrigin
        : null;
    return {
      key: savedOrd !== null ? `saved:${savedOrd}` : `new:${idx}`,
      savedOrd,
      name: tf.name,
      options: {
        ...DEFAULT_FIELD_OPTIONS,
        kind: tf.kind,
      },
    };
  });

  const ops = planFieldSaveOps({
    savedFields: currentDetail.fields,
    savedSortOrd: 0,
    draftFields,
    draftSortKey: draftFields[0]?.key ?? "saved:0",
  });

  for (const op of ops) {
    switch (op.type) {
      case "remove":
        await api.removeField(notetypeId, op.ord);
        break;
      case "rename":
        await api.renameField(notetypeId, op.ord, op.name);
        break;
      case "add":
        await api.addField(notetypeId, op.name);
        break;
      case "reorder":
        await api.reorderFields(notetypeId, op.newOrder);
        break;
      case "saveOptions":
        await api.saveFieldOptions(notetypeId, op.ord, op.options);
        break;
      case "setSortField":
        break;
    }
  }
}

/**
 * Executes a `NewNotetypePlan` over IPC, rolling back (`deleteNotetype`) if any
 * post-create rename, field sync, or preset save step fails.
 */
export async function executeNewNotetypePlan(
  plan: NewNotetypePlan,
  api: NewNotetypeExecutionApi,
): Promise<NewNotetypeExecutionResult> {
  let createdId: number | null = null;
  try {
    let created: NotetypeDetail;
    if (plan.source.kind === "layout") {
      created = await api.createNotetype(plan.name, Number(plan.source.entry.kind));
      createdId = created.id;
      await syncTargetFields(created.id, created, plan.fields, api);
      if (plan.preset) {
        await api.saveNotetypePreset(created.id, plan.preset, false);
      }
      const finalDetail = (await api.getNotetype(created.id)) ?? created;
      return { detail: finalDetail, initialTab: "design" };
    }

    if (plan.source.kind === "copy") {
      created = await api.duplicateNotetype(plan.source.sourceId, plan.name);
      createdId = created.id;
      if (created.name !== plan.name) {
        await api.renameNotetype(created.id, plan.name);
      }
      const finalDetail = (await api.getNotetype(created.id)) ?? { ...created, name: plan.name };
      const initialTab = finalDetail.preset?.mode === "simple" ? "design" : "code";
      return { detail: finalDetail, initialTab };
    }

    if (plan.source.kind === "io") {
      const stockNames = await api.listStockNotetypes();
      const ioIdx = stockNames.findIndex((s) => s.trim().toLowerCase() === "image occlusion");
      if (ioIdx === -1) {
        throw new Error("Stock Image Occlusion note type was not found.");
      }
      created = await api.addStockNotetype(ioIdx);
      createdId = created.id;
      if (plan.name && created.name !== plan.name) {
        await api.renameNotetype(created.id, plan.name);
      }
      const finalDetail = (await api.getNotetype(created.id)) ?? { ...created, name: plan.name };
      return { detail: finalDetail, initialTab: "code" };
    }

    const cardKind = plan.source.cardKind ?? 0;
    created = await api.createNotetype(plan.name, cardKind);
    createdId = created.id;
    await syncTargetFields(created.id, created, plan.fields, api);
    const finalDetail = (await api.getNotetype(created.id)) ?? created;
    return { detail: finalDetail, initialTab: "code" };
  } catch (err) {
    if (createdId !== null) {
      await api.deleteNotetype(createdId).catch(() => undefined);
    }
    throw err;
  }
}
