import type { DeckSummary, RemoteImagesPolicy } from "@bibalak/ipc-types";

export type ImageSrcClassification =
  | { kind: "local" }
  | { kind: "remote-https"; host: string }
  | { kind: "remote-http"; host: string };

const LOCAL_MEDIA_PREFIX = "http://bibalak-media.localhost/";

function extractHost(url: string): string {
  try {
    return new URL(url).hostname || url;
  } catch {
    return url;
  }
}

/**
 * Classify an image/media `src` attribute after stripping ASCII control/whitespace
 * obfuscation. Local app media (`bibalak-media:`, `http://bibalak-media.localhost/`,
 * `data:`, `blob:`, bare filenames) are `"local"`; `https:` is `"remote-https"`;
 * `http:` and protocol-relative `//` URLs are `"remote-http"` (always blocked).
 */
export function classifyImageSrc(rawSrc: string | null | undefined): ImageSrcClassification {
  if (!rawSrc) return { kind: "local" };
  const trimmed = rawSrc.trim();
  if (!trimmed) return { kind: "local" };
  // eslint-disable-next-line no-control-regex
  const compact = trimmed.replace(/[\u0000-\u0020]+/g, "");
  const lower = compact.toLowerCase();

  if (lower.startsWith(LOCAL_MEDIA_PREFIX) || lower.startsWith("bibalak-media:")) {
    return { kind: "local" };
  }
  if (lower.startsWith("data:") || lower.startsWith("blob:")) {
    return { kind: "local" };
  }
  if (lower.startsWith("//")) {
    return { kind: "remote-http", host: extractHost(`http:${compact}`) };
  }
  if (lower.startsWith("https:")) {
    return { kind: "remote-https", host: extractHost(compact) };
  }
  if (lower.startsWith("http:")) {
    return { kind: "remote-http", host: extractHost(compact) };
  }
  return { kind: "local" };
}

/**
 * Return whether a given `src` URL must be blocked from the live DOM.
 * Plain `http://` and protocol-relative URLs are always blocked; `https://` is
 * blocked unless `allowRemoteImages` is `true`.
 */
export function getRemoteImageBlockState(
  rawSrc: string | null | undefined,
  allowRemoteImages: boolean,
): { blocked: boolean; host: string; isHttps: boolean } {
  const cls = classifyImageSrc(rawSrc);
  if (cls.kind === "local") {
    return { blocked: false, host: "", isHttps: false };
  }
  if (cls.kind === "remote-http") {
    return { blocked: true, host: cls.host, isHttps: false };
  }
  return {
    blocked: !allowRemoteImages,
    host: cls.host,
    isHttps: true,
  };
}

/**
 * Inspect HTML using an inert `DOMParser` document (never fetches network resources)
 * to check whether any `<img src>`, `<video src|poster>`, `<audio src>`, or `<source src>`
 * references a remote `https:` URL.
 */
export function hasRemoteHttpsImages(html: string): boolean {
  if (!html || !/https\s*:/i.test(html)) return false;
  const doc = new DOMParser().parseFromString(html, "text/html");
  for (const el of Array.from(doc.querySelectorAll("img, video, audio, source"))) {
    if (classifyImageSrc(el.getAttribute("src")).kind === "remote-https") return true;
    if (
      el.tagName.toLowerCase() === "video" &&
      classifyImageSrc(el.getAttribute("poster")).kind === "remote-https"
    ) {
      return true;
    }
  }
  return false;
}

export interface DeckRemoteImagesState {
  /** Whether remote `https:` images may load in CardFace and FieldEditor. */
  allowRemoteImages: boolean;
  /** True when the deck has not been asked yet and global policy is `"ask"`. */
  needsPrompt: boolean;
  /** The deck's own explicit flag (`null` = not set / inherits from ancestor). */
  ownChoice: boolean | null;
  /** The resolved flag from the deck or nearest ancestor (`null` = not asked yet). */
  effectiveChoice: boolean | null;
}

/**
 * Resolve remote-image permission for `deckId` by combining the global policy
 * (`"ask"` vs `"always_block"`) with the deck's inherited `effective_remote_images`.
 */
export function resolveDeckRemoteImagesPolicy(
  decks: DeckSummary[],
  deckId: number | null | undefined,
  globalPolicy: RemoteImagesPolicy | undefined,
): DeckRemoteImagesState {
  const deck = deckId != null ? decks.find((d) => d.id === deckId) : undefined;
  const ownChoice = deck?.remote_images ?? null;
  const effectiveChoice =
    deck?.effective_remote_images !== undefined ? deck.effective_remote_images : ownChoice;

  if (globalPolicy === "always_block") {
    return {
      allowRemoteImages: false,
      needsPrompt: false,
      ownChoice,
      effectiveChoice,
    };
  }

  return {
    allowRemoteImages: effectiveChoice === true,
    needsPrompt: deckId != null && effectiveChoice === null,
    ownChoice,
    effectiveChoice,
  };
}
