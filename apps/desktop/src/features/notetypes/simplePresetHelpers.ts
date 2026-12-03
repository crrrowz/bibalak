import type {
  EditorMode,
  FieldKind,
  FieldSummary,
  LayoutCatalogEntry,
  LayoutId,
  NotetypeDetail,
  NotetypePreset,
  TemplateSummary,
} from "@bibalak/ipc-types";
import { t } from "@/lib/i18n";

const DEFAULT_CARD_CSS_MATCH = `.card {
  font-family: ui-serif, Georgia, Cambria, "Times New Roman", Times, serif;
  font-size: 1.25rem;
  line-height: 1.65;
  letter-spacing: -0.01em;
  padding: 2.5rem 2rem;
}

.card b,
.card strong {
  font-weight: 650;
}

.card hr#answer {
  width: 4rem;
  height: 1px;
  margin: 1.75rem auto;
  border: none;
  background: linear-gradient(to right, transparent, hsl(var(--border)), transparent);
}

.card .cloze {
  font-family: "Figtree Variable", ui-sans-serif, system-ui, sans-serif;
  font-weight: 600;
  letter-spacing: 0;
  color: hsl(var(--primary));
  background: hsl(var(--primary) / 0.08);
  padding: 0.05em 0.35em;
  border-radius: 0.375rem;
}

.card.night_mode .cloze,
.card.nightMode .cloze {
  background: hsl(var(--primary) / 0.16);
}

.card img {
  border-radius: 0.5rem;
  box-shadow:
    0 1px 3px hsl(var(--foreground) / 0.12),
    0 1px 2px hsl(var(--foreground) / 0.08);
}

.card .keepsake-extra {
  font-family: "Figtree Variable", ui-sans-serif, system-ui, sans-serif;
  font-size: 0.95rem;
  color: hsl(var(--muted-foreground));
  margin-top: 1.25rem;
}

.card .keepsake-io-wrap {
  position: relative;
  display: inline-block;
}`;

const ANKI_STOCK_CARD_CSS_MATCH =
  ".card { font-family: arial; font-size: 20px; text-align: center; color: black; background-color: white; }";

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

function sha256Hex(data: Uint8Array): string {
  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const bitLen = BigInt(data.length) * 8n;
  let paddedLen = data.length + 1 + 8;
  while (paddedLen % 64 !== 0) paddedLen++;
  const padded = new Uint8Array(paddedLen);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setBigUint64(paddedLen - 8, bitLen, false);

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15]!, 7) ^ rotr(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3);
      const s1 = rotr(w[i - 2]!, 17) ^ rotr(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h as unknown as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    for (let i = 0; i < 64; i++) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + s1 + ch + SHA256_K[i]! + w[i]!) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    h[0] = (h[0]! + a) >>> 0;
    h[1] = (h[1]! + b) >>> 0;
    h[2] = (h[2]! + c) >>> 0;
    h[3] = (h[3]! + d) >>> 0;
    h[4] = (h[4]! + e) >>> 0;
    h[5] = (h[5]! + f) >>> 0;
    h[6] = (h[6]! + g) >>> 0;
    h[7] = (h[7]! + hh) >>> 0;
  }
  return Array.from(h, (word) => word.toString(16).padStart(8, "0")).join("");
}

/**
 * Compute deterministic SHA-256 hex digest matching Rust `compute_compiled_digest`
 * (`crates/bibalak-core/src/notetype_preset.rs`). Parity verified in both
 * `simplePresetHelpers.parity.test.ts` and Rust `compiled_digest_parity_matches_ts`.
 */
export function computeCompiledDigest(
  templates: Array<{ name: string; qfmt: string; afmt: string }>,
  css: string,
): string {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const pushU64Le = (n: number) => {
    const b = new Uint8Array(8);
    new DataView(b.buffer).setBigUint64(0, BigInt(n), true);
    chunks.push(b);
  };
  const pushStr = (s: string) => {
    const bytes = enc.encode(s);
    pushU64Le(bytes.length);
    chunks.push(bytes);
  };
  pushU64Le(templates.length);
  for (const tmpl of templates) {
    pushStr(tmpl.name);
    pushStr(tmpl.qfmt);
    pushStr(tmpl.afmt);
  }
  pushStr(css);
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const buf = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    buf.set(c, pos);
    pos += c.length;
  }
  return sha256Hex(buf);
}

function normalizeWs(s: string): string {
  return s.trim().split(/\s+/).filter(Boolean).join(" ");
}

function normalizeTemplateWs(s: string): string {
  return normalizeWs(s)
    .replace(/<hr id=answer>/g, '<hr id="answer">')
    .replace(/> </g, "><")
    .replace(/\} </g, "}<")
    .replace(/> \{/g, ">{");
}

