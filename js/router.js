'use strict';
// SCHÉMA & VERSIONING : voir schema.js (extrait en v6.1.0 pour être testable
// indépendamment de l'app — tests/test-runner.html)

// ═══════════════════════════════════════════════════════
// VERSION AFFICHÉE (v7.22.3)
// Le numéro affiché en bas de l'écran était auparavant écrit en dur dans
// index.html — il n'a donc jamais été mis à jour au fil des versions et
// affichait encore "v7.20.0" plusieurs versions plus tard, faisant croire
// à tort que les déploiements n'arrivaient pas. Il est désormais alimenté
// depuis cette constante unique, remplie au chargement (voir window.onload).
//
// ⚠️ À CHAQUE NOUVELLE VERSION, deux endroits sont à mettre à jour :
//    1. APP_VERSION ci-dessous (numéro affiché à l'utilisateur)
//    2. la constante CACHE en haut de sw.js (force le rafraîchissement du
//       cache hors-ligne — sans ça, les navigateurs gardent l'ancien code)
// Les deux vivent dans des contextes séparés (page vs Service Worker), ils
// ne peuvent pas se partager une même variable.
// ═══════════════════════════════════════════════════════
const APP_VERSION = '10.5.1';

// ═══════════════════════════════════════════════════════
// INDEXEDDB
// ═══════════════════════════════════════════════════════
let idbStore = null;
// v7.21.0 — la base s'appelait techniquement "plume_v55" depuis le tout premier
// fichier du projet (résidu historique sans rapport avec la version actuelle,
// jamais renommé — voir README, section "Limites connues"). Renommée ici en
// "plume_epique". Pour ne perdre aucune donnée existante, migrateLegacyIdbIfNeeded()
// copie une seule fois, silencieusement, le contenu de l'ancienne base vers la
// nouvelle la toute première fois qu'un navigateur charge cette version — après
// quoi la nouvelle base n'est plus vide, et la migration ne se relance jamais.
// L'ancienne base n'est jamais supprimée automatiquement (aucune suppression de
// données utilisateur sans action explicite de sa part, cohérent avec la
// corbeille à 30 jours ailleurs dans l'app) ; elle devient simplement inutilisée.
const IDB_NAME = 'plume_epique';
const IDB_LEGACY_NAME = 'plume_v55';
async function migrateLegacyIdbIfNeeded() {
  if (!idbStore) return;
  if (await idbStore.count('data') > 0) return; // déjà des données sous le nouveau nom : rien à faire
  if (!indexedDB.databases) return; // navigateur trop ancien pour lister les bases : pas de migration à l'aveugle
  const existing = await indexedDB.databases();
  if (!existing.some(d => d.name === IDB_LEGACY_NAME)) return; // pas d'ancienne base : nouvel utilisateur
  let legacyDb;
  try {
    legacyDb = await idb.openDB(IDB_LEGACY_NAME, 1);
    const keys = await legacyDb.getAllKeys('data');
    for (const key of keys) {
      const value = await legacyDb.get('data', key);
      await idbStore.put('data', value, key);
    }
  } catch(e) { console.warn('Migration depuis l\'ancienne base IndexedDB impossible', e); }
  finally { if (legacyDb) legacyDb.close(); }
}
async function initIDB() {
  try {
    idbStore = await idb.openDB(IDB_NAME, 1, { upgrade(db) { db.createObjectStore('data'); } });
    await migrateLegacyIdbIfNeeded();
  }
  catch(e) { console.warn('IDB unavailable'); }
}
// v7.0.0 : persistData/loadData prennent désormais une clé de stockage
// explicite ('profiles' pour l'index, 'data_<id>' pour chaque profil,
// 'main' pour les anciennes données mono-profil à migrer).
//
// ═══════════════════════════════════════════════════════
// SYNCHRONISATION MULTI-APPAREILS (v7.22.0)
// Un Worker Cloudflare (voir worker/sync-worker.js, à déployer séparément —
// même principe que le Worker IA) sert de second point de stockage, à côté
// d'IndexedDB. Le contenu qui y transite reste chiffré côté client
// exactement comme avant : le Worker ne stocke que des blobs opaques, il ne
// voit jamais rien en clair.
//
// Fonctionnement :
//   - persistData() écrit en local ET pousse vers le Worker en arrière-plan
//     (jamais bloquant — hors-ligne, la copie locale suffit).
//   - loadData() renvoie la copie locale immédiatement si elle existe (donc
//     toujours rapide, y compris hors-ligne), tout en rafraîchissant le
//     cache local en arrière-plan pour la prochaine fois. Si RIEN n'existe
//     encore en local (tout premier accès à cette clé depuis cet appareil —
//     le cas d'un nouvel appareil), on attend la réponse du Worker avant de
//     renvoyer, sinon un nouvel appareil verrait "aucune donnée" au lieu de
//     son vrai contenu.
//
// Protégé par une "clé de synchronisation" propre à CET APPAREIL (pas au
// profil, ni au mot de passe d'un profil en particulier) — demandée une
// seule fois, voir renderSyncKeyGate() dans profiles.js. Sans cette clé
// (ou en mode hors-ligne explicite), l'app se comporte exactement comme
// avant cette version : 100% locale.
// ═══════════════════════════════════════════════════════
// ⚠️ Remplacez cette URL par celle de VOTRE Worker de synchronisation une
// fois déployé (voir worker/sync-worker.js) — sinon la synchronisation reste
// silencieusement inactive (échec réseau ignoré), l'app continue de
// fonctionner en local uniquement.
const SYNC_WORKER_URL = 'https://plume-epique-sync.air7841.workers.dev';

// ═══════════════════════════════════════════════════════
// DÉLAI MAXIMAL DES REQUÊTES RÉSEAU (v9.21.0, audit AUD-01-017)
// Aucune requête n'avait de durée maximale : un serveur lent ou un réseau
// instable pouvait laisser l'écran de connexion, la synchro ou une demande IA
// attendre indéfiniment. Le délai (`timeoutMs`, 30 s par défaut) porte sur
// l'obtention de la RÉPONSE : une fois les en-têtes reçus, un flux IA long
// n'est pas interrompu. En cas de dépassement, l'erreur est explicite et les
// appelants existants la traitent comme tout échec réseau (file de réessai).
// ═══════════════════════════════════════════════════════
const DEFAULT_FETCH_TIMEOUT_MS = 30000;
// v9.64.0 (audit AUD-06-023) — toute requête vers le Worker de synchro annonce la version du client
// (X-Plume-Client-Version) ; si le serveur exige une version minimale supérieure (426), l'utilisateur est invité à
// recharger la page pour installer la mise à jour. Un point d'entrée unique évite d'oublier l'en-tête sur un des
// sites d'appel (synchro, images, usage, vérification de clé).
let _clientTooOldShown = false, _profileLockedShown = false, _profileIndexRefusedShown = false;
// v9.65.0 (AUD-06-001) — jeton du profil connecté (voir Crypto.authToken), posé par openProfile().
let _profileToken = null;
// v9.65.1 : le serveur refuse une modification de la liste des profils (droits insuffisants) : on le dit, une fois.
function onProfileIndexRefused() {
  if (_profileIndexRefusedShown) return;
  _profileIndexRefusedShown = true;
  if (typeof toast === 'function') toast('Le serveur a refusé cette modification de profil (droits insuffisants). Rechargez la page ; si le problème persiste, reconnectez-vous.', 'error', { sticky: true });
}
// v9.68.0 : l'administrateur a supprimé ce profil (le serveur refuse toute écriture pour lui).
let _profileDeletedShown = false;
function onProfileDeleted() {
  if (_profileDeletedShown) return;
  _profileDeletedShown = true;
  if (typeof toast === 'function') toast('Ce profil a été supprimé par un administrateur : ses données ne sont plus synchronisées. Exportez ce dont vous avez besoin.', 'error', { sticky: true });
}
function onProfileLocked() {
  if (_profileLockedShown) return;
  _profileLockedShown = true;
  if (typeof toast === 'function') toast('Ce profil est protégé par un autre appareil déjà mis à jour : rechargez la page (Ctrl+F5) pour installer la dernière version de Plume.', 'error', { sticky: true });
}
function onClientTooOld() {
  if (_clientTooOldShown) return;
  _clientTooOldShown = true;
  if (typeof toast === 'function') toast('Cette version de Plume est trop ancienne pour la synchronisation : rechargez la page (Ctrl+F5) pour installer la mise à jour.', 'error', { sticky: true });
}
async function fetchWithTimeout(url, opts) {
  const { timeoutMs, bodyTimeout, bodyTimeoutMs, ...fetchOpts } = opts || {};
  const toSync = typeof SYNC_WORKER_URL !== 'undefined' && typeof url === 'string' && url.startsWith(SYNC_WORKER_URL);
  if (toSync) {
    fetchOpts.headers = { ...(fetchOpts.headers || {}), 'X-Plume-Client-Version': APP_VERSION };
    // Serrure par profil : le Worker ne regarde ces en-têtes que pour les clés d'un profil.
    if (_profileToken && typeof _currentProfileId !== 'undefined' && _currentProfileId) {
      fetchOpts.headers['X-Plume-Profile-Id'] = _currentProfileId;
      fetchOpts.headers['X-Plume-Profile-Token'] = _profileToken;
    }
  }
  const ms = timeoutMs || DEFAULT_FETCH_TIMEOUT_MS;
  if (typeof AbortController === 'undefined') return fetch(url, fetchOpts);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const resp = await fetch(url, { ...fetchOpts, signal: controller.signal });
    if (bodyTimeout) {
      // v9.72.0 (audit AUD-07-020) — le minuteur ci-dessous s'arrête à la réception des EN-TÊTES : si la connexion
      // se figeait ensuite, resp.json() restait en attente indéfiniment. Sur demande (bodyTimeout), un second délai
      // (bodyTimeoutMs, 40 s par défaut) court jusqu'à la fin de la lecture du corps. Réservé aux lectures complètes :
      // jamais pour les flux (IA en continu), dont la durée n'est pas bornée par construction.
      const ms2 = bodyTimeoutMs || 40000;
      const t2 = setTimeout(() => controller.abort(), ms2);
      resp.__cancelBodyTimer = () => clearTimeout(t2);
      for (const m of ['json', 'text', 'blob', 'arrayBuffer']) {
        const orig = resp[m].bind(resp);
        resp[m] = () => orig().then(
          v => { clearTimeout(t2); return v; },
          e => { clearTimeout(t2); throw (e && e.name === 'AbortError') ? new Error('Délai dépassé (' + Math.round(ms2 / 1000) + ' s) : la réponse du serveur ne se termine pas.') : e; }
        );
      }
    }
    if (toSync && resp.status === 426) onClientTooOld();
    if (toSync && resp.status === 403) {
      try { const j = await resp.clone().json(); if (j && j.error && j.error.code === 'profile-deleted') onProfileDeleted(); else if (j && j.error && j.error.code === 'profile-token') onProfileLocked(); else if (j && j.error && j.error.code === 'profile-index') onProfileIndexRefused(); } catch (e) { /* corps illisible : aucun message */ }
    }
    return resp;
  } catch (e) {
    if (e && e.name === 'AbortError') throw new Error('Délai dépassé (' + Math.round(ms / 1000) + ' s) : le serveur ne répond pas.');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

function getSyncKey() { return localStorage.getItem('plume_sync_key') || ''; }
function setSyncKey(key) { localStorage.setItem('plume_sync_key', key); localStorage.removeItem('plume_sync_skipped'); }
function isSyncSkipped() { return localStorage.getItem('plume_sync_skipped') === '1'; }
function setSyncSkipped() { localStorage.setItem('plume_sync_skipped', '1'); }
// Utilisé au tout premier chargement de l'app (voir window.onload plus bas) :
// faut-il montrer l'écran de saisie de la clé avant même l'écran de connexion ?
function needsSyncKeySetup() { return !getSyncKey() && !isSyncSkipped(); }

// v7.25.0 — Visibilité de la synchronisation : jusqu'ici, un échec de
// syncPush()/syncPull() (Worker injoignable, hors-ligne...) était avalé en
// silence (aucune perte de données pour autant : la copie locale reste la
// source de vérité, réessayée à la prochaine écriture) mais l'utilisateur
// n'avait aucun moyen de le savoir. On mémorise ici la dernière tentative
// (succès ou échec + horodatage), consultable via getLastSyncStatus() —
// affiché dans le panneau "💾 Système" (voir library.js).
// `ok: null` = aucune tentative depuis l'ouverture de cette page (device
// hors-ligne, ou clé de sync non configurée).
let _lastSyncStatus = { ok: null, ts: null };
function getLastSyncStatus() { return _lastSyncStatus; }
// v7.36.0 (ergonomie) — setter centralisé : toute mise à jour du statut de
// synchro rafraîchit aussi le point de couleur du bandeau du bas, sans
// avoir à ajouter cet appel à chaque site d'écriture individuellement.
function setLastSyncStatus(ok) {
  _lastSyncStatus = { ok, ts: Date.now() };
  if (typeof renderSyncDot === 'function') renderSyncDot();
}
// v7.36.0 (ergonomie) — reflète l'état de la dernière synchro dans un petit
// point discret du bandeau du bas, sans avoir à ouvrir le panneau Système :
// gris = pas de clé de synchro configurée sur cet appareil, vert = dernière
// tentative réussie, rouge = dernière tentative échouée.
function renderSyncDot() {
  const dot = document.getElementById('sync-status-dot');
  const label = document.getElementById('sync-status-label');
  if (!dot) return;
  dot.classList.remove('sync-ok','sync-warn','sync-error');
  if (!getSyncKey()) { label.textContent = 'Local seulement'; dot.title = 'Synchro multi-appareils non configurée : ce projet reste sur cet appareil'; return; }
  const status = getLastSyncStatus();
  // v9.53.1 — « Synchronisé » = le dernier échange réseau a réussi, PAS « tout est parti » : l'envoi
  // d'un manuscrit est différé (1 min sans frappe, voir scheduleSyncPush). Tant qu'il reste des
  // clés en file, on le dit — sinon on passait sur l'autre appareil en croyant tout envoyé.
  // Une clé en pause de conflit n'attend pas d'envoi : elle attend un arbitrage (indicateur de conflit à part).
  const enAttente = getPendingSyncKeys().filter(k => !isConflictPaused(k)).length;
  if (status.ok !== false && enAttente > 0) {
    dot.classList.add('sync-warn');
    label.innerHTML = icon('clock') + ' En attente d\'envoi';
    dot.title = 'Pas encore envoyé au serveur (' + enAttente + ' élément' + (enAttente > 1 ? 's' : '') + ') : l\'envoi part après une minute sans frappe, ou en quittant le projet.';
    return;
  }
  if (status.ok === null) { label.textContent = ''; dot.title = 'Aucune synchro tentée depuis l\'ouverture de la page'; return; }
  if (status.ok) { dot.classList.add('sync-ok'); label.innerHTML = icon('cloud') + ' Synchronisé'; dot.title = 'Dernière synchro réussie, rien en attente d\'envoi'; }
  else { dot.classList.add('sync-error'); label.innerHTML = icon('triangle-alert') + ' Échec de synchro'; dot.title = 'Dernière tentative de synchro échouée — réessai automatique à la prochaine sauvegarde'; }
}

// Vérifie une clé auprès du Worker sans rien lire ni écrire de réel (clé
// technique réservée "__ping__", voir worker/sync-worker.js) — utilisé par
// le bouton "Vérifier" de l'écran de configuration.
async function verifySyncKey(key) {
  try {
    const resp = await fetchWithTimeout(SYNC_WORKER_URL + '?key=__ping__', { headers: { 'Authorization': 'Bearer ' + key }, timeoutMs: 8000 });
    return resp.ok;
  } catch(e) { return false; }
}
// v7.27.0 — Détection de conflit multi-appareils : jusqu'ici, syncPush()
// écrasait toujours aveuglément la version distante, y compris si un AUTRE
// appareil avait poussé une modification entre-temps (dernier écrivain gagne,
// en silence — perte de texte possible sans aucun avertissement). On garde
// désormais localement une empreinte (SHA-256) de la dernière version
// distante connue pour chaque clé. Avant d'écraser, on récupère la version
// distante réelle : si son empreinte a changé depuis notre dernier passage
// ET qu'elle diffère aussi de ce qu'on s'apprête à écrire, un autre appareil
// a écrit entre-temps → on sauvegarde cette version distante localement
// (jamais perdue) avant de l'écraser, et on prévient l'utilisateur.
// Volontairement PAS de fusion automatique ni d'écran de résolution (hors
// scope pour un usage familial où ce cas est rare) — juste : rien ne
// disparaît jamais en silence.
async function sha256Hex(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}
function getKnownRemoteHash(key) { return localStorage.getItem('plume_synchash_' + key); }
function setKnownRemoteHash(key, hash) { localStorage.setItem('plume_synchash_' + key, hash); }

// ═══════════════════════════════════════════════════════
// EMPREINTE DE CONTENU (v9.3.0)
//
// Problème résolu : Crypto.encrypt() tire un sel et un IV ALÉATOIRES à chaque
// appel — le même texte produit donc un chiffré différent à chaque sauvegarde.
// Comparer deux enveloppes chiffrées ne permet donc PAS de savoir si le
// contenu a réellement changé, ce qui obligeait la synchronisation à traiter
// toute divergence apparente comme un conflit, et l'empêchait de distinguer
// « je suis simplement en retard » de « nous avons tous les deux modifié ».
//
// On joint désormais à chaque enveloppe une empreinte du contenu EN CLAIR.
// Elle est dérivée avec la clé de données du profil (_dataKey) : deux
// appareils du même profil obtiennent la même empreinte pour le même texte,
// mais le serveur, qui n'a pas cette clé, ne peut rien en déduire — le
// chiffrement reste "zero-knowledge".
// ═══════════════════════════════════════════════════════
async function contentFingerprint(plaintext) {
  return await sha256Hex((_dataKey || '') + '\u0000' + plaintext);
}
// Fabrique l'enveloppe stockée/synchronisée d'un contenu chiffré. Point de
// passage UNIQUE : toute création d'enveloppe doit passer par ici, sinon
// l'empreinte manque et la synchronisation retombe en mode prudent.
async function makeEncryptedEnvelope(plaintext) {
  const env = {
    _enc: true,
    data: await Crypto.encryptData(plaintext, _dataKey),
    _fp: await contentFingerprint(plaintext),
    _ts: Date.now()
  };
  // v9.52.1 — empreinte « cœur » : voir coreFingerprint().
  const cfp = await coreFingerprint(plaintext);
  if (cfp) env._cfp = cfp;
  return env;
}
// ═══════════════════════════════════════════════════════
// EMPREINTE « CŒUR » (v9.52.1) — faux conflits à deux appareils
//
// Problème : _fp couvre le manuscrit ENTIER. Or l'application y écrit seule,
// sans que l'auteur ait touché au texte : instantané automatique de l'historique
// toutes les 5 min (snapshots.js), dernière position du curseur, statistiques
// d'écriture. Un appareil resté ouvert voyait donc son _fp changer, et si
// l'autre appareil avait écrit entre-temps, l'arbitrage concluait « modifié des
// deux côtés » — faux conflit, clé mise en pause, alors que rien d'utile n'avait
// changé ici (reproduit en test local le 2026-10-09).
//
// Remède : une seconde empreinte, calculée SANS ces champs dérivés, ne sert qu'à
// départager les verdicts (classifySyncDivergence). Tout ce que l'auteur écrit
// (texte, titres, personnages, plan…) y reste : un vrai conflit reste un conflit.
// ⚠️ Ne retirer ici QUE des données régénérables ; en ajouter une vraie donnée
// d'auteur ferait écraser son travail en silence (cf. incident v8.1.0).
// ═══════════════════════════════════════════════════════
// v9.53.2 — apparence (thème, palette, police) : propre à l'APPAREIL depuis la v9.48.0, mais réécrite dans le
// manuscrit à chaque ouverture par syncDbAppearanceFromPrefs() (notifications.js). Deux appareils aux
// préférences différentes se renvoyaient donc un « changement de cœur » à chaque ouverture, sans que personne
// ait écrit : faux conflit « modifié sur les deux appareils ». Régénérable depuis les préférences locales.
const SYNC_DERIVED_FIELDS = ['history', 'lastPosition', 'sessionStats', 'dayStart', 'hourlyActivity', 'hourlyDays', 'activeDays',
  'darkMode', 'paperMode', 'accentPalette', 'editorFont'];
function stableStringify(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(stableStringify).join(',') + ']';
  return '{' + Object.keys(v).sort().filter(k => v[k] !== undefined)
    .map(k => JSON.stringify(k) + ':' + stableStringify(v[k])).join(',') + '}';
}
// Renvoie null si le clair n'est pas un objet JSON (l'appelant retombe alors
// sur l'empreinte complète, comportement d'avant la v9.52.1).
async function coreFingerprint(plaintext) {
  let obj;
  try { obj = JSON.parse(plaintext); } catch(e) { return null; }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  for (const f of SYNC_DERIVED_FIELDS) delete obj[f];
  return await sha256Hex((_dataKey || '') + '' + stableStringify(obj));
}
// Pendant de valueFingerprint() pour l'empreinte cœur. Enveloppe ancienne (sans
// _cfp) : déchiffrée puis recalculée. Null si impossible → repli prudent.
async function valueCoreFingerprint(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object' || !value._enc) return null;
  if (value._cfp) return value._cfp;
  if (!_dataKey || !value.data) return null;
  try {
    const plain = await Crypto.decrypt(value.data, _dataKey);
    if (plain === null) return null;
    return await coreFingerprint(plain);
  } catch(e) { return null; }
}
// Empreinte comparable d'une valeur synchronisée, quelle qu'elle soit :
//  • enveloppe récente          → _fp joint (aucun déchiffrement nécessaire) ;
//  • enveloppe ancienne         → déchiffrée puis empreinte recalculée
//                                 (compatibilité avec l'existant) ;
//  • clé non chiffrée           → empreinte du JSON (doclist, index profils).
// Renvoie null si l'empreinte ne peut pas être établie (clé de profil absente,
// déchiffrement impossible) : l'appelant traite alors le cas avec prudence.
async function valueFingerprint(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'object' && value._enc) {
    if (value._fp) return value._fp;
    if (!_dataKey || !value.data) return null;
    try {
      const plain = await Crypto.decrypt(value.data, _dataKey);
      if (plain === null) return null;
      return await contentFingerprint(plain);
    } catch(e) { return null; }
  }
  try { return await sha256Hex(JSON.stringify(value)); } catch(e) { return null; }
}
// Empreinte du contenu tel qu'il était à la dernière synchronisation RÉUSSIE
// avec le serveur — la "base commune" des deux appareils. C'est elle qui
// permet de répondre à la seule question qui compte lors d'un refus : qui, de
// nous deux, a réellement modifié quelque chose depuis cette base ?
function getKnownRemoteFp(key) { return localStorage.getItem('plume_syncfp_' + key); }
function setKnownRemoteFp(key, fp) { if (fp) localStorage.setItem('plume_syncfp_' + key, fp); }
// v9.52.1 — base commune au sens « cœur » (voir coreFingerprint). Toujours posée
// avec la précédente ; absente avant la mise à jour → repli sur l'empreinte complète.
function getKnownRemoteCoreFp(key) { return localStorage.getItem('plume_synccfp_' + key); }
async function rememberRemoteBase(key, value) {
  setKnownRemoteFp(key, await valueFingerprint(value));
  const cfp = await valueCoreFingerprint(value);
  if (cfp) localStorage.setItem('plume_synccfp_' + key, cfp);
  else localStorage.removeItem('plume_synccfp_' + key);
}
// v9.53.1 — La base commune (et le « hash connu ») ne se posent QUE lorsque cet
// appareil et le serveur détiennent réellement la même chose : après un envoi
// accepté (syncPush) ou après avoir ADOPTÉ une version distante en local.
// Avant, syncPull() les posait à chaque simple lecture : un rafraîchissement
// d'arrière-plan qui n'adoptait pas la version distante (copie locale non
// confirmée, envoi en vol…) laissait pourtant la « base » = version de l'autre
// appareil, et l'arbitrage suivant concluait « seul le distant n'a pas bougé »
// (local-only) → notre copie périmée repartait et écrasait son travail.
async function markRemoteAdopted(key, value) {
  setKnownRemoteHash(key, await sha256Hex(JSON.stringify(value)));
  await rememberRemoteBase(key, value);
}

