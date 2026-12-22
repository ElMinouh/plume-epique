// ═══════════════════════════════════════════════════════
// v9.20.0 (audit AUD-01-004) — LE RELAIS N'EST PLUS OUVERT À TOUS.
// Avant, n'importe quel script connaissant l'adresse (visible dans le code de
// la page) pouvait envoyer ses propres demandes à Gemini avec NOTRE clé :
// quota gratuit vidé par un tiers, coût non plafonné si la facturation était
// activée un jour. Les en-têtes CORS ne protègent que les navigateurs, pas
// un appel direct (curl, script). Désormais :
//   1. même clé de synchronisation que le Worker de synchro (secret SYNC_KEY
//      à créer aussi sur CE Worker) en en-tête Authorization: Bearer ;
//   2. taille du prompt et longueur de réponse bornées ;
//   3. si un navigateur annonce une origine (Origin), elle doit être celle de
//      l'application.
// Fail-closed : sans secret SYNC_KEY configuré ici, tout appel est refusé.
// ═══════════════════════════════════════════════════════
const MAX_PROMPT_CHARS = 30000;   // l'app envoie au plus ~5 000 caractères aujourd'hui
const MAX_BODY_BYTES = 120000;    // 30 000 caractères UTF-8 = au plus ~120 Ko
const MAX_OUTPUT_TOKENS = 4000;   // les appels de l'app demandent au plus 3 000
const DEFAULT_OUTPUT_TOKENS = 1000;
const ALLOWED_ORIGIN = 'https://plume-epique.pages.dev';
// v9.74.0 (audit AUD-07-015) — le quota gratuit de Gemini est UNIQUE et partagé par tous les profils : un seul profil
// (analyse « tout le roman » = jusqu'à 40 appels) pouvait le vider pour les autres, et un appel amont qui ne répondait
// pas retenait la requête. Désormais : plafond d'appels par profil et par jour (AI_DAILY_LIMIT, 200 par défaut), délai
// de 25 s pour obtenir la RÉPONSE de Gemini (le flux, lui, n'est pas borné), une seule nouvelle tentative après 2 s sur
// 429/503. Le compteur vit dans D1 (binding DB, même base que la synchro) ; sans binding ou en cas d'erreur de la base,
// le plafond est simplement ignoré (l'IA ne doit pas tomber à cause de son compteur).
const DEFAULT_DAILY_LIMIT = 200;
// AUD-12 DEC-025 (relecture croisée) : l'identifiant de profil est déclaré par le client ; en changer remettait le compteur
// à zéro. Plafond GLOBAL en plus (AI_DAILY_GLOBAL_LIMIT), compté sous une ligne dont le nom ne peut pas être un profil.
const DEFAULT_GLOBAL_LIMIT = 600;
const GLOBAL_PID = '__total__';

// Corps lu par morceaux, arrêt dès le plafond dépassé (renvoie null) : un corps sans Content-Length n'est plus chargé en entier.
async function readBodyCapped(request, maxBytes) {
  if (!request.body) return '';
  const reader = request.body.getReader(), dec = new TextDecoder();
  let total = 0, out = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) { try { await reader.cancel(); } catch (e) { /* déjà fermé */ } return null; }
    out += dec.decode(value, { stream: true });
  }
  return out + dec.decode();
}
// v10.3.0 (AUD-12 DEC-018) — REPLI DE MODÈLE. Un seul modèle écrit en dur : son retrait par Google (déjà arrivé avec
// gemini-2.5-flash) coupait toute l'IA jusqu'à un redéploiement. Les modèles se règlent dans wrangler-ai.toml
// (AI_MODEL, AI_MODEL_FALLBACK). Le second n'est essayé que si le premier répond 404 (retiré) ou reste en 429/503.
// Les deux doivent accepter thinkingLevel « minimal » (gemini-3.8-flash ne l'accepte pas, vérifié le 22/12/2026).
const DEFAULT_MODEL = 'gemini-3.6-flash';
const DEFAULT_FALLBACK_MODEL = 'gemini-3.5-flash-lite';
const FALLBACK_STATUSES = [404, 429, 503];
const UPSTREAM_TIMEOUT_MS = 25000;
const UPSTREAM_RETRY_DELAY_MS = 2000;
let _aiUsageReady = null;
function aiDay() { return new Date().toISOString().slice(0, 10); }
async function takeDailyCall(env, pid, limit) {
  if (!env.DB) return { ok: true, counted: false };
  try {
    if (!_aiUsageReady) _aiUsageReady = env.DB.prepare('CREATE TABLE IF NOT EXISTS ai_usage (day TEXT NOT NULL, pid TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, pid))').run().catch(e => { _aiUsageReady = null; throw e; });
    await _aiUsageReady;
    const row = await env.DB.prepare('INSERT INTO ai_usage (day, pid, n) VALUES (?1, ?2, 1) ON CONFLICT(day, pid) DO UPDATE SET n = n + 1 RETURNING n').bind(aiDay(), pid).first();
    if (Math.random() < 0.02) await env.DB.prepare('DELETE FROM ai_usage WHERE day < ?1').bind(new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10)).run();
    return row && row.n > limit ? { ok: false, counted: true, n: row.n } : { ok: true, counted: true };
  } catch (e) { return { ok: true, counted: false }; }
}
async function refundDailyCall(env, pid) {
  try { await env.DB.prepare('UPDATE ai_usage SET n = MAX(n - 1, 0) WHERE day = ?1 AND pid = ?2').bind(aiDay(), pid).run(); } catch (e) { /* sans effet */ }
}
// Appel de Gemini : délai sur l'obtention de la réponse (annulé dès les en-têtes reçus, pour ne pas couper un long flux)
// et une seule nouvelle tentative sur 429/503. Renvoie la Response, ou null si le fournisseur ne répond pas à temps.
async function callUpstream(url, init) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
    let resp;
    try { resp = await fetch(url, { ...init, signal: controller.signal }); }
    catch (e) { if (e && e.name === 'AbortError') return null; throw e; } // délai dépassé → null (504) ; autre erreur → relancée (500 générique)
    finally { clearTimeout(timer); }
    if ((resp.status === 429 || resp.status === 503) && attempt === 0) {
      try { await resp.body?.cancel(); } catch (e) { /* corps déjà fermé */ }
      await new Promise(r => setTimeout(r, UPSTREAM_RETRY_DELAY_MS));
      continue;
    }
    return resp;
  }
  return null;
}

