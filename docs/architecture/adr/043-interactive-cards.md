# ADR-043: Interactive Cards — Opt-In Sandboxed Runtime, Bundled Libraries, and Performance Limits

**Status:** Accepted (2026-11-29)  
**Date:** 2026-11-29  
**Scope:** Card rendering sandbox (`CardFace`, `cardFrame.ts`), note-type opt-in metadata, bundled client-side JS/3D libraries, and CPU/GPU resource limits  
**Related:** [ADR-004](004-sandboxed-card-frame.md) · [ADR-029](029-ipc-security-hardening.md) · [ADR-030](030-note-type-presets.md) · [ADR-039](039-opaque-plugin-host.md)

---

## Context

Learners and deck authors want interactive flashcards—2D physics or math simulations, interactive 3D models (molecules, anatomy, geometry), live diagrams, and syntax-highlighted code—without breaking Bibalak's security, offline-first design, performance, or Anki compatibility.

Today's baseline ([ADR-004](004-sandboxed-card-frame.md) and [ADR-029](029-ipc-security-hardening.md)):

- `CardFace` (`apps/desktop/src/components/CardFace.tsx`) renders every card face inside `<iframe sandbox="allow-scripts">` built from `srcdoc` (`apps/desktop/src/lib/cardFrame.ts`), giving an opaque (`null`) origin isolated from `window.parent`, app storage, and Tauri IPC (`__TAURI_INTERNALS__` / `window.ipc` rejected by origin and IPC checks).
- `tauri.conf.json` removes `'unsafe-eval'`, restricts `connect-src` to `'self' ipc: http://ipc.localhost`, sets `frame-src 'none'` and `object-src 'none'`, and forbids remote scripts.
- `crates/bibalak-core/src/media_refs.rs` restricts `bibalak-media://` via an extension allowlist (`allowed_media_mime`) and explicitly blocks active/scriptable media extensions (`.html`, `.js`, `.mjs`, `.wasm`, etc.).
- KaTeX (`katex` 0.19.1, MIT) already runs safely in the parent window on an inert `DOMParser` document (`prepareForFrame`) with its CSS and `.woff2` fonts inlined into the frame.

Supporting richer interactive and 3D templates introduces four new constraints:

1. **Untrusted input:** Imported `.apkg` / `.colpkg` decks come from arbitrary third parties. Interactive capabilities must not widen the escape surface, leak IPC/storage, enable network exfiltration, or allow `eval()` / `new Function()`.
2. **Zero bloat on ordinary cards:** More than 95% of cards are text, audio, image, or KaTeX cards. Loading a 3D engine or diagram parser into every `srcdoc` frame would slow card flips and inflate memory.
3. **CPU/GPU & lifecycle safety:** Unconstrained `requestAnimationFrame` loops, high-DPI WebGL canvases, and backgrounded tabs/windows can exhaust battery, exceed WebView WebGL context limits, or freeze the UI.
4. **Permissive licensing & Anki compatibility:** Bundled libraries must use permissive licences (MIT, ISC, Apache-2.0, BSD; never GPL/AGPL or proprietary "no-charge" licences), work completely offline, and let `.apkg` exports remain valid and readable in Anki.

---

## Decision

### 1. Threat Model & What Stays Forbidden

**Threat model:** All card template HTML, CSS, inline `<script>` blocks, note field contents, and media files (including future `.glb` 3D assets) from imported decks are **untrusted**. An attacker-crafted deck can execute arbitrary JavaScript inside its own `<iframe sandbox="allow-scripts">` frame when a card is displayed, and may attempt to:

- access Tauri IPC commands or plugin bridges,
- read or mutate the parent React DOM, cookies, `localStorage`, or `indexedDB`,
- exfiltrate user data or trigger remote code execution over the network,
- hang the UI thread or exhaust GPU/WebGL memory across reviews,
- spoof `postMessage` events to the host (`CardFace`) to trigger unintended shortcuts or layout DoS.

**Invariants that stay strictly forbidden inside the card frame:**