/**
 * Strict whitespace-normalized stock detector matching Rust `detect_stock_preset`
 * (`crates/bibalak-core/src/notetype_preset.rs`). Parity verified in both
 * `simplePresetHelpers.parity.test.ts` and Rust `strict_stock_detector_matches_only_exact_whitespace_normalized_stock`.
 */
export function detectStockPresetClient(
  kind: number,
  fields: FieldSummary[],
  templates: Array<Pick<TemplateSummary, "qfmt" | "afmt">>,
  css: string,
): NotetypePreset | null {
  const cssNorm = normalizeWs(css);
  let align: "auto" | "center";
  if (cssNorm === normalizeWs(DEFAULT_CARD_CSS_MATCH)) {
    align = "auto";
  } else if (cssNorm === normalizeWs(ANKI_STOCK_CARD_CSS_MATCH)) {
    align = "center";
  } else {
    return null;
  }

  const hasField = (name: string) => fields.some((f) => f.name === name);
  const normT = templates.map((tmpl) => ({
    q: normalizeTemplateWs(tmpl.qfmt),
    a: normalizeTemplateWs(tmpl.afmt),
  }));

  let layout: LayoutId | null = null;
  let slots: Record<string, string> = {};

  if (
    kind === 0 &&
    normT.length === 1 &&
    normT[0]!.q === "{{Front}}" &&
    normT[0]!.a === '{{FrontSide}}<hr id="answer">{{Back}}' &&
    hasField("Front") &&
    hasField("Back")
  ) {
    layout = "basic";
    slots = { front: "Front", back: "Back" };
  } else if (
    kind === 0 &&
    normT.length === 2 &&
    normT[0]!.q === "{{Front}}" &&
    normT[0]!.a === '{{FrontSide}}<hr id="answer">{{Back}}' &&
    normT[1]!.q === "{{Back}}" &&
    normT[1]!.a === '{{FrontSide}}<hr id="answer">{{Front}}' &&
    hasField("Front") &&
    hasField("Back")
  ) {
    layout = "basic-reversed";
    slots = { front: "Front", back: "Back" };
  } else if (
    kind === 0 &&
    normT.length === 2 &&
    normT[0]!.q === "{{Front}}" &&
    normT[0]!.a === '{{FrontSide}}<hr id="answer">{{Back}}' &&
    normT[1]!.q === "{{#Add Reverse}}{{Back}}{{/Add Reverse}}" &&
    normT[1]!.a === '{{FrontSide}}<hr id="answer">{{Front}}' &&
    hasField("Front") &&
    hasField("Back") &&
    hasField("Add Reverse")
  ) {
    layout = "basic-reversed";
    slots = { front: "Front", back: "Back", reverseGate: "Add Reverse" };
  } else if (
    kind === 0 &&
    normT.length === 1 &&
    (normT[0]!.q === "{{Front}} {{type:Back}}" || normT[0]!.q === "{{Front}}{{type:Back}}") &&
    normT[0]!.a === '{{FrontSide}}<hr id="answer">{{type:Back}}' &&
    hasField("Front") &&
    hasField("Back")
  ) {
    layout = "type-in";
    slots = { prompt: "Front", typed: "Back" };
  } else if (
    kind === 1 &&
    normT.length === 1 &&
    normT[0]!.q === "{{cloze:Text}}" &&
    (normT[0]!.a === '{{cloze:Text}}<br><span class="keepsake-extra">{{Extra}}</span>' ||
      normT[0]!.a === "{{cloze:Text}}<br>{{Extra}}") &&
    hasField("Text") &&
    hasField("Extra")
  ) {
    layout = "cloze";
    slots = { text: "Text", extra: "Extra" };
  }

  if (!layout) return null;
  const preset = createPresetForLayout(layout, FALLBACK_LAYOUT_CATALOG);
  preset.slots = slots;
  preset.style.align = align;
  return preset;
}

/** True when Advanced templates & CSS still match the stored Simple digest or a stock pattern. */
export function canReturnToSimple(
  nt: NotetypeDetail | null,
  templates: Array<{ name: string; qfmt: string; afmt: string }>,
  css: string,
): boolean {
  if (!nt || nt.is_image_occlusion) return false;
  if (nt.preset?.compiledDigest) {
    if (computeCompiledDigest(templates, css) === nt.preset.compiledDigest) {
      return true;
    }
  }
  return detectStockPresetClient(Number(nt.kind), nt.fields, templates, css) !== null;
}

