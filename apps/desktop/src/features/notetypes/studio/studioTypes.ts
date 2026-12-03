import type { FieldKind, NotetypePreset, TemplateSummary } from "@bibalak/ipc-types";

export type StudioGroup = "builtin" | "mine" | "imported";
export type StudioTab = "design" | "code";
export type StudioPhoneSegment = "card" | "design" | "fields" | "code";
export type StudioCardSide = "front" | "back";
export type StudioPreviewDevice = "desktop" | "phone";
export type FieldDirection = "auto" | "ltr" | "rtl";
export type FieldEditorFont = "sans" | "mono" | "serif";

export interface StudioFieldDraft {
  key?: string;
  name: string;
  kind: FieldKind;
  direction: FieldDirection;
  addHint: string;
  editorFont: FieldEditorFont;
  size?: number;
  isSort: boolean;
}

export interface StudioSampleNote {
  id: string;
  label: string;
  fields: Record<string, string>;
}

export interface StudioLintProblem {
  id: string;
  line: number;
  target: "front" | "back" | "css";
  messageKey: string;
  fieldHint?: string;
}

export interface StudioMiniPreviewData {
  html: string;
  css: string;
}

export interface StudioNotetypeItem {
  id: string;
  name: string;
  group: StudioGroup;
  kind: 0 | 1;
  isImageOcclusion: boolean;
  /** Whether the note type is driven by Design settings or user-edited custom HTML/CSS. */
  editorMode: "design" | "code";
  noteCount: number;
  usedInDecks: number;
  preset: NotetypePreset | null;
  templates: TemplateSummary[];
  css: string;
  fields: StudioFieldDraft[];
  sampleNotes: StudioSampleNote[];
  problems: StudioLintProblem[];
}
