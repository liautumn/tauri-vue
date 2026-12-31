import fs from "node:fs";

const token = process.env.GITHUB_TOKEN;
const repository = process.env.GITHUB_REPOSITORY;
const tag = String(process.argv[2] ?? process.env.GITHUB_REF_NAME ?? "").trim();

if (!token || !repository || !tag) {
  console.error("GITHUB_TOKEN, GITHUB_REPOSITORY and target tag are required");
  process.exit(1);
}
if (!/^v[0-9A-Za-z._-]+$/.test(tag)) {
  console.error(`Invalid release tag: ${tag}`);
  process.exit(1);
}

const [owner, repo, ...rest] = repository.split("/");
if (!owner || !repo || rest.length > 0) {
  console.error(`Invalid GITHUB_REPOSITORY: ${repository}`);
  process.exit(1);
}

const apiBase = `https://api.github.com/repos/${owner}/${repo}`;
const headers = {
  Authorization: `Bearer ${token}`,
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
  "User-Agent": "tauri-vue-release",
};

const readError = async (response) => `${response.status} ${(await response.text()).slice(0, 300)}`;

const releaseResponse = await fetch(`${apiBase}/releases/tags/${encodeURIComponent(tag)}`, { headers });
if (!releaseResponse.ok) {
  throw new Error(`Fetch release ${tag} failed: ${await readError(releaseResponse)}`);
}
const release = await releaseResponse.json();
const assets = Array.isArray(release.assets) ? release.assets : [];
const assetById = new Map(assets.map((asset) => [asset.id, asset.browser_download_url]));
const manifestAsset = assets.find((asset) => asset.name === "latest.json");
if (!manifestAsset) {
  throw new Error(`latest.json asset not found in release ${tag}`);
}

const manifestResponse = await fetch(`${apiBase}/releases/assets/${manifestAsset.id}`, {
  headers: { ...headers, Accept: "application/octet-stream" },
});
if (!manifestResponse.ok) {
  throw new Error(`Download latest.json failed: ${await readError(manifestResponse)}`);
}
const manifest = await manifestResponse.json();
const platforms = manifest?.platforms ?? {};
let rewritten = 0;

for (const platform of Object.values(platforms)) {
  if (!platform || typeof platform !== "object" || typeof platform.url !== "string") continue;
  const match = /\/releases\/assets\/(\d+)$/.exec(platform.url);
  if (!match) continue;
  const directUrl = assetById.get(Number(match[1]));
  if (!directUrl) throw new Error(`Release asset ${match[1]} referenced by latest.json was not found`);
  if (platform.url !== directUrl) {
    platform.url = directUrl;
    rewritten++;
  }
}

if (rewritten === 0) {
  console.log("latest.json already uses direct release asset URLs");
  process.exit(0);
}

const deleteResponse = await fetch(`${apiBase}/releases/assets/${manifestAsset.id}`, {
  method: "DELETE",
  headers,
});
if (!deleteResponse.ok && deleteResponse.status !== 404) {
  throw new Error(`Delete old latest.json failed: ${await readError(deleteResponse)}`);
}

const uploadBase = String(release.upload_url ?? "").replace(/\{[^}]*\}$/, "");
if (!uploadBase) throw new Error("Release upload_url is missing");
const body = JSON.stringify(manifest, null, 2);
const uploadResponse = await fetch(`${uploadBase}?name=latest.json`, {
  method: "POST",
  headers: {
    ...headers,
    "Content-Type": "application/json",
    "Content-Length": String(Buffer.byteLength(body)),
  },
  body,
});
if (!uploadResponse.ok) {
  throw new Error(`Upload rewritten latest.json failed: ${await readError(uploadResponse)}`);
}

console.log(`Rewrote ${rewritten} updater asset URL(s) in latest.json for ${tag}`);