const SLOT_LABEL_KEYS: Record<string, Parameters<typeof t>[0]> = {
  front: "notetypes.slot.front.label",
  back: "notetypes.slot.back.label",
  hint: "notetypes.slot.hint.label",
  extra: "notetypes.slot.extra.label",
  reverseGate: "notetypes.slot.reverseGate.label",
  text: "notetypes.slot.text.label",
  prompt: "notetypes.slot.prompt.label",
  typed: "notetypes.slot.typed.label",
  audio: "notetypes.slot.audio.label",
  meaning: "notetypes.slot.meaning.label",
  transcript: "notetypes.slot.transcript.label",
  image: "notetypes.slot.image.label",
  answer: "notetypes.slot.answer.label",
  word: "notetypes.slot.word.label",
  reading: "notetypes.slot.reading.label",
  ipa: "notetypes.slot.ipa.label",
  example: "notetypes.slot.example.label",
  notes: "notetypes.slot.notes.label",
};

/** Resolve localized label for a slot id returned by the backend layout catalog. */
export function getSlotLabel(slotId: string): string {
  const key = SLOT_LABEL_KEYS[slotId];
  return key ? t(key) : slotId;
}

export type CreateFieldAndMapHandler = (
  slotId: string,
  fieldName: string,
  kind: FieldKind,
) => Promise<void>;

/** Fallback layout metadata used only if the backend catalog query is mocked out in unit tests. */
export const FALLBACK_LAYOUT_CATALOG: LayoutCatalogEntry[] = [
  {
    layout: "basic",
    kind: 0,
    supportsReverse: false,
    templateCount: 1,
    slots: [
      { id: "front", required: true, defaultField: "Front", kind: "text" },
      { id: "back", required: true, defaultField: "Back", kind: "text" },
      { id: "hint", required: false, defaultField: "Hint", kind: "text" },
      { id: "extra", required: false, defaultField: "Extra", kind: "text" },
    ],
  },
  {
    layout: "basic-reversed",
    kind: 0,
    supportsReverse: false,
    templateCount: 2,
    slots: [
      { id: "front", required: true, defaultField: "Front", kind: "text" },
      { id: "back", required: true, defaultField: "Back", kind: "text" },
      { id: "reverseGate", required: false, defaultField: "Add Reverse", kind: "text" },
      { id: "extra", required: false, defaultField: "Extra", kind: "text" },
    ],
  },
  {
    layout: "cloze",
    kind: 1,
    supportsReverse: false,
    templateCount: 1,
    slots: [
      { id: "text", required: true, defaultField: "Text", kind: "text" },
      { id: "hint", required: false, defaultField: "Hint", kind: "text" },
      { id: "extra", required: false, defaultField: "Extra", kind: "text" },
    ],
  },
  {
    layout: "type-in",
    kind: 0,
    supportsReverse: false,
    templateCount: 1,
    slots: [
      { id: "prompt", required: true, defaultField: "Front", kind: "text" },
      { id: "typed", required: true, defaultField: "Back", kind: "text" },
      { id: "hint", required: false, defaultField: "Hint", kind: "text" },
      { id: "extra", required: false, defaultField: "Extra", kind: "text" },
    ],
  },
  {
    layout: "audio-text",
    kind: 0,
    supportsReverse: false,
    templateCount: 1,
    slots: [
      { id: "audio", required: true, defaultField: "Audio", kind: "audio" },
      { id: "meaning", required: true, defaultField: "Meaning", kind: "text" },
      { id: "transcript", required: false, defaultField: "Transcript", kind: "text" },
      { id: "extra", required: false, defaultField: "Notes", kind: "text" },
    ],
  },
  {
    layout: "image-text",
    kind: 0,
    supportsReverse: false,
    templateCount: 1,
    slots: [
      { id: "image", required: true, defaultField: "Image", kind: "image" },
      { id: "answer", required: true, defaultField: "Label", kind: "text" },
      { id: "prompt", required: false, defaultField: "Prompt", kind: "text" },
      { id: "extra", required: false, defaultField: "Notes", kind: "text" },
    ],
  },
  {
    layout: "language-card",
    kind: 0,
    supportsReverse: true,
    templateCount: 1,
    slots: [
      { id: "word", required: true, defaultField: "Word", kind: "text" },
      { id: "meaning", required: true, defaultField: "Meaning", kind: "text" },
      { id: "reading", required: false, defaultField: "Reading", kind: "text" },
      { id: "ipa", required: false, defaultField: "IPA", kind: "text" },
      { id: "audio", required: false, defaultField: "Audio", kind: "audio" },
      { id: "example", required: false, defaultField: "Example", kind: "text" },
      { id: "notes", required: false, defaultField: "Notes", kind: "text" },
    ],
  },
];

/** Resolve initial Simple vs Advanced mode for a loaded note type (never mutating). */
export function resolveInitialEditorMode(nt: NotetypeDetail | null): EditorMode {
  if (!nt || nt.is_image_occlusion) return "advanced";
  if (!nt.preset) return "advanced";
  return nt.preset.mode === "simple" ? "simple" : "advanced";
}

