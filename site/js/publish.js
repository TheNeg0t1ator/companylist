// Commit local drafts to the repository through the GitHub API, as one commit.
import config from '../config.js';
import { applyDrafts, validateData } from './core.js';

export const FILES = { companies: 'site/data/companies.json', jobs: 'site/data/jobs.json' };
export const serialize = (value) => `${JSON.stringify(value, null, 2)}\n`;

export function detectRepo() {
  const { owner, repo, branch } = config.github;
  const host = location.hostname.match(/^(.+)\.github\.io$/);
  const first = location.pathname.split('/')[1];
  return {
    owner: owner || host?.[1] || '',
    repo: repo || (host ? first || `${host[1]}.github.io` : ''),
    branch: branch || 'main',
  };
}

export async function publish({ token, owner, repo, branch, drafts, message }) {
  const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const api = async (path, { method = 'GET', body, accept = 'application/vnd.github+json' } = {}) => {
    const res = await fetch(base + path, {
      method,
      cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, Accept: accept },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const detail = await res.json().catch(() => ({}));
      const hint = res.status === 401 ? ' Check the token.'
        : res.status === 403 || res.status === 404 ? ' Check owner/repo and that the token may write Contents.'
          : res.status === 422 ? ' Someone else committed in the meantime; try again.' : '';
      throw new Error(`GitHub ${res.status}: ${detail.message || res.statusText}.${hint}`);
    }
    return res.json();
  };

  const ref = await api(`/git/ref/heads/${encodeURIComponent(branch)}`);
  const head = ref.object.sha;
  const commit = await api(`/git/commits/${head}`);
  const read = (path) => api(`/contents/${path}?ref=${head}`, { accept: 'application/vnd.github.raw+json' });

  // apply the drafts to what is in the repository now, not to what this tab loaded earlier
  const [companies, jobs] = await Promise.all([read(FILES.companies), read(FILES.jobs)]);
  const merged = applyDrafts({ companies, jobs }, drafts);
  const errors = validateData(merged);
  if (errors.length) throw new Error(`Not published, the data has problems: ${errors.slice(0, 3).join('; ')}`);

  const tree = await api('/git/trees', {
    method: 'POST',
    body: {
      base_tree: commit.tree.sha,
      tree: Object.entries(FILES).map(([key, path]) => ({ path, mode: '100644', type: 'blob', content: serialize(merged[key]) })),
    },
  });
  const next = await api('/git/commits', { method: 'POST', body: { message, tree: tree.sha, parents: [head] } });
  await api(`/git/refs/heads/${encodeURIComponent(branch)}`, { method: 'PATCH', body: { sha: next.sha } });
  return next.html_url;
}
