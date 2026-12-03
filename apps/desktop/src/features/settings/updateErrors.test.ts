import { afterEach, describe, expect, it } from "vitest";
import { setLocale } from "@/lib/i18n";
import { classifyUpdateError, installPermissionHint, updateErrorText } from "./updateErrors";

afterEach(() => setLocale("en"));

describe("classifyUpdateError (UPD-07)", () => {
  it("classifies reqwest connection/timeout/dns failures as offline", () => {
    expect(
      classifyUpdateError(
        new Error(
          "error sending request for url (https://github.com/crrrowz/bibalak/releases/latest/download/latest.json)",
        ),
      ),
    ).toBe("offline");
    expect(classifyUpdateError(new Error("operation timed out"))).toBe("offline");
    expect(classifyUpdateError(new Error("dns error: failed to lookup address information"))).toBe(
      "offline",
    );
  });

  it("classifies missing release JSON and HTTP status codes as server", () => {
    expect(
      classifyUpdateError(new Error("Could not fetch a valid release JSON from the remote")),
    ).toBe("server");
    expect(
      classifyUpdateError(new Error("HTTP status server error (503 Service Unavailable)")),
    ).toBe("server");
    expect(classifyUpdateError(new Error("Request failed with status code 502"))).toBe("server");
  });

  it("classifies missing platform entries and unsupported OS as noBuild", () => {
    expect(
      classifyUpdateError(
        new Error(
          "the platform `windows-x86_64-msi` was not found in the response `platforms` object",
        ),
      ),
    ).toBe("noBuild");
    expect(
      classifyUpdateError(
        new Error(
          'None of the fallback platforms `["windows-x86_64"]` were found in the response `platforms` object',
        ),
      ),
    ).toBe("noBuild");
    expect(
      classifyUpdateError(
        new Error("Unsupported OS, expected one of `linux`, `darwin` or `windows`."),
      ),
    ).toBe("noBuild");
  });

  it("classifies minisign and signed-version mismatches as signature", () => {
    expect(
      classifyUpdateError(
        new Error(
          "The signature could not be decoded, please check if it is a valid base64 string.",
        ),
      ),
    ).toBe("signature");
    expect(classifyUpdateError(new Error("minisign verification failed"))).toBe("signature");
    expect(
      classifyUpdateError(
        new Error(
          "The update was signed for version 1.1.0 but the update endpoint announced version 1.2.0.",
        ),
      ),
    ).toBe("signature");
  });

  it("classifies UAC / pkexec / access-denied errors as permission", () => {
    expect(classifyUpdateError(new Error("ShellExecuteW failed: Access is denied."))).toBe(
      "permission",
    );
    expect(classifyUpdateError(new Error("Authentication failed or was cancelled"))).toBe(
      "permission",
    );
    expect(classifyUpdateError(new Error("Access is denied. (os error 5)"))).toBe("permission");
  });

  it("falls back to unknown for unrecognised errors and translates every kind in EN & AR", () => {
    expect(classifyUpdateError(new Error("something unexpected happened"))).toBe("unknown");

    for (const kind of [
      "offline",
      "server",
      "noBuild",
      "signature",
      "permission",
      "unknown",
    ] as const) {
      setLocale("en");
      const enText = updateErrorText(kind);
      expect(enText.length).toBeGreaterThan(10);

      setLocale("ar");
      const arText = updateErrorText(kind);
      expect(arText.length).toBeGreaterThan(5);
      expect(arText).not.toBe(enText);
    }
  });
});

describe("installPermissionHint (UPD-13)", () => {
  it("warns before msi UAC and deb/rpm password prompts, and returns null elsewhere", () => {
    expect(installPermissionHint("msi")).toMatch(/Windows will ask for permission/i);
    expect(installPermissionHint("deb")).toMatch(/password/i);
    expect(installPermissionHint("rpm")).toMatch(/password/i);
    expect(installPermissionHint("nsis")).toBeNull();
    expect(installPermissionHint("app")).toBeNull();
    expect(installPermissionHint("appimage")).toBeNull();
    expect(installPermissionHint("unknown")).toBeNull();
  });
});
