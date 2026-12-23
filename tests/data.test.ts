import { describe, expect, it } from 'vitest';
import { parsePrices, refresh } from '../src/market';
import { Repo, validRepo } from '../src/github';

const res = (status: number, body = '', headers = {}) => new Response(status === 204 ? null : body, { status, headers });
const noWait = async () => {};

describe('GitHub-Zugang', () => {
  it('übersetzt Fehler in verständliche Gründe', async () => {
    for (const [status, kind, h] of [[401, 'token', {}], [403, 'access', {}], [403, 'limit', { 'x-ratelimit-remaining': '0' }], [404, 'missing', {}], [409, 'conflict', {}], [500, 'other', {}]] as const)
      await expect(new Repo('a/b', 't', async () => res(status, '{}', h)).text('x')).rejects.toMatchObject({ kind });
    await expect(new Repo('a/b', 't', async () => { throw new TypeError(); }).text('x')).rejects.toMatchObject({ kind: 'network' });
  });
  it('sendet das Token nur an api.github.com und verrät es in keiner Meldung', async () => {
    const urls: string[] = [];
    const r = new Repo('a/b', 'geheim', async u => { urls.push(String(u)); return res(401); });
    const e = await r.text('x').catch(x => x);
    expect(new URL(urls[0]).origin).toBe('https://api.github.com');
    expect(urls[0] + e.message).not.toContain('geheim');
  });
  it('lässt keine fremden Pfade als Repository zu', () => {
    expect(validRepo('bulletproof37/investor-data')).toBe(true);
    for (const x of ['', 'a', 'a/b/c', 'a/..', '../b', 'a/b?x', 'https://x.de/a']) expect(validRepo(x)).toBe(false);
  });
  it('schreibt Umlaute richtig und mit dem bekannten Stand', async () => {
    let body: Record<string, string> = {};
    await new Repo('a/b', 't', async (_, i) => { body = JSON.parse(String(i!.body)); return res(200, '{}'); }).write('p', 'Rüstung', 'abc', 'm');
    expect([Buffer.from(body.content, 'base64').toString('utf8'), body.sha]).toEqual(['Rüstung', 'abc']);
  });
});

describe('Kurse auf Knopfdruck', () => {
  it('wartet auf genau die eigene Anfrage', async () => {
    let n = 0;
    const http = async (u: unknown, i?: RequestInit) => {
      if (i?.method === 'PUT') return res(200, '{}');
      if (String(u).includes('refresh.json')) return res(200, '{"sha":"s"}');
      n++;
      return n === 2 ? res(404) : res(200, JSON.stringify({ schema: 1, finishedAt: 'x', request: n < 4 ? 'alt' : 'neu', total: 1, failed: {} }));
    };
    expect((await refresh(new Repo('a/b', 't', http as typeof fetch), 'neu', noWait)).request).toBe('neu');
    expect(n).toBe(4);
  });
  it('gibt irgendwann verständlich auf', async () => {
    const http = async (_: unknown, i?: RequestInit) => (i?.method === 'PUT' ? res(200, '{}') : res(200, JSON.stringify({ sha: 's', schema: 1, finishedAt: 'x', request: 'alt' })));
    await expect(refresh(new Repo('a/b', 't', http as typeof fetch), 'neu', noWait, 3)).rejects.toThrow('ungewöhnlich lange');
  });
});

it('beschädigte Kursdaten werden abgelehnt', () => {
  expect(() => parsePrices('{"schema":2,"symbols":{}}')).toThrow();
  expect(() => parsePrices('{"schema":1,"symbols":{"X":{"bars":[["2026-01-01",1,1,1,null,1,1]]}}}')).toThrow('X');
});
