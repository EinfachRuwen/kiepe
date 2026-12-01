// Laufende Version (beim Build eingebettet) und Prüfung auf Updates im Upstream-Repo (gecacht).
import type { Env } from './env';
import pkg from '../package.json';
import { getSetting, setSetting } from './db';

export interface BuildInfo { version: string; commit: string | null; commitDate: string | null; builtAt: string | null }
export interface UpstreamInfo { checkedAt: number; version: string | null; commit: string | null; commitDate: string | null; release: { tag: string; url: string; date: string | null } | null; error?: string }

export const DEFAULT_UPSTREAM = 'EinfachRuwen/kiepe';
const TTL = 6 * 3600_000;

/** Liest dist/version.json (vom Build erzeugt, siehe vite.config.ts); Rückfall: Version aus package.json. */
export async function buildInfo(env: Env): Promise<BuildInfo> {
  try {
    const r = await env.ASSETS.fetch(new Request('https://assets.invalid/version.json'));
    if (r.ok) {
      const j = await r.json<Partial<BuildInfo>>();
      return { version: j.version ?? pkg.version, commit: j.commit ?? null, commitDate: j.commitDate ?? null, builtAt: j.builtAt ?? null };
    }
  } catch { /* lokal ohne Build */ }
  return { version: pkg.version, commit: null, commitDate: null, builtAt: null };
}

export function upstreamRepo(env: Env): { repo: string; branch: string } {
  const repo = /^[\w.-]+\/[\w.-]+$/.test(env.KIEPE_UPSTREAM ?? '') ? env.KIEPE_UPSTREAM! : DEFAULT_UPSTREAM;
  const branch = /^[\w./-]+$/.test(env.KIEPE_UPSTREAM_BRANCH ?? '') ? env.KIEPE_UPSTREAM_BRANCH! : 'main';
  return { repo, branch };
}

/** Vergleicht Versionsnummern wie 1.10.0 > 1.9.3 (Vorabversionen werden wie die Hauptversion behandelt). */
export function compareVersions(a: string, b: string): number {
  const pa = a.replace(/^v/, '').split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const pb = b.replace(/^v/, '').split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
}

export function updateAvailable(current: BuildInfo, up: UpstreamInfo): boolean {
  if (up.version && compareVersions(up.version, current.version) > 0) return true;
  // gleiche Version, aber neuere Commits im Upstream (nur wenn der eigene Build seinen Commit-Zeitpunkt kennt)
  if (up.commit && current.commit && up.commit !== current.commit && up.commitDate && current.commitDate) {
    return Date.parse(up.commitDate) > Date.parse(current.commitDate);
  }
  return false;
}

async function fetchUpstream(env: Env): Promise<UpstreamInfo> {
  const { repo, branch } = upstreamRepo(env);
  const headers = { 'user-agent': 'kiepe-update-check', accept: 'application/vnd.github+json' };
  const out: UpstreamInfo = { checkedAt: Date.now(), version: null, commit: null, commitDate: null, release: null };
  const [pkgRes, commitRes, relRes] = await Promise.allSettled([
    fetch(`https://raw.githubusercontent.com/${repo}/${branch}/package.json`, { headers: { 'user-agent': headers['user-agent'] } }),
    fetch(`https://api.github.com/repos/${repo}/commits/${branch}`, { headers }),
    fetch(`https://api.github.com/repos/${repo}/releases/latest`, { headers }),
  ]);
  if (pkgRes.status === 'fulfilled' && pkgRes.value.ok) out.version = (await pkgRes.value.json<{ version?: string }>().catch(() => ({} as { version?: string }))).version ?? null;
  if (commitRes.status === 'fulfilled' && commitRes.value.ok) {
    const j = await commitRes.value.json<any>().catch(() => null);
    out.commit = j?.sha ?? null;
    out.commitDate = j?.commit?.committer?.date ?? null;
  }
  if (relRes.status === 'fulfilled' && relRes.value.ok) {
    const j = await relRes.value.json<any>().catch(() => null);
    if (j?.tag_name) out.release = { tag: j.tag_name, url: j.html_url, date: j.published_at ?? null };
  }
  if (!out.version && !out.commit) out.error = 'GitHub nicht erreichbar oder Ratelimit erreicht';
  return out;
}

/** Upstream-Stand, höchstens alle 6 Stunden neu abgefragt (in den Einstellungen gecacht). */
export async function upstreamInfo(env: Env, force = false): Promise<UpstreamInfo | null> {
  if (env.KIEPE_UPDATE_CHECK === 'off') return null;
  const cached = await getSetting(env, 'update_check');
  if (cached && !force) {
    try { const c = JSON.parse(cached) as UpstreamInfo; if (Date.now() - c.checkedAt < (c.error ? 900_000 : TTL)) return c; } catch { /* neu laden */ }
  }
  const fresh = await fetchUpstream(env);
  await setSetting(env, 'update_check', JSON.stringify(fresh));
  return fresh;
}