/** Build a fresh Auto-aligned NotetypePreset for `layout`. */
export function createPresetForLayout(
  layout: LayoutId,
  catalog: LayoutCatalogEntry[],
  fields?: FieldSummary[],
): NotetypePreset {
  const entry = catalog.find((c) => c.layout === layout) ?? catalog[0];
  const slots: Record<string, string> = {};
  if (entry) {
    if (fields && fields.length > 0) {
      return {
        version: 1,
        mode: "simple",
        layout,
        slots: mapSlotsForLayout(entry, {}, fields),
        options: defaultPresetOptions(),
        style: defaultStyleOptions(),
        compiledDigest: null,
      };
    }
    for (const s of entry.slots) {
      if (s.required) {
        slots[s.id] = s.defaultField;
      }
    }
  }
  return {
    version: 1,
    mode: "simple",
    layout,
    slots,
    options: defaultPresetOptions(),
    style: defaultStyleOptions(),
    compiledDigest: null,
  };
}

function defaultPresetOptions(): NotetypePreset["options"] {
  return {
    includeReverse: false,
    useFurigana: false,
    showTranscriptOnFront: false,
    ttsFallback: false,
    ttsLang: null,
  };
}

function defaultStyleOptions(): NotetypePreset["style"] {
  return {
    preset: "paper-editorial",
    font: "default",
    size: "md",
    align: "auto",
    accent: "theme",
    surface: "theme",
    divider: "hairline",
  };
}

/** Default fields seeded when creating a new note type from a layout picker choice. */
export function defaultFieldsForNewLayout(
  entry: LayoutCatalogEntry,
): Array<{ name: string; kind: "text" | "audio" | "image" | "video" }> {
  if (entry.layout === "cloze") {
    return [
      { name: "Text", kind: "text" },
      { name: "Extra", kind: "text" },
    ];
  }
  if (entry.layout === "basic" || entry.layout === "basic-reversed" || entry.layout === "type-in") {
    return [
      { name: "Front", kind: "text" },
      { name: "Back", kind: "text" },
    ];
  }
  return entry.slots.map((s) => ({ name: s.defaultField, kind: s.kind }));
}

/**
 * Remap slots when switching layouts: preserves same-id slot mappings when the
 * target field still exists, then matches `defaultField` by name, then falls
 * back to unused fields for required slots without ever duplicating a field.
 */
export function mapSlotsForLayout(
  targetEntry: LayoutCatalogEntry,
  prevSlots: Record<string, string>,
  fields: FieldSummary[],
): Record<string, string> {
  const fieldNames = fields.map((f) => f.name);
  const byLower = new Map(fieldNames.map((n) => [n.toLowerCase(), n]));
  const used = new Set<string>();
  const next: Record<string, string> = {};

  // 1. Preserve same-id slot mappings if valid and unique.
  for (const spec of targetEntry.slots) {
    const prev = prevSlots[spec.id]?.trim();
    if (prev) {
      const exact = fieldNames.find((n) => n === prev) ?? byLower.get(prev.toLowerCase());
      if (exact && !used.has(exact)) {
        next[spec.id] = exact;
        used.add(exact);
      }
    }
  }

  // 2. Match remaining slots by defaultField name (case-insensitive).
  for (const spec of targetEntry.slots) {
    if (next[spec.id]) continue;
    const match = byLower.get(spec.defaultField.toLowerCase());
    if (match && !used.has(match)) {
      if (spec.required || Object.keys(prevSlots).length === 0) {
        next[spec.id] = match;
        used.add(match);
      }
    }
  }

  // 3. Fill any remaining required slots with unused fields in order.
  for (const spec of targetEntry.slots) {
    if (!spec.required || next[spec.id]) continue;
    const free = fieldNames.find((n) => !used.has(n));
    if (free) {
      next[spec.id] = free;
      used.add(free);
    }
  }

  return next;
}

/** Return the slot id already holding `fieldName` (excluding `currentSlotId`), or null. */
export function findSlotConflict(
  slots: Record<string, string>,
  currentSlotId: string,
  fieldName: string,
): string | null {
  const target = fieldName.trim();
  if (!target) return null;
  for (const [slotId, mapped] of Object.entries(slots)) {
    if (slotId !== currentSlotId && mapped.trim() === target) {
      return slotId;
    }
  }
  return null;
}

/** Return fields on the note type that are not mapped to any slot. */
export function getUnmappedFields(
  fields: FieldSummary[],
  slots: Record<string, string>,
): FieldSummary[] {
  const mapped = new Set(
    Object.values(slots)
      .map((v) => v.trim())
      .filter(Boolean),
  );
  return fields.filter((f) => !mapped.has(f.name));
}