| Surface                                 | Enforcement                                                                                                                                                                                                                                                            |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Tauri IPC & host bridge**             | `<iframe sandbox="allow-scripts">` without `allow-same-origin` (`CARD_FRAME_SANDBOX`). Opaque `null` origin rejects custom-protocol IPC and leaves `window.ipc.postMessage` / `chrome.webview.postMessage` inert (verified in [ADR-004](004-sandboxed-card-frame.md)). |
| **Parent DOM & navigation**             | `window.parent.document`, `window.top`, `window.open()` (`allow-popups` omitted), `<form>` submission (`allow-forms` omitted), and top-level navigation (`allow-top-navigation` omitted) remain blocked.                                                               |
| **Persistent storage**                  | `localStorage`, `sessionStorage`, `indexedDB`, `caches`, and `document.cookie` are inaccessible in the opaque origin (`SecurityError`). Interactive state is ephemeral per card face.                                                                                  |
| **Network egress (JS/XHR/WS)**          | Frame `<meta>` CSP sets `connect-src 'none'`, blocking `fetch()`, `XMLHttpRequest`, `WebSocket`, `EventSource`, and `navigator.sendBeacon`. CDN `<script src="https://...">` remains blocked (`script-src 'unsafe-inline'`).                                           |
| **Dynamic code evaluation**             | `'unsafe-eval'` stays absent from `tauri.conf.json`. `eval()`, `new Function()`, and string `setTimeout`/`setInterval` remain blocked. Only libraries with zero `eval()` / `new Function()` usage are eligible.                                                        |
| **Background workers**                  | Frame CSP sets `worker-src 'none'`, preventing card scripts from spawning background Web Workers that survive frame pause or unmount.                                                                                                                                  |
| **Active media in `collection.media/`** | `is_blocked_active_media_extension` continues rejecting `.html`, `.js`, `.mjs`, `.wasm`, etc. Card scripts live only in templates + app-bundled libraries.                                                                                                             |
| **Host `postMessage` bridge**           | `CardFace` validates `event.source === frame.contentWindow`, `channel === "keepsake-card"`, `MAX_FRAME_HEIGHT = 16_384`, `typed` length `<= 10_000`, and `isSafeStudyKey` (no `Ctrl`/`Meta`/`Alt` combos). No new privileged host actions are exposed.                 |

### 2. Opt-In Model (Note-Type Flag, Never Enabled by Default)

Interactive library loading is **disabled by default** on every stock, newly created, and imported `.apkg` note type.

- **Storage location (zero SQLite migration):** Follow [ADR-030](030-note-type-presets.md) by storing an optional namespaced object `"keepsakeInteractive"` inside `notetypes.config` JSON:

  ```json
  {
    "css": "...",
    "sortf": 0,
    "keepsakeInteractive": {
      "version": 1,
      "enabled": true,
      "libraries": ["animejs"],
      "maxFps": 30
    }
  }
  ```

- **Pure-core schema (`bibalak-core`):** Define `InteractiveConfig` and `InteractiveLibrary` (`"prism" | "animejs" | "motion" | "roughjs" | "three" | "mermaid"`) with `#[derive(Serialize, Deserialize, TS)]`.
- **Import safety rule:** `.apkg` / `.colpkg` import **never** enables `keepsakeInteractive`. Even if an imported template contains `<script>` tags or `BibalakCard` hooks, no bundled library is injected until the user explicitly enables the flag and selects the needed libraries in Note Types (Advanced settings). Plain Anki template `<script>` blocks (hints, toggles) continue running unchanged as today.
- **Sync & duplication:** Because `keepsakeInteractive` lives inside `notetypes.config`, it is cloned by `duplicate_notetype`, preserved by `save_notetype_css` (`json_set`), and synced by `SyncDelta` as a cosmetic note-type update (`mod`, `usn = -1`; no `schema_mod` full sync per [ADR-014](014-sync-journal.md)).

### 3. How Bundled Libraries Load

Libraries are bundled locally inside `@bibalak/desktop` (offline assets generated at build time by Vite; zero CDN requests) and loaded lazily **only** when a card's note type has `keepsakeInteractive.enabled === true`:

1. **Zero overhead on plain cards:** When `enabled` is `false` or `libraries` is empty, `buildFrameDocument` emits the exact same lightweight `srcdoc` used today (`card-base.css` + KaTeX CSS + Figtree fonts + `FRAME_RUNTIME`).
2. **Lazy per-library asset cache in `cardFrame.ts`:** Each eligible library is packaged as an isolated static Vite asset (not part of the main React entry chunk). When `CardFace` mounts a frame for a note type with `libraries: [...]`, `cardFrame.ts` fetches the local `'self'` asset once, caches the text in a module-level `Map<InteractiveLibrary, Promise<string>>` (matching `frameStaticCss()`), escapes `</script` sequences, and injects only the requested library `<script>` tags into the frame's `srcdoc` ahead of `FRAME_RUNTIME`.
3. **Frame runtime wrapper (`window.BibalakCard`):** `FRAME_RUNTIME` exposes a small, frozen helper object (`Object.freeze`) providing:
   - `BibalakCard.onFrame(callback)` — throttled `requestAnimationFrame` loop tied to `maxFps` and visibility/pause state,
   - `BibalakCard.onDispose(callback)` — cleanup hook called automatically before each new `render` message replaces `root.innerHTML` and when the frame unmounts,
   - `BibalakCard.reducedMotion` — boolean reflecting `prefers-reduced-motion: reduce`, plus a `"motion"` event on change,
   - `BibalakCard.getModelBytes(filename)` — returns transferred `ArrayBuffer` bytes for allowlisted `.glb` assets (Phase 2, see §3.1).
   - Library globals exposed inside the frame only when enabled: e.g. `Prism`, `anime`, `BibalakMotion` (`animate`), `rough`, `THREE` (with `OrbitControls` & `GLTFLoader`), `mermaid` (pre-configured with `securityLevel: "strict"`).

