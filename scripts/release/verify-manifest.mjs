/* global Buffer, URL, console, process */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GITHUB_REPOSITORY_URL } from "./site-config.mjs";

export const EXPECTED_PLATFORMS = [
  "windows-x86_64",
  "windows-x86_64-nsis",
  "windows-x86_64-msi",
  "darwin-aarch64",
  "darwin-aarch64-app",
  "darwin-x86_64",
  "darwin-x86_64-app",
  "linux-x86_64",
  "linux-x86_64-appimage",
  "linux-x86_64-deb",
  "linux-x86_64-rpm",
];

const DEFAULT_TAURI_CONF_URL = new URL(
  "../../apps/desktop/src-tauri/tauri.conf.json",
  import.meta.url,
);
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

export function readUpdaterPubkey(tauriConfPath = DEFAULT_TAURI_CONF_URL) {
  const conf = JSON.parse(fs.readFileSync(tauriConfPath, "utf8"));
  const pubkey = conf?.plugins?.updater?.pubkey;
  if (typeof pubkey !== "string" || !pubkey.trim()) {
    throw new Error("Missing plugins.updater.pubkey in tauri.conf.json");
  }
  return pubkey.trim();
}

function decodeBase64Lines(encoded, label) {
  if (typeof encoded !== "string" || !encoded.trim()) {
    throw new Error(`${label} is empty`);
  }
  const text = Buffer.from(encoded.trim(), "base64").toString("utf8");
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  while (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }
  return lines;
}

export function formatKeyId(keyIdBytes) {
  return Buffer.from(keyIdBytes).reverse().toString("hex").toUpperCase();
}

export function parseMinisignPubkey(pubkeyBase64) {
  const lines = decodeBase64Lines(pubkeyBase64, "minisign public key");
  if (lines.length < 2) {
    throw new Error("Invalid minisign public key: expected 2 lines");
  }
  const raw = Buffer.from(lines[1], "base64");
  if (raw.length !== 42 || raw.subarray(0, 2).toString("ascii") !== "Ed") {
    throw new Error("Invalid minisign public key payload");
  }
  const keyId = raw.subarray(2, 10);
  const rawPubKey = raw.subarray(10, 42);
  const publicKey = crypto.createPublicKey({
    key: Buffer.concat([ED25519_SPKI_PREFIX, rawPubKey]),
    format: "der",
    type: "spki",
  });
  return { keyId, keyIdHex: formatKeyId(keyId), publicKey };
}

export function parseMinisignSignature(sigBase64) {
  const lines = decodeBase64Lines(sigBase64, "minisign signature");
  if (lines.length < 4) {
    throw new Error("Invalid minisign signature: expected 4 lines");
  }
  const raw = Buffer.from(lines[1], "base64");
  if (raw.length !== 74 || raw.subarray(0, 2).toString("ascii") !== "ED") {
    throw new Error("Invalid minisign signature payload (expected ED prehashed signature)");
  }
  const keyId = raw.subarray(2, 10);
  const signature = raw.subarray(10, 74);
  const trustedPrefix = "trusted comment: ";
  if (!lines[2].startsWith(trustedPrefix)) {
    throw new Error("Invalid minisign signature: missing trusted comment");
  }
  const trustedComment = lines[2].slice(trustedPrefix.length);
  const globalSignature = Buffer.from(lines[3], "base64");
  if (globalSignature.length !== 64) {
    throw new Error("Invalid minisign global signature length");
  }
  return {
    keyId,
    keyIdHex: formatKeyId(keyId),
    signature,
    trustedComment,
    globalSignature,
  };
}

