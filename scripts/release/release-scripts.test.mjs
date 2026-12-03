/* global Buffer, Response, URL */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  GITHUB_LATEST_JSON,
  GITHUB_REPOSITORY_URL,
  buildSiteOverlay,
  parseSiteOrigin,
  updaterEndpoint,
} from "./site-config.mjs";
import { rewriteManifest, rewriteManifestForGitHub } from "./rewrite-manifest.mjs";
import { EXPECTED_PLATFORMS, verifyManifest } from "./verify-manifest.mjs";
import { checkLiveUpdate } from "./check-live-update.mjs";

test("parseSiteOrigin validates https origins with no path, query, hash, or credentials", () => {
  assert.equal(parseSiteOrigin(undefined), null);
  assert.equal(parseSiteOrigin(""), null);
  assert.equal(parseSiteOrigin("   "), null);
  assert.equal(parseSiteOrigin("https://bibalak.example/"), "https://bibalak.example");

  assert.throws(() => parseSiteOrigin("http://bibalak.example"), /https/);
  assert.throws(() => parseSiteOrigin("https://bibalak.example/download"), /path/i);
  assert.throws(() => parseSiteOrigin("https://bibalak.example?x=1"), /query/i);
  assert.throws(() => parseSiteOrigin("https://user@bibalak.example"), /credentials/i);
});

test("the GitHub update source is built from the one shared repository constant", () => {
  const shared = JSON.parse(
    fs.readFileSync(
      new URL("../../apps/desktop/src/lib/updateSource.json", import.meta.url),
      "utf8",
    ),
  );
  assert.equal(GITHUB_REPOSITORY_URL, shared.repository);
  assert.equal(GITHUB_REPOSITORY_URL, "https://github.com/crrrowz/bibalak");
  assert.equal(
    GITHUB_LATEST_JSON,
    "https://github.com/crrrowz/bibalak/releases/latest/download/latest.json",
  );
});

test("updaterEndpoint: site when set, GitHub Releases when unset, none without signing", () => {
  assert.equal(
    updaterEndpoint("https://bibalak.example", { signed: true }),
    "https://bibalak.example/download/latest.json",
  );
  assert.equal(updaterEndpoint(null, { signed: true }), GITHUB_LATEST_JSON);
  assert.equal(updaterEndpoint(null, { signed: false }), null);
  assert.equal(updaterEndpoint("https://bibalak.example", { signed: false }), null);
});

test("buildSiteOverlay emits the endpoint for signed builds and none for unsigned ones", () => {
  assert.deepEqual(buildSiteOverlay(null, { signed: false }), {
    plugins: { updater: { endpoints: [] } },
  });
  assert.deepEqual(buildSiteOverlay(null, { signed: true }), {
    plugins: { updater: { endpoints: [GITHUB_LATEST_JSON] } },
  });
  assert.deepEqual(buildSiteOverlay("https://bibalak.example", { signed: true }), {
    plugins: { updater: { endpoints: ["https://bibalak.example/download/latest.json"] } },
  });
  assert.deepEqual(buildSiteOverlay("https://bibalak.example", { signed: false }), {
    plugins: { updater: { endpoints: [] } },
  });
});

