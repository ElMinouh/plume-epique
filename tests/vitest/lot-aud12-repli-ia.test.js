// AUD-12 DEC-018 — repli de modèle du relais IA. Vrai Worker, fournisseur simulé.
import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const loadWorker = () => new Function(read('worker/worker.js').replace('export default', 'return'))();

const env = (extra = {}) => ({ AI_TOKEN: 'jeton', GEMINI_API_KEY: 'x', ...extra });
const demande = () => new Request('https://ia.test/', { method: 'POST', headers: { Authorization: 'Bearer jeton' }, body: JSON.stringify({ prompt: 'bonjour', maxTokens: 10 }) });
const ok = () => new Response('data: {"candidates":[{"content":{"parts":[{"text":"salut"}]}}]}\n\n', { status: 200 });

// statuts : un par appel amont ; au-delà de la liste, réponse correcte.
function fournisseur(statuts) {
  const modeles = [];
  vi.stubGlobal('fetch', vi.fn(async url => {
    modeles.push(url.match(/models\/([^:]+):/)[1]);
    const st = statuts.shift();
    return st ? new Response('{}', { status: st }) : ok();
  }));
  return modeles;
}
const appeler = async (e = env()) => {
  vi.useFakeTimers();
  const p = loadWorker().fetch(demande(), e);
  await vi.runAllTimersAsync();
  return p;
};
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe('AUD-12 DEC-018 : repli de modèle du relais IA', () => {
  it('modèle retiré (404) : le second modèle répond', async () => {
    const m = fournisseur([404]);
    expect((await appeler()).status).toBe(200);
    expect(m).toEqual(['gemini-3.6-flash', 'gemini-3.5-flash-lite']);
  });
  it('429 ou 503 persistant : une nouvelle tentative, puis le repli', async () => {
    for (const st of [429, 503]) {
      const m = fournisseur([st, st]);
      expect((await appeler()).status).toBe(200);
      expect(m).toEqual(['gemini-3.6-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite']);
    }
  });
  it('les deux modèles saturés : le 429 est rendu avec son message', async () => {
    fournisseur([429, 429, 429, 429]);
    const r = await appeler();
    expect(r.status).toBe(429);
    expect((await r.json()).error.message).toMatch(/saturé/);
  });
  it('une autre erreur (400) ne déclenche aucun repli', async () => {
    const m = fournisseur([400]);
    expect((await appeler()).status).toBe(400);
    expect(m).toHaveLength(1);
  });
  it('les modèles viennent de la configuration ; identiques, pas de second appel', async () => {
    const m = fournisseur([404]);
    expect((await appeler(env({ AI_MODEL: 'a', AI_MODEL_FALLBACK: 'a' }))).status).toBe(404);
    expect(m).toEqual(['a']);
    const toml = read('worker/wrangler-ai.toml');
    expect(toml).toContain('AI_MODEL = "gemini-3.6-flash"');
    expect(toml).toContain('AI_MODEL_FALLBACK = "gemini-3.5-flash-lite"');
  });
});