#### 3.1 Loading `.glb` 3D Assets Without Opening `connect-src`

To keep `connect-src 'none'` inside the card frame while supporting external `.glb` 3D models stored in `collection.media/`:

1. Extend `allowed_media_mime` (`crates/bibalak-core/src/media_refs.rs`) in the 3D implementation step to allow `.glb` (`model/gltf-binary` — self-contained binary glTF, avoiding multi-file `.gltf` relative asset resolution). Keep `.gltf`, `.bin`, `.js`, and `.wasm` disallowed.
2. Templates declare local `.glb` references declaratively via an attribute (for example `<div class="bibalak-3d" data-bibalak-model="molecule.glb"></div>`), using `is_local_media_ref` so `.apkg` deck export (`bibalak-ankifmt`) can also detect and pack referenced `.glb` files.
3. `prepareForFrame` on the parent side reads the validated `bibalak-media://` URL, enforces a per-model size cap (proposed **15 MiB**), and transfers the `ArrayBuffer` into the frame via `postMessage` alongside `render`. Inside the frame, `THREE.GLTFLoader.parse(bytes, "", ...)` parses the buffer directly with zero network/fetch access.

### 4. Content Security Policy for the Interactive Frame

`buildFrameDocument` adds an explicit `<meta http-equiv="Content-Security-Policy">` inside `<head>` of the frame `srcdoc` (which can only further restrict the parent CSP in `tauri.conf.json`):

```text
default-src 'none';
script-src 'unsafe-inline';
style-src 'unsafe-inline';
img-src 'self' bibalak-media: http://bibalak-media.localhost data: blob: https:;
media-src 'self' bibalak-media: http://bibalak-media.localhost data: blob:;
font-src data:;
connect-src 'none';
worker-src 'none';
frame-src 'none';
object-src 'none';
base-uri 'none';
form-action 'none';
```

- **Why `connect-src 'none'` and `worker-src 'none'`:** Card scripts cannot exfiltrate data or spawn hidden background threads, even though `CardFace` inherits `tauri.conf.json`'s broader parent directives.
- **Why `img-src` includes `blob:`:** Procedural textures and canvas exports in Three.js/2D canvases may use `blob:`/`data:` image URLs locally inside the frame. (`https:` remains aligned with existing `CardFace` behaviour until the separate remote-image policy decision lands.)
- **Future origin hardening ([ADR-004](004-sandboxed-card-frame.md) addendum):** When `CardFace` eventually moves from `srcdoc` to a dedicated `bibalak-card://` origin so the main app window can drop `'unsafe-inline'` and enable per-asset nonces, the interactive frame switches `'unsafe-inline'` in `script-src` to a per-frame `'nonce-...'` without changing the template authoring API.

### 5. CPU, GPU, and Lifecycle Limits

Interactive cards must never degrade review responsiveness or overheat laptops/phones:

1. **Pause when hidden or inactive:**
   - `FRAME_RUNTIME` hooks `document.visibilitychange` and accepts `{ channel: "keepsake-card", type: "lifecycle", active: boolean }` from `CardFace` (sent `active: false` when the route unmounts, window minimizes/hides, or a preview panel collapses).
   - Both `BibalakCard.onFrame` and a thin wrapper around `window.requestAnimationFrame` inside interactive frames suspend callbacks while inactive and resume cleanly when visible again.
2. **Frame-rate cap:**
   - Default cap of **30 fps** (`minFrameIntervalMs = 33.3`), configurable per note type up to **60 fps** on desktop (`maxFps: 30 | 60`). High-refresh displays (120–240 Hz) will not drive interactive cards at full monitor rate.
