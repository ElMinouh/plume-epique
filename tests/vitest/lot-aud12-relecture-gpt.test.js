// AUD-12 DEC-025 (seconde relecture croisée) : plafond IA global, corps de demande borné pendant la lecture,
// données reçues gardées aussi sans IndexedDB. Vrai Worker IA, vraie base SQLite (FakeD1), fournisseur simulé.
import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FakeD1 } from './fake-d1.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const loadWorker = () => new Function(read('worker/worker.js').replace('export default', 'return'))();
const env = (extra = {}) => ({ AI_TOKEN: 'jeton', GEMINI_API_KEY: 'x', ...extra });
const ok = () => new Response('data: {"candidates":[{"content":{"parts":[{"text":"salut"}]}}]}\n\n', { status: 200 });
const demande = (pid, extra = {}) => new Request('https://ia.test/', {
  method: 'POST', headers: { Authorization: 'Bearer jeton', 'X-Plume-Profile-Id': pid },
  body: JSON.stringify({ prompt: 'bonjour', maxTokens: 10 }), ...extra
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('plafond global quotidien du relais IA', () => {
  it('changer d\'identifiant de profil ne contourne pas le plafond global ; un refus ne consomme rien', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ok()));
    const d1 = new FakeD1(), worker = loadWorker(), e = env({ DB: d1, AI_DAILY_GLOBAL_LIMIT: '3' });
    for (const pid of ['a', 'b', 'c']) expect((await worker.fetch(demande(pid), e)).status).toBe(200);
    const r = await worker.fetch(demande('d'), e);
    expect(r.status).toBe(429);
    expect((await r.json()).error.code).toBe('daily-limit');
    const n = Object.fromEntries(d1.db.prepare('SELECT pid, n FROM ai_usage').all().map(l => [l.pid, l.n]));
    expect(n).toEqual({ a: 1, b: 1, c: 1, d: 0, __total__: 3 });
  });
  it('un appel refusé par le fournisseur est rendu au plafond global', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 400 })));
    const d1 = new FakeD1();
    expect((await loadWorker().fetch(demande('a'), env({ DB: d1 }))).status).toBe(400);
    expect(d1.db.prepare("SELECT n FROM ai_usage WHERE pid = '__total__'").get().n).toBe(0);
  });
  it('vaut 600 par défaut', () => {
    expect(read('worker/worker.js')).toContain('const DEFAULT_GLOBAL_LIMIT = 600;');
  });
});

describe('taille d\'une demande à l\'IA', () => {
  it('sans Content-Length, la lecture s\'arrête au plafond (413) au lieu de tout charger', async () => {
    let morceaux = 0;
    const body = new ReadableStream({ pull(c) { if (++morceaux > 200) c.close(); else c.enqueue(new Uint8Array(10000).fill(97)); } });
    const r = await loadWorker().fetch(demande('a', { body, duplex: 'half' }), env());
    expect(r.status).toBe(413);
    expect(morceaux).toBeLessThan(30);
  });
});

describe('données reçues sans IndexedDB', () => {
  it('loadData garde la copie reçue par le chemin commun aux deux stockages', () => {
    const s = read('js/router.js'), i = s.indexOf('async function loadData(');
    const f = s.slice(i, s.indexOf('\n}', i));
    expect(f).toContain('await writeLocalOnly(key, remote)');
    expect(f).not.toContain("idbStore.put('data', remote, key)");
  });
});