function isAllowedOrigin(origin) {
  if (!origin) return true; // appel hors navigateur : l'authentification fait foi
  if (origin === ALLOWED_ORIGIN) return true;
  // Déploiements de prévisualisation Cloudflare Pages de ce même projet.
  return /^https:\/\/[a-z0-9-]+\.plume-epique\.pages\.dev$/.test(origin);
}
// Comparaison à temps constant (évite de deviner la clé caractère par caractère).
function timingSafeEqual(a, b) {
  const enc = new TextEncoder();
  const x = enc.encode(a), y = enc.encode(b);
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) diff |= (x[i] || 0) ^ (y[i] || 0);
  return diff === 0;
}
// v9.64.0 (audit AUD-06-009) — JETON IA DÉRIVÉ. Le relais ne stocke plus la clé de synchronisation : il compare
// avec AI_TOKEN = hex(SHA-256("plume-ai|" + clé de synchro)), calculé par le client (js/ai.js, aiAuthToken). Une
// fuite du secret de CE Worker ne révèle donc plus la clé qui ouvre la synchro (la dérivation est à sens unique).
// Transition : tant que le secret SYNC_KEY existe encore sur ce Worker, l'ancien format (clé brute, envoyé par les
// appareils d'avant la v9.64.0) reste accepté ; une fois tous les appareils à jour, supprimer le secret SYNC_KEY de
// ce Worker (npx wrangler secret delete SYNC_KEY -c worker/wrangler-ai.toml) : l'ancien format est alors refusé.
function tokenAccepted(provided, env) {
  if (!provided) return false;
  if (env.AI_TOKEN && timingSafeEqual(provided, env.AI_TOKEN)) return true;
  return !!env.SYNC_KEY && timingSafeEqual(provided, env.SYNC_KEY);
}
function jsonError(status, message, headers) {
  return new Response(JSON.stringify({ error: { message } }), {
    status, headers: { ...headers, 'Content-Type': 'application/json' }
  });
}