3. **WebGL context budget & loss handling:**
   - Only **1 active WebGL frame** is mounted per study/preview view at a time (e.g., transitioning Front -> Back disposes the Front renderer before initializing Back, and Note Types preview runs WebGL only on the currently focused/selected side or shares one active context).
   - `FRAME_RUNTIME` listens for `webglcontextlost` (`event.preventDefault()`) and `webglcontextrestored` on `<canvas>` elements inside `.keepsake-card-root`. If WebGL initialization throws or context loss is unrecoverable, `FRAME_RUNTIME` removes `.bibalak-interactive-ready` so the static `.bibalak-fallback` block becomes visible immediately.
   - `BibalakCard.onDispose` runs on every new `render` payload and before frame teardown to release WebGL geometries, materials, textures, and `WebGLRenderer` instances (`renderer.dispose()`, `forceContextLoss()`).
4. **Reduced motion (`prefers-reduced-motion`):**
   - `CardFace` queries `window.matchMedia("(prefers-reduced-motion: reduce)")` and passes `reducedMotion` in `render` and live media-query change events.
   - `FRAME_RUNTIME` sets `data-reduced-motion="true"` on `<html>`, disables CSS animations/transitions in `card-base.css`, and exposes `BibalakCard.reducedMotion = true`. Templates and `BibalakCard.onFrame` pause auto-rotation / continuous motion while preserving manual pointer/drag inspection.
5. **Layout stability:** Interactive mounts must specify explicit CSS height or `aspect-ratio` (e.g. `height: min(55vh, 380px)`) so `ResizeObserver` does not feedback-loop against `MAX_FRAME_HEIGHT = 16_384`.

### 6. Anki Compatibility & Static Fallback

- **`.apkg` export:** `crates/bibalak-ankifmt/src/writer.rs` (`notetype_to_v11`) exports only `css` and `sortf` from `notetypes.config`. `keepsakeInteractive` never leaks into exported Anki decks.
- **Static fallback pattern:** Templates pair an interactive mount with a `.bibalak-fallback` element containing standard Anki HTML (an `<img>` diagram snapshot, static SVG, or plain-text description):
  - In **Anki** (or when interactive mode is disabled / fails in Bibalak), `.bibalak-fallback` renders normally and `.bibalak-interactive` stays hidden (`display: none` by default in `.card` CSS).
  - In **Bibalak** with interactive mode enabled, `card-base.css` hides `.bibalak-fallback` and reveals `.bibalak-interactive` only once `html.bibalak-interactive-ready` is set after library initialization succeeds.

### 7. Mobile Considerations (Deferred Track)

Per Bibalak's cross-platform core rule:

- Pure-Rust `InteractiveConfig` validation and preset/export integration live in `bibalak-core` with zero OS or WebView imports.
- Mobile WebViews (`Android WebView` and `iOS WKWebView`) enforce stricter GPU memory limits (often 4–8 active WebGL contexts) and tighter thermal budgets:
  - Enforce `maxFps: 30` ceiling on phone form factors (`useFormFactor()`).
  - Scope `touch-action: none` strictly to interactive `<canvas>` elements (never on `.card` or `<body>`) so vertical card scrolling never gets trapped.
  - Keep `prefers-reduced-motion` and `webglcontextlost` static-fallback recovery mandatory on mobile.

---

## Library Shortlist (Permissive Licences Only)

All candidates satisfy Bibalak's permissive asset policy (MIT / ISC / Apache-2.0 / BSD only; zero GPL/AGPL; zero `eval()` / `new Function()`). Sizes reflect published npm bundles (minified / gzipped) and are split into lazy chunks so plain cards pay **0 KB**:

