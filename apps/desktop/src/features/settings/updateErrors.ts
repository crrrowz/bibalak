import { t } from "@/lib/i18n";
import { errorMessage } from "@/lib/ipc";
import type { InstallKind } from "@/lib/platform";

export type UpdateErrorKind =
  | "offline"
  | "server"
  | "noBuild"
  | "signature"
  | "permission"
  | "unknown";

/**
 * Map raw `tauri-plugin-updater` error strings to a stable kind so the UI can
 * show a translated explanation + next step while keeping raw text under Details.
 */
export function classifyUpdateError(e: unknown): UpdateErrorKind {
  const lower = errorMessage(e).toLowerCase();
  if (!lower) return "unknown";

  if (
    lower.includes("shellexecutew failed") ||
    lower.includes("authentication failed or was cancelled") ||
    lower.includes("access is denied") ||
    lower.includes("requires elevation")
  ) {
    return "permission";
  }

  if (
    lower.includes("signature") ||
    lower.includes("minisign") ||
    lower.includes("signed for version")
  ) {
    return "signature";
  }

  if (
    lower.includes("was not found in the response `platforms`") ||
    lower.includes("none of the fallback platforms") ||
    lower.includes("unsupported os") ||
    lower.includes("unsupported application architecture") ||
    lower.includes("binary for the current target not found")
  ) {
    return "noBuild";
  }

  if (
    lower.includes("could not fetch a valid release json") ||
    lower.includes("status code") ||
    /http status (?:client|server) error/.test(lower)
  ) {
    return "server";
  }

  if (
    lower.includes("error sending request") ||
    lower.includes("timed out") ||
    lower.includes("timeout") ||
    lower.includes("dns") ||
    lower.includes("failed to lookup address") ||
    lower.includes("connection refused") ||
    lower.includes("network is unreachable")
  ) {
    return "offline";
  }

  return "unknown";
}

export function updateErrorText(kind: UpdateErrorKind): string {
  return t(`settings.updates.error.${kind}`);
}

/** Warning shown before installing when the OS installer prompts for elevation/password. */
export function installPermissionHint(kind: InstallKind): string | null {
  if (kind === "msi") return t("settings.updates.permissionHint.msi");
  if (kind === "deb" || kind === "rpm") return t("settings.updates.permissionHint.linuxPkg");
  return null;
}
