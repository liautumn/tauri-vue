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
  const url = `${GITHUB_API_URL}/repos/${repo.owner}/${repo.repo}/releases?per_page=${CHANGELOG_LIMIT}`;
  try {
    const response = await fetch(url, {
      headers: { Accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(`GET ${url} responded with ${response.status}`);
    const releases = (await response.json()) as GithubRelease[];
    const result = releases
      .filter((release) => !release.draft && typeof release.tag_name === "string")
      .map((release) => ({
        version: String(release.tag_name).replace(/^v/i, ""),
        date: typeof release.published_at === "string" ? release.published_at.slice(0, 10) : "",
        items: parseReleaseItems(release.body),
      }));
    cache = { at: Date.now(), releases: result };
    log.info("Changelog fetched", { count: result.length, versions: result.map((release) => release.version) });
    return result;
  } catch (error) {
    log.warn("Failed to fetch changelog", {
      url,
      error: error instanceof Error ? error.message : String(error),
    });
    return cache?.releases ?? [];
  }
}