// ═══════════════════════════════════════════════════════
// ARBITRAGE D'UN REFUS SERVEUR (v9.3.0)
//
// Remplace le comportement précédent, qui repoussait TOUJOURS la version
// locale après un refus — neutralisant complètement la protection du serveur
// et faisant gagner le dernier appareil connecté, même quand son contenu
// était le plus ancien (bug rapporté le 29/07/2026 : un manuscrit enrichi sur
// un appareil revenait systématiquement à sa version courte).
//
// Quatre verdicts possibles :
//   'identical'   → même contenu des deux côtés (seul le chiffrement diffère)
//   'remote-only' → seul l'autre appareil a modifié : nous étions en retard
//   'local-only'  → seul cet appareil a modifié : notre version fait autorité
//   'both'        → les deux ont modifié depuis la base commune : vrai conflit
// ═══════════════════════════════════════════════════════
async function classifySyncDivergence(localValue, remoteValue, baseFp, baseCoreFp) {
  const localFp = await valueFingerprint(localValue);
  const remoteFp = await valueFingerprint(remoteValue);
  if (localFp && remoteFp && localFp === remoteFp) return 'identical';
  // Sans empreinte exploitable ou sans base commune connue, on ne peut rien
  // affirmer : on traite comme un vrai conflit plutôt que de risquer d'écraser
  // le travail de quelqu'un.
  if (!localFp || !remoteFp || !baseFp) return 'both';
  if (localFp === baseFp) return 'remote-only';
  if (remoteFp === baseFp) return 'local-only';
  // v9.52.1 — les empreintes complètes divergent des deux côtés : ce n'est un
  // vrai conflit que si le CŒUR a changé des deux côtés (voir coreFingerprint).
  if (baseCoreFp) {
    const localCore = await valueCoreFingerprint(localValue);
    const remoteCore = await valueCoreFingerprint(remoteValue);
    if (localCore && remoteCore) {
      if (localCore === baseCoreFp) return 'remote-only';
      if (remoteCore === baseCoreFp) return 'local-only';
      if (localCore === remoteCore) return 'identical';
    }
  }
  return 'both';
}

// ═══════════════════════════════════════════════════════
// MISE EN PAUSE D'UNE CLÉ EN CONFLIT (v9.3.0)
//
// Tant qu'un vrai conflit n'est pas tranché par l'utilisateur, cette clé ne
// doit plus être poussée : sinon notre version partirait quand même et
// écraserait celle de l'autre appareil pendant la réflexion — exactement ce
// qu'on cherche à éviter. Les AUTRES manuscrits continuent de se synchroniser
// normalement. Persisté : la pause survit à un rechargement de la page.
// ═══════════════════════════════════════════════════════
// v9.53.1 — Cette clé est-elle celle du manuscrit actuellement ouvert dans
// l'éditeur ? Et, si oui, l'éditeur détient-il des données que la copie locale
// n'a pas (frappes en attente d'enregistrement) ou ne sait-il pas se recharger
// (roman graphique) ? Dans ce cas, aucune version distante ne doit être adoptée
// en arrière-plan : l'éditeur resterait sur l'ancien contenu et son prochain
// enregistrement écraserait en silence le travail de l'autre appareil.
function isOpenDocumentKey(key) {
  if (typeof _currentDocumentId === 'undefined' || !_currentDocumentId || !_currentProfileId) return false;
  if (typeof document !== 'undefined' && document.body && document.body.classList.contains('library-mode')) return false;
  return key === 'doc_' + _currentProfileId + '_' + _currentDocumentId;
}
// « L'auteur a-t-il écrit quelque chose dans l'éditeur depuis le chargement ? » ne se lit pas dans
// _unsavedChanges : à l'ouverture, initApp() arme lui-même un enregistrement différé (historique,
// instantané d'ouverture) alors que rien n'a été tapé. On compare donc l'empreinte « cœur » du manuscrit
// en mémoire (sans history, lastPosition… voir coreFingerprint) à celle prise juste après son chargement.
let _openBaselinePromise = null;
function memoryCoreFingerprint() {
  if (typeof flushCurrentChapter === 'function') { try { flushCurrentChapter(); } catch(e) { /* pas d'éditeur affiché */ } }
  const payload = { ...db }; delete payload.cloudToken;
  return coreFingerprint(JSON.stringify(payload)); // JSON.stringify est synchrone : l'instantané est pris tout de suite
}
// À appeler dès que `db` vient d'être posé (ouverture, création, rechargement après adoption).
function markOpenDocumentBaseline() {
  _openBaselinePromise = memoryCoreFingerprint();
  return _openBaselinePromise;
}
async function isOpenDocumentProtected(key) {
  if (!isOpenDocumentKey(key)) return false;
  if (db && docTypeOf(db).protectedFromHotReload) return true; // ex. éditeur du roman graphique : pas de rechargement à chaud
  if (!_openBaselinePromise) return true;                  // chargement non repéré : prudence
  try {
    const baseline = await _openBaselinePromise;
    const now = await memoryCoreFingerprint();
    return !baseline || !now || now !== baseline;
  } catch(e) { return true; }
}

function getConflictPausedKeys() {
  try { const v = JSON.parse(localStorage.getItem('plume_conflict_paused') || '[]'); return Array.isArray(v) ? v : []; }
  catch(e) { return []; }
}
function isConflictPaused(key) { return getConflictPausedKeys().includes(key); }
function addConflictPausedKey(key) {
  const keys = new Set(getConflictPausedKeys());
  keys.add(key);
  localStorage.setItem('plume_conflict_paused', JSON.stringify([...keys]));
}
function removeConflictPausedKey(key) {
  const keys = new Set(getConflictPausedKeys());
  keys.delete(key);
  localStorage.setItem('plume_conflict_paused', JSON.stringify([...keys]));
}

// ═══════════════════════════════════════════════════════
// FUSION DE L'INDEX DES MANUSCRITS (v9.3.0)
//
// Même principe que mergeProfilesIndex : cet index (titres, nombre de mots,
// date de modification affichés dans la bibliothèque) était jusqu'ici écrasé
// en bloc par l'appareil qui écrivait en dernier. Un appareil en retard
// réimposait donc ses anciens compteurs — c'est ce qui rendait l'écart de
// nombre de mots visible dès la bibliothèque, avant même d'ouvrir le texte.
// Aucun manuscrit ne peut disparaître par fusion ; pour un même manuscrit,
// l'entrée la plus récemment modifiée l'emporte.
// ═══════════════════════════════════════════════════════
// v9.26.0 (audit AUD-01-008) — SUPPRESSIONS : l'index porte désormais une liste
// `deleted` ([{ id, at }], « pierres tombales »). Sans elle, la fusion ne
// savait qu'AJOUTER : un manuscrit supprimé sur un appareil revenait de
// l'autre, en entrée fantôme (donnée supprimée, entrée impossible à retirer).
// Une pierre tombale l'emporte sur toute entrée de même id ; elle est
// conservée DOC_TOMBSTONE_TTL_MS (un appareil resté hors ligne moins longtemps
// l'apprendra) puis oubliée.
// mergeTombstones() et DOC_TOMBSTONE_TTL_MS : voir schema.js (v9.39.0, partagés avec la corbeille et les profils)
function mergeDocList(local, remote) {
  if (!remote || !Array.isArray(remote.documents)) return local;
  if (!local || !Array.isArray(local.documents)) return remote;
  const now = Date.now();
  const deleted = mergeTombstones(local.deleted, remote.deleted, now);
  const gone = new Set(deleted.map(t => t.id));
  const byId = new Map();
  for (const d of remote.documents) if (d && d.id && !gone.has(d.id)) byId.set(d.id, d);
  for (const d of local.documents) {
    if (!d || !d.id || gone.has(d.id)) continue;
    const other = byId.get(d.id);
    if (!other) { byId.set(d.id, d); continue; }
    byId.set(d.id, (d.lastModified || 0) >= (other.lastModified || 0) ? d : other);
  }
  return { ...remote, documents: Array.from(byId.values()), deleted };
}
// Efface la copie LOCALE des manuscrits supprimés ailleurs (pierres tombales
// reçues). Jamais le manuscrit actuellement ouvert (on ne retire pas le tapis
// sous l'utilisateur : il sera purgé à la prochaine fusion). Écriture locale
// seulement : le serveur a déjà reçu la suppression de l'appareil d'origine.
async function purgeTombstonedDocs(listKey, list) {
  try {
    if (!list || !Array.isArray(list.deleted) || !list.deleted.length || !isDocListKey(listKey)) return false;
    const pid = listKey.slice('doclist_'.length);
    let purged = false;
    for (const t of list.deleted) {
      if (typeof _currentDocumentId !== 'undefined' && _currentDocumentId === t.id) continue;
      const dk = 'doc_' + pid + '_' + t.id;
      const existing = await readLocalOnly(dk);
      if (existing === undefined || existing === null) continue;
      await writeLocalOnly(dk, null);
      removePendingSyncKey(dk); removeConflictPausedKey(dk);
      clearTimeout(_pushDebounceTimers[dk]); delete _pushDebounceTimers[dk]; delete _pendingSince[dk]; delete _pendingPayload[dk];
      if (typeof cleanupDocumentSideData === 'function') { try { await cleanupDocumentSideData(pid, t.id, { localOnly: true }); } catch (e) { /* best effort */ } }
      purged = true;
    }
    if (purged && typeof onRemoteVersionAdopted === 'function') onRemoteVersionAdopted(listKey);
    return purged;
  } catch (e) { return false; }
}
function isDocListKey(key) { return typeof key === 'string' && key.startsWith('doclist_'); }

