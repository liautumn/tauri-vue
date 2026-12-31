import { repositorySlug } from "../config/app";
import { createLogger } from "../utils/logger";

export interface UpdaterRelease {
  version: string;
  date: string;
  items: string[];
}

const log = createLogger("releases");
const GITHUB_API_URL = "https://api.github.com";
const CHANGELOG_LIMIT = 10;
const CHANGELOG_CACHE_TTL_MS = 5 * 60_000;

let cache: { at: number; releases: UpdaterRelease[] } | null = null;

const resolveGithubRepo = () => {
  const [owner, repo, ...rest] = repositorySlug.split("/");
  if (!owner || !repo || rest.length > 0) return null;
  return { owner, repo };
};

const parseReleaseItems = (body: unknown): string[] => {
  if (typeof body !== "string") return [];
  return body
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => line.replace(/^[-*]\s+/, "").trim())
    .filter(Boolean);
};

interface GithubRelease {
  tag_name?: unknown;
  body?: unknown;
  published_at?: unknown;
  draft?: unknown;
}

const fetchFromGithubApi = async (repo: { owner: string; repo: string }): Promise<UpdaterRelease[]> => {
  const url = `${GITHUB_API_URL}/repos/${repo.owner}/${repo.repo}/releases?per_page=${CHANGELOG_LIMIT}`;
  const response = await fetch(url, {
    headers: { Accept: "application/vnd.github+json" },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`GET ${url} responded with ${response.status}`);
  const releases = (await response.json()) as GithubRelease[];
  return releases
    .filter((release) => !release.draft && typeof release.tag_name === "string")
    .map((release) => ({
      version: String(release.tag_name).replace(/^v/i, ""),
      date: typeof release.published_at === "string" ? release.published_at.slice(0, 10) : "",
      items: parseReleaseItems(release.body),
    }));
};

const parseChangelogSections = (text: string): UpdaterRelease[] => {
  const releases: UpdaterRelease[] = [];
  let current: { version: string; lines: string[] } | null = null;
  let inFence = false;

  const flush = () => {
    if (!current) return;
    releases.push({
      version: current.version,
      date: "",
      items: parseReleaseItems(current.lines.join("\n")),
    });
    current = null;
  };

  for (const rawLine of text.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith("```")) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const versionHeading = /^##\s+v?([^\s#]+)\s*$/.exec(trimmed);
    if (versionHeading) {
      flush();
      current = { version: versionHeading[1], lines: [] };
      continue;
    }
    if (/^#\s/.test(trimmed)) {
      flush();
      continue;
    }
    if (current) current.lines.push(rawLine);
  }
  flush();
  return releases.slice(0, CHANGELOG_LIMIT);
};

const fetchFromRawChangelog = async (repo: { owner: string; repo: string }): Promise<UpdaterRelease[]> => {
  const url = `https://raw.githubusercontent.com/${repo.owner}/${repo.repo}/main/CHANGELOG.md`;
  const response = await fetch(url, {
    headers: { Accept: "text/plain" },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`GET ${url} responded with ${response.status}`);
  return parseChangelogSections(await response.text());
};

export async function fetchChangelog(force = false): Promise<UpdaterRelease[]> {
  if (!force && cache && Date.now() - cache.at < CHANGELOG_CACHE_TTL_MS) {
    log.debug("Using cached changelog", { count: cache.releases.length });
    return cache.releases;
  }
  const repo = resolveGithubRepo();
  if (!repo) {
    log.info("Changelog skipped: invalid VITE_GITHUB_REPOSITORY", { repositorySlug });
    return cache?.releases ?? [];
  }

  try {
    const releases = await fetchFromGithubApi(repo);
    if (releases.length) {
      cache = { at: Date.now(), releases };
      log.info("Changelog fetched from GitHub Releases", {
        count: releases.length,
        versions: releases.map((release) => release.version),
      });
      return releases;
    }
    log.warn("GitHub Releases returned no changelog entries, falling back to CHANGELOG.md");
  } catch (error) {
    log.warn("Failed to fetch changelog from GitHub Releases, falling back to CHANGELOG.md", {
      error: error instanceof Error ? error.message : String(error),
    });
  }

  try {
    const releases = await fetchFromRawChangelog(repo);
    if (releases.length) {
      cache = { at: Date.now(), releases };
      log.info("Changelog loaded from CHANGELOG.md fallback", {
        count: releases.length,
        versions: releases.map((release) => release.version),
      });
      return releases;
    }
    log.warn("CHANGELOG.md fallback returned no entries");
  } catch (error) {
    log.warn("Failed to fetch CHANGELOG.md fallback", {
      error: error instanceof Error ? error.message : String(error),
    });
  }

  return cache?.releases ?? [];
}