| Library                               | Purpose                                             | Licence                 | Approx. Bundle Size (min / gzip)                                                                       | `eval` / Network Free?                          | Recommendation                                                                                    |
| ------------------------------------- | --------------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------ | ----------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| **KaTeX** (`katex` 0.19.1)            | Math typesetting                                    | **MIT**                 | ~273 KB min / ~75 KB gzip _(already bundled)_                                                          | Yes (runs in parent inert DOM)                  | **Already present** — keep as-is.                                                                 |
| **Prism.js** (`prismjs`)              | Syntax highlighting for code cards                  | **MIT**                 | ~2 KB core (~7 KB gzip base; +0.3–0.5 KB/lang)                                                         | Yes                                             | **Phase 1 (first)** — tiny, zero RAF/GPU, high utility, validates opt-in & CSP pipeline.          |
| **Anime.js** (`animejs` v4)           | 2D DOM / SVG / Canvas timeline & physics animations | **MIT**                 | ~114.6 KB min / ~39.6 KB gzip _(smaller via subpaths)_                                                 | Yes                                             | **Phase 1 (first)** — self-contained 2D/SVG animation engine for simulations.                     |
| **Rough.js** (`roughjs`)              | Hand-drawn sketch SVG / Canvas diagrams             | **MIT**                 | ~20–25 KB min / < 9 KB gzip                                                                            | Yes                                             | **Phase 1 optional** — tiny companion for math/science sketches.                                  |
| **Motion** (`motion` WAAPI `animate`) | Hardware-accelerated DOM micro-animations           | **MIT**                 | ~183.5 KB full / ~62.8 KB gzip _(WAAPI `animate` subset much smaller; `framer-motion` already in app)_ | Yes                                             | **Alternative to Anime.js** for DOM-only reveals; less suited to SVG path/physics timelines.      |
| **Three.js** (`three`)                | Interactive 3D WebGL viewer & `.glb` models         | **MIT**                 | ~725 KB min / ~181 KB gzip full _(~115–130 KB gzip core + `OrbitControls`/`GLTFLoader`)_               | Yes (core + `GLTFLoader`; skip WASM Draco)      | **Phase 2 (second)** — standard 3D engine; deferred to Step 2 for WebGL budget & `.glb` plumbing. |
| **Mermaid** (`mermaid`)               | Text-to-flowchart / sequence / state diagrams       | **MIT**                 | ~1.5–2.2 MB min / ~350–460 KB gzip                                                                     | Needs `securityLevel: "strict"`                 | **Phase 3 (defer)** — largest bundle; add only if demand warrants after Phases 1–2.               |
| **Lottie-web** (`lottie_light`)       | Pre-exported After Effects vector JSON              | **MIT**                 | ~164–168 KB min / ~45–53 KB gzip                                                                       | `lottie_light` only _(full player uses `eval`)_ | **Defer** — requires external authoring pipeline; full player incompatible with CSP.              |
| **GSAP**                              | Timeline animations                                 | Proprietary "No Charge" | —                                                                                                      | —                                               | **Excluded** — licence incompatible with AGPL-3.0 open-source redistribution.                     |
| **Typed.js (v3+)**                    | Typewriter text effect                              | **GPL-3.0**             | —                                                                                                      | —                                               | **Excluded** — copyleft licence fails dependency policy.                                          |

**Why Prism.js + Anime.js first, then Three.js, then Mermaid?**

1. **Prism.js + Anime.js** add < ~50 KB gzip as lazy chunks, require zero WebGL contexts or Rust media-MIME changes, and exercise every security and lifecycle invariant (note-type opt-in, lazy `cardFrame.ts` injection, `connect-src 'none'`, 30 fps throttle, `visibilitychange` pause, `reducedMotion`, and `.bibalak-fallback`).
2. **Three.js** builds cleanly on top of that proven runtime in Step 2, isolating the extra ~150 KB+ gzip chunk, `.glb` `ArrayBuffer` parent transfer, single-context WebGL guard, and `webglcontextlost` fallback.
3. **Mermaid** (~350–460 KB gzip) carries the largest footprint and strictest SVG-sanitization surface (`securityLevel: "strict"`), so keeping it optional or deferred avoids bloating the desktop/mobile installer prematurely.

---

## Worked Examples

All three examples follow the progressive-enhancement pattern: a `.bibalak-fallback` element renders normally in Anki or when interactive scripts are off, and `.bibalak-interactive` activates only inside Bibalak when the note type enables the required library.

### Example 1: 2D Simulation (Damped Pendulum with Anime.js + Canvas)

**Note-type config:** `keepsakeInteractive: { enabled: true, libraries: ["animejs"], maxFps: 30 }`

**Front / Back template HTML:**