// ═══════════════════════════════════════════════════════
// NUMÉRO DE VERSION PAR CLÉ (v8.1.0)
//
// Incident du 27/07/2026 (perte de tous les profils sauf un, sur tous les
// appareils simultanément). Cause racine : la synchronisation ne savait
// comparer que « identique » ou « différent », jamais « plus récent » ou
// « plus ancien ». Deux conséquences, toutes deux constatées :
//
//   1. syncPushEntireLibrary() (appelée à CHAQUE connexion, y compris les
//      connexions automatiques via « rester connecté ») repoussait la copie
//      locale de l'index des profils. Sur un appareil resté en arrière, ça
//      écrasait la version à jour du serveur — donc celle de tous les autres
//      appareils.
//   2. Cette écriture locale incrémentait _localWriteVersion, ce qui
//      ANNULAIT la mise à jour entrante que loadData() était justement en
//      train de récupérer. L'appareil en retard ne pouvait donc même pas
//      apprendre qu'il était en retard : il restait périmé indéfiniment tout
//      en imposant sa version périmée aux autres.
//
// Le serveur attribue désormais à chaque clé un numéro de version croissant
// (voir worker/sync-worker.js). On mémorise ici, PAR CLÉ et de façon
// persistante, le numéro correspondant à la copie locale actuelle :
//   - toute écriture annonce ce numéro ; le serveur la refuse (409) s'il
//     détient déjà plus récent → un appareil en retard ne peut plus écraser ;
//   - toute lecture n'est appliquée en local que si son numéro est
//     STRICTEMENT supérieur au nôtre → une réponse périmée ne peut plus
//     écraser une copie locale plus récente.
// ═══════════════════════════════════════════════════════
function getSyncVersion(key) {
  const v = parseInt(localStorage.getItem('plume_syncver_' + key), 10);
  return Number.isInteger(v) && v >= 0 ? v : 0;
}
function setSyncVersion(key, v) {
  if (Number.isInteger(v) && v >= 0) localStorage.setItem('plume_syncver_' + key, String(v));
}
// Lit le numéro de version renvoyé par le Worker. Renvoie null si l'en-tête
// est absent (Worker pas encore redéployé en v8.1.0, ou en-tête masqué par
// une règle CORS) : l'appelant traite alors la réponse comme non arbitrable
// et, par prudence, ne remplace rien en local.
function readVersionHeader(resp) {
  const raw = resp.headers.get('X-Plume-Version');
  if (raw === null) return null;
  const v = parseInt(raw, 10);
  return Number.isInteger(v) && v >= 0 ? v : null;
}

// ═══════════════════════════════════════════════════════
// GARDE-FOU : L'INDEX DES PROFILS NE PEUT JAMAIS RÉTRÉCIR (v8.1.0)
//
// Deuxième filet, indépendant du numéro de version ci-dessus : même si une
// version périmée franchissait tous les contrôles (cohérence différée de KV
// entre deux continents, bug futur, régression...), un profil présent en
// local ne doit JAMAIS disparaître à cause d'une synchronisation. Une
// version entrante ne peut donc qu'AJOUTER ou METTRE À JOUR des profils,
// jamais en retirer.
//
// La suppression volontaire d'un profil (deleteProfile, profiles.js) reste
// possible : elle écrit en local puis pousse, et c'est cette version-là qui
// fait autorité. Le seul effet de bord acceptable est qu'un profil supprimé
// pendant qu'un autre appareil était hors ligne puisse réapparaître à son
// retour — un profil en trop se resupprime en trois clics, un profil perdu
// ne se récupère pas.
// ═══════════════════════════════════════════════════════
// v9.39.0 (audit AUD-02-015) — SUPPRESSION DE PROFIL : l'index porte désormais une liste `deletedProfiles`
// ([{ id, at }], pierres tombales, comme `deleted` pour les manuscrits). Un profil supprimé volontairement par
// un administrateur ne réapparaît plus quand un autre appareil renvoie sa copie ; sans pierre tombale, la règle
// ci-dessus (rien ne disparaît par synchronisation) reste intacte. Seule une suppression volontaire en crée une.
function mergeProfilesIndex(local, remote) {
  if (!remote || !Array.isArray(remote.profiles)) return local;
  if (!local || !Array.isArray(local.profiles)) return remote;
  const deleted = mergeTombstones(local.deletedProfiles, remote.deletedProfiles, Date.now());
  const gone = new Set(deleted.map(t => t.id));
  const merged = remote.profiles.filter(p => !(p && gone.has(p.id)));
  const seen = new Set(merged.map(p => p && p.id));
  for (const p of local.profiles) {
    if (p && !seen.has(p.id) && !gone.has(p.id)) { merged.push(p); seen.add(p.id); }
  }
  const out = { ...remote, profiles: merged };
  if (deleted.length) out.deletedProfiles = deleted;
  return out;
}
// Efface la copie LOCALE des profils supprimés ailleurs (pierres tombales reçues) : liste de manuscrits,
// manuscrits, historiques de chat, réglages, sauvegardes de conflit. Écriture locale seulement. Jamais le profil
// actuellement ouvert (il sera purgé au prochain démarrage, une fois la session fermée).
async function purgeTombstonedProfiles(index) {
  try {
    if (!index || !Array.isArray(index.deletedProfiles) || !index.deletedProfiles.length) return false;
    let purged = false;
    for (const t of index.deletedProfiles) {
      if (typeof _currentProfileId !== 'undefined' && _currentProfileId === t.id) continue;
      const pid = t.id;
      const prefixes = ['doclist_' + pid, 'data_' + pid, 'libsettings_' + pid, 'doc_' + pid + '_', 'aichat_' + pid + '_', 'conflict_doc_' + pid + '_'];
      let keys = [];
      if (idbStore) keys = (await idbStore.getAllKeys('data')).filter(k => typeof k === 'string' && prefixes.some(p => k === p || k.startsWith(p)));
      else keys = Object.keys(localStorage).filter(k => k.startsWith('plume_') && prefixes.some(p => k.slice('plume_'.length).startsWith(p))).map(k => k.slice('plume_'.length));
      // Images locales des manuscrits de ce profil, avant d'oublier la liste.
      const listKey = 'doclist_' + pid;
      const list = keys.includes(listKey) ? await readLocalOnly(listKey) : null;
      if (list && Array.isArray(list.documents) && typeof deleteAllGraphicImagesForDocument === 'function') {
        for (const d of list.documents) { try { await deleteAllGraphicImagesForDocument(d.id, { localOnly: true, profileId: pid }); } catch (e) { /* best effort */ } }
      }
      for (const k of keys) {
        await writeLocalOnly(k, null);
        removePendingSyncKey(k); removeConflictPausedKey(k);
        clearTimeout(_pushDebounceTimers[k]); delete _pushDebounceTimers[k]; delete _pendingSince[k]; delete _pendingPayload[k];
        purged = true;
      }
    }
    return purged;
  } catch (e) { return false; }
}
// Sauvegarde locale uniquement (ne relance pas syncPush, sans quoi on
// boucle) — utilisée pour ne jamais perdre la version distante écrasée.
async function persistConflictBackup(key, payload) {
  try {
    // v9.2.1 — Avant la correction ci-dessus, une seule séquence de conflit
    // pouvait produire plusieurs sauvegardes strictement identiques (une par
    // tentative ratée). On évite désormais de dupliquer une sauvegarde dont
    // le contenu est déjà identique à la plus récente existante pour cette clé.
    const prefix = 'conflict_' + key + '_';
    const body = JSON.stringify(payload);
    let existingKeys = [];
    if (idbStore) existingKeys = (await idbStore.getAllKeys('data')).filter(k => typeof k === 'string' && k.startsWith(prefix));
    else existingKeys = Object.keys(localStorage).filter(k => k.startsWith('plume_' + prefix)).map(k => k.slice('plume_'.length));
    if (existingKeys.length) {
      const mostRecentKey = existingKeys.sort().slice(-1)[0];
      const existing = idbStore ? await idbStore.get('data', mostRecentKey) : JSON.parse(localStorage.getItem('plume_' + mostRecentKey));
      if (JSON.stringify(existing) === body) return; // déjà sauvegardé, rien à dupliquer
    }
    const backupKey = prefix + Date.now();
    if (idbStore) await idbStore.put('data', payload, backupKey);
    else localStorage.setItem('plume_' + backupKey, body);
  } catch(e) { /* la sauvegarde de secours elle-même ne doit jamais faire planter la sync normale */ }
}

// Écriture strictement locale, sans repasser par persistData() : utilisée
// pendant la réconciliation d'un conflit (ci-dessous), où déclencher un
// nouvel envoi depuis l'intérieur d'un envoi provoquerait une récursion.
async function writeLocalOnly(key, payload) {
  if (idbStore) await idbStore.put('data', payload, key);
  else if (payload === null) localStorage.removeItem('plume_' + key);
  else localStorage.setItem('plume_' + key, JSON.stringify(payload));
}

// Nombre maximal de réconciliations enchaînées pour une même écriture. Au-delà,
// on abandonne et on laisse la file de nouvelles tentatives reprendre la main :
// mieux vaut un envoi différé qu'une boucle infinie si un autre appareil écrit
// en rafale sur la même clé.
const SYNC_MAX_CONFLICT_RETRIES = 3;
// v9.71.0 (audit AUD-07-001) — le serveur refuse une écriture de plus de 20 Mio (413) ; le client abandonnait alors
// l'envoi SANS RIEN DIRE (console.warn) : la copie distante s'arrêtait en silence. On teste la taille avant d'envoyer
// (inutile de téléverser 20 Mo pour un refus certain) et on prévient, une seule fois par manuscrit et par session.
const SYNC_MAX_BODY_CHARS = 19 * 1024 * 1024;
// v9.72.0 (audit AUD-07-012) — délai d'envoi PROPORTIONNEL à la taille : 30 s + 10 s par Mo. Un délai fixe de 30 s
// interdisait à tout envoi de plus de ~1,7 Mbit/s·30 s (≈ 6 Mo sur une liaison montante de 1,7 Mbit/s) d'aboutir, avec
// reprise éternelle depuis zéro.
function syncPushTimeoutMs(bodyChars) { return 30000 + Math.ceil((bodyChars || 0) / 1048576) * 10000; }
const _tooLargeWarned = {};
function notifySyncTooLarge(key) {
  removePendingSyncKey(key);
  setLastSyncStatus(false);
  console.warn('Synchro non envoyée : contenu trop volumineux pour la clé', key);
  if (typeof key !== 'string' || !key.startsWith('doc_') || _tooLargeWarned[key]) return;
  _tooLargeWarned[key] = true;
  if (typeof toast === 'function') toast("Ce projet est trop volumineux pour la synchronisation (limite 20 Mo) : il reste enregistré sur cet appareil mais n'est plus envoyé aux autres. Réduisez-le (anciennes versions, images) puis il repartira tout seul.", 'error', { sticky: true, kind: 'sync-size' });
}