/** Number of card templates compiled from `preset`. */
export function getPresetTemplateCount(preset: NotetypePreset): number {
  if (preset.layout === "basic-reversed") return 2;
  if (preset.layout === "language-card" && preset.options.includeReverse) return 2;
  return 1;
}

export interface LayoutImpactSummary {
  blockedReason: "basic-cloze" | null;
  deltaCardsPerNote: number;
  nextCardsPerNote: number;
}

/**
 * Compute card-count impact and Standard <-> Cloze guard before switching layout.
 */
export function computeLayoutImpact(
  currentLayout: LayoutId | null,
  nextLayout: LayoutId,
  noteCount: number,
  includeReverse = false,
): LayoutImpactSummary {
  const prevIsCloze = currentLayout === "cloze";
  const nextIsCloze = nextLayout === "cloze";
  if (noteCount > 0 && currentLayout !== null && prevIsCloze !== nextIsCloze) {
    return { blockedReason: "basic-cloze", deltaCardsPerNote: 0, nextCardsPerNote: 1 };
  }
  const prevCount =
    currentLayout === "basic-reversed" || (currentLayout === "language-card" && includeReverse)
      ? 2
      : 1;
  const nextCount =
    nextLayout === "basic-reversed" || (nextLayout === "language-card" && includeReverse) ? 2 : 1;
  return {
    blockedReason: null,
    deltaCardsPerNote: nextCount - prevCount,
    nextCardsPerNote: nextCount,
  };
}

/** True when all required slots for the preset's layout are mapped to existing fields. */
export function hasAllRequiredSlots(
  preset: NotetypePreset,
  catalog: LayoutCatalogEntry[],
  fields: FieldSummary[],
): boolean {
  const entry = catalog.find((c) => c.layout === preset.layout);
  if (!entry) return false;
  const known = new Set(fields.map((f) => f.name));
  return entry.slots.every((s) => {
    if (!s.required) return true;
    const mapped = preset.slots[s.id]?.trim();
    return Boolean(mapped && known.has(mapped));
  });
}

/** Deep-compare two presets ignoring `compiledDigest` and empty optional slot keys. */
export function arePresetsEqual(a: NotetypePreset | null, b: NotetypePreset | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.mode !== b.mode || a.layout !== b.layout) return false;
  const normSlots = (s: Record<string, string>) =>
    Object.entries(s)
      .filter(([, v]) => v.trim().length > 0)
      .sort(([k1], [k2]) => k1.localeCompare(k2));
  if (JSON.stringify(normSlots(a.slots)) !== JSON.stringify(normSlots(b.slots))) return false;
  if (JSON.stringify(a.options) !== JSON.stringify(b.options)) return false;
  if (JSON.stringify(a.style) !== JSON.stringify(b.style)) return false;
  return true;
}

export function clonePreset(p: NotetypePreset): NotetypePreset {
  return {
    ...p,
    slots: { ...p.slots },
    options: { ...p.options },
    style: { ...p.style },
  };
}

export interface CompiledPresetTemplate {
  name: string;
  qfmt: string;
  afmt: string;
}

export interface CompiledPresetOutput {
  kind: 0 | 1;
  templates: CompiledPresetTemplate[];
  css: string;
  compiledDigest: string;
}

function fieldDirAttr(fieldName: string, fields: FieldSummary[]): "auto" | "ltr" | "rtl" {
  const dir = fields.find((f) => f.name === fieldName)?.options.direction;
  if (dir === "ltr") return "ltr";
  if (dir === "rtl") return "rtl";
  return "auto";
}

function slotBlock(cls: string, fieldName: string, fields: FieldSummary[]): string {
  const dir = fieldDirAttr(fieldName, fields);
  return `<div dir="${dir}" class="${cls}">{{${fieldName}}}</div>`;
}

function conditionalSlotBlock(cls: string, fieldName: string, fields: FieldSummary[]): string {
  const inner = slotBlock(cls, fieldName, fields);
  return `{{#${fieldName}}}${inner}{{/${fieldName}}}`;
}

function sanitizeTtsLang(raw: string | null | undefined): string {
  const cleaned = (raw ?? "en_US").trim().replace(/[^A-Za-z0-9_-]/g, "");
  return cleaned || "en_US";
}

/**
 * Compile a `NotetypePreset`'s style options into the `.card` stylesheet,
 * matching Rust `compile_style_css` (`crates/bibalak-core/src/notetype_preset.rs`)
 * character for character.
 */