```html
<div class="question">{{Prompt}}</div>

<!-- Static fallback shown in Anki or if interactive mode is off/reduced -->
<div class="bibalak-fallback">
  {{#FallbackImage}}<img src="{{FallbackImage}}" alt="{{Prompt}}" />{{/FallbackImage}}
  <p>Period formula: \( T = 2\pi \sqrt{\frac{L}{g}} \)</p>
</div>

<!-- Interactive mount shown only when Bibalak initializes the frame -->
<div class="bibalak-interactive" hidden>
  <canvas
    id="pendulum"
    width="320"
    height="220"
    style="width:100%;max-width:320px;height:auto;"
  ></canvas>
  <div style="margin-top:8px;display:flex;gap:8px;justify-content:center;align-items:center;">
    <label>Length <input id="len" type="range" min="60" max="150" value="110" /></label>
    <button id="toggle" type="button">Pause</button>
  </div>
</div>

<script>
  (function () {
    if (!window.BibalakCard || !window.anime) return;
    var mount = document.querySelector(".bibalak-interactive");
    var canvas = document.getElementById("pendulum");
    if (!mount || !canvas) return;

    mount.hidden = false;
    document.documentElement.classList.add("bibalak-interactive-ready");

    var ctx = canvas.getContext("2d");
    var state = { angle: 0.65, running: !window.BibalakCard.reducedMotion };
    var lenInput = document.getElementById("len");
    var toggleBtn = document.getElementById("toggle");
    toggleBtn.textContent = state.running ? "Pause" : "Play";

    var anim = window.anime.animate(state, {
      angle: [-0.65, 0.65],
      duration: 1400,
      alternate: true,
      loop: true,
      ease: "inOutSine",
      autoplay: state.running,
    });

    function draw() {
      var L = Number(lenInput.value) || 110;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      var ox = canvas.width / 2,
        oy = 20;
      var bx = ox + Math.sin(state.angle) * L;
      var by = oy + Math.cos(state.angle) * L;
      ctx.strokeStyle = "currentColor";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.lineTo(bx, by);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(bx, by, 14, 0, Math.PI * 2);
      ctx.fillStyle = "#c2410c";
      ctx.fill();
    }

    toggleBtn.addEventListener("click", function () {
      state.running = !state.running;
      if (state.running) anim.play();
      else anim.pause();
      toggleBtn.textContent = state.running ? "Pause" : "Play";
    });

    var stopLoop = window.BibalakCard.onFrame(draw);
    draw();

    window.BibalakCard.onDispose(function () {
      stopLoop();
      anim.pause();
    });
  })();
</script>
```

**What the user sees:**

- **In Bibalak:** A live oscillating pendulum synced to the card's theme foreground color; dragging the _Length_ slider updates the string length immediately at 30 fps, _Pause/Play_ stops/resumes motion, switching away or minimizing pauses the loop automatically, and `prefers-reduced-motion` starts paused with a static bob and _Play_ button.
- **In Anki (or with interactive off):** The static `{{FallbackImage}}` and KaTeX formula \( T = 2\pi\sqrt{L/g} \) display cleanly with zero broken UI.

---

### Example 2: 3D Model Viewer (Three.js Tetrahedral Molecule / `.glb` Viewer)

**Note-type config:** `keepsakeInteractive: { enabled: true, libraries: ["three"], maxFps: 30 }`

**Front / Back template HTML:**

```html
<div class="question">{{Formula}} — {{Name}}</div>

<div class="bibalak-fallback">
  {{#Snapshot}}<img src="{{Snapshot}}" alt="{{Name}}" />{{/Snapshot}}
  <p>Tetrahedral geometry (109.5° bond angle)</p>
</div>

<div class="bibalak-interactive" hidden>
  <div
    id="viewer"
    style="width:100%;height:260px;touch-action:none;border-radius:8px;overflow:hidden;"
  ></div>
  <button id="reset-cam" type="button" style="margin-top:6px;">Reset view</button>
</div>

<script>
  (function () {
    if (!window.BibalakCard || !window.THREE) return;
    var THREE = window.THREE;
    var box = document.getElementById("viewer");
    var mount = document.querySelector(".bibalak-interactive");
    if (!box || !mount) return;

    var renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch (_err) {
      return; // WebGL unavailable -> keep .bibalak-fallback visible
    }

    mount.hidden = false;
    document.documentElement.classList.add("bibalak-interactive-ready");

    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(45, box.clientWidth / box.clientHeight, 0.1, 100);
    camera.position.set(0, 0.8, 4.2);

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(box.clientWidth, box.clientHeight);
    box.appendChild(renderer.domElement);

    scene.add(new THREE.AmbientLight(0xffffff, 0.7));
    var dir = new THREE.DirectionalLight(0xffffff, 0.9);
    dir.position.set(3, 4, 5);
    scene.add(dir);

    var group = new THREE.Group();
    var carbon = new THREE.Mesh(
      new THREE.SphereGeometry(0.45, 24, 24),
      new THREE.MeshStandardMaterial({ color: 0x334155 }),
    );
    group.add(carbon);

    var hDirs = [
      [1, 1, 1],
      [-1, -1, 1],
      [-1, 1, -1],
      [1, -1, -1],
    ];
    var hGeo = new THREE.SphereGeometry(0.26, 20, 20);
    var hMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0 });
    hDirs.forEach(function (v) {
      var h = new THREE.Mesh(hGeo, hMat);
      h.position.set(v[0], v[1], v[2]).normalize().multiplyScalar(1.25);
      group.add(h);
    });
    scene.add(group);

    var controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !window.BibalakCard.reducedMotion;

    document.getElementById("reset-cam").addEventListener("click", function () {
      camera.position.set(0, 0.8, 4.2);
      controls.reset();
    });

    var stopLoop = window.BibalakCard.onFrame(function () {
      if (!window.BibalakCard.reducedMotion) group.rotation.y += 0.01;
      controls.update();
      renderer.render(scene, camera);
    });

    renderer.domElement.addEventListener("webglcontextlost", function (e) {
      e.preventDefault();
      stopLoop();
      document.documentElement.classList.remove("bibalak-interactive-ready");
      mount.hidden = true;
    });

    window.BibalakCard.onDispose(function () {
      stopLoop();
      controls.dispose();
      scene.traverse(function (obj) {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) obj.material.dispose();
      });
      renderer.dispose();
    });
  })();
</script>
```