async function syncPush(key, payload, attempt = 0) {
  const syncKey = getSyncKey();
  if (!syncKey) return;
  // v9.3.0 — Un conflit réel attend l'arbitrage de l'utilisateur sur cette
  // clé : on continue d'écrire en local (rien n'est perdu, l'écriture reste
  // fluide) mais on n'envoie rien, sinon notre version écraserait celle de
  // l'autre appareil avant même qu'il ait choisi. Reprend automatiquement dès
  // que le conflit est tranché (voir resolveSyncConflict*, library.js).
  if (isConflictPaused(key)) return;
  // v9.20.0 — les sauvegardes de conflit sont strictement locales (voir
  // persistConflictBackup) : le Worker, qui n'accepte plus que les clés
  // connues de l'application (AUD-01-010), les refuserait en 400 et elles
  // resteraient indéfiniment dans la file de nouvelles tentatives.
  if (typeof key === 'string' && key.startsWith('conflict_')) return;
  try {
    const body = JSON.stringify(payload);
    if (body.length > SYNC_MAX_BODY_CHARS) { notifySyncTooLarge(key); return; }
    const newHash = await sha256Hex(body);

    // `keepalive` permet à une sauvegarde de se terminer même si l'utilisateur
    // ferme l'onglet juste après — mais Chrome impose une limite stricte
    // d'environ 64 Ko sur le corps de ce type de requête, et DÉPASSER cette
    // limite ne renvoie pas une simple erreur : le navigateur tue purement et
    // simplement la page (RESULT_CODE_KILLED_BAD_MESSAGE). Bug rencontré en
    // v7.22.0 : les manuscrits chiffrés dépassent largement 64 Ko, donc la
    // page plantait dès l'activation de la synchronisation (sur Chrome
    // uniquement — Firefox n'applique pas cette limite de la même façon).
    // On ne demande donc `keepalive` que pour les petits envois ; au-delà,
    // requête normale (si l'onglet se ferme pile pendant l'envoi, la copie
    // locale reste intacte et sera repoussée à la prochaine écriture).
    const opts = {
      method: 'PUT',
      timeoutMs: syncPushTimeoutMs(body.length),
      headers: {
        'Content-Type':'application/json',
        'Authorization':'Bearer ' + syncKey,
        // v8.1.0 — version sur laquelle cette écriture se base. Le serveur
        // refuse (409) s'il détient déjà plus récent : c'est ce qui empêche
        // définitivement un appareil en retard d'écraser les autres.
        'X-Plume-Base-Version': String(getSyncVersion(key))
      },
      body
    };
    if (body.length < 60000) opts.keepalive = true;
    const resp = await fetchWithTimeout(SYNC_WORKER_URL + '?key=' + encodeURIComponent(key), opts);

    // ── Refus : le serveur détient une version plus récente que la nôtre ──
    if (resp.status === 409) {
      setLastSyncStatus(false);
      if (attempt >= SYNC_MAX_CONFLICT_RETRIES) { addPendingSyncKey(key); scheduleSyncRetry(); return; }
      // On relit la version à jour du serveur, on la réconcilie avec notre
      // copie locale, puis on repart de cette base. Rien n'est jamais jeté :
      //  • index des profils → fusion (aucun profil ne peut disparaître) ;
      //  • toute autre clé → la version du serveur est sauvegardée localement
      //    avant d'être remplacée par la nôtre, et l'utilisateur est prévenu.
      // ⚠️ L'empreinte de la base commune doit être lue AVANT syncPull(),
      // qui la met lui-même à jour avec ce qu'il vient de recevoir : la lire
      // après reviendrait à comparer la version distante à elle-même, et à
      // conclure à tort que nous sommes les seuls à avoir modifié.
      const baseFpBeforePull = getKnownRemoteFp(key);
      const baseCoreBeforePull = getKnownRemoteCoreFp(key);
      const pulled = await syncPull(key);
      if (pulled.version === null) { addPendingSyncKey(key); scheduleSyncRetry(); return; }
      // v9.2.1 — Ce numéro de version était récupéré mais jamais retenu : le
      // réessai repartait donc avec le MÊME numéro périmé, se faisait refuser
      // pour la même raison, et rejouait ce blocage à chaque connexion.
      setSyncVersion(key, pulled.version);

      // Rien côté serveur : notre version peut partir telle quelle.
      if (pulled.data === null || pulled.data === undefined) {
        await writeLocalOnly(key, payload);
        return await syncPush(key, payload, attempt + 1);
      }

      // ── Clés fusionnables : aucune décision à demander ──
      // L'index des profils et celui des manuscrits se fusionnent sans perte
      // (rien ne peut disparaître) ; il n'y a donc jamais de conflit à
      // arbitrer sur ces deux clés.
      if (key === 'profiles' || isDocListKey(key)) {
        const merged = key === 'profiles'
          ? mergeProfilesIndex(payload, pulled.data)
          : mergeDocList(payload, pulled.data);
        await writeLocalOnly(key, merged);
        if (isDocListKey(key)) await purgeTombstonedDocs(key, merged);
        return await syncPush(key, merged, attempt + 1);
      }

      // ── Manuscrits : arbitrage à trois voies ──
      let verdict = await classifySyncDivergence(payload, pulled.data, baseFpBeforePull, baseCoreBeforePull);

      // v9.53.1 — Manuscrit OUVERT dans l'éditeur avec des frappes non encore
      // enregistrées (ou roman graphique ouvert) : adopter la version distante
      // « en silence » laisserait l'éditeur sur l'ancien texte, et la frappe
      // suivante repartirait en écrasant le travail de l'autre appareil (perte
      // constatée en test réel le 2026-10-10). On ne peut pas fusionner : c'est
      // un vrai conflit, que l'utilisateur arbitre (rien n'est perdu).
      if (verdict === 'remote-only' && await isOpenDocumentProtected(key)) verdict = 'both';

      if (verdict === 'identical') {
        // Même texte des deux côtés, seul l'emballage chiffré diffère (sel et
        // IV aléatoires). Rien à signaler : on adopte la version distante pour
        // se recaler sur son numéro de version, et on s'arrête là.
        await writeLocalOnly(key, pulled.data);
        await markRemoteAdopted(key, pulled.data);
        cancelScheduledPush(key); // v9.53.2 : plus rien à envoyer (voir cancelScheduledPush)
        return;
      }

      if (verdict === 'remote-only') {
        // ── LE CORRECTIF CENTRAL (v9.3.0) ──
        // Nous n'avons rien modifié depuis la dernière synchro : c'est l'autre
        // appareil qui a du nouveau. Jusqu'ici, cette situation repoussait
        // quand même notre copie périmée, qui écrasait son travail — d'où un
        // manuscrit qui « rétrécissait » à chaque connexion de l'autre
        // appareil. On adopte désormais sa version, silencieusement.
        await writeLocalOnly(key, pulled.data);
        await markRemoteAdopted(key, pulled.data);
        cancelScheduledPush(key); // v9.53.2
        if (typeof onRemoteVersionAdopted === 'function') onRemoteVersionAdopted(key);
        return;
      }

      if (verdict === 'local-only') {
        // Seuls nos changements sont nouveaux : notre version fait autorité,
        // on la pousse sur la base à jour. Aucun conflit, aucun message.
        await writeLocalOnly(key, payload);
        return await syncPush(key, payload, attempt + 1);
      }

      // ── verdict === 'both' : vrai conflit ──
      // Les deux appareils ont modifié ce manuscrit depuis leur dernière base
      // commune. On ne tranche PAS à la place de l'utilisateur : la version
      // distante est sauvegardée, la synchronisation de CE manuscrit est mise
      // en pause (sans quoi notre version partirait et écraserait la sienne
      // pendant qu'il réfléchit), et il arbitre quand il le souhaite.
      await persistConflictBackup(key, pulled.data);
      addConflictPausedKey(key);
      if (typeof onSyncConflictDetected === 'function') onSyncConflictDetected(key);
      if (typeof toast === 'function') toast("Synchro : ce projet a été modifié sur les deux appareils. Votre texte est intact — ouvrez « Système » pour comparer et choisir.", 'error', { sticky: true, kind: 'conflict' });
      return;
    }

    setLastSyncStatus(resp.ok);
    if (resp.ok) {
      const v = readVersionHeader(resp);
      if (v !== null) setSyncVersion(key, v);
      setKnownRemoteHash(key, newHash);
      delete _tooLargeWarned[key]; // v9.71.0 : redevenu assez léger, un futur dépassement sera de nouveau signalé
      // v9.3.0 — Ce qui vient d'être accepté par le serveur devient la base
      // commune des deux appareils : c'est à elle qu'on comparera pour savoir,
      // au prochain refus, qui a réellement modifié quoi.
      await rememberRemoteBase(key, payload);
      removePendingSyncKey(key);
    } else if (resp.status === 400 || resp.status === 413 || resp.status === 403 || resp.status === 507) {
      // v9.20.0 — refus définitif du serveur (clé non autorisée, donnée trop
      // volumineuse) : le réessayer ne changerait rien, on ne l'empile pas
      // dans la file de nouvelles tentatives.
      removePendingSyncKey(key);
      console.warn('Synchro refusée par le serveur (' + resp.status + ') pour la clé', key);
      if (resp.status === 413) notifySyncTooLarge(key); // v9.71.0 : plus de refus silencieux
      // v9.65.0 : quota atteint (507) → le dire ; 403 de serrure → déjà signalé par fetchWithTimeout.
      if (resp.status === 507 && typeof toast === 'function') toast('Espace de synchronisation plein pour ce profil : vos données restent sur cet appareil mais ne sont plus envoyées. Supprimez des images ou contactez l\'administrateur.', 'error', { sticky: true });
    } else {
      // v8.0.2 — Réponse reçue mais pas 2xx (Worker en erreur, quota
      // dépassé...) : jusqu'ici abandonné en silence comme un échec réseau,
      // sans jamais être retenté avant la prochaine écriture ou connexion
      // sur cette même clé (voir file d'attente ci-dessous / ADR-4).
      addPendingSyncKey(key);
      scheduleSyncRetry();
      // v9.3.3 — Le quota d'écriture KV est partagé par tout le compte, donc
      // par tous les utilisateurs : une panne d'écriture ici (503 explicite
      // du Worker, voir sync-worker.js) est par nature un signal commun,
      // pas propre à cette clé ni à cet appareil. On ralentit donc TOUS les
      // envois de CET appareil pendant SYNC_GLOBAL_BACKOFF_MS plutôt que
      // d'insister sans effet — chaque appareil qui écrit pendant la panne
      // recevra la même réponse et fera de même, sans coordination requise.
      if (key.startsWith('doc_')) setGlobalBackoffUntil(Date.now() + SYNC_GLOBAL_BACKOFF_MS);
    }
  } catch(e) {
    setLastSyncStatus(false);
    // v8.0.2 — Hors-ligne ou Worker injoignable : la copie locale suffit
    // pour l'instant, mais on mémorise cette clé pour la retenter nous-mêmes
    // en arrière-plan (voir scheduleSyncRetry ci-dessous), plutôt que
    // d'attendre indéfiniment la prochaine écriture ou connexion sur cette
    // même clé (limite jusqu'ici documentée comme acceptée — voir README).
    addPendingSyncKey(key);
    scheduleSyncRetry();
  }
}
// v8.1.0 — renvoie désormais { data, version } (et non plus la seule donnée) :
// sans le numéro de version, l'appelant n'a aucun moyen de savoir si ce qu'il
// reçoit est plus récent ou plus ancien que ce qu'il détient déjà — c'est
// exactement ce qui a causé la perte de profils du 27/07/2026.
// `version: null` = information indisponible (échec réseau, ou Worker pas
// encore redéployé en v8.1.0) → l'appelant ne doit alors RIEN remplacer.
// v9.21.0 (audit AUD-01-005) — date de la dernière lecture serveur par clé et
// délai minimal entre deux rafraîchissements d'arrière-plan (voir loadData).
const _lastPullAt = {};
let SYNC_BACKGROUND_PULL_COOLDOWN_MS = 120000;
async function syncPull(key, opts) {
  const syncKey = getSyncKey();
  if (!syncKey) return { data: undefined, version: null };
  try {
    const headers = { 'Authorization': 'Bearer ' + syncKey };
    // v9.72.0 (audit AUD-07-011) — lecture conditionnelle, SEULEMENT à la demande de l'appelant (rafraîchissement de fond
    // d'une clé déjà présente en local) : le serveur répond 304 sans corps si rien n'a changé. Les autres appelants
    // (premier accès, arbitrage de conflit) ont besoin du contenu et reçoivent toujours la réponse complète.
    const known = getSyncVersion(key);
    if (opts && opts.ifVersion && known > 0) headers['X-Plume-Known-Version'] = String(known);
    const resp = await fetchWithTimeout(SYNC_WORKER_URL + '?key=' + encodeURIComponent(key), { headers, timeoutMs: 8000, bodyTimeout: true });
    _lastPullAt[key] = Date.now();
    if (resp.status === 304) { setLastSyncStatus(true); return { data: undefined, version: readVersionHeader(resp), notModified: true }; }
    if (!resp.ok) { if (resp.__cancelBodyTimer) resp.__cancelBodyTimer(); setLastSyncStatus(false); return { data: undefined, version: null }; }
    setLastSyncStatus(true);
    const version = readVersionHeader(resp);
    const data = await resp.json(); // peut être `null` (clé jamais synchronisée) : géré par l'appelant
    // v9.53.1 — Lecture PURE : plus aucune écriture de la base commune ni du
    // hash connu ici (voir markRemoteAdopted). Jusqu'en v9.53.0, chaque lecture
    // les remplaçait par la version distante, adoptée ou non.
    return { data, version };
  } catch(e) { setLastSyncStatus(false); return { data: undefined, version: null }; }
}

// Correction (bug rapporté) : le rafraîchissement du cache local en
// arrière-plan (voir loadData() ci-dessous) pouvait écraser une écriture
// locale plus récente survenue PENDANT l'attente de la réponse du Worker —
// par exemple changer la couverture d'un manuscrit juste après avoir
// ouvert/quitté un autre, ou changer deux couvertures coup sur coup. Le
// symptôme observé : une couverture qui vient d'être changée revient
// silencieusement à son ancienne valeur peu après. _localWriteVersion
// compte les écritures locales par clé ; le rafraîchissement en arrière-
// plan ne s'applique que si aucune écriture locale n'a eu lieu pour cette
// clé depuis son propre lancement — sinon la copie locale est forcément
// plus récente que ce que répond le Worker, et on la laisse intacte.
const _localWriteVersion = {};

// Correction (bug rapporté, persistant) : le garde-fou ci-dessus protège
// contre UNE écriture locale survenue pendant l'attente du Worker, mais pas
// contre deux envois (syncPush) lancés coup sur coup vers LA MÊME clé : ils
// partaient jusqu'ici en parallèle, sans aucune garantie que le serveur les
// reçoive dans l'ordre d'envoi. Si le second (le bon) arrivait avant le
// premier (périmé), celui-ci l'écrasait ensuite silencieusement sur le
// Worker — et le rafraîchissement en arrière-plan de loadData() rapatriait
// alors cette version périmée, puisqu'aucune NOUVELLE écriture locale
// n'avait forcément eu lieu entre-temps pour déclencher le garde-fou
// existant (cas typique : changer 2 couvertures coup sur coup, ou changer
// une couverture puis rouvrir/refermer un manuscrit juste après).
// _pushChains sérialise les envois par clé (chacun attend que le précédent
// soit terminé) ; _pendingPushCount compte les envois encore en cours par
// clé, pour que loadData() n'applique jamais un rafraîchissement pendant
// qu'un envoi est encore en vol pour cette même clé.
const _pushChains = {}, _pendingPushCount = {};
function queueSyncPush(key, payload) {
  _pendingPushCount[key] = (_pendingPushCount[key] || 0) + 1;
  const previous = _pushChains[key] || Promise.resolve();
  const run = previous.then(() => syncPush(key, payload), () => syncPush(key, payload));
  _pushChains[key] = run.then(() => {}, () => {});
  run.then(() => { _pendingPushCount[key] = Math.max(0, (_pendingPushCount[key] || 0) - 1); },
           () => { _pendingPushCount[key] = Math.max(0, (_pendingPushCount[key] || 0) - 1); });
  return run;
}

// ═══════════════════════════════════════════════════════
// FILE D'ATTENTE DE NOUVELLES TENTATIVES (v8.0.2)
// Jusqu'ici, un envoi en échec (hors-ligne, Worker injoignable ou en erreur)
// restait non synchronisé indéfiniment tant qu'aucune connexion ou écriture
// ultérieure ne survenait sur cette clé précise (comportement accepté comme
// contrepartie — voir README, section "Limites connues"). On mémorise ici,
// PERSISTÉ dans localStorage (donc survit à un rechargement/fermeture
// d'onglet), l'ensemble des clés en échec — retentées nous-mêmes en
// arrière-plan avec un délai croissant (10s, 1min, 5min, puis reste à 5min
// tant qu'il en reste). Un seul compteur de délai GLOBAL (pas un par clé) :
// suffisant pour un usage familial où les échecs surviennent par lot
// (coupure réseau) plutôt qu'isolément.
//
// Important : la retentative passe par queueSyncPush() ci-dessus — jamais
// par un appel direct à syncPush() — pour ne jamais court-circuiter la
// sérialisation par clé déjà en place (_pushChains/_pendingPushCount) : un
// envoi de retentative et un envoi déclenché par une nouvelle frappe de
// l'utilisateur sur la MÊME clé pourraient sinon partir en parallèle, avec
// le même risque d'écrasement dans le désordre que celui déjà corrigé une
// fois (voir commentaire _pushChains juste au-dessus).
// ═══════════════════════════════════════════════════════
const PENDING_SYNC_STORAGE_KEY = 'plume_pending_sync_keys';
function getPendingSyncKeys() {
  try { const raw = JSON.parse(localStorage.getItem(PENDING_SYNC_STORAGE_KEY) || '[]'); return Array.isArray(raw) ? raw : []; }
  catch(e) { return []; }
}
// v9.53.1 — l'indicateur de synchro (éditeur et bibliothèque) dépend de cette file : on le remet à jour.
function refreshSyncIndicators() {
  try {
    if (typeof renderSyncDot === 'function') renderSyncDot();
    if (typeof renderLibrarySyncBadge === 'function' && document.body.classList.contains('library-mode')) renderLibrarySyncBadge();
  } catch(e) { /* affichage seulement */ }
}
function addPendingSyncKey(key) {
  const keys = new Set(getPendingSyncKeys());
  if (keys.has(key)) return; // déjà en file (appelé à chaque frappe) : rien à écrire ni à réafficher
  keys.add(key);
  localStorage.setItem(PENDING_SYNC_STORAGE_KEY, JSON.stringify([...keys]));
  refreshSyncIndicators();
}
function removePendingSyncKey(key) {
  const keys = new Set(getPendingSyncKeys());
  if (!keys.delete(key)) return;
  localStorage.setItem(PENDING_SYNC_STORAGE_KEY, JSON.stringify([...keys]));
  refreshSyncIndicators();
}
// Lecture strictement locale (IndexedDB ou localStorage), sans jamais
// déclencher le rafraîchissement en arrière-plan de loadData() : on veut
// uniquement la version locale la plus récente à repousser, pas relancer
// une lecture distante ici.
async function readLocalOnly(key) {
  if (idbStore) return await idbStore.get('data', key);
  const r = localStorage.getItem('plume_' + key);
  return r ? JSON.parse(r) : undefined;
}
const SYNC_RETRY_DELAYS_MS = [10000, 60000, 300000]; // 10s, 1min, 5min
let _syncRetryTimer = null, _syncRetryStep = 0;
function scheduleSyncRetry() {
  if (_syncRetryTimer) return; // déjà programmé, rien à faire de plus
  const delay = SYNC_RETRY_DELAYS_MS[Math.min(_syncRetryStep, SYNC_RETRY_DELAYS_MS.length - 1)];
  _syncRetryTimer = setTimeout(() => { _syncRetryTimer = null; retryPendingSyncs(); }, delay);
  _syncRetryStep++;
}
async function retryPendingSyncs() {
  const keys = getPendingSyncKeys();
  if (!keys.length) { _syncRetryStep = 0; return; }
  for (const key of keys) {
    try {
      const payload = await readLocalOnly(key);
      // Plus rien en local sous cette clé (élément supprimé entre-temps) :
      // rien à repousser, on l'oublie simplement.
      if (payload === undefined || payload === null) { removePendingSyncKey(key); continue; }
      await queueSyncPush(key, payload);
    } catch(e) { /* on retentera au prochain passage */ }
  }
  if (getPendingSyncKeys().length) scheduleSyncRetry(); // il en reste encore : on reprogramme
  else _syncRetryStep = 0;
}
// Dès que la connexion réseau revient (évènement navigateur fiable,
// contrairement à un simple minuteur), on retente tout de suite plutôt que
// d'attendre le prochain délai de la file — sans réinitialiser le compteur
// de délai : si le réseau est instable (va-et-vient), on garde une
// progression vers des délais plus longs plutôt que de retenter en boucle
// à chaque micro-coupure.
window.addEventListener('online', () => {
  if (_syncRetryTimer) { clearTimeout(_syncRetryTimer); _syncRetryTimer = null; }
  retryPendingSyncs();
});


