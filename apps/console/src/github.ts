import { ConsoleError, type NewRelease } from "./releases";

/**
 * Public GitHub Releases data. Builds are published there by the release
 * workflow; the Console only reads them (no token needed for a public repo).
 */
interface Asset {
  name: string;
  browser_download_url: string;
  size: number;
  download_count: number;
  /** "sha256:<hex>" on assets uploaded since mid-2025. */
  digest?: string | null;
}

interface GhRelease {
  tag_name: string;
  name: string | null;
  body: string | null;
  published_at: string | null;
  draft: boolean;
  prerelease: boolean;
  assets: Asset[];
}

const HEADERS = { "User-Agent": "framewright-console", Accept: "application/vnd.github+json" };

/** Turn a GitHub release into a Console release: the setup .exe, its updater signature, size and SHA-256. */
export async function importFromGithub(repo: string, tag: string, fetchFn: typeof fetch = fetch): Promise<NewRelease> {
  const res = await fetchFn(`https://api.github.com/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`, { headers: HEADERS });
  if (res.status === 404) throw new ConsoleError(`no GitHub release tagged ${tag}`, 404);
  if (!res.ok) throw new ConsoleError(`GitHub answered HTTP ${res.status}`, 502);
  const r = (await res.json()) as GhRelease;
  const exe = r.assets.find((a) => /-setup\.exe$/i.test(a.name));
  if (!exe) throw new ConsoleError(`release ${tag} has no *-setup.exe asset`);
  const sigAsset = r.assets.find((a) => a.name === `${exe.name}.sig`);
  if (!sigAsset) throw new ConsoleError(`release ${tag} has no ${exe.name}.sig; the updater needs it`);
  const sig = await fetchFn(sigAsset.browser_download_url, { headers: { "User-Agent": HEADERS["User-Agent"] } });
  if (!sig.ok) throw new ConsoleError(`could not read ${sigAsset.name}: HTTP ${sig.status}`, 502);
  return {
    version: tag,
    notes: r.body ?? "",
    url: exe.browser_download_url,
    signature: (await sig.text()).trim(),
    sha256: exe.digest?.startsWith("sha256:") ? exe.digest.slice(7) : "",
    sizeBytes: exe.size,
    publishedAt: r.published_at ?? undefined,
  };
}

export interface DownloadStat {
  tag: string;
  published: string | null;
  prerelease: boolean;
  downloads: number;
}

/** Installer downloads per release, newest first (dashboard). */
export async function downloadStats(repo: string, fetchFn: typeof fetch = fetch): Promise<DownloadStat[]> {
  const res = await fetchFn(`https://api.github.com/repos/${repo}/releases?per_page=30`, { headers: HEADERS });
  if (!res.ok) throw new ConsoleError(`GitHub answered HTTP ${res.status}`, 502);
  const list = (await res.json()) as GhRelease[];
  return list
    .filter((r) => !r.draft)
    .map((r) => ({
      tag: r.tag_name,
      published: r.published_at,
      prerelease: r.prerelease,
      downloads: r.assets.filter((a) => /\.(exe|msi)$/i.test(a.name)).reduce((n, a) => n + a.download_count, 0),
    }));
}
