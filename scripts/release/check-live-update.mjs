/* global console, fetch, process, setTimeout */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GITHUB_LATEST_JSON } from "./site-config.mjs";
import {
  EXPECTED_PLATFORMS,
  parseMinisignPubkey,
  parseMinisignSignature,
  readUpdaterPubkey,
} from "./verify-manifest.mjs";

export async function checkLiveUpdate(
  rawVersion,
  {
    url = GITHUB_LATEST_JSON,
    pubkey = readUpdaterPubkey(),
    expectedPlatforms = EXPECTED_PLATFORMS,
    retries = 5,
    retryDelayMs = 30_000,
    fetchFn = fetch,
    sleepFn = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  } = {},
) {
  const expectedVersion = String(rawVersion ?? "")
    .replace(/^v/, "")
    .trim();
  if (!expectedVersion) {
    throw new Error("version is required");
  }
  const parsedPubkey = parseMinisignPubkey(pubkey);

  async function attemptOnce() {
    const errors = [];
    let res;
    try {
      res = await fetchFn(url, { method: "GET", redirect: "follow" });
    } catch (err) {
      return {
        ok: false,
        errors: [`GET ${url} failed: ${err instanceof Error ? err.message : String(err)}`],
      };
    }
    if (res.status !== 200) {
      return { ok: false, errors: [`GET ${url} returned ${res.status}`] };
    }

    let manifest;
    try {
      manifest = await res.json();
    } catch (err) {
      return {
        ok: false,
        errors: [`Invalid JSON from ${url}: ${err instanceof Error ? err.message : String(err)}`],
      };
    }

    if (manifest?.version !== expectedVersion) {
      errors.push(
        `version mismatch (expected "${expectedVersion}", got "${manifest?.version ?? ""}")`,
      );
    }

    const platforms = manifest?.platforms ?? {};
    for (const key of expectedPlatforms) {
      const info = platforms[key];
      if (!info) {
        errors.push(`${key}: missing platform key`);
        continue;
      }
      try {
        const sig = parseMinisignSignature(info.signature);
        if (!sig.keyId.equals(parsedPubkey.keyId)) {
          errors.push(
            `${key}: key id mismatch (expected ${parsedPubkey.keyIdHex}, got ${sig.keyIdHex})`,
          );
        }
      } catch (err) {
        errors.push(`${key}: ${err instanceof Error ? err.message : String(err)}`);
      }
      if (typeof info.url !== "string" || !info.url.trim()) {
        errors.push(`${key}: missing url`);
        continue;
      }
      try {
        const head = await fetchFn(info.url, { method: "HEAD", redirect: "follow" });
        head.body?.cancel?.();
        if (head.status !== 200) {
          errors.push(`${key}: HEAD ${info.url} returned ${head.status}`);
        }
      } catch (err) {
        errors.push(
          `${key}: HEAD ${info.url} failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    return {
      ok: errors.length === 0,
      version: manifest?.version,
      url,
      keyIdHex: parsedPubkey.keyIdHex,
      platformCount: expectedPlatforms.length,
      errors,
    };
  }

  let lastResult;
  for (let attempt = 0; attempt <= retries; attempt++) {
    lastResult = await attemptOnce();
    if (lastResult.ok) {
      return { ...lastResult, attempts: attempt + 1 };
    }
    if (attempt < retries) {
      await sleepFn(retryDelayMs);
    }
  }
  return { ...lastResult, attempts: retries + 1 };
}

function parseCliArgs(argv) {
  let version = "";
  let url = GITHUB_LATEST_JSON;
  let tauriConfPath = "";

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--url" && i + 1 < argv.length) {
      url = argv[++i];
    } else if (arg === "--tauri-conf" && i + 1 < argv.length) {
      tauriConfPath = argv[++i];
    } else if (!arg.startsWith("-") && !version) {
      version = arg;
    } else {
      throw new Error(`Unknown or incomplete argument: ${arg}`);
    }
  }

  if (!version) {
    throw new Error(
      "Usage: node scripts/release/check-live-update.mjs <version> [--url <manifest-url>] [--tauri-conf <path>]",
    );
  }
  return { version, url, tauriConfPath };
}

async function main() {
  const { version, url, tauriConfPath } = parseCliArgs(process.argv.slice(2));
  const pubkey = tauriConfPath
    ? readUpdaterPubkey(path.resolve(tauriConfPath))
    : readUpdaterPubkey();
  const result = await checkLiveUpdate(version, { url, pubkey });
  if (!result.ok) {
    for (const err of result.errors) {
      console.error(`FAIL: ${err}`);
    }
    process.exit(1);
  }
  console.log(
    `ok ${result.version}: ${result.url} (${result.platformCount} platforms, key id ${result.keyIdHex})`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