// ═══════════════════════════════════════════════════════
// ENVOI EN LIGNE « APRÈS UNE PAUSE » (v9.22.0 — remplace le plafonnement
// adaptatif des v9.3.1 → v9.3.3)
//
// Contexte : le quota gratuit de Cloudflare KV est de 1 000 écritures par
// jour pour TOUT le compte. Mesure du 02/10/2026 (tableau de bord Cloudflare,
// un seul utilisateur) : environ 1 000 écritures en une journée, jusqu'à ~400
// en une heure. Même après l'espacement adaptatif (20 s → 45 s → 90 s) et le
// lot 9.21.0, une heure d'écriture continue coûtait ~120 écritures.
//
// Règle actuelle : la sauvegarde LOCALE (IndexedDB, 600 ms après la dernière
// frappe) ne change pas. L'ENVOI EN LIGNE, lui, n'a lieu que :
//   • après SYNC_PUSH_IDLE_MS sans nouvelle sauvegarde (une vraie pause) ;
//   • au plus tard SYNC_PUSH_MAX_WAIT_MS après la première modification non
//     envoyée, même si l'écriture continue sans pause ;
//   • tout de suite quand il ne faut rien laisser en suspens : changement de
//     manuscrit, retour à la bibliothèque, Ctrl+S, onglet masqué, fermeture
//     (voir flushPendingSyncPushes et onPageLeaving).
// L'index de la bibliothèque, simple fiche d'affichage, est encore plus
// espacé. Un envoi dû est marqué dans la file de reprise (localStorage) dès
// la modification : si l'onglet se ferme avant qu'il ait pu partir, il part
// au prochain démarrage (retryPendingSyncs) — rien n'est jamais oublié.
//
// REPLI GLOBAL PARTAGÉ (v9.3.3, conservé) — si le Worker signale une vraie
// panne d'écriture (503 : quota épuisé), tous les envois de cet appareil
// attendent SYNC_GLOBAL_BACKOFF_MS.
// ═══════════════════════════════════════════════════════
const SYNC_PUSH_IDLE_MS = 60000;                // manuscrit : envoi après 1 min sans modification
const SYNC_PUSH_MAX_WAIT_MS = 5 * 60 * 1000;    // …et au plus 5 min d'attente en écriture continue
const SYNC_INDEX_IDLE_MS = 120000;              // index de bibliothèque : 2 min de calme
const SYNC_INDEX_MAX_WAIT_MS = 10 * 60 * 1000;  // …et au plus 10 min
const SYNC_GLOBAL_BACKOFF_MS = 15 * 60 * 1000;  // 15 min de répit après une panne d'écriture confirmée par le serveur

let _lastPushAt = {};          // clé → date du dernier envoi réseau réellement déclenché
let _pushDebounceTimers = {};  // clé → minuteur en attente (au plus un par clé)
let _pendingSince = {};        // clé → date de la 1re modification non encore envoyée
let _pendingPayload = {};      // clé → dernier contenu à envoyer (utile à la fermeture, sans relire IndexedDB)

function getGlobalBackoffUntil() { return Number(localStorage.getItem('plume_sync_global_backoff_until') || 0); }
function setGlobalBackoffUntil(ts) { localStorage.setItem('plume_sync_global_backoff_until', String(ts)); }

// Délai avant l'envoi : "pause" ou "attente maximale", le plus court des deux,
// repoussé si le repli global est actif. Fonction pure (testée directement).
function computePushDelay(isIndex, pendingSince, now, backoffUntil) {
  const idle = isIndex ? SYNC_INDEX_IDLE_MS : SYNC_PUSH_IDLE_MS;
  const maxWait = isIndex ? SYNC_INDEX_MAX_WAIT_MS : SYNC_PUSH_MAX_WAIT_MS;
  let delay = Math.min(idle, Math.max(0, maxWait - (now - pendingSince)));
  if (backoffUntil > now) delay = Math.max(delay, backoffUntil - now);
  return delay;
}

// v9.53.2 — Une version distante vient d'être ADOPTÉE pour cette clé : tout envoi différé programmé avant
// l'adoption porte une copie périmée (celle gardée en mémoire par scheduleSyncPush, ou relue au flush urgent).
// Sans cette annulation, il repartait avec un numéro de version à jour, le serveur l'acceptait et écrasait la
// version adoptée (constaté en test le 2026-10-10) ; et la clé restait « en attente » à l'indicateur.
function cancelScheduledPush(key) {
  if (_pushDebounceTimers[key]) { clearTimeout(_pushDebounceTimers[key]); delete _pushDebounceTimers[key]; }
  delete _pendingSince[key]; delete _pendingPayload[key];
  removePendingSyncKey(key);
}

function scheduleSyncPush(key, payload) {
  // Seules les clés de manuscrit ('doc_<profil>_<id>') et l'index de la
  // bibliothèque ('doclist_<profil>') sont réécrites à chaque sauvegarde. Les
  // autres (profils, réglages, historique du chat) changent par action
  // explicite et restent envoyées tout de suite.
  const isDoc = key.startsWith('doc_');
  const isIndex = key.startsWith('doclist_');
  if (!isDoc && !isIndex) { queueSyncPush(key, payload); return; }
  // v9.26.1 — Contenu supprimé (null) : rien à envoyer, et surtout rien à marquer
  // « dû » (la suppression d'un manuscrit passait par ici et laissait une clé
  // fantôme dans la file de reprise, nettoyée seulement au réessai suivant).
  if (payload === null || payload === undefined) {
    if (_pushDebounceTimers[key]) { clearTimeout(_pushDebounceTimers[key]); delete _pushDebounceTimers[key]; }
    delete _pendingSince[key]; delete _pendingPayload[key];
    removePendingSyncKey(key);
    return;
  }
  // Une clé en pause de conflit ne doit JAMAIS faire progresser un compteur :
  // syncPush() bloque de toute façon ces tentatives (rien n'est perdu).
  if (isConflictPaused(key)) { queueSyncPush(key, payload); return; }

  const now = Date.now();
  if (_pushDebounceTimers[key]) { clearTimeout(_pushDebounceTimers[key]); delete _pushDebounceTimers[key]; }

  // Contenu identique à ce que le serveur détient déjà (empreinte jointe à
  // l'enveloppe) : rien à envoyer, et plus rien de « dû » pour cette clé.
  if (isDoc && payload && payload._fp && payload._fp === getKnownRemoteFp(key)) {
    delete _pendingSince[key]; delete _pendingPayload[key];
    removePendingSyncKey(key);
    return;
  }

  // Envoi dû : mémorisé durablement pour qu'une fermeture brutale ne l'oublie pas.
  addPendingSyncKey(key);
  if (!_pendingSince[key]) _pendingSince[key] = now;
  _pendingPayload[key] = payload;

  const delay = computePushDelay(isIndex, _pendingSince[key], now, getGlobalBackoffUntil());
  _pushDebounceTimers[key] = setTimeout(() => {
    delete _pushDebounceTimers[key];
    const latest = _pendingPayload[key];
    delete _pendingSince[key]; delete _pendingPayload[key];
    _lastPushAt[key] = Date.now();
    queueSyncPush(key, latest !== undefined ? latest : payload);
  }, delay);
}

// Envoie immédiatement tout ce qui est en attente — appelé aux moments où il
// ne faut RIEN laisser en suspens : changement de manuscrit, retour à la
// bibliothèque, Ctrl+S (copie locale relue : à jour même si une restauration
// a eu lieu entre-temps) et, avec `urgent`, onglet masqué ou fermeture : le
// contenu gardé en mémoire part sans relire IndexedDB, car la page peut
// disparaître d'une seconde à l'autre.
function flushPendingSyncPushes(urgent) {
  for (const key of Object.keys(_pushDebounceTimers)) {
    clearTimeout(_pushDebounceTimers[key]);
    delete _pushDebounceTimers[key];
    _lastPushAt[key] = Date.now();
    const mem = _pendingPayload[key];
    delete _pendingSince[key]; delete _pendingPayload[key];
    if (urgent && mem !== undefined && mem !== null) { queueSyncPush(key, mem); continue; }
    readLocalOnly(key).then(payload => { if (payload !== null && payload !== undefined) queueSyncPush(key, payload); });
  }
}

async function persistData(key, payload) {
  _localWriteVersion[key] = (_localWriteVersion[key] || 0) + 1;
  if (idbStore) await idbStore.put('data', payload, key);
  else {
    if (payload === null) localStorage.removeItem('plume_' + key);
    else localStorage.setItem('plume_' + key, JSON.stringify(payload));
  }
  scheduleSyncPush(key, payload);
}
async function loadData(key) {
  let local;
  if (idbStore) local = await idbStore.get('data', key);
  else {
    let r = localStorage.getItem('plume_' + key);
    // Compat : en mode localStorage, l'ancien format mono-profil était stocké
    // sous 'plume_v55'. On le retrouve quand on cherche les données 'main'.
    if (!r && key === 'main') r = localStorage.getItem('plume_v55');
    local = r ? JSON.parse(r) : undefined;
  }
  if (local !== undefined && local !== null) {
    // Trouvé en local : on renvoie tout de suite (rapide, marche hors-ligne),
    // et on rafraîchit le cache local en arrière-plan pour la prochaine fois.
    //
    // Correction (v7.42.2) — le correctif précédent (v7.40.3, _confirmedPush-
    // Version) protégeait bien contre un envoi qui venait d'échouer PENDANT
    // la même session, mais ce compteur n'existait qu'en mémoire : il
    // repartait de zéro à chaque rechargement/réouverture. Résultat exact du
    // nouvel incident rapporté : le lendemain matin, dès le tout premier
    // chargement (aucune écriture locale encore faite dans cette nouvelle
    // session), la vérification devenait vraie par pure coïncidence
    // (0 >= 0) et laissait passer l'écrasement par la version distante
    // restée périmée — recréant exactement le bug initial.
    // Le hash connu (getKnownRemoteHash/setKnownRemoteHash, déjà utilisé
    // pour la détection de conflit) est lui PERSISTÉ dans localStorage et
    // survit à un rechargement : il est mis à jour uniquement après un
    // envoi RÉUSSI (syncPush) ou une lecture réussie (syncPull) — jamais
    // après un échec. On ne rapatrie donc désormais la version distante que
    // si la copie locale actuelle correspond exactement à ce hash connu
    // (capturé AVANT l'appel à syncPull, qui le met lui-même à jour) :
    // c'est la seule façon de savoir, de façon fiable et durable, que rien
    // de local n'est resté non confirmé auprès du Worker.
    //
    // Correction (v8.1.0, incident du 27/07/2026) — toutes les protections
    // ci-dessus répondaient à la question « ma copie locale est-elle bien
    // confirmée auprès du serveur ? ». Aucune ne répondait à la seule qui
    // compte ici : « la version que le serveur me renvoie est-elle plus
    // récente que la mienne ? ». Quand la réponse était non (serveur en
    // retard, ou écrasé par un appareil resté en arrière), la copie locale à
    // jour était remplacée par une version périmée — c'est ainsi que tous
    // les profils sauf un ont disparu. On compare désormais les numéros de
    // version attribués par le serveur : une version qui n'est pas
    // STRICTEMENT plus récente que la nôtre n'est jamais appliquée.
    const versionAtPullStart = _localWriteVersion[key] || 0;
    const knownHashAtPullStart = getKnownRemoteHash(key);
    // v9.21.0 (audit AUD-01-005) — chaque lecture locale déclenchait une
    // requête serveur (loadDocList à chaque sauvegarde, etc.). On ne
    // rafraîchit en arrière-plan qu'au plus une fois par SYNC_BACKGROUND_PULL_
    // COOLDOWN_MS et par clé (la 1re lecture de la session part toujours).
    // La connexion, l'ouverture d'un manuscrit et les écritures (409) vérifient
    // de toute façon le serveur par ailleurs.
    if (Date.now() - (_lastPullAt[key] || 0) < SYNC_BACKGROUND_PULL_COOLDOWN_MS) return local;
    syncPull(key, { ifVersion: true }).then(async ({ data: remote, version: remoteVersion }) => {
      // v8.1.0 — la condition portait aussi sur `idbStore` : sur un navigateur
      // sans IndexedDB (mode privé restrictif, quota refusé), l'appareil
      // n'appliquait donc JAMAIS les mises à jour reçues — il restait périmé
      // en permanence tout en poussant sa version. writeLocalOnly() gère
      // indifféremment IndexedDB et localStorage : la restriction saute.
      if (remote === undefined || remote === null) return;
      // Version indisponible (Worker pas encore redéployé, en-tête masqué) :
      // impossible d'arbitrer → on ne remplace rien, par sécurité.
      if (remoteVersion === null) return;
      // ── LE CONTRÔLE QUI MANQUAIT ──
      if (remoteVersion <= getSyncVersion(key)) return;
      // Une écriture locale a eu lieu pendant l'attente, ou un envoi est
      // encore en vol : on laisse cet envoi arbitrer (il sera refusé par le
      // serveur puis réconcilié sans perte, voir syncPush).
      if ((_localWriteVersion[key] || 0) !== versionAtPullStart) return;
      if (_pendingPushCount[key] > 0) return;
      try {
        // Modifications locales non encore confirmées par le serveur : on ne
        // les écrase pas. Elles seront poussées, refusées, puis réconciliées.
        const localHash = await sha256Hex(JSON.stringify(local));
        if (!knownHashAtPullStart || localHash !== knownHashAtPullStart) return;
        // v9.53.1 — Manuscrit ouvert avec des frappes non enregistrées : on
        // n'adopte rien (voir isOpenDocumentProtected) ; son envoi sera refusé
        // puis arbitré normalement.
        if (await isOpenDocumentProtected(key)) return;
        // Une frappe a pu partir pendant les `await` ci-dessus.
        if ((_localWriteVersion[key] || 0) !== versionAtPullStart) return;

        if (key === 'profiles') {
          // Garde-fou : un profil présent en local ne disparaît jamais.
          const merged = mergeProfilesIndex(local, remote);
          await writeLocalOnly(key, merged);
          setSyncVersion(key, remoteVersion);
          // v9.53.1 — la base ne se pose que si la fusion est égale au distant ;
          // sinon l'envoi de la fusion (ci-dessous) la posera à son succès.
          if (JSON.stringify(merged) === JSON.stringify(remote)) await markRemoteAdopted(key, remote);
          purgeTombstonedProfiles(merged); // v9.39.0 : profils supprimés ailleurs
          // Des profils locaux absents du serveur ? On les y renvoie.
          if (JSON.stringify(merged) !== JSON.stringify(remote)) queueSyncPush(key, merged);
        } else {
          await writeLocalOnly(key, remote);
          setSyncVersion(key, remoteVersion);
          await markRemoteAdopted(key, remote);
          cancelScheduledPush(key); // v9.53.2
          if (isDocListKey(key)) purgeTombstonedDocs(key, remote);
          // v9.53.1 — manuscrit ouvert entre-temps : l'éditeur recharge la
          // version adoptée (sinon il garde l'ancien texte en mémoire).
          else if (isOpenDocumentKey(key) && typeof onRemoteVersionAdopted === 'function') onRemoteVersionAdopted(key);
        }
      } catch(e) { /* en cas de doute, on ne remplace rien */ }
    });
    return local;
  }
  // Rien en local : premier accès à cette clé depuis cet appareil (ex.
  // nouvel appareil découvrant un profil existant) — on attend le Worker.
  const { data: remote, version: remoteVersion } = await syncPull(key);
  if (remote !== undefined && remote !== null) {
    // AUD-12 DEC-025 : écriture commune (IndexedDB ou localStorage) ; un stockage plein n'empêche pas de continuer.
    try { await writeLocalOnly(key, remote); } catch (e) { console.warn('Copie locale impossible', e && e.name); }
    if (remoteVersion !== null) setSyncVersion(key, remoteVersion);
    // v9.53.1 — adoption réelle (premier accès) : base commune posée ici, plus dans syncPull.
    await markRemoteAdopted(key, remote);
    if (isDocListKey(key)) purgeTombstonedDocs(key, remote);
    if (key === 'profiles') purgeTombstonedProfiles(remote);
    return remote;
  }
  return local ?? null;
}