test("rewriteManifestForGitHub points every platform at the release download URL by asset name", () => {
  const api = "https://api.github.com/repos/crrrowz/bibalak/releases/assets";
  const manifest = {
    version: "1.1.0",
    notes: "",
    pub_date: "2026-11-26T12:00:00Z",
    platforms: {
      "windows-x86_64": { signature: "SIG_NSIS", url: `${api}/11` },
      "windows-x86_64-nsis": { signature: "SIG_NSIS", url: `${api}/11` },
      "windows-x86_64-msi": { signature: "SIG_MSI", url: `${api}/12` },
      "linux-x86_64-deb": { signature: "SIG_DEB", url: `${api}/13` },
    },
  };
  const assets = [
    { name: "Bibalak_1.1.0_x64-setup.exe", url: `${api}/11` },
    { name: "Bibalak_1.1.0_x64_en-US.msi", url: `${api}/12` },
    { name: "Bibalak_1.1.0_amd64.deb", url: `${api}/13` },
  ];
  const opts = { repositoryUrl: "https://github.com/crrrowz/bibalak", tag: "v1.1.0", assets };
  const out = rewriteManifestForGitHub(manifest, opts);
  const base = "https://github.com/crrrowz/bibalak/releases/download/v1.1.0";
  assert.equal(out.platforms["windows-x86_64"].url, `${base}/Bibalak_1.1.0_x64-setup.exe`);
  assert.equal(out.platforms["windows-x86_64-nsis"].url, `${base}/Bibalak_1.1.0_x64-setup.exe`);
  assert.equal(out.platforms["windows-x86_64-msi"].url, `${base}/Bibalak_1.1.0_x64_en-US.msi`);
  assert.equal(out.platforms["linux-x86_64-deb"].url, `${base}/Bibalak_1.1.0_amd64.deb`);
  assert.equal(out.platforms["windows-x86_64-msi"].signature, "SIG_MSI");
  assert.equal(out.version, "1.1.0");

  // Empty notes are filled from the release body, without the downloads table.
  const withNotes = rewriteManifestForGitHub(manifest, {
    ...opts,
    releaseBody: "### Fixed\n\n- Faster study queue\n\n## Downloads\n\n| Platform |",
  });
  assert.equal(withNotes.notes, "### Fixed\n\n- Faster study queue");
  assert.equal(
    rewriteManifestForGitHub({ ...manifest, notes: "Kept" }, { ...opts, releaseBody: "x" }).notes,
    "Kept",
  );

  // A re-run on an already rewritten manifest changes nothing.
  assert.deepEqual(rewriteManifestForGitHub(out, opts), out);

  assert.throws(
    () =>
      rewriteManifestForGitHub(
        { ...manifest, platforms: { "linux-x86_64": { signature: "S", url: `${api}/99` } } },
        opts,
      ),
    /linux-x86_64/,
  );
});

test("rewriteManifest rewrites all platform URLs to <site>/download/<filename> preserving signatures", () => {
  const original = {
    version: "1.2.0",
    notes: "Bug fixes",
    pub_date: "2026-11-16T12:00:00Z",
    platforms: {
      "windows-x86_64": {
        signature: "SIG_WIN",
        url: "https://github.com/example/keepsake/releases/download/v1.2.0/Bibalak_1.2.0_x64-setup.exe",
      },
      "darwin-aarch64": {
        signature: "SIG_MAC",
        url: "https://github.com/example/keepsake/releases/download/v1.2.0/Bibalak_aarch64.app.tar.gz",
      },
      "linux-x86_64": {
        signature: "SIG_LIN",
        url: "https://github.com/example/keepsake/releases/download/v1.2.0/Bibalak_1.2.0_amd64.AppImage",
      },
    },
  };

  const rewritten = rewriteManifest(original, "https://bibalak.example/");
  assert.equal(rewritten.version, "1.2.0");
  assert.equal(rewritten.notes, "Bug fixes");
  assert.equal(rewritten.platforms["windows-x86_64"].signature, "SIG_WIN");
  assert.equal(
    rewritten.platforms["windows-x86_64"].url,
    "https://bibalak.example/download/Bibalak_1.2.0_x64-setup.exe",
  );
  assert.equal(
    rewritten.platforms["darwin-aarch64"].url,
    "https://bibalak.example/download/Bibalak_aarch64.app.tar.gz",
  );
  assert.equal(
    rewritten.platforms["linux-x86_64"].url,
    "https://bibalak.example/download/Bibalak_1.2.0_amd64.AppImage",
  );

  assert.throws(
    () => rewriteManifest({ version: "1.2.0", platforms: {} }, "https://bibalak.example"),
    /platforms/,
  );
  assert.throws(() => rewriteManifest(original, ""), /DOWNLOAD_SITE/);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "keepsake-site-cfg-"));
  fs.rmSync(tmp, { recursive: true, force: true });
});