**What the user sees:**

- **In Bibalak:** An interactive 3D methane (\( \text{CH}\_4 \)) model that users can drag to orbit, pinch/scroll to zoom, and reset with one button, rendered at 30 fps (`dpr <= 2`) and cleanly disposed on flip. Under `prefers-reduced-motion` it stops auto-rotating while still allowing manual orbit; if WebGL is unavailable or context is lost, it seamlessly falls back to `.bibalak-fallback`.
- **In Anki:** Shows the `{{Snapshot}}` image and tetrahedral geometry note cleanly.

---

### Example 3: Diagram (Mermaid Flowchart with Strict Sanitization)

**Note-type config:** `keepsakeInteractive: { enabled: true, libraries: ["mermaid"], maxFps: 30 }`

**Back template HTML:**

```html
<div class="question">{{Topic}}</div>
<hr id="answer" />

<div class="bibalak-fallback">
  <pre style="text-align:start;white-space:pre-wrap;">{{DiagramSource}}</pre>
</div>

<div class="bibalak-interactive" hidden>
  <div id="diagram-out" class="mermaid-target"></div>
</div>

<script>
  (function () {
    if (!window.BibalakCard || !window.mermaid) return;
    var srcEl = document.querySelector(".bibalak-fallback pre");
    var out = document.getElementById("diagram-out");
    var mount = document.querySelector(".bibalak-interactive");
    if (!srcEl || !out || !mount) return;

    var isDark = document.querySelector(".card").classList.contains("night_mode");
    window.mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      theme: isDark ? "dark" : "default",
    });

    window.mermaid
      .render("bibalak-diagram-" + Date.now(), srcEl.textContent || "")
      .then(function (res) {
        out.innerHTML = res.svg;
        mount.hidden = false;
        document.documentElement.classList.add("bibalak-interactive-ready");
      })
      .catch(function () {
        // Invalid diagram syntax -> leave .bibalak-fallback visible
      });
  })();
</script>
```

**What the user sees:**

- **In Bibalak:** A crisp, theme-matched (light or dark) SVG flowchart rendered offline from the note's `{{DiagramSource}}` field (e.g. `flowchart LR; Stimulus --> Receptor --> Axon --> Synapse`), automatically guarded by `securityLevel: "strict"`. If syntax is invalid, the raw text fallback stays visible.
- **In Anki:** Displays the readable `<pre>` source block cleanly without errors.

---

## Build Plan (After the Note Types UI Redesign Lands)

Implementation is split into two incremental, test-first work packages once the pending Note Types Fields/Simple/Advanced UI work merges:

### Step 1: Opt-In Metadata, Hardened Frame CSP, and Phase 1 Libraries (Prism.js + Anime.js)

- **Core & DB (`bibalak-core`, `bibalak-db`):**
  - Add `InteractiveConfig` / `InteractiveLibrary` (`#[ts(export)]`) and `keepsakeInteractive` helpers in `notetypes.config` (never set on `.apkg` import; excluded in `.apkg` writer).
  - Add Note Types Advanced-mode UI controls (opt-in toggle, per-library checkboxes, 30/60 fps cap selector, clear security note).
- **Sandbox & Runtime (`CardFace.tsx`, `cardFrame.ts`, `card-base.css`):**
  - Add strict frame `<meta>` CSP (`connect-src 'none'`, `worker-src 'none'`).
  - Bundle `prismjs` (MIT) and `animejs` (MIT) as lazy static assets injected only when enabled.
  - Implement `window.BibalakCard` (`onFrame` with 30/60 fps throttle + `visibilitychange`/lifecycle pause, `onDispose`, `reducedMotion`), plus `.bibalak-fallback` / `.bibalak-interactive-ready` CSS rules.