async function handleRequest(request, env) {
    const requestOrigin = request.headers.get('Origin');
    const corsHeaders = {
      'Access-Control-Allow-Origin': isAllowedOrigin(requestOrigin) && requestOrigin ? requestOrigin : ALLOWED_ORIGIN,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Plume-Profile-Id',
      'Vary': 'Origin',
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders });
    }
    if (request.method !== 'POST') {
      return new Response('Method not allowed', { status: 405, headers: corsHeaders });
    }
    if (!isAllowedOrigin(requestOrigin)) {
      return jsonError(403, 'Origine non autorisée.', corsHeaders);
    }

    const auth = request.headers.get('Authorization') || '';
    const provided = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    if (!tokenAccepted(provided, env)) {
      return jsonError(401, "Clé de synchronisation requise pour utiliser l'IA.", corsHeaders);
    }

    const declaredLength = Number(request.headers.get('Content-Length') || 0);
    if (declaredLength > MAX_BODY_BYTES) {
      return jsonError(413, 'Demande trop volumineuse.', corsHeaders);
    }

    try {
      // Correctif (27/07/2026) : ai.js envoie un champ nommé `maxTokens`
      // (camelCase) ; le Worker doit relire ce même nom (pas `max_tokens`,
      // c'est le nom attendu par le fournisseur d'IA plus bas qui compte).
      const bodyText = await readBodyCapped(request, MAX_BODY_BYTES);
      if (bodyText === null) {
        return jsonError(413, 'Demande trop volumineuse.', corsHeaders);
      }
      let parsed;
      try { parsed = JSON.parse(bodyText); } catch (e) { return jsonError(400, 'Corps JSON invalide.', corsHeaders); }
      const { prompt } = parsed;
      if (!prompt || typeof prompt !== 'string') {
        return jsonError(400, 'prompt manquant', corsHeaders);
      }
      if (prompt.length > MAX_PROMPT_CHARS) {
        return jsonError(413, `prompt trop long (maximum ${MAX_PROMPT_CHARS} caractères).`, corsHeaders);
      }
      const requested = Math.floor(Number(parsed.maxTokens));
      const maxTokens = Number.isFinite(requested) && requested > 0
        ? Math.min(requested, MAX_OUTPUT_TOKENS)
        : DEFAULT_OUTPUT_TOKENS;

      // Correctif (11/09/2026) : bascule de Mistral vers Gemini (Google AI).
      // Mistral (mistral-small-latest) a un quota gratuit de seulement
      // 20 000 tokens/minute — vite épuisé par les prompts avec contexte
      // (chapitre, personnages, historique de chat), d'où un 429 "Rate
      // limit exceeded" systématique. Gemini offre 1 000 000 tokens/minute
      // en gratuit (15 requêtes/minute, 1500/jour), largement suffisant
      // pour un usage humain normal de l'app.
      // Correctif (11/09/2026, bis) : gemini-2.5-flash n'est plus proposé
      // aux nouvelles clés API ("no longer available to new users") —
      // gemini-3.6-flash est le modèle recommandé en remplacement.
      const model = env.AI_MODEL || DEFAULT_MODEL;
      const fallback = env.AI_MODEL_FALLBACK || DEFAULT_FALLBACK_MODEL;
      const models = fallback && fallback !== model ? [model, fallback] : [model];
      // Plafond quotidien par profil (voir l'en-tête de ce fichier) : le compteur est pris AVANT l'appel, rendu si l'appel échoue.
      const rawPid = request.headers.get('X-Plume-Profile-Id') || '';
      const pid = /^[A-Za-z0-9-]{1,80}$/.test(rawPid) ? rawPid : 'anon';
      const limit = Number(env.AI_DAILY_LIMIT) > 0 ? Number(env.AI_DAILY_LIMIT) : DEFAULT_DAILY_LIMIT;
      const quota = await takeDailyCall(env, pid, limit);
      if (!quota.ok) {
        await refundDailyCall(env, pid);
        return new Response(JSON.stringify({ error: { message: `Limite quotidienne d'appels IA atteinte pour ce profil (${limit}). Elle se renouvelle demain.`, code: 'daily-limit' } }), {
          status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Retry-After': '3600' }
        });
      }
      // Plafond global, pris seulement après celui du profil : un profil refusé ne consomme pas le quota commun.
      const globalLimit = Number(env.AI_DAILY_GLOBAL_LIMIT) > 0 ? Number(env.AI_DAILY_GLOBAL_LIMIT) : DEFAULT_GLOBAL_LIMIT;
      const total = await takeDailyCall(env, GLOBAL_PID, globalLimit);
      if (!total.ok) {
        await refundDailyCall(env, GLOBAL_PID);
        if (quota.counted) await refundDailyCall(env, pid);
        return new Response(JSON.stringify({ error: { message: `Limite quotidienne d'appels IA atteinte pour l'ensemble des profils (${globalLimit}). Elle se renouvelle demain.`, code: 'daily-limit' } }), {
          status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Retry-After': '3600' }
        });
      }
      const rendre = async () => {
        if (quota.counted) await refundDailyCall(env, pid);
        if (total.counted) await refundDailyCall(env, GLOBAL_PID);
      };
      let resp = null;
      for (let i = 0; i < models.length; i++) {
      resp = await callUpstream(
        `https://generativelanguage.googleapis.com/v1beta/models/${models[i]}:streamGenerateContent?alt=sse`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': env.GEMINI_API_KEY,
          },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            // Correctif (11/09/2026, quater puis quinquies) : le mode
            // "réflexion" de gemini-3.6-flash consomme une partie du budget
            // maxOutputTokens pour son raisonnement interne avant même de
            // produire la réponse visible — avec un budget serré (600
            // tokens pour "10 noms"), la réflexion épuisait presque tout,
            // ne laissant qu'un résultat tronqué. Première tentative avec
            // `thinkingBudget` (paramètre Gemini 2.5) → rejetée par le
            // modèle ("Request contains an invalid argument") : les
            // modèles Gemini 3.x utilisent `thinkingLevel` à la place, les
            // deux ne sont pas compatibles ensemble. "minimal" réduit la
            // réflexion au strict minimum (Plume n'en a pas besoin).
            generationConfig: { maxOutputTokens: maxTokens, thinkingConfig: { thinkingLevel: 'minimal' } },
          }),
        }
      );
      // Délai dépassé : pas de repli (le navigateur abandonne à 60 s). Sinon, repli seulement si le modèle est en cause.
      if (!resp || i === models.length - 1 || !FALLBACK_STATUSES.includes(resp.status)) break;
      logEvent({ evt: 'ai_repli', st: resp.status, vers: models[i + 1] });
      try { await resp.body?.cancel(); } catch (e) { /* corps déjà fermé */ }
      }

      if (!resp) {
        await rendre();
        return jsonError(504, "Le service IA ne répond pas (délai dépassé). Réessayez dans un instant.", corsHeaders);
      }
      if (!resp.ok) {
        await rendre(); // un appel refusé par le fournisseur ne compte pas dans le plafond
        // AUD-06-010 : le détail du fournisseur (quota, projet, configuration) n'est PLUS renvoyé au navigateur ;
        // il reste dans le journal (code seulement, voir logEvent). Message générique, 429 distingué pour l'utilisateur.
        const message = resp.status === 429
          ? 'Le service IA est momentanément saturé (quota atteint). Réessayez dans quelques minutes.'
          : `Le service IA a refusé la demande (code ${resp.status}).`;
        return new Response(JSON.stringify({ error: { message } }), {
          status: resp.status, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      }

      // Gemini renvoie son propre format de flux SSE (candidates[0].content.
      // parts[0].text par morceau). ai.js (callClaude, voir js/ai.js) attend
      // le format OpenAI-compatible utilisé par l'ancien relais Mistral
      // (choices[0].delta.content) — plutôt que de modifier ai.js (et donc
      // risquer de casser le chat/résumé/reformulation existants), on
      // traduit ici le flux Gemini vers ce même format au fil de l'eau.
      const decoder = new TextDecoder();
      const encoder = new TextEncoder();
      let buffer = '';
      const translate = new TransformStream({
        transform(chunk, controller) {
          buffer += decoder.decode(chunk, { stream: true });
          const lines = buffer.split('\n');
          // Dernière ligne potentiellement incomplète : gardée pour le prochain morceau.
          buffer = lines.pop();
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith('data:')) continue;
            const payload = trimmed.slice(5).trim();
            if (!payload) continue;
            try {
              const parsed = JSON.parse(payload);
              // Correctif (11/09/2026, ter) : gemini-3.6-flash a un mode
              // "réflexion" activé par défaut — le modèle envoie d'abord des
              // morceaux de raisonnement interne (part.thought === true,
              // ex: "(Wait, ...)") AVANT le texte de réponse final. On ne
              // relaie que les morceaux qui ne sont pas marqués "thought",
              // sinon ce raisonnement s'affichait à la place du résultat.
              const parts = parsed.candidates?.[0]?.content?.parts || [];
              let text = '';
              for (const part of parts) {
                if (part.thought) continue;
                if (part.text) text += part.text;
              }
              if (text) {
                const out = JSON.stringify({ choices: [{ delta: { content: text } }] });
                controller.enqueue(encoder.encode(`data: ${out}\n\n`));
              }
            } catch (e) { /* morceau JSON non exploitable (rare, coupure réseau) : ignoré */ }
          }
        },
        flush(controller) {
          controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        }
      });

      return new Response(resp.body.pipeThrough(translate), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' }
      });
    } catch (e) {
      return new Response(JSON.stringify({ error: { message: "Erreur interne du relais IA." } }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }
}

// v9.29.0 (audit AUD-01-016) — journal : code de réponse et durée seulement, jamais le texte envoyé à l'IA.
function logEvent(evt) { try { console.log(JSON.stringify(evt)); } catch (e) { /* sans effet */ } }
export default {
  async fetch(request, env) {
    const t0 = Date.now();
    try {
      const res = await handleRequest(request, env);
      logEvent({ evt: 'ai', m: request.method, st: res.status, ms: Date.now() - t0 });
      return res;
    } catch (e) {
      logEvent({ evt: 'ai', m: request.method, st: 'exception', ms: Date.now() - t0, err: String((e && e.message) || e).slice(0, 120) });
      throw e;
    }
  }
};