export function compileStyleCssClient(style: NotetypePreset["style"]): string {
  const fontFamily =
    style.font === "default"
      ? style.preset === "paper-editorial" || style.preset === "library-scholar"
        ? 'ui-serif, Georgia, Cambria, "Times New Roman", Times, serif'
        : '"Figtree Variable", "IBM Plex Sans Arabic", ui-sans-serif, system-ui, sans-serif'
      : style.font === "clean-sans"
        ? '"Figtree Variable", "IBM Plex Sans Arabic", ui-sans-serif, system-ui, sans-serif'
        : style.font === "classic-serif"
          ? 'ui-serif, Georgia, Cambria, "Times New Roman", Times, serif'
          : "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

  const fontSize =
    style.size === "sm"
      ? "1rem"
      : style.size === "lg"
        ? "1.5rem"
        : style.size === "xl"
          ? "1.85rem"
          : "1.25rem";

  const lineHeight =
    style.preset === "compact-study" ? "1.5" : style.preset === "library-scholar" ? "1.7" : "1.65";

  const padding =
    style.preset === "compact-study"
      ? "1.25rem 1.25rem"
      : style.preset === "clean-sans"
        ? "2.25rem 1.75rem"
        : "2.5rem 2rem";

  const maxWidthRule =
    style.preset === "library-scholar" ? "\n  max-width: 38rem;\n  margin-inline: auto;" : "";

  const textAlign = style.align === "center" ? "center" : "start";

  const [accentLight, accentDark] =
    style.accent === "terracotta"
      ? ["#b5492e", "#e07a5f"]
      : style.accent === "forest"
        ? ["#2d6a4f", "#52b788"]
        : style.accent === "navy"
          ? ["#1d3557", "#7ea8be"]
          : style.accent === "high-contrast"
            ? ["hsl(var(--foreground))", "hsl(var(--foreground))"]
            : ["hsl(var(--primary))", "hsl(var(--primary))"];

  const [surfaceRules, surfaceNightRules] =
    style.surface === "soft-paper"
      ? [
          "background: #faf7f2;\n  color: #1f1d1a;",
          "\n.card.night_mode,\n.card.nightMode {\n  background: #1c1a17;\n  color: #f2ede4;\n}\n",
        ]
      : style.surface === "bordered"
        ? [
            "background: hsl(var(--card));\n  color: hsl(var(--card-foreground));\n  border: 1px solid hsl(var(--border));\n  border-radius: 0.75rem;",
            "",
          ]
        : ["background: hsl(var(--card));\n  color: hsl(var(--card-foreground));", ""];

  const dividerMargin = style.align === "center" ? "1.5rem auto" : "1.5rem 0";

  const dividerCss =
    style.divider === "accent-bar"
      ? `width: 3rem;\n  height: 2px;\n  margin: ${dividerMargin};\n  border: none;\n  border-radius: 9999px;\n  background: var(--card-accent);`
      : style.divider === "none"
        ? "display: none;"
        : `width: 4rem;\n  height: 1px;\n  margin: ${dividerMargin};\n  border: none;\n  background: linear-gradient(to right, transparent, hsl(var(--border)), transparent);`;

  return `.card {
  --card-accent: ${accentLight};
  font-family: ${fontFamily};
  font-size: ${fontSize};
  line-height: ${lineHeight};
  text-align: ${textAlign};
  padding: ${padding};${maxWidthRule}
  ${surfaceRules}
}

.card.night_mode,
.card.nightMode {
  --card-accent: ${accentDark};
}${surfaceNightRules}

.card b,
.card strong {
  font-weight: 650;
}

.card hr#answer {
  ${dividerCss}
}

.card .cloze {
  font-family: "Figtree Variable", ui-sans-serif, system-ui, sans-serif;
  font-weight: 600;
  color: var(--card-accent);
  background: hsl(var(--primary) / 0.08);
  padding: 0.05em 0.35em;
  border-radius: 0.375rem;
}

.card.night_mode .cloze,
.card.nightMode .cloze {
  background: hsl(var(--primary) / 0.16);
}

.card img {
  max-width: 100%;
  border-radius: 0.5rem;
  box-shadow:
    0 1px 3px hsl(var(--foreground) / 0.12),
    0 1px 2px hsl(var(--foreground) / 0.08);
}

.card .keepsake-word {
  font-size: 1.5em;
  font-weight: 650;
}

.card .keepsake-reading {
  font-size: 0.9em;
  color: hsl(var(--muted-foreground));
  margin-top: 0.25rem;
}

.card .keepsake-ipa {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.85em;
  color: var(--card-accent);
  margin-top: 0.25rem;
}

.card .keepsake-example {
  margin-top: 1rem;
  margin-inline: 0;
  padding-inline-start: 0.85rem;
  border-inline-start: 2px solid var(--card-accent);
  color: hsl(var(--muted-foreground));
}

.card .keepsake-extra,
.card .keepsake-transcript,
.card .keepsake-hint {
  font-family: "Figtree Variable", ui-sans-serif, system-ui, sans-serif;
  font-size: 0.85em;
  color: hsl(var(--muted-foreground));
  margin-top: 1rem;
}
`;
}

