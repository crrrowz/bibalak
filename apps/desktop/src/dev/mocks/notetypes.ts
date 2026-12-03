import type {
  FieldOptions,
  FieldRemoveWarning,
  FieldSummary,
  LayoutCatalogEntry,
  LayoutId,
  NoteDetail,
  NoteRow,
  NotetypeDetail,
  NotetypePreset,
  NotetypeSummary,
  RenderedPreview,
  TemplateLintHint,
} from "@bibalak/ipc-types";
import {
  compilePresetClient,
  computeCompiledDigest,
} from "@/features/notetypes/simplePresetHelpers";

export const MOCK_LAYOUT_CATALOG: LayoutCatalogEntry[] = [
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

function makePreset(layout: LayoutId, slots: Record<string, string>): NotetypePreset {
  return {
    version: 1,
    mode: "simple",
    layout,
    slots,
    options: {
      includeReverse: false,
      useFurigana: false,
      showTranscriptOnFront: false,
      ttsFallback: false,
      ttsLang: null,
    },
    style: {
      preset: "paper-editorial",
      font: "default",
      size: "md",
      align: "auto",
      accent: "theme",
      surface: "theme",
      divider: "hairline",
    },
    compiledDigest: null,
  };
}

const DEFAULT_OPTS: FieldOptions = {
  direction: "auto",
  font: "",
  size: 0,
  description: "",
};

export const STOCK_NOTETYPE_NAMES = [
  "Basic",
  "Basic (and reversed card)",
  "Basic (optional reversed card)",
  "Basic (type in the answer)",
  "Cloze",
  "Image Occlusion",
];

export const mockNotetypeSummaries: NotetypeSummary[] = [
  {
    id: 1,
    name: "Basic",
    kind: 0n,
    field_names: ["Front", "Back"],
    note_count: 20,
    deck_count: 2,
    origin: "builtin",
  },
  {
    id: 2,
    name: "Basic (and reversed card)",
    kind: 0n,
    field_names: ["Front", "Back"],
    note_count: 5,
    deck_count: 1,
    origin: "builtin",
  },
  {
    id: 3,
    name: "Cloze",
    kind: 1n,
    field_names: ["Text", "Back Extra"],
    note_count: 10,
    deck_count: 1,
    origin: "builtin",
  },
  {
    id: 4,
    name: "Image Occlusion",
    kind: 1n,
    is_image_occlusion: true,
    field_names: ["Image", "Occlusion", "Header", "Remarks"],
    note_count: 3,
    deck_count: 1,
    origin: "builtin",
  },
  {
    id: 5,
    name: "Vocabulary (Imported)",
    kind: 0n,
    field_names: ["Word", "IPA", "Kata", "Sound", "Meaning", "Notes"],
    note_count: 140,
    deck_count: 3,
    origin: "imported",
  },
  {
    id: 6,
    name: "Media Card (Sub2SRS)",
    kind: 0n,
    field_names: ["Expression", "Audio", "Snapshot", "Video", "Meaning", "Notes"],
    note_count: 12,
    deck_count: 2,
    origin: "imported",
  },
];

export const mockNotetypeDetails: Record<number, NotetypeDetail> = {
  1: {
    id: 1,
    name: "Basic",
    kind: 0n,
    sort_field: 0n,
    fields: [
      { ord: 0n, name: "Front", options: { ...DEFAULT_OPTS } },
      { ord: 1n, name: "Back", options: { ...DEFAULT_OPTS } },
    ],
    templates: [
      {
        ord: 0n,
        name: "Card 1",
        qfmt: "{{Front}}",
        afmt: "{{FrontSide}}\n\n<hr id=answer>\n\n{{Back}}",
      },
    ],
    css: ".card { font-family: sans-serif; text-align: center; }",
    preset: makePreset("basic", { front: "Front", back: "Back" }),
  },
  2: {
    id: 2,
    name: "Basic (and reversed card)",
    kind: 0n,
    sort_field: 0n,
    fields: [
      { ord: 0n, name: "Front", options: { ...DEFAULT_OPTS } },
      { ord: 1n, name: "Back", options: { ...DEFAULT_OPTS } },
    ],
    templates: [
      {
        ord: 0n,
        name: "Card 1",
        qfmt: "{{Front}}",
        afmt: "{{FrontSide}}\n\n<hr id=answer>\n\n{{Back}}",
      },
      {
        ord: 1n,
        name: "Card 2",
        qfmt: "{{Back}}",
        afmt: "{{FrontSide}}\n\n<hr id=answer>\n\n{{Front}}",
      },
    ],
    css: ".card { font-family: sans-serif; text-align: center; }",
    preset: makePreset("basic-reversed", { front: "Front", back: "Back" }),
  },
  3: {
    id: 3,
    name: "Cloze",
    kind: 1n,
    sort_field: 0n,
    fields: [
      { ord: 0n, name: "Text", options: { ...DEFAULT_OPTS } },
      { ord: 1n, name: "Back Extra", options: { ...DEFAULT_OPTS } },
    ],
    templates: [
      {
        ord: 0n,
        name: "Cloze",
        qfmt: "{{cloze:Text}}",
        afmt: "{{cloze:Text}}\n\n<hr id=answer>\n\n{{Back Extra}}",
      },
    ],
    css: ".card { font-family: sans-serif; text-align: center; } .cloze { font-weight: bold; color: blue; }",
    preset: makePreset("cloze", { text: "Text", extra: "Back Extra" }),
  },
  4: {
    id: 4,
    name: "Image Occlusion",
    kind: 1n,
    is_image_occlusion: true,
    sort_field: 0n,
    fields: [
      { ord: 0n, name: "Image", options: { ...DEFAULT_OPTS, kind: "image" } },
      { ord: 1n, name: "Occlusion", options: { ...DEFAULT_OPTS } },
      { ord: 2n, name: "Header", options: { ...DEFAULT_OPTS } },
      { ord: 3n, name: "Remarks", options: { ...DEFAULT_OPTS } },
    ],
    templates: [
      {
        ord: 0n,
        name: "Image Occlusion",
        qfmt: "{{Header}}<br>{{Image}}",
        afmt: "{{Header}}<br>{{Image}}<br>{{Remarks}}",
      },
    ],
    css: ".card { font-family: sans-serif; text-align: center; }",
    preset: null,
  },
  5: {
    id: 5,
    name: "Vocabulary (Imported)",
    kind: 0n,
    sort_field: 0n,
    fields: [
      {
        ord: 0n,
        name: "Word",
        options: { ...DEFAULT_OPTS, description: "Target vocabulary word" },
      },
      { ord: 1n, name: "IPA", options: { ...DEFAULT_OPTS, description: "Pronunciation guide" } },
      { ord: 2n, name: "Kata", options: { ...DEFAULT_OPTS } },
      {
        ord: 3n,
        name: "Sound",
        options: { ...DEFAULT_OPTS, kind: "audio", description: "Audio clip [sound:file.mp3]" },
      },
      {
        ord: 4n,
        name: "Meaning",
        options: { ...DEFAULT_OPTS, description: "Primary translation" },
      },
      {
        ord: 5n,
        name: "Notes",
        options: { ...DEFAULT_OPTS, description: "Usage examples or context" },
      },
    ],
    templates: [
      {
        ord: 0n,
        name: "Recognition",
        qfmt: "{{Word}}",
        afmt: "{{FrontSide}}\n\n<hr id=answer>\n\n{{Meaning}}",
      },
    ],
    css: ".card { font-family: sans-serif; text-align: center; }",
    preset: null,
  },
  6: {
    id: 6,
    name: "Media Card (Sub2SRS)",
    kind: 0n,
    sort_field: 0n,
    fields: [
      {
        ord: 0n,
        name: "Expression",
        options: { ...DEFAULT_OPTS, description: "Target phrase or sentence" },
      },
      {
        ord: 1n,
        name: "Audio",
        options: { ...DEFAULT_OPTS, kind: "audio", description: "Spoken clip [sound:...]" },
      },
      {
        ord: 2n,
        name: "Snapshot",
        options: { ...DEFAULT_OPTS, kind: "image", description: "Scene image" },
      },
      {
        ord: 3n,
        name: "Video",
        options: { ...DEFAULT_OPTS, kind: "video", description: "Video clip" },
      },
      {
        ord: 4n,
        name: "Meaning",
        options: { ...DEFAULT_OPTS, direction: "rtl", description: "المعنى بالعربية" },
      },
      {
        ord: 5n,
        name: "Notes",
        options: { ...DEFAULT_OPTS, description: "Extra context (not shown on card)" },
      },
    ],
    templates: [
      {
        ord: 0n,
        name: "Media Card",
        qfmt: "{{Expression}}<br>{{Snapshot}}<br>{{Audio}}",
        afmt: "{{FrontSide}}\n\n<hr id=answer>\n\n{{Meaning}}<br>{{Video}}",
      },
    ],
    css: ".card { font-family: sans-serif; text-align: start; }",
    preset: null,
  },
};

function clonePreset(p: NotetypePreset): NotetypePreset {
  return {
    ...p,
    slots: { ...p.slots },
    options: { ...p.options },
    style: { ...p.style },
  };
}

function cloneDetail(d: NotetypeDetail): NotetypeDetail {
  return {
    ...d,
    fields: d.fields.map((f) => ({ ...f, options: { ...f.options } })),
    templates: d.templates.map((t) => ({ ...t })),
    preset: d.preset ? clonePreset(d.preset) : null,
  };
}

let stateSummaries: NotetypeSummary[] = mockNotetypeSummaries.map((s) => ({
  ...s,
  field_names: [...s.field_names],
}));
let stateDetails: Record<number, NotetypeDetail> = Object.fromEntries(
  Object.entries(mockNotetypeDetails).map(([id, d]) => [Number(id), cloneDetail(d)]),
);

export interface MockSampleNoteEntry {
  noteId: number;
  notetypeId: number;
  deck: string;
  tags: string[];
  values: Record<string, string>;
}

export const MOCK_NOTETYPE_SAMPLE_NOTES: MockSampleNoteEntry[] = [
  // 1: Basic
  {
    noteId: 901,
    notetypeId: 1,
    deck: "Medicine::Cardiology",
    tags: ["cardiology", "anatomy"],
    values: {
      Front: "What is the primary pacemaker of the heart?",
      Back: "Sinoatrial (SA) node in the right atrium.",
    },
  },
  {
    noteId: 902,
    notetypeId: 1,
    deck: "Medicine",
    tags: ["neurology", "arabic"],
    values: {
      Front: "ما هو العصب القحفي المسؤول عن حركة عضلات الوجه التعبيرية؟",
      Back: "العصب القحفي السابع (العصب الوجهي — Facial nerve).",
    },
  },
  {
    noteId: 903,
    notetypeId: 1,
    deck: "Medicine::Pharmacology",
    tags: ["pharmacology"],
    values: {
      Front: "First-line treatment for acute anaphylaxis",
      Back: "Intramuscular epinephrine (1:1,000) into the anterolateral thigh.",
    },
  },
  // 2: Basic (and reversed card)
  {
    noteId: 904,
    notetypeId: 2,
    deck: "Arabic & Languages",
    tags: ["arabic", "vocabulary"],
    values: {
      Front: "كِتَاب (Kitāb)",
      Back: "Book",
    },
  },
  {
    noteId: 905,
    notetypeId: 2,
    deck: "Arabic & Languages",
    tags: ["arabic", "vocabulary"],
    values: {
      Front: "مَكْتَبَة (Maktaba)",
      Back: "Library",
    },
  },
  {
    noteId: 906,
    notetypeId: 2,
    deck: "Spanish",
    tags: ["spanish", "verbs"],
    values: {
      Front: "Madrugada",
      Back: "Early morning / dawn",
    },
  },
  // 3: Cloze
  {
    noteId: 907,
    notetypeId: 3,
    deck: "Medicine::Cardiology",
    tags: ["cardiology", "cloze"],
    values: {
      Text: "The {{c1::mitral}} valve separates the left atrium from the left ventricle.",
      "Back Extra": "Also known as the bicuspid valve.",
    },
  },
  {
    noteId: 908,
    notetypeId: 3,
    deck: "Medicine::Pharmacology",
    tags: ["pharmacology", "arabic", "cloze"],
    values: {
      Text: "العضو الأساسي المسؤول عن استقلاب الأدوية في الجسم هو {{c1::الكبد}}.",
      "Back Extra": "يتم أغلب الاستقلاب عبر إنزيمات السيتوكروم P450.",
    },
  },
  {
    noteId: 909,
    notetypeId: 3,
    deck: "Medicine",
    tags: ["neurology", "cloze"],
    values: {
      Text: "Cranial nerve I is the {{c1::olfactory}} nerve.",
      "Back Extra": "Carries special sensory fibers for smell.",
    },
  },
  // 4: Image Occlusion
  {
    noteId: 910,
    notetypeId: 4,
    deck: "Medicine::Cardiology",
    tags: ["cardiology", "ecg"],
    values: {
      Image: '<img src="cardiac-cycle.png" alt="Cardiac cycle diagram">',
      Occlusion: "Wiggers diagram: isovolumetric contraction phase",
      Header: "Cardiac cycle & valve closure",
      Remarks: "S1 marks mitral and tricuspid closure.",
    },
  },
  {
    noteId: 911,
    notetypeId: 4,
    deck: "Medicine",
    tags: ["renal", "anatomy"],
    values: {
      Image: '<img src="nephron-loop.jpg" alt="Nephron loop">',
      Occlusion: "Thick ascending limb (NKCC2 cotransporter)",
      Header: "Nephron tubular segments",
      Remarks: "Target site of loop diuretics.",
    },
  },
  {
    noteId: 912,
    notetypeId: 4,
    deck: "Arabic & Languages",
    tags: ["arabic", "grammar"],
    values: {
      Image: '<img src="grammar-chart.svg" alt="Arabic nominal sentence chart">',
      Occlusion: "خبر الجملة الاسمية",
      Header: "بنية الجملة الاسمية",
      Remarks: "المبتدأ مرفوع والخبر يتمّ المعنى.",
    },
  },
  // 5: Vocabulary (Imported)
  {
    noteId: 913,
    notetypeId: 5,
    deck: "Arabic & Languages",
    tags: ["arabic", "vocabulary"],
    values: {
      Word: "كِتَاب",
      IPA: "/kiˈtaːb/",
      Kata: "كتب",
      Sound: "[sound:pronunciation-hola.mp3]",
      Meaning: "كتاب / Book — عمل مكتوب أو مطبوع",
      Notes: "قرأتُ كتاباً مفيداً في المكتبة.",
    },
  },
  {
    noteId: 914,
    notetypeId: 5,
    deck: "Spanish",
    tags: ["spanish", "vocabulary"],
    values: {
      Word: "Hola",
      IPA: "/ˈo.la/",
      Kata: "オラ",
      Sound: "[sound:pronunciation-hola.mp3]",
      Meaning: "مرحباً / Hello",
      Notes: "¡Hola! ¿Cómo estás hoy?",
    },
  },
  {
    noteId: 915,
    notetypeId: 5,
    deck: "Japanese Kanji",
    tags: ["kanji", "n5"],
    values: {
      Word: "図書館",
      IPA: "/to.ɕo.kaɴ/",
      Kata: "トショカン",
      Sound: "[sound:pronunciation-hola.mp3]",
      Meaning: "مكتبة / Library",
      Notes: "毎日図書館で勉強します。",
    },
  },
  // 6: Media Card (Sub2SRS)
  {
    noteId: 916,
    notetypeId: 6,
    deck: "Medicine::Cardiology",
    tags: ["cardiology", "ecg"],
    values: {
      Expression: "The S1 heart sound marks closure of the mitral valve.",
      Audio: "[sound:pronunciation-hola.mp3]",
      Snapshot: '<img src="cardiac-cycle.png" alt="Cardiac cycle snapshot">',
      Video: "[sound:echocardiogram-clip.mp4]",
      Meaning: "يمثّل الصوت القلبي الأول انغلاق الصمام التاجي",
      Notes: "Listen closely at the apex beat.",
    },
  },
  {
    noteId: 917,
    notetypeId: 6,
    deck: "Arabic & Languages",
    tags: ["arabic", "grammar"],
    values: {
      Expression: "الشمسُ مشرقةٌ في الصباح الباكر.",
      Audio: "[sound:pronunciation-hola.mp3]",
      Snapshot: '<img src="grammar-chart.svg" alt="Grammar chart snapshot">',
      Video: "",
      Meaning: "The sun is bright in the early morning.",
      Notes: "مثال واضح للمبتدأ والخبر.",
    },
  },
  {
    noteId: 918,
    notetypeId: 6,
    deck: "Medicine",
    tags: ["anatomy", "renal"],
    values: {
      Expression: "Filtrate osmolarity peaks at the bend of the loop of Henle.",
      Audio: "[sound:pronunciation-hola.mp3]",
      Snapshot: '<img src="nephron-loop.jpg" alt="Nephron snapshot">',
      Video: "",
      Meaning: "تبلغ أسمولية الرشاحة ذروتها عند انعطاف عروة هنلي",
      Notes: "Medullary hypertonicity gradient.",
    },
  },
];

export function mockSampleNoteRowsForQuery(query: string): NoteRow[] {
  const m = query.trim().match(/^note:"([^"]+)"$/i);
  if (!m) return [];
  const targetName = m[1]!.replace(/\\"/g, '"').toLowerCase();
  const detail = Object.values(stateDetails).find((d) => d.name.toLowerCase() === targetName);
  if (!detail) return [];
  const matching = MOCK_NOTETYPE_SAMPLE_NOTES.filter((n) => n.notetypeId === detail.id);
  const sortFieldName =
    detail.fields[Number(detail.sort_field ?? 0)]?.name ?? detail.fields[0]?.name;
  return matching.map((entry, idx) => ({
    note_id: entry.noteId,
    card_ids: [2000 + entry.noteId * 2],
    sort_field:
      (sortFieldName ? entry.values[sortFieldName] : undefined) ??
      Object.values(entry.values)[0] ??
      "",
    notetype: detail.name,
    deck: entry.deck,
    card_count: Math.max(1, detail.templates.length),
    tags: [...entry.tags],
    mod_ms: Date.now() - (idx + 1) * 3_600_000,
    has_suspended: false,
    has_unsuspended: true,
    has_buried: false,
    has_unburied: true,
  }));
}

export function mockSampleNoteById(noteId: number): NoteDetail | null {
  const entry = MOCK_NOTETYPE_SAMPLE_NOTES.find((n) => n.noteId === noteId);
  if (!entry) return null;
  const detail = stateDetails[entry.notetypeId] ?? mockNotetypeDetails[entry.notetypeId];
  if (!detail) return null;
  return {
    note_id: entry.noteId,
    notetype_name: detail.name,
    fields: detail.fields.map((f) => ({
      name: f.name,
      value: entry.values[f.name] ?? "",
      options: { ...f.options },
    })),
    tags: [...entry.tags],
  };
}

export function resetNotetypePreviewMocks(): void {
  stateSummaries = mockNotetypeSummaries.map((s) => ({ ...s, field_names: [...s.field_names] }));
  stateDetails = Object.fromEntries(
    Object.entries(mockNotetypeDetails).map(([id, d]) => [Number(id), cloneDetail(d)]),
  );
}

function syncSummary(id: number): void {
  const detail = stateDetails[id];
  if (!detail) return;
  const idx = stateSummaries.findIndex((s) => s.id === id);
  const nextSummary: NotetypeSummary = {
    id: detail.id,
    name: detail.name,
    kind: detail.kind,
    ...(detail.is_image_occlusion ? { is_image_occlusion: true } : {}),
    field_names: detail.fields.map((f) => f.name),
    note_count: idx >= 0 ? stateSummaries[idx]!.note_count : 0,
    deck_count: idx >= 0 ? stateSummaries[idx]!.deck_count : 0,
    origin:
      idx >= 0
        ? stateSummaries[idx]!.origin
        : detail.preset?.mode === "simple"
          ? "builtin"
          : "user",
  };
  if (idx >= 0) {
    stateSummaries[idx] = nextSummary;
  } else {
    stateSummaries.push(nextSummary);
  }
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function templateUsesField(fmt: string, fieldName: string): boolean {
  const re = new RegExp(`\\{\\{(?:[#/^]|[^:}]+:)*\\s*${escapeRegex(fieldName)}\\s*\\}\\}`, "i");
  return re.test(fmt);
}

function rewriteTemplateField(fmt: string, oldName: string, newName: string): string {
  const re = new RegExp(`(\\{\\{(?:[#/^]|[^:}]+:)*\\s*)${escapeRegex(oldName)}(\\s*\\}\\})`, "gi");
  return fmt.replace(re, `$1${newName}$2`);
}

function renderTemplateHtml(tmpl: string, fieldNames: string[], values: string[]): string {
  let out = tmpl;
  fieldNames.forEach((name, idx) => {
    const val = values[idx] ?? `(${name})`;
    const escaped = escapeRegex(name);
    out = out.replace(new RegExp(`\\{\\{(?:cloze:|type:|text:)?${escaped}\\}\\}`, "gi"), val);
  });
  return out;
}

function compileMockCss(preset: NotetypePreset, fields: FieldSummary[] = []): string {
  return compilePresetClient(preset, fields, MOCK_LAYOUT_CATALOG).css;
}

function compileMockTemplates(preset: NotetypePreset, fields: FieldSummary[] = []) {
  return compilePresetClient(preset, fields, MOCK_LAYOUT_CATALOG).templates;
}

export function renderMockPresetPreview(
  notetypeId: number,
  preset: NotetypePreset,
  templateOrd: number,
  sampleFieldValues?: Array<{ name: string; value: string }>,
): RenderedPreview {
  const nt = stateDetails[notetypeId] ?? stateDetails[1];
  const ntFields = nt?.fields ?? [];
  const compiled = compilePresetClient(preset, ntFields, MOCK_LAYOUT_CATALOG);
  const tmpl = compiled.templates[templateOrd] ?? compiled.templates[0]!;
  const fieldNames = ntFields.map((f) => f.name);
  const values = fieldNames.map((name, idx) => {
    const found = sampleFieldValues?.find((sf) => sf.name === name);
    if (found) return found.value;
    if (preset.layout === "cloze" && idx === 0) return `Sample {{c1::${name}}} text`;
    return `(${name})`;
  });
  const q = renderTemplateHtml(tmpl.qfmt, fieldNames, values);
  const a = renderTemplateHtml(tmpl.afmt.replace(/\{\{FrontSide\}\}/g, q), fieldNames, values);
  return { question: q, answer: a, css: compiled.css };
}

const SPECIAL_ANKI_FIELDS = new Set([
  "FrontSide",
  "Tags",
  "Type",
  "Deck",
  "Subdeck",
  "Card",
  "CardFlag",
]);

function mockCssBracesBalanced(css: string): boolean {
  let depth = 0;
  let inComment = false;
  let quote: string | null = null;
  for (let i = 0; i < css.length; i++) {
    const ch = css[i]!;
    if (inComment) {
      if (ch === "*" && css[i + 1] === "/") {
        inComment = false;
        i++;
      }
      continue;
    }
    if (quote) {
      if (ch === "\\" && i + 1 < css.length) {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "/" && css[i + 1] === "*") {
      inComment = true;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth < 0) return false;
    }
  }
  return depth === 0 && !inComment && quote === null;
}

function lintMockTemplateSide(
  source: string,
  sideLabel: string,
  ord: number,
  fieldNames: Set<string>,
  hints: TemplateLintHint[],
): boolean {
  const stack: string[] = [];
  let hasCloze = false;
  let i = 0;
  while (i < source.length) {
    if (source[i] === "{" && source[i + 1] === "{") {
      const end = source.indexOf("}}", i + 2);
      if (end < 0) {
        hints.push({
          severity: "warning",
          code: "unclosed-mustache",
          message: `${sideLabel} template has an unclosed \`{{\` tag.`,
          templateOrd: ord,
          fieldName: null,
        });
        break;
      }
      const inner = source.slice(i + 2, end).trim();
      if (inner.startsWith("#") || inner.startsWith("^")) {
        const name = inner.slice(1).trim();
        stack.push(name);
        if (name && !SPECIAL_ANKI_FIELDS.has(name) && !fieldNames.has(name)) {
          hints.push({
            severity: "warning",
            code: "unknown-field",
            message: `{{${inner}}} references unknown field "${name}".`,
            templateOrd: ord,
            fieldName: name,
          });
        }
      } else if (inner.startsWith("/")) {
        const name = inner.slice(1).trim();
        const top = stack[stack.length - 1];
        if (top === name) {
          stack.pop();
        } else if (top !== undefined) {
          hints.push({
            severity: "warning",
            code: "mismatched-section",
            message: `Closing tag {{/${name}}} does not match open section {{#${top}}}.`,
            templateOrd: ord,
            fieldName: null,
          });
        } else {
          hints.push({
            severity: "warning",
            code: "unmatched-section-close",
            message: `Closing tag {{/${name}}} has no matching opening section.`,
            templateOrd: ord,
            fieldName: null,
          });
        }
      } else {
        const parts = inner.split(":");
        const target = (parts.pop() ?? "").trim();
        const isTtsVoices = parts.some((p) => p.trim() === "tts-voices");
        if (parts.some((p) => p.trim() === "cloze" || p.trim() === "cloze-only")) {
          hasCloze = true;
        }
        if (!target) {
          if (!isTtsVoices) {
            hints.push({
              severity: "warning",
              code: "empty-tag",
              message: `${sideLabel} template contains an empty \`{{}}\` tag.`,
              templateOrd: ord,
              fieldName: null,
            });
          }
        } else if (!SPECIAL_ANKI_FIELDS.has(target) && !fieldNames.has(target)) {
          hints.push({
            severity: "warning",
            code: "unknown-field",
            message: `{{${inner}}} references unknown field "${target}".`,
            templateOrd: ord,
            fieldName: target,
          });
        }
      }
      i = end + 2;
      continue;
    }
    i++;
  }
  for (const unclosed of stack) {
    hints.push({
      severity: "warning",
      code: "unclosed-section",
      message: `Section {{#${unclosed}}} is missing a closing {{/${unclosed}}} tag.`,
      templateOrd: ord,
      fieldName: null,
    });
  }
  return hasCloze;
}

function lintMockNotetype(
  nt: NotetypeDetail,
  qfmt?: string,
  afmt?: string,
  css?: string,
): TemplateLintHint[] {
  const fieldNames = new Set(nt.fields.map((f) => f.name));
  const hints: TemplateLintHint[] = [];
  const tmpls =
    qfmt !== undefined || afmt !== undefined
      ? [
          {
            ord: 0n,
            name: nt.templates[0]?.name ?? "Card 1",
            qfmt: qfmt ?? nt.templates[0]?.qfmt ?? "",
            afmt: afmt ?? nt.templates[0]?.afmt ?? "",
          },
        ]
      : nt.templates;
  for (const tmpl of tmpls) {
    const ord = Number(tmpl.ord);
    const qCloze = lintMockTemplateSide(tmpl.qfmt, "Front", ord, fieldNames, hints);
    if (Number(nt.kind) === 1 && !qCloze) {
      hints.push({
        severity: "warning",
        code: "missing-cloze-marker",
        message:
          "Cloze note type front template has no {{cloze:...}} or {{cloze-only:...}} marker.",
        templateOrd: ord,
        fieldName: null,
      });
    }
    lintMockTemplateSide(tmpl.afmt, "Back", ord, fieldNames, hints);
    const lowerA = tmpl.afmt.toLowerCase();
    if (
      !lowerA.includes("{{frontside}}") &&
      !lowerA.includes('id="answer"') &&
      !lowerA.includes("id='answer'") &&
      !lowerA.includes("id=answer")
    ) {
      hints.push({
        severity: "hint",
        code: "missing-answer-divider",
        message: 'Back template omits {{FrontSide}} and <hr id="answer">.',
        templateOrd: ord,
        fieldName: null,
      });
    }
  }
  if (!mockCssBracesBalanced(css ?? nt.css)) {
    hints.push({
      severity: "warning",
      code: "unbalanced-css-braces",
      message: "Card CSS has unbalanced `{` / `}` braces or an unclosed string/comment.",
      templateOrd: null,
      fieldName: null,
    });
  }
  return hints;
}

export const notetypeMocks = {
  list_notetypes: () => stateSummaries.map((s) => ({ ...s, field_names: [...s.field_names] })),
  list_stock_notetypes: () => [...STOCK_NOTETYPE_NAMES],
  get_notetype: (args?: { notetypeId?: number }) => {
    const nt = args?.notetypeId ? stateDetails[args.notetypeId] : undefined;
    return nt ? cloneDetail(nt) : null;
  },
  create_notetype: (args?: { name?: string; kind?: number }) => {
    const id = Math.max(0, ...Object.keys(stateDetails).map(Number)) + 1;
    const isCloze = Number(args?.kind ?? 0) === 1;
    const detail: NotetypeDetail = {
      id,
      name: args?.name?.trim() || `Custom Note Type ${id}`,
      kind: isCloze ? 1n : 0n,
      sort_field: 0n,
      fields: isCloze
        ? [{ ord: 0n, name: "Text", options: { ...DEFAULT_OPTS } }]
        : [
            { ord: 0n, name: "Front", options: { ...DEFAULT_OPTS } },
            { ord: 1n, name: "Back", options: { ...DEFAULT_OPTS } },
          ],
      templates: isCloze
        ? [{ ord: 0n, name: "Cloze", qfmt: "{{cloze:Text}}", afmt: "{{cloze:Text}}" }]
        : [
            {
              ord: 0n,
              name: "Card 1",
              qfmt: "{{Front}}",
              afmt: "{{FrontSide}}\n\n<hr id=answer>\n\n{{Back}}",
            },
          ],
      css: ".card { font-family: sans-serif; text-align: start; }",
      preset: null,
    };
    stateDetails[id] = detail;
    syncSummary(id);
    return cloneDetail(detail);
  },
  add_stock_notetype: (args?: { index?: number }) => {
    const idx = args?.index ?? 0;
    const isIo = STOCK_NOTETYPE_NAMES[idx] === "Image Occlusion";
    const templateSource =
      stateDetails[isIo ? 4 : idx === 4 ? 3 : idx === 1 ? 2 : 1] ?? mockNotetypeDetails[1]!;
    const id = Math.max(0, ...Object.keys(stateDetails).map(Number)) + 1;
    const detail = cloneDetail(templateSource);
    detail.id = id;
    detail.is_image_occlusion = isIo;
    detail.name = `${STOCK_NOTETYPE_NAMES[idx] ?? "Basic"} (${id})`;
    stateDetails[id] = detail;
    syncSummary(id);
    return cloneDetail(detail);
  },
  delete_notetype: (args?: { notetypeId?: number }) => {
    if (!args?.notetypeId) return null;
    delete stateDetails[args.notetypeId];
    stateSummaries = stateSummaries.filter((s) => s.id !== args.notetypeId);
    return null;
  },
  rename_notetype: (args?: { notetypeId?: number; name?: string }) => {
    const nt = args?.notetypeId ? stateDetails[args.notetypeId] : undefined;
    if (nt && args?.name?.trim()) {
      nt.name = args.name.trim();
      syncSummary(nt.id);
    }
    return null;
  },
  duplicate_notetype: (args?: { notetypeId?: number; copyNameBase?: string }) => {
    const src = args?.notetypeId ? stateDetails[args.notetypeId] : undefined;
    if (!src) return null;
    const id = Math.max(0, ...Object.keys(stateDetails).map(Number)) + 1;
    const copy = cloneDetail(src);
    copy.id = id;
    copy.name = args?.copyNameBase?.trim() || `${src.name} copy`;
    stateDetails[id] = copy;
    syncSummary(id);
    return cloneDetail(copy);
  },
  add_field: (args?: { notetypeId?: number; name?: string }) => {
    const nt = args?.notetypeId ? stateDetails[args.notetypeId] : undefined;
    if (!nt || !args?.name?.trim()) return null;
    nt.fields.push({
      ord: BigInt(nt.fields.length),
      name: args.name.trim(),
      options: { ...DEFAULT_OPTS },
    });
    syncSummary(nt.id);
    return null;
  },
  check_field_remove: (args?: { notetypeId?: number; ord?: number }): FieldRemoveWarning => {
    const nt = args?.notetypeId ? stateDetails[args.notetypeId] : undefined;
    const ord = args?.ord ?? 0;
    const field = nt?.fields.find((f) => Number(f.ord) === ord);
    if (!nt || !field) return { notes_with_content: 0, using_templates: [] };
    const using_templates = nt.templates
      .filter((t) => templateUsesField(t.qfmt, field.name) || templateUsesField(t.afmt, field.name))
      .map((t) => t.name);
    const summary = stateSummaries.find((s) => s.id === nt.id);
    const notes_with_content =
      using_templates.length > 0 || ord === 0 ? Math.min(summary?.note_count ?? 0, 5) : 0;
    return { notes_with_content, using_templates };
  },
  remove_field: (args?: { notetypeId?: number; ord?: number }) => {
    const nt = args?.notetypeId ? stateDetails[args.notetypeId] : undefined;
    const ord = args?.ord ?? 0;
    if (!nt || nt.fields.length <= 1) return null;
    nt.fields = nt.fields
      .filter((f) => Number(f.ord) !== ord)
      .map((f, idx) => ({ ...f, ord: BigInt(idx) }));
    const sortOrd = Number(nt.sort_field ?? 0);
    if (ord < sortOrd) {
      nt.sort_field = BigInt(sortOrd - 1);
    } else if (ord === sortOrd || sortOrd >= nt.fields.length) {
      nt.sort_field = 0n;
    }
    syncSummary(nt.id);
    return null;
  },
  rename_field: (args?: { notetypeId?: number; ord?: number; name?: string }) => {
    const nt = args?.notetypeId ? stateDetails[args.notetypeId] : undefined;
    const ord = args?.ord ?? 0;
    const newName = args?.name?.trim();
    const field = nt?.fields.find((f) => Number(f.ord) === ord);
    if (!nt || !field || !newName) return null;
    const oldName = field.name;
    field.name = newName;
    nt.templates = nt.templates.map((t) => ({
      ...t,
      qfmt: rewriteTemplateField(t.qfmt, oldName, newName),
      afmt: rewriteTemplateField(t.afmt, oldName, newName),
    }));
    syncSummary(nt.id);
    return null;
  },
  reorder_fields: (args?: { notetypeId?: number; newOrder?: number[] }) => {
    const nt = args?.notetypeId ? stateDetails[args.notetypeId] : undefined;
    const newOrder = args?.newOrder;
    if (!nt || !newOrder || newOrder.length !== nt.fields.length) return null;
    const oldSortf = Number(nt.sort_field ?? 0);
    const oldFields = [...nt.fields];
    nt.fields = newOrder.map((oldOrd, newOrd) => ({
      ...oldFields[oldOrd]!,
      ord: BigInt(newOrd),
    }));
    const newSortIdx = newOrder.indexOf(oldSortf);
    nt.sort_field = BigInt(newSortIdx >= 0 ? newSortIdx : 0);
    syncSummary(nt.id);
    return null;
  },
  save_field_options: (args?: { notetypeId?: number; ord?: number; options?: FieldOptions }) => {
    const nt = args?.notetypeId ? stateDetails[args.notetypeId] : undefined;
    const field = nt?.fields.find((f) => Number(f.ord) === (args?.ord ?? -1));
    if (field && args?.options) {
      field.options = { ...args.options };
    }
    return null;
  },
  set_sort_field: (args?: { notetypeId?: number; ord?: number }) => {
    const nt = args?.notetypeId ? stateDetails[args.notetypeId] : undefined;
    if (nt && typeof args?.ord === "number") {
      nt.sort_field = BigInt(args.ord);
    }
    return null;
  },
  add_template: (args?: { notetypeId?: number; name?: string; qfmt?: string; afmt?: string }) => {
    const nt = args?.notetypeId ? stateDetails[args.notetypeId] : undefined;
    if (!nt) return null;
    nt.templates.push({
      ord: BigInt(nt.templates.length),
      name: args?.name ?? `Card ${nt.templates.length + 1}`,
      qfmt: args?.qfmt ?? "",
      afmt: args?.afmt ?? "",
    });
    return null;
  },
  check_template_remove: () => 4,
  remove_template: (args?: { notetypeId?: number; ord?: number }) => {
    const nt = args?.notetypeId ? stateDetails[args.notetypeId] : undefined;
    const ord = args?.ord ?? 0;
    if (!nt || nt.templates.length <= 1) return null;
    nt.templates = nt.templates
      .filter((t) => Number(t.ord) !== ord)
      .map((t, idx) => ({ ...t, ord: BigInt(idx) }));
    return null;
  },
  save_template: (args?: {
    notetypeId?: number;
    ord?: number;
    name?: string;
    qfmt?: string;
    afmt?: string;
  }) => {
    const nt = args?.notetypeId ? stateDetails[args.notetypeId] : undefined;
    const tmpl = nt?.templates.find((t) => Number(t.ord) === (args?.ord ?? -1));
    if (tmpl) {
      tmpl.name = args?.name ?? tmpl.name;
      tmpl.qfmt = args?.qfmt ?? tmpl.qfmt;
      tmpl.afmt = args?.afmt ?? tmpl.afmt;
    }
    return null;
  },
  save_notetype_css: (args?: { notetypeId?: number; css?: string }) => {
    const nt = args?.notetypeId ? stateDetails[args.notetypeId] : undefined;
    if (nt && typeof args?.css === "string") {
      nt.css = args.css;
    }
    return null;
  },
  preview_template: (args?: {
    notetypeId?: number;
    templateOrd?: number;
    sampleFields?: string[];
    qfmt?: string | null;
    afmt?: string | null;
  }) => {
    const nt = args?.notetypeId ? stateDetails[args.notetypeId] : stateDetails[1];
    const ord = BigInt(args?.templateOrd ?? 0);
    const tmpl = nt?.templates.find((t) => t.ord === ord) ?? nt?.templates[0];
    const fieldNames = nt?.fields.map((f) => f.name) ?? ["Front", "Back"];
    const values = args?.sampleFields ?? fieldNames.map((n) => `(${n})`);
    const q = renderTemplateHtml(args?.qfmt ?? tmpl?.qfmt ?? "{{Front}}", fieldNames, values);
    const rawA = args?.afmt ?? tmpl?.afmt ?? "{{FrontSide}}<hr id=answer>{{Back}}";
    const a = renderTemplateHtml(rawA.replace(/\{\{FrontSide\}\}/g, q), fieldNames, values);
    return { question: q, answer: a };
  },
  list_notetype_layouts: () =>
    MOCK_LAYOUT_CATALOG.map((e) => ({ ...e, slots: e.slots.map((s) => ({ ...s })) })),
  preview_notetype_preset: (args?: {
    notetypeId?: number;
    preset?: NotetypePreset;
    templateOrd?: number;
    noteId?: number | null;
  }) => {
    const ntId = args?.notetypeId ?? 1;
    const nt = stateDetails[ntId] ?? stateDetails[1]!;
    const preset =
      args?.preset ?? nt.preset ?? makePreset("basic", { front: "Front", back: "Back" });
    return renderMockPresetPreview(ntId, preset, args?.templateOrd ?? 0);
  },
  save_notetype_preset: (args?: {
    notetypeId?: number;
    preset?: NotetypePreset;
    confirmRemove?: boolean;
  }) => {
    const nt = args?.notetypeId ? stateDetails[args.notetypeId] : undefined;
    if (!nt || !args?.preset) return null;
    const nextPreset = clonePreset(args.preset);
    if (nextPreset.mode === "simple") {
      const compiled = compileMockTemplates(nextPreset, nt.fields);
      if (compiled.length < nt.templates.length && !args.confirmRemove) {
        throw new Error("removing card templates deletes existing cards; confirmation required");
      }
      nt.kind = nextPreset.layout === "cloze" ? 1n : 0n;
      nt.css = compileMockCss(nextPreset, nt.fields);
      nt.templates = compiled.map((t, ord) => ({
        ord: BigInt(ord),
        name: t.name,
        qfmt: t.qfmt,
        afmt: t.afmt,
      }));
      nextPreset.compiledDigest = computeCompiledDigest(nt.templates, nt.css);
    }
    nt.preset = nextPreset;
    syncSummary(nt.id);
    return cloneDetail(nt);
  },
  lint_notetype: (args?: { notetypeId?: number; qfmt?: string; afmt?: string; css?: string }) => {
    const nt = args?.notetypeId ? stateDetails[args.notetypeId] : undefined;
    if (!nt) return [];
    return lintMockNotetype(nt, args?.qfmt, args?.afmt, args?.css);
  },
};