- **Required Tests:**
  - _Sandbox escape suite (Vitest + Windows WebView probe):_ verify `fetch`, `XMLHttpRequest`, `WebSocket`, `Worker`, `eval`, `new Function`, `localStorage`, `window.parent`, and Tauri IPC all fail inside an interactive frame; verify plain cards inject zero library code; verify `.apkg` import leaves `keepsakeInteractive` off and `.apkg` export omits `keepsakeInteractive`.
  - _Performance & lifecycle budget tests:_ verify `onFrame` pauses on `visibilitychange` / `lifecycle: false`, caps frame rate at 30 fps (`<= 35` callbacks/sec under mocked clock), fires `onDispose` on card flip/unmount, and respects `prefers-reduced-motion: reduce`.

### Step 2: 3D Viewer (`three.js`), Bounded `.glb` Transfer, and Optional Mermaid

- **Media & Core (`bibalak-core::media_refs`, `bibalak-ankifmt`):**
  - Allow `.glb` (`model/gltf-binary`) in `allowed_media_mime` while keeping `.gltf`/`.js`/`.wasm` blocked; enforce 15 MiB max size on `.glb` load and pack referenced `data-bibalak-model` files in `.apkg` deck export.
- **Sandbox & Runtime (`CardFace.tsx`, `cardFrame.ts`):**
  - Bundle `three` (MIT; core + `OrbitControls` + `GLTFLoader`) as a lazy chunk.
  - Add parent-side `.glb` `ArrayBuffer` fetch + `postMessage` transfer (`BibalakCard.getModelBytes`) so `connect-src 'none'` stays unbroken.
  - Enforce 1 active WebGL frame at a time and `webglcontextlost` automatic fallback to `.bibalak-fallback`.
  - Optionally add `mermaid` (MIT, `securityLevel: "strict"`) as a separate lazy chunk if approved.
- **Required Tests:**
  - _Media & transfer tests:_ `.glb` allowlisted; `.gltf`/`.js`/`.html`/`.wasm` rejected; > 15 MiB `.glb` rejected gracefully; `ArrayBuffer` transfers cleanly without relaxing `connect-src 'none'`.
  - _WebGL & bundle-budget tests:_ context disposal runs before next card renders; simulated `webglcontextlost` restores `.bibalak-fallback`; Vite build check verifies main app entry chunk size does not grow by the interactive library chunks.

---

## Consequences

- **Positive:**
  - Untrusted `.apkg` decks gain zero new privileges; network, storage, workers, `eval`, and Tauri IPC remain strictly blocked.
  - Zero SQLite schema migration and zero `.apkg` compatibility regression.
  - Plain cards pay zero bundle, memory, or startup cost.
  - Clean path to mobile WebViews with built-in frame-rate caps, touch-scoped canvases, and reduced-motion support.
- **Negative / Trade-offs:**
  - Bundling `three.js` (and later `mermaid`) increases total installer size by a few hundred kilobytes even when lazy-loaded at runtime.
  - Interactive templates authored specifically with `window.BibalakCard` APIs rely on `.bibalak-fallback` in upstream Anki unless authors write dual-compatible plain JS.

---

## Owner Decisions (Decided D55)

All five questions were accepted as recommended on 2026-11-29 (**decided D55**):

1. **Import policy — decided D55:** Imported `.apkg` decks always leave `keepsakeInteractive` disabled by default; show a passive notice in Note Types Advanced mode when `BibalakCard` hooks are detected.
2. **Initial library batch — decided D55:** Start Step 1 with **Prism.js + Anime.js** (MIT, lightweight 2D/code), add **Three.js** (MIT) in Step 2, and defer **Mermaid** (~350–460 KB gzip) until needed.
3. **3D `.glb` size limit & `.apkg` packing — decided D55:** Enforce a **15 MiB** per-`.glb` cap and allow `.glb` files in `collection.media/` and `.apkg` exports.
4. **Frame isolation origin — decided D55:** Keep `srcdoc` + `<meta>` CSP tightening for Step 1 rather than blocking on moving `CardFace` to a dedicated `bibalak-card://` origin (kept as an independent security hardening step).
5. **Default FPS cap — decided D55:** Default animation/3D frame-rate cap is **30 fps** (with optional 60 fps on desktop).