/**
 * Pure TypeScript mirror of Rust `compile_preset` (`crates/bibalak-core/src/notetype_preset.rs`).
 * Produces identical templates, `.card` CSS, and `compiledDigest` for any `NotetypePreset`
 * (pinned against Rust in `simplePresetHelpers.parity.test.ts` and
 * `notetype_preset.rs::tests::ntr6b_catalog_and_styled_presets_match_ts_digests`).
 */
export function compilePresetClient(
  preset: NotetypePreset,
  fields: FieldSummary[],
  catalog: LayoutCatalogEntry[] = FALLBACK_LAYOUT_CATALOG,
): CompiledPresetOutput {
  const entry =
    catalog.find((c) => c.layout === preset.layout) ??
    FALLBACK_LAYOUT_CATALOG.find((c) => c.layout === preset.layout);
  const resolved: Record<string, string> = {};
  if (entry) {
    for (const spec of entry.slots) {
      const mapped = preset.slots[spec.id]?.trim();
      if (mapped) {
        resolved[spec.id] = mapped;
      } else if (spec.required) {
        resolved[spec.id] = spec.defaultField;
      }
    }
  } else {
    for (const [k, v] of Object.entries(preset.slots)) {
      if (v.trim()) resolved[k] = v.trim();
    }
  }

  let kind: 0 | 1 = 0;
  let templates: CompiledPresetTemplate[] = [];

  switch (preset.layout) {
    case "basic": {
      const front = resolved.front ?? "Front";
      const back = resolved.back ?? "Back";
      let qfmt = slotBlock("keepsake-front", front, fields);
      if (resolved.hint) {
        const dir = fieldDirAttr(resolved.hint, fields);
        qfmt += `{{#${resolved.hint}}}<div dir="${dir}" class="keepsake-hint">{{hint:${resolved.hint}}}</div>{{/${resolved.hint}}}`;
      }
      let afmt = `{{FrontSide}}<hr id="answer">${slotBlock("keepsake-back", back, fields)}`;
      if (resolved.extra) {
        afmt += conditionalSlotBlock("keepsake-extra", resolved.extra, fields);
      }
      templates = [{ name: "Card 1", qfmt, afmt }];
      break;
    }
    case "basic-reversed": {
      const front = resolved.front ?? "Front";
      const back = resolved.back ?? "Back";
      const extraHtml = resolved.extra
        ? conditionalSlotBlock("keepsake-extra", resolved.extra, fields)
        : "";
      const c1: CompiledPresetTemplate = {
        name: "Card 1",
        qfmt: slotBlock("keepsake-front", front, fields),
        afmt: `{{FrontSide}}<hr id="answer">${slotBlock("keepsake-back", back, fields)}${extraHtml}`,
      };
      const backFront = slotBlock("keepsake-front", back, fields);
      const c2Qfmt = resolved.reverseGate
        ? `{{#${resolved.reverseGate}}}${backFront}{{/${resolved.reverseGate}}}`
        : backFront;
      const c2: CompiledPresetTemplate = {
        name: "Card 2",
        qfmt: c2Qfmt,
        afmt: `{{FrontSide}}<hr id="answer">${slotBlock("keepsake-back", front, fields)}${extraHtml}`,
      };
      templates = [c1, c2];
      break;
    }
    case "cloze": {
      kind = 1;
      const text = resolved.text ?? "Text";
      const textDir = fieldDirAttr(text, fields);
      const clozeBlock = `<div dir="${textDir}" class="keepsake-cloze-text">{{cloze:${text}}}</div>`;
      let qfmt = clozeBlock;
      if (resolved.hint) {
        const dir = fieldDirAttr(resolved.hint, fields);
        qfmt += `{{#${resolved.hint}}}<div dir="${dir}" class="keepsake-hint">{{hint:${resolved.hint}}}</div>{{/${resolved.hint}}}`;
      }
      let afmt = `${clozeBlock}<hr id="answer">`;
      if (resolved.extra) {
        afmt += conditionalSlotBlock("keepsake-extra", resolved.extra, fields);
      }
      templates = [{ name: "Cloze", qfmt, afmt }];
      break;
    }
    case "type-in": {
      const prompt = resolved.prompt ?? "Front";
      const typed = resolved.typed ?? "Back";
      const typedDir = fieldDirAttr(typed, fields);
      let qfmt = `${slotBlock("keepsake-front", prompt, fields)}<div dir="${typedDir}" class="keepsake-type">{{type:${typed}}}</div>`;
      if (resolved.hint) {
        const dir = fieldDirAttr(resolved.hint, fields);
        qfmt += `{{#${resolved.hint}}}<div dir="${dir}" class="keepsake-hint">{{hint:${resolved.hint}}}</div>{{/${resolved.hint}}}`;
      }
      let afmt = `{{FrontSide}}<hr id="answer"><div dir="${typedDir}" class="keepsake-type">{{type:${typed}}}</div>`;
      if (resolved.extra) {
        afmt += conditionalSlotBlock("keepsake-extra", resolved.extra, fields);
      }
      templates = [{ name: "Card 1", qfmt, afmt }];
      break;
    }
    case "audio-text": {
      const audio = resolved.audio ?? "Audio";
      const meaning = resolved.meaning ?? "Meaning";
      let qfmt = `<div class="keepsake-audio">{{${audio}}}</div>`;
      if (resolved.transcript) {
        if (preset.options.ttsFallback) {
          const lang = sanitizeTtsLang(preset.options.ttsLang);
          qfmt += `{{^${audio}}}<div class="keepsake-tts">{{tts ${lang}:${resolved.transcript}}}</div>{{/${audio}}}`;
        }
        if (preset.options.showTranscriptOnFront) {
          qfmt += conditionalSlotBlock("keepsake-transcript", resolved.transcript, fields);
        }
      }
      let afmt = '{{FrontSide}}<hr id="answer">';
      if (resolved.transcript && !preset.options.showTranscriptOnFront) {
        afmt += conditionalSlotBlock("keepsake-transcript", resolved.transcript, fields);
      }
      afmt += slotBlock("keepsake-back", meaning, fields);
      if (resolved.extra) {
        afmt += conditionalSlotBlock("keepsake-extra", resolved.extra, fields);
      }
      templates = [{ name: "Card 1", qfmt, afmt }];
      break;
    }
    case "image-text": {
      const image = resolved.image ?? "Image";
      const answer = resolved.answer ?? "Label";
      let qfmt = `<div class="keepsake-image">{{${image}}}</div>`;
      if (resolved.prompt) {
        qfmt += conditionalSlotBlock("keepsake-front", resolved.prompt, fields);
      }
      let afmt = `{{FrontSide}}<hr id="answer">${slotBlock("keepsake-back", answer, fields)}`;
      if (resolved.extra) {
        afmt += conditionalSlotBlock("keepsake-extra", resolved.extra, fields);
      }
      templates = [{ name: "Card 1", qfmt, afmt }];
      break;
    }
    case "language-card": {
      const word = resolved.word ?? "Word";
      const meaning = resolved.meaning ?? "Meaning";
      let readingHtml = "";
      if (resolved.reading) {
        const dir = fieldDirAttr(resolved.reading, fields);
        const token = preset.options.useFurigana
          ? `{{furigana:${resolved.reading}}}`
          : `{{${resolved.reading}}}`;
        readingHtml = `{{#${resolved.reading}}}<div dir="${dir}" class="keepsake-reading">${token}</div>{{/${resolved.reading}}}`;
      }
      const ipaHtml = resolved.ipa
        ? conditionalSlotBlock("keepsake-ipa", resolved.ipa, fields)
        : "";
      const audioHtml = resolved.audio
        ? `{{#${resolved.audio}}}<div class="keepsake-audio">{{${resolved.audio}}}</div>{{/${resolved.audio}}}`
        : "";
      const exampleHtml = resolved.example
        ? (() => {
            const dir = fieldDirAttr(resolved.example, fields);
            return `{{#${resolved.example}}}<blockquote dir="${dir}" class="keepsake-example">{{${resolved.example}}}</blockquote>{{/${resolved.example}}}`;
          })()
        : "";
      const notesHtml = resolved.notes
        ? conditionalSlotBlock("keepsake-extra", resolved.notes, fields)
        : "";

      templates = [
        {
          name: "Card 1",
          qfmt: `${slotBlock("keepsake-word", word, fields)}${readingHtml}${ipaHtml}${audioHtml}`,
          afmt: `{{FrontSide}}<hr id="answer">${slotBlock("keepsake-back", meaning, fields)}${exampleHtml}${notesHtml}`,
        },
      ];
      if (preset.options.includeReverse) {
        templates.push({
          name: "Card 2",
          qfmt: slotBlock("keepsake-front", meaning, fields),
          afmt: `{{FrontSide}}<hr id="answer">${slotBlock("keepsake-word", word, fields)}${readingHtml}${ipaHtml}${audioHtml}${exampleHtml}${notesHtml}`,
        });
      }
      break;
    }
  }

  const css = compileStyleCssClient(preset.style);
  const compiledDigest = computeCompiledDigest(templates, css);
  return { kind, templates, css, compiledDigest };
}
