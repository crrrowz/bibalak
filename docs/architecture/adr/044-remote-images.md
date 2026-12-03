# ADR-044: Remote images in cards and editor

**Status:** Accepted (2026-11-30)  
**Date:** 2026-11-30  
**Scope:** `CardFace`, `cardFrame.ts`, `FieldEditor`, `decks.common`, `CollectionPrefs`, `bibalak-ankifmt`  
**Related:** [ADR-004](004-sandboxed-card-frame.md) · [ADR-029](029-ipc-security-hardening.md) · [ADR-043](043-interactive-cards.md)

## Threat

Imported `.apkg` decks and notes may embed remote `<img src="https://...">` or `<img src="http://...">` tags. Previously, the `CardFace` `srcdoc` iframe had no `<meta>` CSP of its own and inherited the app CSP (`img-src ... https:`), while `FieldEditor` rendered note HTML directly in the main webview. Viewing a card or editing a note could immediately leak the user's IP address and viewing timestamp to a third-party server (tracking pixels), or expose plaintext `http://` traffic.

## Choice

1. **Blocked by default, ask once per deck:** Remote images in both `CardFace` and `FieldEditor` are blocked by default for new installs and imported decks.
2. **Quiet inline banner:** The first time a card or note containing remote `https://` images is shown for an unasked deck, a quiet banner (`RemoteImagesBanner`, never a modal) appears above the card/editor offering **Allow for this deck** or **Keep blocked**.
3. **Only `https:` is ever allowed:** Plain `http://` and protocol-relative `//` URLs remain blocked everywhere regardless of deck or global settings. Local `bibalak-media:`, `http://bibalak-media.localhost/`, `data:`, and `blob:` media continue working everywhere.
4. **Overrides:** Users can change a deck's choice in **Deck options → Advanced**, or set a global **Ask per deck / Always block** policy in **Settings → Privacy** (when **Always block** is active, remote images never load and no prompt is shown).

## CSP & Editor Isolation

- **Frame `<meta>` CSP (`buildFrameCsp` in `apps/desktop/src/lib/cardFrame.ts`):** Every `CardFace` `srcdoc` includes `<meta http-equiv="Content-Security-Policy">` with `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src 'self' data:; connect-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`. `img-src` and `media-src` include `'self' data: blob: http://bibalak-media.localhost bibalak-media:`, adding `https:` only when `allowRemoteImages` is `true` (never `http:`).
- **Editor DOM (`SafeImage` NodeView & `MediaOnlyFieldSurface` in `apps/desktop/src/components/FieldEditor.tsx`):** Blocked remote image URLs are never placed as `<img src>` in the live editor DOM. Instead, a neutral placeholder showing the host name is rendered, while ProseMirror/TipTap serialization and `toDisplayHtml` preserve the original URL unchanged in stored note HTML.

## Storage

- **Per-deck flag (no schema change):** Stored under `"keepsakeRemoteImages"` in `decks.common` JSON (`absent` = not asked yet, `true` = allowed, `false` = blocked), updated via `set_deck_remote_images` (`Collection::set_deck_remote_images`). Child decks inherit the nearest ancestor with an explicit value (`effective_remote_images_for_deck`). `.apkg` export keeps `"keepsakeRemoteImages"` in `col.decks` JSON when present (ignored by Anki) and omits it when absent; `.apkg` import preserves `false` and drops `true` (treating it as not asked so an imported deck can never auto-grant remote images).
- **Global policy:** Stored under `"remoteImagesPolicy"` (`"ask"` or `"always_block"`) in `collection.config` JSON via `CollectionPrefs` (`get_collection_prefs` / `set_collection_prefs`).