// ═══════════════════════════════════════════════════════
// ÉTAT GLOBAL
// ═══════════════════════════════════════════════════════
let db = DEFAULT_DB(), _cloudToken = '';
let cur = 0, tensionChart, sessionChart, dialogChart;
let sprintInterval = null, sprintWordsStart = 0;
let sessionWordsStart = 0, sessionStartTime = Date.now();
let _switching = false;
// v7.0.0 — profil courant : identifiant, métadonnées, et clé de données (DEK)
// qui chiffre/déchiffre les données de CE profil uniquement.
let _currentProfileId = null, _currentProfile = null, _dataKey = null;
// v7.5.0 — des modifications sont-elles en attente de sauvegarde ? Utilisé
// par la confirmation de fermeture d'onglet ci-dessous (wireAppEventListenersOnce).
let _unsavedChanges = false;

// v9.52.0 (AUD-04-002/023) : icône (sprite) + libellé séparés, plus de chevron ▾ dans le texte (l'onglet ouvre un volet, pas un menu).
const tabLabels = {
  'tab-univers':{ icon:'globe', label:'Univers' }, 'tab-ia-memoire':{ icon:'bot', label:'IA & Mémoire', short:'IA' },
  'tab-analysegroup':{ icon:'chart-column', label:'Analyse' }, 'tab-systeme':{ icon:'archive', label:'Versions' },
  'tab-config':{ icon:'settings', label:'Config' }
};
// Descriptifs affichés en infobulle sur chaque onglet (neophytes).
const tabDescriptions = {
  'tab-univers':'Personnages, lieux, quêtes, chronologie et relations',
  'tab-ia-memoire':'Assistance IA et mémoire narrative du roman',
  'tab-analysegroup':'Statistiques, mots-clés, structure et analyse détaillée du texte',
  'tab-systeme':'Versions du chapitre et outils d\'analyse',
  'tab-config':'Apparence, sprint, objectifs d\'écriture, profil'
};

// ═══════════════════════════════════════════════════════
// UTILITAIRES
// ═══════════════════════════════════════════════════════
function debounce(fn, delay) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), delay); }; }
// getTodayKey() / getWordCount() / dateKey() : voir schema.js (v9.34.0)
function getPlainText(html) { return (html||'').replace(/<br\s*\/?>/gi,'\n').replace(/<\/p>/gi,'\n').replace(/<[^>]*>/g,'').trim(); }


// ═══════════════════════════════════════════════════════
// ÉCHAP — UNE SEULE COUCHE À LA FOIS (v9.42.0, audit AUD-03-020)
// Avant : Échap fermait en même temps toutes les fenêtres ouvertes (une confirmation ET le chat IA
// derrière, etc.), par ~20 fermetures successives dans trois gestionnaires. Désormais cet arbitre
// (phase de capture, donc avant les autres écouteurs) ferme la couche la plus haute puis coupe la
// propagation. Il s'abstient (laisse faire les écouteurs propres) quand une visite guidée, une
// bulle d'aide ou une fenêtre « roman graphique » (.gn-modal-overlay, a11y propre) est au-dessus.
// Ordre = du plus haut au plus bas.
// ═══════════════════════════════════════════════════════
function _isOn(id, cls){ const el=document.getElementById(id); return !!el && el.classList.contains(cls||'active'); }
function _escLayers(){
  const byId = (id, close) => ({ open: () => _isOn(id), close });
  return [
    { open: () => _isOn('confirm-modal-overlay'), close: () => document.getElementById('confirm-modal-cancel-btn').click() },
    { open: () => !!document.querySelector('.toolbar-menu.open'), close: () => {
        document.querySelectorAll('.toolbar-menu.open').forEach(m => m.classList.remove('open'));
        ['closeAllChapterMenus','closeLibraryCtxMenu','closeCoverPicker','closeLibraryTopbarMenu','closeLibDropdowns'].forEach(n => { if (typeof window[n] === 'function') window[n](); });
      } },
    byId('conflict-diff-overlay', () => closeConflictDiff()),
    byId('docx-import-overlay', () => closeDocxImportModal()),
    byId('export-select-overlay', () => closeExportSelect()),
    byId('gist-history-overlay', () => closeGistHistory()),
    byId('my-profile-overlay', () => closeMyProfile()),
    byId('manage-profiles-overlay', () => closeManageProfiles()),
    byId('library-system-overlay', () => closeLibrarySystemPanel()),
    byId('doc-trash-overlay', () => closeDocTrash()),
    byId('trash-overlay', () => closeTrash()),
    byId('history-overlay', () => document.getElementById('history-overlay').classList.remove('active')),
    byId('search-overlay', () => closeGlobalSearch()),
    byId('shortcuts-overlay', () => closeShortcutsHelp()),
    byId('privacy-overlay', () => closePrivacyPolicy()),
    byId('reading-overlay', () => exitReadingMode()),
    byId('focus-overlay', () => exitFocus()),
    byId('ai-chat-panel', () => closeAiChat()),
    byId('fr-panel', () => closeFindReplace()),
    byId('lex-panel', () => document.getElementById('lex-panel').classList.remove('active')),
    byId('tts-panel', () => document.getElementById('tts-panel').classList.remove('active')),
    byId('ai-summary-panel', () => document.getElementById('ai-summary-panel').classList.remove('active')),
    { open: () => { const p=document.getElementById('chapter-notes-panel'); return !!p && !p.classList.contains('u-d-none'); },
      close: () => document.getElementById('chapter-notes-panel').classList.add('u-d-none') },
    // v9.46.0 : le volet latéral est la couche la plus basse (Échap le ferme en dernier, focus rendu à son onglet).
    { open: () => _isOn('tab-container', 'open'), close: () => closeSidePanel(true) }
  ];
}
function escapeArbiter(e){
  if (e.key !== 'Escape') return;
  if (document.querySelector('.gn-modal-overlay')) return;
  if (typeof _fullTourActive !== 'undefined' && _fullTourActive) return;
  const pop = document.getElementById('info-popover');
  if (pop && getComputedStyle(pop).display !== 'none') return;
  const top = _escLayers().find(l => { try { return l.open(); } catch(err) { return false; } });
  if (!top) return;
  top.close();
  e.stopImmediatePropagation();
}
document.addEventListener('keydown', escapeArbiter, true);

const save = async () => {
  if (!_currentProfileId || !_dataKey || !_currentDocumentId) return;
  // v9.4.2 — Incident du 14/08/2026 : une erreur ici (persistData,
  // makeEncryptedEnvelope, JSON.stringify...) restait invisible et
  // empêchait silencieusement toute sauvegarde ultérieure sur le manuscrit
  // concerné — ET bloquait "Ma bibliothèque" (backToLibrary, library.js,
  // fait "await save()" avant de naviguer : une erreur ici l'arrêtait net).
  // On affiche désormais l'erreur réelle et on laisse la fonction se
  // terminer normalement, pour ne plus jamais bloquer l'interface — même si
  // la sauvegarde, elle, a échoué.
  try {
    const payload = { ...db }; delete payload.cloudToken;
    await persistData(docDataKey(_currentProfileId, _currentDocumentId), await makeEncryptedEnvelope(JSON.stringify(payload)));
    await touchDocumentMeta();
    flashSave(); updateDailyStats();
    _unsavedChanges = false;
  } catch(e) {
    console.error('Échec de sauvegarde :', e);
    if (typeof toast === 'function') toast(messageErreurLisible(e, "L'enregistrement").message + ' Vos derniers mots ne sont peut-être pas enregistrés — copiez votre texte par précaution.', 'error', { sticky: true, kind: 'save' });
    if (typeof markSaveFailed === 'function') markSaveFailed();
  }
};
// v7.5.0 : debouncedSave marque _unsavedChanges=true immédiatement (avant les
// 600ms d'attente), pour que la confirmation de fermeture d'onglet sache
// qu'une frappe récente n'est pas encore persistée.
const debouncedSave = (() => {
  const inner = debounce(save, 600);
  return () => { _unsavedChanges = true; inner(); };
})();

// ═══════════════════════════════════════════════════════
// INIT APP — câblage de tous les événements
// ═══════════════════════════════════════════════════════
function initApp(){
  syncDbAppearanceFromPrefs(); // v9.48.0 (AUD-03-022) : l'apparence est celle du profil, pas du manuscrit
  // v7.7.0 — Apparence : thème papier, palette de couleurs, police d'écriture.
  (typeof runThemeSwitch === 'function' ? runThemeSwitch : f => f())(() => {
    if(db.darkMode)document.body.classList.add('dark-mode'); else document.body.classList.remove('dark-mode');
    document.body.classList.toggle('paper-mode', !!db.paperMode);
  });
  applyAccentPalette(db.accentPalette);
  applyEditorFont(db.editorFont);
  const dt = document.getElementById('document-title'); if (dt) dt.innerText = db.title || '';
  refreshPageTitle();
  sessionWordsStart=chaptersTotalWords(db.chapters);
  dayStartWords(sessionWordsStart); // v9.80.0 (AUD-08-003) : base du jour fixée à la première ouverture du jour
  sessionStartTime=Date.now();
  // v7.6.0 : piles Annuler/Rétablir remises à zéro à chaque manuscrit ouvert
  // (elles sont propres à un document, pas à partager entre deux romans).
  _undoStacks = {}; _pendingUndoFlush = false; clearTimeout(_undoPushTimer);
  // v7.34.0 — l'historique du chat IA est propre à un manuscrit (voir ai.js) :
  // remis à zéro ici, rechargé (déchiffré) seulement à la prochaine ouverture
  // du panneau, pour ne jamais mélanger deux conversations différentes.
  resetAiChatForDocument();
  // v9.25.0 (AUD-01-023) — historique espacé : les anciens manuscrits sont allégés à l'ouverture.
  if (typeof thinAllHistory === 'function' && thinAllHistory()) debouncedSave();
  // v7.10.0 : la vue Chapitres (Liste/Fiches) revient toujours sur Liste à
  // l'ouverture d'un manuscrit — ce n'est pas une préférence mémorisée.
  setChapterViewMode('list');
  // v7.36.0 (ergonomie) — même principe pour la vue Personnages/Lieux.
  setUniverseViewMode('list');
  // v9.4.0 — Reprise à la dernière position d'écriture : on ouvre le
  // manuscrit sur le chapitre où on a tapé pour la dernière fois (au lieu
  // du chapitre 1 systématiquement). db.lastPosition est sauvegardé à
  // chaque frappe par saveCursorForResume() (editor.js).
  if (db.lastPosition && db.lastPosition.chapterId) {
    const lastIdx = db.chapters.findIndex(c => c.id === db.lastPosition.chapterId);
    if (lastIdx !== -1) cur = lastIdx;
  }
  renderTabs();renderChapterList();loadChapter(cur);updateDailyStats();
  restoreLastCursorPosition();
  renderLibrary('chars');renderLibrary('places');renderQuests();renderWeakWords();initGoalUI();
  resumeSprintIfNeeded();
  purgeOldTrash();
  updateTrashBadge();
  renderAppearanceUI();
  applyProjectTypeTerminology();
  renderSyncDot();
  updateEstimatedFinishDate();
  maybeStartOnboardingTour();

  setTensionAlt();
  // v9.76.0 (AUD-07-004) : Chart.js est chargé à la demande ; le graphique de tension apparaît dès qu'il est prêt.
  ensureLib('chart').then(ok => {
    if (!ok) return;
    const ctx=document.getElementById('tensionChart').getContext('2d');
    if (tensionChart) { tensionChart.destroy(); tensionChart = null; }
    tensionChart=new Chart(ctx,{type:'line',data:{labels:db.chapters.map((_,i)=>i+1),datasets:[{label:'Tension',data:db.chapters.map(c=>c.tension),borderColor:chartPalette()[0],backgroundColor:withAlpha(chartPalette()[0],.08),tension:.3,fill:true}]},options:{maintainAspectRatio:false,plugins:{legend:{display:false}}}});
    applyPlanModelToChart(); tensionChart.update(); // v9.96.0 (AUD-10-013) : modèle de plan facultatif
  });

  const mgi=document.getElementById('manuscript-goal-input');if(mgi)mgi.value=db.wordGoal||'';

  if(db.chapters.some(c=>c.content)) { takeSnapshot(cur, 'Ouverture — '+new Date().toLocaleString('fr')); }

  // Câblage des événements : une seule fois par session (voir plus bas), pas
  // à chaque ouverture de manuscrit — sinon les écouteurs s'empileraient à
  // chaque passage par la bibliothèque (v7.4.0, correctif).
  wireAppEventListenersOnce();
}

