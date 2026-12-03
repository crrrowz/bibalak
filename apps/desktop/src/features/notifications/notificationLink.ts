import type { OptionalRouteTarget } from "@/lib/useOptionalNavigate";

/**
 * Parse a notification link string (e.g. `"/progress?tab=all#achievements"`)
 * into a route path, search object, and optional hash and invoke `navigate`.
 */
export function navigateToNotificationLink(
  link: string,
  navigate:
    | ((to: OptionalRouteTarget, search?: Record<string, unknown>, hash?: string) => void)
    | null,
): void {
  if (!navigate) return;
  const [withoutHash, rawHash] = link.split("#");
  const hash = rawHash && rawHash.length > 0 ? rawHash : undefined;
  const [rawPath, rawSearch] = (withoutHash ?? "").split("?");
  const path = (rawPath || "/") as OptionalRouteTarget;
  if (!rawSearch) {
    navigate(path, undefined, hash);
    return;
  }
  const search: Record<string, unknown> = {};
  const params = new URLSearchParams(rawSearch);
  for (const [k, v] of params.entries()) {
    search[k] = v;
  }
  navigate(path, search, hash);
}