function makeMinisignTestKey(keyIdHex = "0102030405060708") {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const spki = publicKey.export({ format: "der", type: "spki" });
  const rawPubKey = spki.subarray(12);
  const keyId = Buffer.from(keyIdHex, "hex").reverse();
  const pubText = [
    `untrusted comment: minisign public key: ${keyIdHex.toUpperCase()}`,
    Buffer.concat([Buffer.from("Ed"), keyId, rawPubKey]).toString("base64"),
    "",
  ].join("\n");
  return {
    keyId,
    keyIdHex: keyIdHex.toUpperCase(),
    pubkey: Buffer.from(pubText, "utf8").toString("base64"),
    privateKey,
  };
}

function signMinisignBuffer(data, filename, key) {
  const digest = crypto.createHash("blake2b512").update(data).digest();
  const sigBytes = crypto.sign(null, digest, key.privateKey);
  const trustedComment = `timestamp:1700000000\tfile:${filename}`;
  const globalSig = crypto.sign(
    null,
    Buffer.concat([sigBytes, Buffer.from(trustedComment, "utf8")]),
    key.privateKey,
  );
  const text = [
    "untrusted comment: signature from test key",
    Buffer.concat([Buffer.from("ED"), key.keyId, sigBytes]).toString("base64"),
    `trusted comment: ${trustedComment}`,
    globalSig.toString("base64"),
    "",
  ].join("\n");
  return Buffer.from(text, "utf8").toString("base64");
}

function createSignedManifestFixture(dir, { tag = "v1.2.0", key = makeMinisignTestKey() } = {}) {
  const version = tag.replace(/^v/, "");
  const assetByPlatform = {
    "windows-x86_64": `Bibalak_${version}_x64-setup.exe`,
    "windows-x86_64-nsis": `Bibalak_${version}_x64-setup.exe`,
    "windows-x86_64-msi": `Bibalak_${version}_x64_en-US.msi`,
    "darwin-aarch64": `Bibalak_${version}_aarch64.app.tar.gz`,
    "darwin-aarch64-app": `Bibalak_${version}_aarch64.app.tar.gz`,
    "darwin-x86_64": `Bibalak_${version}_x64.app.tar.gz`,
    "darwin-x86_64-app": `Bibalak_${version}_x64.app.tar.gz`,
    "linux-x86_64": `Bibalak_${version}_amd64.AppImage`,
    "linux-x86_64-appimage": `Bibalak_${version}_amd64.AppImage`,
    "linux-x86_64-deb": `Bibalak_${version}_amd64.deb`,
    "linux-x86_64-rpm": `Bibalak-${version}-1.x86_64.rpm`,
  };
  const fileCache = new Map();
  const platforms = {};
  for (const target of EXPECTED_PLATFORMS) {
    const filename = assetByPlatform[target];
    if (!fileCache.has(filename)) {
      const content = Buffer.from(`binary-payload-for-${filename}`, "utf8");
      fs.writeFileSync(path.join(dir, filename), content);
      fileCache.set(filename, {
        content,
        signature: signMinisignBuffer(content, filename, key),
      });
    }
    platforms[target] = {
      signature: fileCache.get(filename).signature,
      url: `${GITHUB_REPOSITORY_URL}/releases/download/${tag}/${filename}`,
    };
  }
  return {
    key,
    manifest: {
      version,
      notes: "Test release",
      pub_date: "2026-12-03T00:00:00Z",
      platforms,
    },
  };
}