// ═══════════════════════════════════════════════════════
// CÂBLAGE DES ÉVÉNEMENTS — une seule fois par session (v7.4.0)
// Auparavant fait dans initApp(), rappelée à chaque ouverture de manuscrit
// depuis la bibliothèque : les écouteurs s'empilaient à chaque changement de
// manuscrit (un clic déclenchait l'action 2 fois, 3 fois...). Tout ce qui ne
// dépend pas du manuscrit ouvert (juste des éléments DOM statiques) vit
// désormais ici, protégé par _appWired.
// ═══════════════════════════════════════════════════════
let _appWired = false;
function wireAppEventListenersOnce(){
  if (_appWired) return;
  _appWired = true;

  document.getElementById('add-chapter-btn').addEventListener('click',addChapter);
  document.getElementById('document-title').addEventListener('blur',e=>updateDocumentTitle(e.target.innerText.trim()));
  document.getElementById('back-to-library-btn').addEventListener('click',backToLibrary);
  // v9.0.0 — Bouton "retour bibliothèque" toujours visible sur mobile (voir
  // index.html) : même fonction que #back-to-library-btn, pas de nouvelle
  // logique.
  document.getElementById('chapter-quick-library-btn').addEventListener('click',backToLibrary);
  document.getElementById('toolbar-library-btn').addEventListener('click',backToLibrary);
  // v7.42.1 — Tiroir repliable du panneau chapitres (mobile uniquement,
  // voir style.css) : n'a aucun effet visuel sur desktop, où ce bouton est
  // masqué (u-d-none) et #chapter-sidebar-body toujours visible.
  // drawer-collapsed posé dès le départ : filet de sécurité qui plafonne
  // #chapter-sidebar tant que le tiroir n'est pas ouvert (voir style.css).
  document.getElementById('chapter-sidebar').classList.add('drawer-collapsed');
  document.getElementById('chapter-sidebar-toggle-btn').addEventListener('click', () => {
    const body = document.getElementById('chapter-sidebar-body');
    const btn = document.getElementById('chapter-sidebar-toggle-btn');
    const sidebar = document.getElementById('chapter-sidebar');
    const nowOpen = !body.classList.contains('open');
    body.classList.toggle('open', nowOpen);
    sidebar.classList.toggle('drawer-collapsed', !nowOpen);
    btn.setAttribute('aria-expanded', String(nowOpen));
  });
  // Mise en forme riche (nouveau V56)
  document.getElementById('fmt-bold-btn').addEventListener('click',()=>formatText('bold'));
  document.getElementById('fmt-italic-btn').addEventListener('click',()=>formatText('italic'));
  document.getElementById('fmt-underline-btn').addEventListener('click',()=>formatText('underline'));
  document.getElementById('undo-btn').addEventListener('click',undoEdit);
  document.getElementById('redo-btn').addEventListener('click',redoEdit);
  document.getElementById('fmt-title-btn').addEventListener('click',()=>formatParagraph('h3'));
  document.getElementById('fmt-para-btn').addEventListener('click',()=>formatParagraph('p'));
  // v9.5.0 — Surlignage manuel (8 couleurs + "Aucun" pour retirer). Les
  // fonctions highlightSelection()/removeHighlight() sont définies dans
  // editor.js, juste après formatParagraph().
  document.querySelectorAll('.hl-swatch').forEach(btn => {
    btn.addEventListener('click', () => {
      const color = btn.dataset.hl;
      if (color === 'none') removeHighlight(); else highlightSelection(color);
    });
  });
  document.getElementById('analyze-btn').addEventListener('click',analyzeStyle);
  document.getElementById('clear-btn').addEventListener('click',clearStyle);
  document.getElementById('search-btn').addEventListener('click', handleSearch);
  document.getElementById('lex-panel-close').addEventListener('click', () => document.getElementById('lex-panel').classList.remove('active'));
  document.getElementById('writer').addEventListener('mouseup', saveCursorPosition);
  document.getElementById('writer').addEventListener('keyup', saveCursorPosition);
  document.getElementById('toggle-dark-btn').addEventListener('click',toggleMode);
  document.querySelectorAll('#palette-picker .palette-swatch').forEach(btn=>btn.addEventListener('click',()=>selectPalette(btn.dataset.palette)));
  document.querySelectorAll('#theme-picker .mode-indicator').forEach(btn=>btn.addEventListener('click',()=>selectTheme(btn.dataset.theme)));
  document.querySelectorAll('#uiscale-picker .mode-indicator').forEach(btn=>btn.addEventListener('click',()=>selectUiScale(btn.dataset.scale)));
  document.querySelectorAll('#textwidth-picker .mode-indicator').forEach(btn=>btn.addEventListener('click',()=>selectTextWidth(btn.dataset.width)));
  Object.keys(COMFORT).forEach(name=>document.querySelectorAll(COMFORT[name].picker+' .mode-indicator').forEach(btn=>btn.addEventListener('click',()=>selectComfort(name,btn.dataset.value))));
  document.getElementById('fmt-lang-btn').addEventListener('click',markPassageLanguage);
  document.getElementById('fmt-lang-clear-btn').addEventListener('click',clearPassageLanguage);
  document.getElementById('chapter-filter').addEventListener('input',applyChapterFilter);
  // Centre d'aide unique (AUD-03-024)
  document.getElementById('help-onboarding-btn').addEventListener('click',()=>{ closeShortcutsHelp(); startOnboardingTour(true); });
  document.getElementById('help-tour-btn').addEventListener('click',()=>{ closeShortcutsHelp(); startFullTour(getFullTourSteps()); });
  document.getElementById('help-privacy-btn').addEventListener('click',()=>showAiPrivacyNotice());
  document.getElementById('help-privacy-policy-btn').addEventListener('click',openPrivacyPolicy);
  document.getElementById('privacy-close-btn').addEventListener('click',closePrivacyPolicy);
  // Menu ⋮ des chapitres — élément unique, câblé une seule fois (v7.8.1)
  document.getElementById('cctx-rename').addEventListener('click',()=>{const i=_ctxMenuChapterIdx;closeAllChapterMenus();if(i!==null)renameChapterInline(i);});
  document.getElementById('cctx-tags').addEventListener('click',()=>{const i=_ctxMenuChapterIdx;closeAllChapterMenus();if(i!==null)editChapterTags(i);});
  document.getElementById('cctx-dup').addEventListener('click',()=>{const i=_ctxMenuChapterIdx;closeAllChapterMenus();if(i!==null)duplicateChapter(i);});
  document.getElementById('cctx-del').addEventListener('click',()=>{const i=_ctxMenuChapterIdx;closeAllChapterMenus();if(i!==null)deleteChapter(i);});
  document.getElementById('cctx-merge').addEventListener('click',()=>{const i=_ctxMenuChapterIdx;closeAllChapterMenus();if(i!==null)mergeWithNext(i);});
  document.getElementById('split-chapter-btn').addEventListener('click',splitChapterAtCaret);
  document.getElementById('chapter-list').addEventListener('scroll',closeAllChapterMenus);
  window.addEventListener('resize',closeAllChapterMenus);
  // Bascule Liste / Fiches (corkboard) — nouveau v7.10.0 (Lot 6).
  document.getElementById('view-list-btn').addEventListener('click',()=>setChapterViewMode('list'));
  document.getElementById('view-cork-btn').addEventListener('click',()=>setChapterViewMode('cork'));
  document.querySelectorAll('#font-picker .font-option').forEach(el=>{
    el.addEventListener('click',()=>selectFont(el.dataset.font));
    el.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();selectFont(el.dataset.font);}});
  });
  document.getElementById('add-weak-word-btn').addEventListener('click',addWeakWord);
  document.getElementById('add-quest-btn').addEventListener('click',addQuest);
  document.getElementById('add-char-btn').addEventListener('click',()=>addItem('chars'));
  document.getElementById('add-place-btn').addEventListener('click',()=>addItem('places'));
  document.querySelectorAll('.uni-view-list-btn').forEach(b=>b.addEventListener('click',()=>setUniverseViewMode('list')));
  document.querySelectorAll('.uni-view-cards-btn').forEach(b=>b.addEventListener('click',()=>setUniverseViewMode('cards')));
  document.getElementById('open-trash-btn').addEventListener('click',openTrash);
  document.getElementById('trash-close-btn').addEventListener('click',closeTrash);
  document.getElementById('reading-mode-btn').addEventListener('click',enterReadingMode);
  document.getElementById('reading-close-btn').addEventListener('click',exitReadingMode);
  document.getElementById('reading-note-btn').addEventListener('click',addRemarkFromReading); // v9.94.0 (AUD-10-008)
  REVIEW_PASSES.forEach(([k])=>document.getElementById('pass-'+k).addEventListener('change',e=>onPassToggle(k,e.target.checked))); // AUD-10-009
  document.getElementById('sprint-start-btn').addEventListener('click',startSprint);
  document.getElementById('sprint-reset-btn').addEventListener('click',resetSprint);

  document.getElementById('focus-btn').addEventListener('click',enterFocus);
  document.getElementById('focus-close-btn').addEventListener('click',exitFocus);
  document.getElementById('focus-writer').addEventListener('input',focusLiveSync);

  document.getElementById('ai-summary-btn').addEventListener('click',generateAISummary);
  document.getElementById('ai-panel-close').addEventListener('click',()=>document.getElementById('ai-summary-panel').classList.remove('active'));
  document.getElementById('ai-summary-copy').addEventListener('click',copyAISummaryToChapter);
  document.getElementById('ai-continue-btn').addEventListener('click',aiContinueSuggestions);
  document.getElementById('ai-check-btn').addEventListener('click',aiCheckInconsistencies);
  document.getElementById('ai-names-btn').addEventListener('click',aiGenerateNames);

  document.getElementById('ai-chat-btn').addEventListener('click',toggleAiChat);
  document.getElementById('ai-chat-ctx-chapter').addEventListener('change',updateAiChatContextNote);
  document.getElementById('ai-chat-close-btn').addEventListener('click',closeAiChat);
  document.getElementById('ai-chat-reset-btn').addEventListener('click',resetAiChatConversation);
  document.getElementById('ai-chat-mode-sel').addEventListener('change',e=>setAiMode(e.target.value)); // v9.93.0 (AUD-10-006)
  document.getElementById('ai-chat-send-btn').addEventListener('click',sendAiChatMessage);
  document.getElementById('ai-chat-input').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();sendAiChatMessage();}});
  document.getElementById('ai-selection-to-chat-btn').addEventListener('click',sendManuscriptSelectionToChat);

  document.getElementById('wc-gen-btn').addEventListener('click',renderWordCloud);
  document.getElementById('tl-add-btn').addEventListener('click',addTimelineEvent);
  document.getElementById('tl-cancel-edit-btn').addEventListener('click',cancelEditTimelineEvent);
  document.getElementById('tl-sort-btn').addEventListener('click',sortTimelineByChapters);

  document.getElementById('snapshot-btn').addEventListener('click',()=>{flushCurrentChapter();takeSnapshot(cur,'Manuel — '+new Date().toLocaleString('fr'));save();renderHistoryTab();toast('Snapshot sauvegardé','success');});
  document.getElementById('open-diff-btn').addEventListener('click',()=>openDiffViewer());
  document.getElementById('history-close-btn').addEventListener('click',()=>document.getElementById('history-overlay').classList.remove('active'));

  document.getElementById('graph-rebuild-btn').addEventListener('click',renderGraph);

  document.getElementById('voice-btn').addEventListener('click',()=>document.getElementById('tts-panel').classList.toggle('active'));
  document.getElementById('tts-close-btn').addEventListener('click',()=>document.getElementById('tts-panel').classList.remove('active'));
  document.getElementById('tts-play-btn').addEventListener('click',ttsPlay);
  document.getElementById('tts-pause-btn').addEventListener('click',ttsPause);
  document.getElementById('tts-stop-btn').addEventListener('click',ttsStop);
  document.getElementById('dictate-btn').addEventListener('click',toggleDictation);
  document.getElementById('tts-rate').addEventListener('input',e=>{document.getElementById('tts-rate-val').textContent=parseFloat(e.target.value).toFixed(1)+''+icon('x')+'';});
  initTTS(); initDictation();

  document.getElementById('writer').addEventListener('input',liveCounter);
  // v9.27.0 (AUD-01-027) — collage nettoyé dans l'éditeur et dans le mode Focus.
  document.getElementById('writer').addEventListener('paste', handleManuscriptPaste);
  document.getElementById('focus-writer').addEventListener('paste', handleManuscriptPaste);
  document.getElementById('chapter-title').addEventListener('blur',e=>updateTitle(e.target.innerText.trim()));
  document.getElementById('tension-slider').addEventListener('input',e=>updateTension(e.target.value));
  document.getElementById('chapter-status-sel').addEventListener('change',e=>{db.chapters[cur].status=e.target.value;renderChapterList();debouncedSave();if(e.target.value==='final')warnFinalWithoutPasses();});
  document.getElementById('find-replace-btn').addEventListener('click',openFindReplace);
  document.getElementById('fr-panel-close').addEventListener('click',closeFindReplace);
  document.getElementById('fr-find-input').addEventListener('input',doFind);
  ['fr-case-cb','fr-word-cb'].forEach(id=>document.getElementById(id).addEventListener('change',doFind));
  document.getElementById('fr-next-btn').addEventListener('click',frNext);
  document.getElementById('fr-replace-btn').addEventListener('click',frReplaceOne);
  document.getElementById('fr-replace-all-btn').addEventListener('click',frReplaceAll);
  document.getElementById('daily-goal-input').addEventListener('input',e=>{const v=readGoalInput(e.target);if(v===null)return;db.dailyGoal=v;debouncedSave();updateDailyStats();});
  document.getElementById('weekly-goal-input').addEventListener('input',e=>{const v=readGoalInput(e.target);if(v===null)return;db.weeklyGoal=v;debouncedSave();updateGoalsUI();});
  document.getElementById('goal-unit-sel').addEventListener('change',e=>setGoalUnit(e.target.value)); // v9.98.0 (AUD-11-007)
  document.getElementById('daily-minutes-input').addEventListener('input',e=>{const v=readGoalInput(e.target);if(v===null)return;db.dailyMinutes=v;debouncedSave();updateDailyStats();});
  document.getElementById('hide-counters-cb').addEventListener('change',e=>setHideCountersPref(e.target.checked)); // v9.97.0 (AUD-11-017)
  document.getElementById('goal-suggestion-apply').addEventListener('click',applyGoalSuggestion); // v9.91.0 (AUD-10-005)
  document.getElementById('sprint-duration-sel').addEventListener('change',e=>setSprintMinutesPref(e.target.value)); // v9.91.0 (AUD-10-017)
  document.getElementById('monthly-goal-input').addEventListener('input',e=>{const v=readGoalInput(e.target);if(v===null)return;db.monthlyGoal=v;debouncedSave();updateGoalsUI();});
  document.getElementById('manuscript-goal-input').addEventListener('input',e=>{db.wordGoal=parseInt(e.target.value)||0;debouncedSave();updateEstimatedFinishDate();});
  document.getElementById('project-type-sel').addEventListener('change',e=>selectProjectType(e.target.value));
  document.getElementById('chapter-notes-toggle-btn').addEventListener('click',()=>{
    document.getElementById('chapter-notes-panel').classList.toggle('u-d-none');
  });
  document.getElementById('chapter-word-goal-input').addEventListener('input',e=>{
    db.chapters[cur].wordGoal=parseInt(e.target.value)||0;debouncedSave();updateChapterWordGoalProgress();
  });
  document.getElementById('chapter-research-notes').addEventListener('input',e=>{
    db.chapters[cur].researchNotes=e.target.value;debouncedSave();
  });
  document.getElementById('plan-model-sel').addEventListener('change',e=>setPlanModel(e.target.value)); // v9.96.0 (AUD-10-013)
  SCENE_FIELDS.forEach(([k])=>document.getElementById('scene-'+k).addEventListener('input',e=>onSceneInput(k,e.target.value)));
  document.getElementById('missions-skip-btn').addEventListener('click',endOnboardingTour); // v9.95.0 (AUD-10-011)
  document.querySelectorAll('#missions-card [data-level]').forEach(b=>b.addEventListener('click',()=>setUsageLevel(b.dataset.level)));
  document.getElementById('usage-level-sel').addEventListener('change',e=>setUsageLevel(e.target.value)); // AUD-10-012
  // v7.0.0 — profils
  document.getElementById('my-profile-btn').addEventListener('click',openMyProfile);
  document.getElementById('logout-btn').addEventListener('click',logout);
  const manageBtn = document.getElementById('manage-profiles-btn');
  if (_currentProfile && _currentProfile.role === 'admin') { manageBtn.style.display=''; manageBtn.addEventListener('click',openManageProfiles); }
  else { manageBtn.style.display='none'; }
  document.getElementById('mp-save-name-btn').addEventListener('click',saveMyName);
  document.getElementById('mp-save-pwd-btn').addEventListener('click',saveMyPassword);
  document.getElementById('mp-save-question-btn').addEventListener('click',saveMyQuestion);
  // v9.44.0 (AUD-03-023) : Entrée valide aussi dans « Mon profil ».
  [['mp-my-name','mp-save-name-btn'],['mp-new-pwd2','mp-save-pwd-btn'],['mp-my-answer','mp-save-question-btn']].forEach(([i,b])=>
    document.getElementById(i).addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); document.getElementById(b).click(); } }));
  document.getElementById('my-profile-close-btn').addEventListener('click',closeMyProfile);
  document.getElementById('manage-profiles-close-btn').addEventListener('click',closeManageProfiles);
  document.getElementById('manage-add-profile-btn').addEventListener('click',adminAddProfile);

  document.getElementById('global-search-btn').addEventListener('click',openGlobalSearch);
  document.getElementById('search-input').addEventListener('input',e=>debouncedSearch(e.target.value));
  document.getElementById('search-overlay').addEventListener('click',e=>{if(e.target===e.currentTarget)closeGlobalSearch();});

  document.getElementById('new-weak-word').addEventListener('keydown',e=>{if(e.key==='Enter')addWeakWord();});
  document.getElementById('q-in').addEventListener('keydown',e=>{if(e.key==='Enter')addQuest();});
  document.getElementById('tl-event-text').addEventListener('keydown',e=>{if(e.key==='Enter')addTimelineEvent();});
  document.getElementById('lex-in').addEventListener('keydown',e=>{if(e.key==='Enter')handleSearch();});

  // Filtres de recherche dans les listes Personnages / Lieux / Quêtes (v7.5.0)
  document.getElementById('char-filter').addEventListener('input',e=>filterChars(e.target.value));
  document.getElementById('place-filter').addEventListener('input',e=>filterPlaces(e.target.value));
  document.getElementById('quest-filter').addEventListener('input',e=>filterQuests(e.target.value));

  // Aide-mémoire des raccourcis clavier (v7.5.0)
  document.getElementById('shortcuts-close-btn').addEventListener('click',closeShortcutsHelp);
  document.getElementById('shortcuts-hint-btn').addEventListener('click',openShortcutsHelp);
  initSidePanel();
  document.getElementById('sprint-start-menu-btn').addEventListener('click',()=>{ if(sprintInterval){ toast('Un sprint est déjà en cours.','info'); return; } startSprint(); });
  document.getElementById('sprint-chip').addEventListener('click',()=>openTabOrSubtab('tab-sprint'));
  document.getElementById('export-chapter-btn').addEventListener('click',()=>exportFromEditor('chapter'));
  document.getElementById('export-doc-btn').addEventListener('click',()=>exportFromEditor('doc'));

  document.addEventListener('keydown',e=>{
    if((e.ctrlKey||e.metaKey)&&e.key==='f'){e.preventDefault();openGlobalSearch();} // la recherche interroge le registre des types (schema.js)
    if((e.ctrlKey||e.metaKey)&&!e.shiftKey&&!e.altKey&&e.key.toLowerCase()==='e'){e.preventDefault();exportShortcut();}
    // Bug corrigé (v9.13.0, testé en conditions réelles) : save()/touchDocumentMeta()
    // lisent db.chapters.length sans garde — plantage garanti sur Ctrl+S dans
    // l'écran roman graphique (db.chapters n'existe pas pour ce docType).
    // saveGraphicNovel(true) est le chemin de sauvegarde dédié à ce docType.
    if((e.ctrlKey||e.metaKey)&&e.key==='s'){
      e.preventDefault();
      docTypeOf(db).saveNow();
      flushPendingSyncPushes();
    }
    // v7.6.0 : Annuler/Rétablir — exclu des autres champs de saisie (voir
    // isTypingTarget dans editor.js) pour ne pas gêner le undo natif ailleurs
    // (ex. mode Focus, titres) ni un vrai Ctrl+Z dans un champ de recherche.
    // Lot 4 (v9.13.0) : ce raccourci global appelait toujours undoEdit/redoEdit
    // (spécifiques aux chapitres, db.chapters[cur]) — plantage garanti à
    // Ctrl+Z/Ctrl+Y sur l'écran roman graphique (db.chapters n'existe pas
    // pour ce docType). Bascule maintenant vers gnUndo/gnRedo dans ce cas.
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!isTypingTarget(e.target)&&!document.getElementById('focus-overlay').classList.contains('active')){
      e.preventDefault();
      if(e.shiftKey) docTypeOf(db).redo(); else docTypeOf(db).undo();
    }
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='y'&&!isTypingTarget(e.target)&&!document.getElementById('focus-overlay').classList.contains('active')){
      e.preventDefault();
      docTypeOf(db).redo();
    }
    // v7.5.0 : "?" ouvre l'aide-mémoire, sauf si l'utilisateur est en train de
    // taper (sinon impossible d'écrire un vrai "?" dans le texte du roman).
    if(e.key==='?' && e.target.tagName!=='INPUT' && e.target.tagName!=='TEXTAREA' && !e.target.isContentEditable){
      e.preventDefault();openShortcutsHelp();
    }
    // Échap : géré par escapeArbiter() (une seule couche à la fois, voir plus haut).
    // v9.42.0 (AUD-03-020) : le piège ne vise plus que les vraies modales (aria-modal="true") ;
    // avant, une bulle d'aide ou un panneau flottant visible détournait Tab depuis la zone d'écriture.
    // v9.1.1 — Bug d'accessibilité rapporté (test clavier) : rien n'empêchait
    // Tab de faire sortir le focus d'une fenêtre ouverte vers la page
    // derrière. Générique : s'applique à toute fenêtre role="dialog"
    // actuellement visible (couvre déjà toutes les fenêtres existantes,
    // et les futures sans rien à modifier ailleurs), boucle Tab/Maj+Tab à
    // l'intérieur de ses éléments focusables.
    if(e.key==='Tab'){
      const openDialogs = Array.from(document.querySelectorAll('[role="dialog"][aria-modal="true"]'))
        .filter(d => d.offsetWidth > 0 || d.offsetHeight > 0 || d.getClientRects().length > 0);
      if(openDialogs.length){
        const dialog = openDialogs.find(d => d.contains(document.activeElement)) || openDialogs[openDialogs.length-1];
        const focusable = Array.from(dialog.querySelectorAll(
          'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'
        )).filter(el => el.offsetWidth>0||el.offsetHeight>0||el.getClientRects().length>0);
        if(focusable.length){
          const first = focusable[0], last = focusable[focusable.length-1];
          if(e.shiftKey && document.activeElement === first){ e.preventDefault(); last.focus(); }
          else if(!e.shiftKey && document.activeElement === last){ e.preventDefault(); first.focus(); }
          else if(!dialog.contains(document.activeElement)){ e.preventDefault(); first.focus(); }
        }
      }
    }
  });

  // v7.5.0 : confirmation avant de fermer/recharger l'onglet s'il reste des
  // modifications non encore persistées (frappe des 600 dernières ms).
  window.addEventListener('beforeunload', e => {
    // v9.3.1 — Idem visibilitychange : ne rien laisser en suspens à la
    // fermeture (best-effort, sans attendre — le navigateur ne garantit
    // pas qu'une requête réseau ait le temps de se terminer ici).
    flushPendingSyncPushes(true);
    if (_unsavedChanges) { e.preventDefault(); e.returnValue = ''; }
  });

  document.getElementById('memory-index-btn').addEventListener('click', indexNarrative);
  document.getElementById('memory-query-btn').addEventListener('click', queryNarrativeMemory);
  document.getElementById('memory-query-input').addEventListener('keydown', e => { if(e.key==='Enter') queryNarrativeMemory(); });

  // Menus déroulants de la toolbar + sous-navigation des onglets groupés (v7.4.0)
  relocateLexToolsForMobile();
  { const tb = document.querySelector('#editor-wrapper .toolbar'); if (tb) tb.addEventListener('scroll', updateToolbarScrollHint, { passive: true }); window.addEventListener('resize', updateToolbarScrollHint); setTimeout(updateToolbarScrollHint, 300); }
  initToolbarDropdowns();
  initToolbarPin();
  initSubtabNavs();
}