function blake2b512File(filePath) {
  const hash = crypto.createHash("blake2b512");
  const chunk = Buffer.allocUnsafe(1024 * 1024);
  const fd = fs.openSync(filePath, "r");
  try {
    let bytesRead;
    while ((bytesRead = fs.readSync(fd, chunk, 0, chunk.length, null)) > 0) {
      hash.update(chunk.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest();
}

function verifySingleEntry({ key, info, base, assetsDir, parsedPubkey, digestCache }) {
  if (!info || typeof info !== "object") {
    return { key, ok: false, reason: "missing platform key" };
  }
  if (typeof info.url !== "string" || !info.url.startsWith(base)) {
    return { key, ok: false, reason: `invalid url (expected ${base}<asset>, got ${info.url})` };
  }
  const encodedName = info.url.slice(base.length);
  if (!encodedName || /[/?#\\]/.test(encodedName)) {
    return { key, ok: false, reason: `invalid asset name in url: ${info.url}` };
  }
  let name;
  try {
    name = decodeURIComponent(encodedName);
  } catch {
    return { key, ok: false, reason: `malformed asset url encoding: ${info.url}` };
  }
  if (!name || name === "." || name === ".." || name.includes("/") || name.includes("\\")) {
    return { key, ok: false, reason: `invalid asset filename: ${name}` };
  }
  const assetPath = path.join(assetsDir, name);
  if (!fs.existsSync(assetPath) || !fs.statSync(assetPath).isFile()) {
    return { key, ok: false, reason: `missing asset file: ${name}` };
  }

  let parsedSig;
  try {
    parsedSig = parseMinisignSignature(info.signature);
  } catch (err) {
    return { key, ok: false, reason: err instanceof Error ? err.message : String(err) };
  }
  if (!parsedSig.keyId.equals(parsedPubkey.keyId)) {
    return {
      key,
      ok: false,
      reason: `key id mismatch (expected ${parsedPubkey.keyIdHex}, got ${parsedSig.keyIdHex})`,
    };
  }

  let digest = digestCache.get(assetPath);
  if (!digest) {
    digest = blake2b512File(assetPath);
    digestCache.set(assetPath, digest);
  }
  if (!crypto.verify(null, digest, parsedPubkey.publicKey, parsedSig.signature)) {
    return { key, ok: false, reason: `signature verification failed for ${name}` };
  }
  const globalPayload = Buffer.concat([
    parsedSig.signature,
    Buffer.from(parsedSig.trustedComment, "utf8"),
  ]);
  if (!crypto.verify(null, globalPayload, parsedPubkey.publicKey, parsedSig.globalSignature)) {
    return { key, ok: false, reason: `global signature verification failed for ${name}` };
  }

  return { key, ok: true, asset: name };
}

export function verifyManifest({
  manifest,
  assetsDir,
  tag,
  repositoryUrl = GITHUB_REPOSITORY_URL,
  pubkey = readUpdaterPubkey(),
  expectedPlatforms = EXPECTED_PLATFORMS,
}) {
  if (!tag) throw new Error("tag is required");
  if (!assetsDir) throw new Error("assetsDir is required");
  if (!manifest || typeof manifest !== "object" || !manifest.platforms) {
    throw new Error("latest.json must include a platforms map");
  }

  const parsedPubkey = parseMinisignPubkey(pubkey);
  const expectedVersion = tag.startsWith("v") ? tag.slice(1) : tag;
  const versionOk = manifest.version === expectedVersion;
  const versionError = versionOk
    ? null
    : `version mismatch (expected "${expectedVersion}", got "${manifest.version ?? ""}")`;

  const base = `${repositoryUrl.replace(/\/+$/, "")}/releases/download/${encodeURIComponent(tag)}/`;
  const digestCache = new Map();
  const results = expectedPlatforms.map((key) =>
    verifySingleEntry({
      key,
      info: manifest.platforms[key],
      base,
      assetsDir,
      parsedPubkey,
      digestCache,
    }),
  );

  return {
    ok: versionOk && results.every((r) => r.ok),
    version: manifest.version,
    expectedVersion,
    versionError,
    keyIdHex: parsedPubkey.keyIdHex,
    results,
  };
}

function parseCliArgs(argv) {
  let manifestPath = "";
  let assetsDir = "";
  let tag = "";
  let repositoryUrl = GITHUB_REPOSITORY_URL;
  let tauriConfPath = "";
  let expectedPlatforms = EXPECTED_PLATFORMS;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--manifest" && i + 1 < argv.length) {
      manifestPath = argv[++i];
    } else if (arg === "--assets" && i + 1 < argv.length) {
      assetsDir = argv[++i];
    } else if (arg === "--tag" && i + 1 < argv.length) {
      tag = argv[++i];
    } else if (arg === "--repository" && i + 1 < argv.length) {
      repositoryUrl = argv[++i];
    } else if (arg === "--tauri-conf" && i + 1 < argv.length) {
      tauriConfPath = argv[++i];
    } else if (arg === "--expect" && i + 1 < argv.length) {
      expectedPlatforms = argv[++i]
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (expectedPlatforms.length === 0) {
        throw new Error("--expect must list at least one platform key");
      }
    } else {
      throw new Error(`Unknown or incomplete argument: ${arg}`);
    }
  }

  if (!tag || !assetsDir) {
    throw new Error(
      "Usage: node scripts/release/verify-manifest.mjs --tag <tag> --assets <dir> " +
        "[--manifest <path>] [--repository <url>] [--tauri-conf <path>] [--expect <k1,k2,...>]",
    );
  }
  if (!manifestPath) {
    manifestPath = path.join(assetsDir, "latest.json");
  }
  return { manifestPath, assetsDir, tag, repositoryUrl, tauriConfPath, expectedPlatforms };
}

function main() {
  const { manifestPath, assetsDir, tag, repositoryUrl, tauriConfPath, expectedPlatforms } =
    parseCliArgs(process.argv.slice(2));
  const manifest = JSON.parse(fs.readFileSync(path.resolve(manifestPath), "utf8"));
  const pubkey = tauriConfPath
    ? readUpdaterPubkey(path.resolve(tauriConfPath))
    : readUpdaterPubkey();
  const result = verifyManifest({
    manifest,
    assetsDir: path.resolve(assetsDir),
    tag,
    repositoryUrl,
    pubkey,
    expectedPlatforms,
  });

  if (result.versionError) {
    console.error(`FAIL version: ${result.versionError}`);
  }
  for (const row of result.results) {
    console.log(row.ok ? `ok ${row.key} (${row.asset})` : `FAIL ${row.key}: ${row.reason}`);
  }
  if (!result.ok) {
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
