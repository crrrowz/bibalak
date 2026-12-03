# ADR-045: CodeMirror 6 for Card Studio code editing

**Status:** Accepted (2026-12-02, owner)  
**Date:** 2026-12-02  
**Scope:** `apps/desktop/src/features/notetypes/studio/` (`StudioCodeTab`, `AnkiCodeEditor`, `codeCompletion`, `lintMapping`), `vite.config.ts`  
**Related:** [ADR-004](004-sandboxed-card-frame.md) · [ADR-030](030-note-type-presets.md) · note-types-v2.md

## Context

In Note Types v1 (`AdvancedEditorPane.tsx`), Front HTML, Back HTML, and Card Styling were edited in three plain `<textarea>` controls with no line numbers, no syntax highlighting for HTML/CSS or Anki Mustache tags (`{{Field}}`, `{{#Section}}`, `{{filter:Field}}`), no bracket/tag matching, no keyboard find/search, and no inline mapping from Rust `TemplateLintHint` diagnostics to source lines. Card previewing in `StudioCardStage` already runs safely inside `<iframe sandbox="allow-scripts">` (ADR-004).

We need a real code editor in the Card Studio `Code` tab while keeping the desktop bundle fast at startup and preserving strict bundle, theme, RTL/LTR, and AGPL-3.0 licensing constraints.

## Decision

Adopt **CodeMirror 6** (MIT-licensed modular packages) as a lazily loaded dependency restricted to the Card Studio `Code` tab:

- Packages added to `@bibalak/desktop`:
  - `@codemirror/state`
  - `@codemirror/view`
  - `@codemirror/commands`
  - `@codemirror/language`
  - `@codemirror/autocomplete`
  - `@codemirror/lint`
  - `@codemirror/lang-html`
  - `@codemirror/lang-css`
  - `@codemirror/search`

## Architecture & Constraints

1. **Lazy chunk isolation:** CodeMirror is imported only through a dedicated `React.lazy()` boundary when opening the Card Studio `Code` tab (or the phone `Code` segment). `vite.config.ts` assigns `@codemirror/*` and `@lezer/*` into a separate `codemirror` manual chunk (`<= 150 KB` gzipped), leaving `index`, `App`, and `NotetypeScreen` free of static CodeMirror imports (`codeSplittingGuard.test.ts`).
2. **Single editor over Front / Back / Styling:** One CodeMirror instance mounts for the active tab (`Front`, `Back`, or `Styling`), switching language configuration between HTML + Anki Mustache overlay and CSS without losing per-note-type draft history or Save-bar dirty tracking.
3. **Theme integration:** CodeMirror styling reads app CSS variables (`--card`, `--foreground`, `--primary`, `--muted-foreground`, `--destructive`, `--border`) so every `globals.css` look (`default`, `scholar`, `game`) and theme (`light`, `dark`) adapts automatically without hard-coded palettes. Editor and code tokens always keep `dir="ltr"` even in Arabic RTL layouts.
4. **Pure, testable domain helpers:** Anki Mustache completions (`codeCompletion.ts`) and `TemplateLintHint` line resolution (`lintMapping.ts`) live as pure TypeScript modules tested without DOM/editor overhead.
5. **Accessibility:** `Tab` / `Shift+Tab` indent cleanly inside the editor while `Escape` followed by `Tab` moves focus to the next control (announced via a visible hint next to the editor), tabs expose full accessible names, and lint diagnostics expose text descriptions in the `Problems` list alongside inline underlines.

## Alternatives Considered

- **Monaco Editor:** Multi-megabyte bundle size, heavy web-worker setup inside Tauri/CSP, and excessive memory footprint for short card templates. Rejected.
- **Custom highlighted `<textarea>` overlay (NTR0 prototype):** Cannot reliably synchronize scrolling/wrapping for RTL-adjacent LTR content, lacks real bracket/tag matching, `Ctrl+F` search, undo history integration, inline lint marks, and extensible autocomplete popups. Rejected.

## Consequences

- Size: the editor loads two lazy chunks together, `codemirror` (131.7 KB gzip) and `codemirror-lang` (56.7 KB gzip; `@codemirror/lang-html` pulls the JavaScript parser for `<script>`), about 188 KB in all. The owner accepted this over the first 150 KB target (2026-12-02) because it loads only when the Code tab opens; the main and `NotetypeScreen` chunks did not grow.
- `@bibalak/desktop` gains nine MIT-licensed `@codemirror/*` direct dependencies (plus `@lezer/*` parser dependencies), recorded in `THIRD_PARTY_NOTICES.md`.
- Legacy `AdvancedEditorPane.tsx` and its supporting helper components are superseded and removed once the Studio `Code` tab parity checks pass.