// Menus déroulants de la barre d'outils (¶ Paragraphe / 🛠️ Outils / 🔎 Rechercher).
// v9.2.3 — Demande explicite de l'utilisateur : sur PC, Synonymes/Antonymes
// reste dans la barre d'outils (inchangé). Sur mobile, faute de place, ce
// bloc rejoint IA & Mémoire → IA (voir #ia-lex-tools-mount, index.html).
// Fait une seule fois au chargement (comme le reste de l'app, qui ne réagit
// pas à un redimensionnement en direct) — rouvrir/recharger l'app suffit si
// l'appareil change.
// v9.82.0 (AUD-08-021) : indice de défilement (dégradé à droite) quand la barre d'outils mobile déborde.
function updateToolbarScrollHint() {
  const t = document.querySelector('#editor-wrapper .toolbar'); if (!t) return;
  t.classList.toggle('toolbar-more', t.scrollWidth - t.scrollLeft - t.clientWidth > 4);
}
function relocateLexToolsForMobile() {
  const wrapper = document.getElementById('lex-tools-wrapper');
  const mount = document.getElementById('ia-lex-tools-mount');
  if (!wrapper || !mount) return;
  if (window.innerWidth <= 768) {
    // Une fois dans l'onglet IA, plus besoin du repli derrière ✨▾ : la
    // place ne manque pas comme dans la barre d'outils.
    const toggleBtn = document.getElementById('lex-tools-toggle-btn');
    const group = document.getElementById('lex-tools-group');
    if (toggleBtn) toggleBtn.classList.add('u-d-none');
    if (group) { group.classList.remove('open'); group.classList.add('u-d-flex'); group.style.display = 'flex'; }
    mount.appendChild(wrapper);
    mount.classList.remove('u-d-none');
  }
}

// v9.2.3 — Nouveau bouton du menu "Outils" : insère la date et l'heure
// actuelles à l'endroit du curseur dans le texte (même mécanisme que
// l'insertion d'un synonyme, voir insertWordAtCursor()/saveCursorPosition()
// dans panels.js).
function insertDateTimeAtCursor() {
  saveCursorPosition();
  const now = new Date();
  const formatted = now.toLocaleDateString('fr-FR') + ' ' + now.toLocaleTimeString('fr-FR', { hour:'2-digit', minute:'2-digit' });
  insertWordAtCursor(formatted);
}

// v9.5.4 — Épinglage de la barre d'outils au défilement (mobile uniquement,
// voir .toolbar-fixed dans style.css). Demande précise : la barre reste à
// sa place normale tant qu'on est en haut de l'écran ; dès qu'on défile
// assez pour qu'elle sortirait de l'écran, elle se fixe en haut pour rester
// accessible ; en remontant jusqu'à son emplacement d'origine, elle
// redevient normale — exactement le comportement de position:sticky, mais
// recréé ici en JavaScript car sticky s'est révélé peu fiable dans cette
// mise en page (grid + flex imbriqués). #toolbar-sentinel (index.html) est
// un repère invisible placé exactement à l'emplacement naturel de la barre :
// IntersectionObserver nous dit en temps réel, et sans la moindre ambiguïté
// d'ancêtre CSS, quand ce repère quitte l'écran par le haut (son
// boundingClientRect.top devient négatif) — c'est le seul signal fiable
// utilisé ici. threshold:0 suffit, on n'a besoin de savoir que "visible ou
// pas", pas d'un pourcentage de visibilité.
function initToolbarPin(){
  const sentinel = document.getElementById('toolbar-sentinel');
  const toolbar = document.querySelector('.toolbar');
  const wrapper = document.getElementById('editor-wrapper');
  if (!sentinel || !toolbar || !wrapper || typeof IntersectionObserver === 'undefined') return;
  new IntersectionObserver(entries => {
    entries.forEach(entry => {
      const pinned = entry.boundingClientRect.top < 0;
      // v9.63.1 : hauteur à réserver = celle de la barre en flux (mesurée AVANT de la sortir du flux) + sa marge basse.
      if (pinned && !toolbar.classList.contains('toolbar-fixed')) {
        wrapper.style.setProperty('--toolbar-h', (toolbar.offsetHeight + parseFloat(getComputedStyle(toolbar).marginBottom || '0')) + 'px');
      }
      toolbar.classList.toggle('toolbar-fixed', pinned);
      wrapper.classList.toggle('toolbar-fixed-active', pinned);
    });
  }, { threshold: 0 }).observe(sentinel);
}
function initToolbarDropdowns(){
  document.querySelectorAll('.toolbar-dropdown').forEach(dd=>{
    const trigger=dd.querySelector('.toolbar-dropdown-btn');
    const menu=dd.querySelector('.toolbar-menu');
    trigger.addEventListener('click',e=>{
      e.stopPropagation();
      const wasOpen=menu.classList.contains('open');
      document.querySelectorAll('.toolbar-menu.open').forEach(m=>m.classList.remove('open'));
      if(!wasOpen)menu.classList.add('open');
    });
    menu.querySelectorAll('button').forEach(item=>{
      item.addEventListener('click',()=>menu.classList.remove('open'));
    });
  });
  // v7.42.1 — Bascule Synonymes/Antonymes (mobile uniquement, voir
  // style.css) : même principe que les menus ci-dessus, sans réutiliser
  // .toolbar-dropdown/.toolbar-menu (qui sont masqués par défaut même sur
  // desktop) car ce bloc doit, lui, rester visible en permanence sur
  // desktop — seul son comportement mobile change.
  const lexBtn = document.getElementById('lex-tools-toggle-btn');
  const lexGroup = document.getElementById('lex-tools-group');
  lexBtn.addEventListener('click', e => {
    e.stopPropagation();
    const wasOpen = lexGroup.classList.contains('open');
    document.querySelectorAll('.toolbar-menu.open').forEach(m=>m.classList.remove('open'));
    lexGroup.classList.toggle('open', !wasOpen);
    lexBtn.setAttribute('aria-expanded', String(!wasOpen));
  });
  document.getElementById('search-btn').addEventListener('click', () => {
    lexGroup.classList.remove('open');
    lexBtn.setAttribute('aria-expanded', 'false');
  });
  document.getElementById('insert-datetime-btn').addEventListener('click', insertDateTimeAtCursor);
  document.addEventListener('click', e => {
    // v7.43.2 — Bug bloquant rapporté : ce gestionnaire refermait le
    // panneau Synonymes/Antonymes (et les menus déroulants) même quand le
    // clic avait lieu À L'INTÉRIEUR d'eux (choisir "Antonymes" dans la
    // liste, ou toucher le champ texte) — un clic sur un <select> ou un
    // <input> remonte normalement jusqu'à document. Sur mobile, ça rendait
    // la fonction Synonymes totalement inutilisable : impossible de choisir
    // le type ou de taper un mot sans que le panneau se referme aussitôt.
    if (!e.target.closest('.toolbar-dropdown')) {
      document.querySelectorAll('.toolbar-menu.open').forEach(m=>m.classList.remove('open'));
    }
    if (!e.target.closest('#lex-tools-group') && e.target !== lexBtn && !lexBtn.contains(e.target)) {
      lexGroup.classList.remove('open');
      lexBtn.setAttribute('aria-expanded', 'false');
    }
    closeAllChapterMenus();
  });
}

// ═══════════════════════════════════════════════════════
// SAUVEGARDE AUTO À LA PERTE DE FOCUS (nouveau v7.13.0, Lot 10)
// Alternative fiable à un dialogue "sauvegarder avant de fermer" : les
// navigateurs n'autorisent plus de texte personnalisé sur ce dialogue, et ne
// garantissent pas qu'une requête réseau ait le temps de se terminer avant
// la fermeture réelle de l'onglet. Ici, la page reste vivante assez
// longtemps après avoir perdu le focus pour que l'envoi se termine.
// ═══════════════════════════════════════════════════════
// v9.22.0 — Fermeture, masquage ou changement d'application : (1) la dernière
// frappe est enregistrée localement tout de suite (la sauvegarde différée de
// 600 ms pouvait ne jamais avoir lieu), (2) ce qui est dû en ligne part
// immédiatement depuis la mémoire. Si l'envoi ne peut pas aboutir (page tuée,
// gros manuscrit > 64 Ko qui n'accepte pas keepalive), la file de reprise le
// renverra au prochain démarrage.
let _leaving = false;
async function onPageLeaving() {
  if (_leaving) return;
  _leaving = true;
  try {
    if (typeof _currentDocumentId !== 'undefined' && _currentDocumentId && !document.body.classList.contains('library-mode')) {
      if (document.body.classList.contains('graphicnovel-mode') && typeof saveGraphicNovel === 'function') await saveGraphicNovel(true);
      else if (_unsavedChanges && typeof flushCurrentChapter === 'function') {
        flushCurrentChapter();
        // v9.33.0 (AUD-02-008) — copie du chapitre à la fermeture/au masquage si son texte a changé.
        if (typeof snapshotIfChangedSinceLoad === 'function') snapshotIfChangedSinceLoad('Fermeture — ' + new Date().toLocaleString('fr'));
        await save();
      }
    }
  } catch (e) { /* le masquage ne doit jamais lever d'erreur */ }
  // v9.73.0 (AUD-07-010) : l'index de la bibliothèque est écrit en différé pendant l'écriture ; on le met à jour avant
  // que la page ne disparaisse, juste avant l'envoi urgent.
  try { if (typeof flushDocumentMeta === 'function') await flushDocumentMeta(); } catch (e) { /* idem */ }
  flushPendingSyncPushes(true);
  _leaving = false;
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    onPageLeaving();
    if (typeof syncAllLibraryManuscripts === 'function') syncAllLibraryManuscripts('focus-loss');
  }
});
window.addEventListener('pagehide', () => { onPageLeaving(); });

// ═══════════════════════════════════════════════════════
// BOOTSTRAP — v7.0.0 : passe par le système de profils (voir profiles.js)
// v7.22.0 : si cet appareil ne connaît pas encore la clé de synchronisation
// (et n'a jamais choisi de s'en passer), on demande d'abord cette clé — voir
// renderSyncKeyGate() dans profiles.js — avant même l'écran de connexion.
// ═══════════════════════════════════════════════════════
window.onload = async () => {
  document.title = 'Plume'; // v9.81.0 (AUD-08-019) : plus de numéro de version dans le titre ; refreshPageTitle() suit l'écran
  const verEl = document.getElementById('app-version-label');
  if (verEl) verEl.textContent = 'Plume · v' + APP_VERSION;
  const libVerEl = document.getElementById('library-version-label');
  if (libVerEl) libVerEl.textContent = 'Plume · v' + APP_VERSION;
  await initIDB();
  // v8.0.2 — Si des clés étaient restées en échec lors de la dernière
  // session (fermeture de l'onglet avant la fin du backoff), on reprend
  // tout de suite, sans attendre la prochaine connexion ou écriture.
  if (getPendingSyncKeys().length) scheduleSyncRetry();
  // v7.40.0 — bascule afficher/masquer sur les champs statiques (présents
  // dans index.html dès le chargement, contrairement aux écrans gate qui se
  // reconstruisent à chaque rendu — voir profiles.js pour ceux-là).
  // lib-sync-key-input a déjà son propre bouton de révélation dédié
  // (lib-sync-key-reveal-btn, library.js) — pas de bascule ajoutée dessus,
  // pour éviter un doublon d'icône.
  initPasswordToggle('mp-old-pwd');
  initPasswordToggle('mp-new-pwd');
  initPasswordToggle('mp-new-pwd2');
  initPasswordToggle('lib-gh-token');
  if (needsSyncKeySetup()) renderSyncKeyGate();
  else await bootProfiles();
};