test("verifyManifest passes when all 11 platforms, version, URLs, assets, key ids, and minisign signatures match", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bibalak-verify-ok-"));
  try {
    const { key, manifest } = createSignedManifestFixture(dir);
    const result = verifyManifest({
      manifest,
      assetsDir: dir,
      tag: "v1.2.0",
      repositoryUrl: GITHUB_REPOSITORY_URL,
      pubkey: key.pubkey,
    });
    assert.equal(result.ok, true);
    assert.equal(result.results.length, 11);
    assert.ok(result.results.every((r) => r.ok));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("verifyManifest fails when a required platform key is missing", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bibalak-verify-missing-key-"));
  try {
    const { key, manifest } = createSignedManifestFixture(dir);
    delete manifest.platforms["linux-x86_64-rpm"];
    const result = verifyManifest({
      manifest,
      assetsDir: dir,
      tag: "v1.2.0",
      repositoryUrl: GITHUB_REPOSITORY_URL,
      pubkey: key.pubkey,
    });
    assert.equal(result.ok, false);
    const row = result.results.find((r) => r.key === "linux-x86_64-rpm");
    assert.equal(row?.ok, false);
    assert.match(row?.reason ?? "", /missing/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("verifyManifest fails when a signature has the wrong key id", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bibalak-verify-keyid-"));
  try {
    const { key, manifest } = createSignedManifestFixture(dir);
    const otherKey = makeMinisignTestKey("AABBCCDDEEFF0011");
    const msiPath = path.join(dir, "Bibalak_1.2.0_x64_en-US.msi");
    manifest.platforms["windows-x86_64-msi"].signature = signMinisignBuffer(
      fs.readFileSync(msiPath),
      "Bibalak_1.2.0_x64_en-US.msi",
      otherKey,
    );
    const result = verifyManifest({
      manifest,
      assetsDir: dir,
      tag: "v1.2.0",
      repositoryUrl: GITHUB_REPOSITORY_URL,
      pubkey: key.pubkey,
    });
    assert.equal(result.ok, false);
    const row = result.results.find((r) => r.key === "windows-x86_64-msi");
    assert.equal(row?.ok, false);
    assert.match(row?.reason ?? "", /key id/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("verifyManifest fails when an artifact byte is tampered", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bibalak-verify-tamper-"));
  try {
    const { key, manifest } = createSignedManifestFixture(dir);
    const debPath = path.join(dir, "Bibalak_1.2.0_amd64.deb");
    const bytes = fs.readFileSync(debPath);
    bytes[0] ^= 0xff;
    fs.writeFileSync(debPath, bytes);
    const result = verifyManifest({
      manifest,
      assetsDir: dir,
      tag: "v1.2.0",
      repositoryUrl: GITHUB_REPOSITORY_URL,
      pubkey: key.pubkey,
    });
    assert.equal(result.ok, false);
    const row = result.results.find((r) => r.key === "linux-x86_64-deb");
    assert.equal(row?.ok, false);
    assert.match(row?.reason ?? "", /signature/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("verifyManifest fails when manifest version does not match tag", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bibalak-verify-version-"));
  try {
    const { key, manifest } = createSignedManifestFixture(dir);
    manifest.version = "1.1.9";
    const result = verifyManifest({
      manifest,
      assetsDir: dir,
      tag: "v1.2.0",
      repositoryUrl: GITHUB_REPOSITORY_URL,
      pubkey: key.pubkey,
    });
    assert.equal(result.ok, false);
    assert.match(result.versionError ?? "", /version/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("verifyManifest fails when a platform URL points to another tag", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bibalak-verify-url-tag-"));
  try {
    const { key, manifest } = createSignedManifestFixture(dir);
    manifest.platforms["darwin-aarch64-app"].url =
      `${GITHUB_REPOSITORY_URL}/releases/download/v1.1.1/Bibalak_1.2.0_aarch64.app.tar.gz`;
    const result = verifyManifest({
      manifest,
      assetsDir: dir,
      tag: "v1.2.0",
      repositoryUrl: GITHUB_REPOSITORY_URL,
      pubkey: key.pubkey,
    });
    assert.equal(result.ok, false);
    const row = result.results.find((r) => r.key === "darwin-aarch64-app");
    assert.equal(row?.ok, false);
    assert.match(row?.reason ?? "", /url/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("verifyManifest fails when an asset file is missing from the assets directory", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bibalak-verify-missing-asset-"));
  try {
    const { key, manifest } = createSignedManifestFixture(dir);
    fs.rmSync(path.join(dir, "Bibalak_1.2.0_x64.app.tar.gz"));
    const result = verifyManifest({
      manifest,
      assetsDir: dir,
      tag: "v1.2.0",
      repositoryUrl: GITHUB_REPOSITORY_URL,
      pubkey: key.pubkey,
    });
    assert.equal(result.ok, false);
    const row = result.results.find((r) => r.key === "darwin-x86_64");
    assert.equal(row?.ok, false);
    assert.match(row?.reason ?? "", /missing asset/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("checkLiveUpdate passes when live manifest matches version, key ids, and all URLs answer 200 to HEAD", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bibalak-live-ok-"));
  try {
    const { key, manifest } = createSignedManifestFixture(dir, { tag: "v1.2.0" });
    const calls = [];
    const fakeFetch = async (url, init = {}) => {
      calls.push({ url, method: init.method ?? "GET" });
      if (url === GITHUB_LATEST_JSON) {
        return new Response(JSON.stringify(manifest), { status: 200 });
      }
      return new Response(null, { status: 200 });
    };
    const result = await checkLiveUpdate("1.2.0", {
      fetchFn: fakeFetch,
      pubkey: key.pubkey,
      retries: 2,
      sleepFn: async () => {},
    });
    assert.equal(result.ok, true);
    assert.equal(calls[0].method, "GET");
    assert.equal(calls[0].url, GITHUB_LATEST_JSON);
    assert.ok(calls.slice(1).every((c) => c.method === "HEAD"));
    assert.equal(calls.length, 1 + 11);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("checkLiveUpdate retries on transient CDN failure and passes once endpoint recovers", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bibalak-live-retry-"));
  try {
    const { key, manifest } = createSignedManifestFixture(dir, { tag: "v1.2.0" });
    let manifestGets = 0;
    const sleeps = [];
    const fakeFetch = async (url) => {
      if (url === GITHUB_LATEST_JSON) {
        manifestGets++;
        if (manifestGets === 1) return new Response("Not Found", { status: 404 });
        return new Response(JSON.stringify(manifest), { status: 200 });
      }
      return new Response(null, { status: 200 });
    };
    const result = await checkLiveUpdate("1.2.0", {
      fetchFn: fakeFetch,
      pubkey: key.pubkey,
      retries: 5,
      retryDelayMs: 30_000,
      sleepFn: async (ms) => {
        sleeps.push(ms);
      },
    });
    assert.equal(result.ok, true);
    assert.equal(manifestGets, 2);
    assert.deepEqual(sleeps, [30_000]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("checkLiveUpdate fails when version mismatches, key id mismatches, or an asset HEAD returns non-200", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bibalak-live-fail-"));
  try {
    const { key, manifest } = createSignedManifestFixture(dir, { tag: "v1.2.0" });

    // Version mismatch
    const badVersion = { ...manifest, version: "1.1.1" };
    const r1 = await checkLiveUpdate("1.2.0", {
      fetchFn: async () => new Response(JSON.stringify(badVersion), { status: 200 }),
      pubkey: key.pubkey,
      retries: 0,
      sleepFn: async () => {},
    });
    assert.equal(r1.ok, false);
    assert.match(r1.errors.join("\n"), /version/i);

    // Key id mismatch
    const otherKey = makeMinisignTestKey("1122334455667788");
    const badKeyManifest = {
      ...manifest,
      platforms: {
        ...manifest.platforms,
        "windows-x86_64": {
          ...manifest.platforms["windows-x86_64"],
          signature: signMinisignBuffer(Buffer.from("x"), "x.exe", otherKey),
        },
      },
    };
    const r2 = await checkLiveUpdate("1.2.0", {
      fetchFn: async (url) =>
        url === GITHUB_LATEST_JSON
          ? new Response(JSON.stringify(badKeyManifest), { status: 200 })
          : new Response(null, { status: 200 }),
      pubkey: key.pubkey,
      retries: 0,
      sleepFn: async () => {},
    });
    assert.equal(r2.ok, false);
    assert.match(r2.errors.join("\n"), /key id/i);

    // HEAD non-200
    const r3 = await checkLiveUpdate("1.2.0", {
      fetchFn: async (url) => {
        if (url === GITHUB_LATEST_JSON) {
          return new Response(JSON.stringify(manifest), { status: 200 });
        }
        if (url.endsWith(".AppImage")) return new Response(null, { status: 404 });
        return new Response(null, { status: 200 });
      },
      pubkey: key.pubkey,
      retries: 0,
      sleepFn: async () => {},
    });
    assert.equal(r3.ok, false);
    assert.match(r3.errors.join("\n"), /404/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
