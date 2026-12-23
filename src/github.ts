/** Kleiner Zugang zur GitHub-API. Das Token verlässt den Browser nur in Richtung api.github.com. */
export type Problem = 'token' | 'access' | 'missing' | 'conflict' | 'limit' | 'network' | 'other';
export class GitHubError extends Error {
  constructor(public kind: Problem, message: string) { super(message); }
}
const TEXT: Record<Problem, string> = {
  token: 'GitHub lehnt den Zugangsschlüssel ab. Er ist falsch oder abgelaufen.',
  access: 'Der Schlüssel darf das nicht. Er braucht für investor-data das Recht „Contents: Read and write“.',
  missing: 'Repository oder Datei nicht gefunden. Stimmt der Name, und gilt der Schlüssel für dieses Repository?',
  conflict: 'Die Datei wurde gerade auf einem anderen Gerät geändert. Bitte neu laden.',
  limit: 'GitHub begrenzt gerade die Zugriffe. Bitte später noch einmal versuchen.',
  network: 'GitHub ist nicht erreichbar. Besteht eine Internetverbindung?',
  other: 'GitHub meldet einen unerwarteten Fehler.',
};
const fail = (k: Problem, extra = '') => new GitHubError(k, TEXT[k] + extra);
export const validRepo = (r: string) => /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(r) && !r.endsWith('/..') && !r.endsWith('/.');

export class Repo {
  constructor(private repo: string, private token: string, private http: typeof fetch = (...a) => fetch(...a)) {
    if (!validRepo(repo)) throw fail('missing');
  }
  private async call(path: string, ref: string | null, init: RequestInit, accept: string) {
    const url = `https://api.github.com/repos/${this.repo}/contents/${path}${ref ? `?ref=${encodeURIComponent(ref)}` : ''}`;
    let r: Response;
    try {
      r = await this.http(url, { ...init, cache: 'no-store', headers: { Authorization: `Bearer ${this.token}`, Accept: accept, 'X-GitHub-Api-Version': '2022-11-28' } });
    } catch { throw fail('network'); }
    if (r.ok) return r;
    if (r.status === 429 || (r.status === 403 && r.headers.get('x-ratelimit-remaining') === '0')) throw fail('limit');
    const kind: Partial<Record<number, Problem>> = { 401: 'token', 403: 'access', 404: 'missing', 409: 'conflict', 422: 'conflict' };
    throw fail(kind[r.status] ?? 'other', kind[r.status] ? '' : ` (${r.status})`);
  }
  async text(path: string, ref = 'main') { return (await this.call(path, ref, {}, 'application/vnd.github.raw+json')).text(); }
  /** Inhalt und Version aus derselben Antwort, damit beim Speichern nichts überschrieben wird. null: Datei fehlt. */
  async file(path: string, ref = 'main'): Promise<{ text: string; sha: string } | null> {
    try {
      const x = (await (await this.call(path, ref, {}, 'application/vnd.github+json')).json()) as { sha: string; content: string };
      return { sha: x.sha, text: new TextDecoder().decode(Uint8Array.from(atob(x.content.replace(/\s/g, '')), c => c.charCodeAt(0))) };
    } catch (e) { if (e instanceof GitHubError && e.kind === 'missing') return null; throw e; }
  }
  async sha(path: string, ref = 'main'): Promise<string | null> {
    try { return ((await (await this.call(path, ref, {}, 'application/vnd.github+json')).json()) as { sha: string }).sha; }
    catch (e) { if (e instanceof GitHubError && e.kind === 'missing') return null; throw e; }
  }
  /** Schreibt nur, wenn die Datei noch den Stand `sha` hat; sonst meldet GitHub einen Konflikt. */
  async write(path: string, content: string, sha: string | null, message: string) {
    const b64 = btoa(Array.from(new TextEncoder().encode(content), b => String.fromCharCode(b)).join(''));
    await this.call(path, null, { method: 'PUT', body: JSON.stringify({ message, content: b64, branch: 'main', ...(sha ? { sha } : {}) }) }, 'application/vnd.github+json');
  }
}
