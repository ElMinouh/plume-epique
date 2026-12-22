'use strict';
// ═══════════════════════════════════════════════════════
// SCHÉMA & VERSIONING
// Fichier isolé, sans dépendance au DOM, extrait de router.js en v6.1.0
// pour pouvoir être testé indépendamment de l'application
// (voir tests/test-runner.html).
// ═══════════════════════════════════════════════════════
const SCHEMA_VERSION = 17;

// Type de projet (nouveau v7.36.0, ergonomie) : adapte simplement le
// vocabulaire de l'app selon le genre du manuscrit — la structure de
// données (db.quests) ne change pas, seul le libellé affiché change.
const PROJECT_TYPES = {
  'fantasy':      { label:'Roman (fantasy / aventure)', questsLabel:'Quêtes',    questsSingular:'une quête',    questsIcon:'target' },
  'contemporain': { label:'Roman contemporain',          questsLabel:'Intrigues', questsSingular:'une intrigue', questsIcon:'route' },
  'polar':        { label:'Polar / thriller',            questsLabel:'Enquêtes',  questsSingular:'une enquête',  questsIcon:'search' },
  'essai':        { label:'Essai / non-fiction',         questsLabel:'Objectifs', questsSingular:'un objectif',  questsIcon:'compass' }
};
function questsLabelFor(projectType) {
  return (PROJECT_TYPES[projectType] || PROJECT_TYPES['fantasy']).questsLabel;
}

// ═══════════════════════════════════════════════════════
// HISTORIQUE « ESPACÉ » (v9.25.0, audit AUD-01-023)
// Jusqu'ici : 30 copies par chapitre/page, une toutes les 5 minutes — soit
// environ 2 h 30 de recul seulement, pour un poids énorme (un manuscrit de
// 90 Ko de texte pesait 2,9 Mo, dont 95 % d'historique, renvoyé en entier à
// chaque synchronisation). Désormais : des copies de plus en plus espacées à
// mesure qu'elles vieillissent, sur un mois :
//   • moins d'1 h : une copie par tranche de 15 min ;
//   • moins de 24 h : une par tranche de 3 h ;
//   • moins de 30 jours : une par tranche de 2 jours ;
//   • au-delà de 30 jours : abandonnées ;
//   • les instantanés MANUELS (étiquette « Manuel… ») sont toujours gardés.
// `list` : tableau d'instantanés {ts, label, ...}, du plus récent au plus
// ancien. Renvoie un nouveau tableau, dans le même ordre. Fonction pure.
// ═══════════════════════════════════════════════════════
const HISTORY_MAX_AUTO = 20;
const HISTORY_MAX_MANUAL = 20;
// v9.71.0 (audit AUD-07-001) — PLAFOND D'OCTETS. Une copie contient le HTML complet du chapitre : 20 copies d'un
// chapitre = ×21 sur son poids, et tout l'historique voyage dans le manuscrit (sérialisé, chiffré, haché et envoyé en
// un seul bloc, refusé par le serveur au-delà de 20 Mio). On borne donc aussi le volume des copies AUTOMATIQUES d'un
// même chapitre (ou d'une même page) : les plus anciennes tombent d'abord, la plus récente est toujours gardée. Les
// copies manuelles ne comptent pas dans ce plafond et ne sont jamais retirées par lui.
const HISTORY_MAX_AUTO_BYTES = 2000000;
function snapshotBytes(sn) { return sn && typeof sn.content === 'string' ? sn.content.length : 0; }
// v9.79.0 (audit AUD-07-001, correction du lot 2) — PLAFOND TOTAL. Le plafond par chapitre ci-dessus ne protège pas un roman
// dont TOUS les chapitres ont leurs 20 copies : 60 chapitres de 2 500 mots × 20 copies = 15,4 Mo d'historique pour 0,8 Mo de
// texte, soit ≈ 22,6 Mo une fois chiffré (mesuré sur le vrai code), au-dessus de la limite d'envoi de 20 Mio du serveur.
// On borne donc aussi l'ENSEMBLE des copies automatiques d'un manuscrit (8 Mo de texte clair ≈ 11 Mo chiffrés) : les plus
// anciennes tombent d'abord, tous chapitres confondus, mais la copie automatique la plus récente de chaque chapitre est
// toujours gardée et les copies MANUELLES ne sont jamais retirées. Renvoie true si quelque chose a été retiré.
const HISTORY_MAX_TOTAL_BYTES = 8 * 1000 * 1000;
function trimHistoryTotal(history, maxBytes) {
  if (!history || typeof history !== 'object') return false;
  const cap = maxBytes || HISTORY_MAX_TOTAL_BYTES;
  let total = 0;
  const candidates = [];
  for (const k of Object.keys(history)) {
    const list = history[k];
    if (!Array.isArray(list)) continue;
    let protegee = false; // la plus récente copie automatique de ce chapitre
    const tries = list.filter(sn => !/^Manuel/.test((sn && sn.label) || '')).sort((a, b) => (b.ts || 0) - (a.ts || 0));
    for (const sn of tries) {
      total += snapshotBytes(sn);
      if (!protegee) { protegee = true; continue; }
      candidates.push({ k, sn });
    }
  }
  if (total <= cap) return false;
  candidates.sort((a, b) => (a.sn.ts || 0) - (b.sn.ts || 0)); // les plus anciennes d'abord
  const retirees = new Map();
  for (const c of candidates) {
    if (total <= cap) break;
    total -= snapshotBytes(c.sn);
    if (!retirees.has(c.k)) retirees.set(c.k, new Set());
    retirees.get(c.k).add(c.sn);
  }
  for (const [k, set] of retirees) history[k] = history[k].filter(sn => !set.has(sn));
  return retirees.size > 0;
}
function thinSnapshots(list, now, maxAuto, maxBytes) {
  if (!Array.isArray(list) || list.length <= 1) return Array.isArray(list) ? list.slice() : [];
  const limitAuto = maxAuto || HISTORY_MAX_AUTO;
  const MIN = 60000, H = 60 * MIN, D = 24 * H;
  const sorted = list.slice().sort((a, b) => (b.ts || 0) - (a.ts || 0));
  const seen = new Set();
  const autos = [], manuals = [];
  for (const sn of sorted) {
    if (/^Manuel/.test(sn.label || '')) { if (manuals.length < HISTORY_MAX_MANUAL) manuals.push(sn); continue; }
    const age = Math.max(0, now - (sn.ts || 0));
    let slot;
    if (age < H) slot = 'a' + Math.floor(age / (15 * MIN));
    else if (age < D) slot = 'b' + Math.floor(age / (3 * H));
    else if (age < 30 * D) slot = 'c' + Math.floor(age / (2 * D));
    else continue;
    if (seen.has(slot)) continue; // le plus récent de chaque tranche passe en premier
    seen.add(slot);
    if (autos.length < limitAuto) autos.push(sn);
  }
  const capBytes = maxBytes || HISTORY_MAX_AUTO_BYTES;
  let total = 0, keep = 0;
  for (const sn of autos) { // autos : du plus récent au plus ancien
    total += snapshotBytes(sn);
    if (keep > 0 && total > capBytes) break; // la copie la plus récente passe toujours
    keep++;
  }
  return autos.slice(0, keep).concat(manuals).sort((a, b) => (b.ts || 0) - (a.ts || 0));
}

// v9.27.0 (audit AUD-01-020) — échappement d'un TEXTE BRUT avant insertion dans du HTML
// (innerHTML) : à utiliser partout où une valeur n'est pas du HTML à assainir mais
// du texte (message d'erreur, titre, nom saisi…), y compris dans un attribut.
// DOMPurify.sanitize() assainit du HTML, il n'échappe pas les guillemets d'un attribut.
function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// ═══════════════════════════════════════════════════════
// COMPTAGE DE MOTS ET DATE LOCALE (v9.34.0, audit AUD-02-005 / 006)
// Déplacés ici (avant dans router.js) pour être chargés — et donc testés — par la vraie
// suite : le harnais de test en avait une copie qui masquait les défauts.
//
// Comptage : même convention que Word. Une « suite de caractères entre deux espaces »
// compte pour un mot si elle contient au moins une lettre ou un chiffre. Ainsi « l'homme »,
// « peut-être » et « cœur » valent 1 (l'ancien comptage coupait aux apostrophes, aux
// traits d'union et au « œ ») ; les espaces insécables que l'éditeur insère (&nbsp;, avant
// « ! » ou « : ») ne sont plus comptés comme un mot « nbsp » ; un tiret de dialogue seul non plus.
// ═══════════════════════════════════════════════════════
function getWordCount(t) {
  const plain = String(t || '').replace(/<[^>]*>/g, ' ')
    .replace(/&(?:nbsp|#160|#xa0);/gi, ' ').replace(/&(?:amp|lt|gt|quot|#39|apos);/gi, '')
    .replace(/[   ]/g, ' ');
  let n = 0;
  for (const w of plain.split(/\s+/)) if (/[\p{L}\p{N}]/u.test(w)) n++;
  return n;
}
// v9.76.0 (audit AUD-07-004) — LIBRAIRIES CHARGÉES À LA DEMANDE. d3, Chart.js, JSZip, jsPDF, html2canvas et mammoth (64 %
// des octets transférés au démarrage, ≈ 526 Ko sur 822 Ko compressés) étaient des <script> synchrones de l'<head> :
// téléchargés, analysés et exécutés avant la première peinture par TOUT le monde, alors qu'elles ne servent qu'au graphe
// des relations, aux graphiques, aux exports et à l'import DOCX. Elles sont maintenant chargées à la première
// utilisation (même mécanisme que docx, ensureDocx dans export-format-utils.js). Les fichiers restent dans CORE_ASSETS
// (sw.js) : le service worker les a déjà en cache, donc le hors ligne est inchangé.
// ⚠️ Une version de librairie se change ici, dans index.html (plus pour celles-ci), sw.js et package.json : un test vérifie
// la cohérence (lot-aud07-7-chargement.test.js).
const VENDOR_LIBS = {
  d3:          { src: 'vendor/d3-7.9.0.min.js',                    ready: () => typeof d3 !== 'undefined' },
  chart:       { src: 'vendor/chart-4.5.1.umd.min.js',             ready: () => typeof Chart !== 'undefined' },
  jszip:       { src: 'vendor/jszip-3.10.1.min.js',                ready: () => typeof JSZip !== 'undefined' },
  jspdf:       { src: 'vendor/jspdf-4.2.1.umd.min.js',             ready: () => typeof jspdf !== 'undefined' && !!jspdf.jsPDF },
  html2canvas: { src: 'vendor/html2canvas-1.4.1.min.js',           ready: () => typeof html2canvas === 'function' },
  mammoth:     { src: 'vendor/mammoth-1.12.3.browser.min.js',      ready: () => typeof mammoth !== 'undefined' }
};
const _libLoading = {};
// Renvoie une promesse : true si la librairie est disponible (déjà chargée ou chargée maintenant), false sinon (échec du
// chargement : hors ligne sans cache, fichier absent). Les appels simultanés partagent le même chargement ; après un échec,
// le prochain appel réessaie.
function ensureLib(id) {
  const lib = VENDOR_LIBS[id];
  if (!lib) return Promise.resolve(false);
  if (lib.ready()) return Promise.resolve(true);
  if (_libLoading[id]) return _libLoading[id];
  _libLoading[id] = new Promise(resolve => {
    const el = document.createElement('script');
    el.src = lib.src;
    el.onload = () => { const ok = lib.ready(); if (!ok) delete _libLoading[id]; resolve(ok); };
    el.onerror = () => { delete _libLoading[id]; resolve(false); };
    document.head.appendChild(el);
  });
  return _libLoading[id];
}

// v9.75.0 (audit AUD-07-003) — COMPTAGE MIS EN CACHE PAR CHAPITRE. La somme des mots du manuscrit était recalculée en
// entier (deux remplacements d'expression régulière et un découpage sur le HTML de CHAQUE chapitre) à chaque frappe —
// deux fois quand un objectif de mots est défini — puis une troisième fois à chaque enregistrement : 4 ms pour 80 000
// mots, 21 ms pour 400 000, par passe (mesuré), davantage sur un téléphone. Désormais le décompte d'un chapitre est
// retenu avec le texte qui l'a produit : un chapitre dont le contenu n'a pas changé n'est jamais recompté (comparaison
// de chaîne : immédiate quand c'est la même chaîne). Le cache est une WeakMap : rien n'est ajouté à l'objet chapitre,
// donc rien ne part dans le manuscrit enregistré, synchronisé ou exporté.
const _wordCountCache = new WeakMap();
function chapterWordCount(ch) {
  if (!ch) return 0;
  const content = ch.content;
  const hit = _wordCountCache.get(ch);
  if (hit && hit.src === content) return hit.n;
  const n = getWordCount(content);
  _wordCountCache.set(ch, { src: content, n });
  return n;
}
function chaptersTotalWords(chapters) {
  let total = 0;
  for (const ch of (chapters || [])) total += chapterWordCount(ch);
  return total;
}
// Ancien comptage, conservé UNIQUEMENT pour recaler l'historique des statistiques (rebaseWordStats).
function legacyWordCount(t) {
  const m = (t || '').replace(/<[^>]*>/g, ' ').match(/[a-zA-Z0-9À-ÿ]+/g);
  return m ? m.length : 0;
}
// Clé de date JJ locale (AAAA-MM-JJ). L'ancienne clé passait par toISOString() (UTC) : en France le
// « jour » changeait à 1 h ou 2 h du matin, décalant objectif journalier, série et graphique.
function dateKey(d) {
  d = d || new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
// v9.80.0 (AUD-08-013) : accord en nombre à la française (0 et 1 au singulier) — remplace les « manuscrit(s) ».
function plur(n, singulier, pluriel) { return Math.abs(n) >= 2 ? pluriel : singulier; }
// v9.89.0 (audit AUD-09-011) — helpers qui existaient en plusieurs exemplaires (escapeRegExp ×3, formatMo ×2) : en scripts classiques
// le dernier fichier chargé écrase les autres EN SILENCE (la version française de formatMo de library.js était du code mort).
// Un test (lot-aud09-7) échoue si une même fonction globale est déclarée dans deux fichiers.
function escapeRegExp(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
// Taille en Mo, à la française : « 1,5 Mo », « 52 Mo », « < 0,1 Mo » pour un volume presque nul.
function formatMo(octets) {
  if (octets > 0 && octets < 0.05 * 1048576) return '< 0,1 Mo';
  const mo = octets / 1048576;
  return (mo >= 10 ? String(Math.round(mo)) : String(Math.round(mo * 10) / 10).replace('.', ',')) + ' Mo';
}
function getTodayKey() { return dateKey(new Date()); }
// Le nouveau comptage change les totaux : sans recalage, les objectifs hebdomadaire et mensuel
// (total d'aujourd'hui moins total d'avant la période) seraient faux pendant 7 à 30 jours. Une seule
// fois par manuscrit, on décale TOUT l'historique du même écart (les écarts entre jours sont conservés).
function rebaseWordStats(data) {
  if (!data || data.wordCountRebased) return data;
  data.wordCountRebased = true;
  const stats = data.sessionStats;
  if (!stats || !Object.keys(stats).length) return data;
  let oldT = 0, newT = 0;
  const add = c => { oldT += legacyWordCount(c); newT += getWordCount(c); };
  if (isGraphicDoc(data)) (data.pages || []).forEach(p => (p.elements || []).forEach(el => { if (el.type === 'text') add(el.content); }));
  else (data.chapters || []).forEach(ch => add(ch.content));
  const offset = newT - oldT;
  if (offset) for (const k of Object.keys(stats)) if (typeof stats[k] === 'number') stats[k] = Math.max(0, stats[k] + offset);
  return data;
}

// ═══════════════════════════════════════════════════════
// CORBEILLE DE MANUSCRITS (v9.39.0, audit AUD-02-014)
// Supprimer un manuscrit le met à la corbeille 30 jours : l'entrée de l'index porte `trashedAt` (horodatage) et
// reste dans `documents` ; son contenu chiffré reste sur l'appareil et sur le serveur. La fusion des index garde
// l'entrée la plus récemment modifiée : mettre à la corbeille ou restaurer met `lastModified` à jour ; et modifier
// le manuscrit depuis un appareil resté en retard le fait ressortir de la corbeille (jamais l'inverse : aucune perte).
// Passé le délai, la suppression définitive est faite par la même voie qu'avant (pierre tombale `deleted`).
// ═══════════════════════════════════════════════════════
const DOC_TRASH_TTL_MS = 30 * 24 * 3600 * 1000;
function liveDocuments(list) { return ((list && list.documents) || []).filter(d => d && !d.trashedAt); }
function trashedDocuments(list) { return ((list && list.documents) || []).filter(d => d && d.trashedAt); }
function docTrashDaysLeft(entry, now) {
  return Math.max(0, Math.ceil((DOC_TRASH_TTL_MS - ((now || Date.now()) - (entry.trashedAt || 0))) / 86400000));
}
function expiredTrashedDocuments(list, now) {
  return trashedDocuments(list).filter(d => (now || Date.now()) - d.trashedAt >= DOC_TRASH_TTL_MS);
}

// Pierres tombales (manuscrits supprimés `deleted`, profils supprimés `deletedProfiles`) : conservées 90 jours.
const DOC_TOMBSTONE_TTL_MS = 90 * 24 * 3600 * 1000;
function mergeTombstones(a, b, now) {
  const byId = new Map();
  for (const t of [].concat(a || [], b || [])) {
    if (!t || !t.id) continue;
    if (now - (t.at || 0) > DOC_TOMBSTONE_TTL_MS) continue;
    const prev = byId.get(t.id);
    if (!prev || (t.at || 0) < (prev.at || 0)) byId.set(t.id, { id: t.id, at: t.at || now });
  }
  return Array.from(byId.values());
}
function genChapterId() {
  return (crypto.randomUUID ? crypto.randomUUID() : 'ch_'+Date.now().toString(36)+Math.random().toString(36).slice(2,8));
}

// ═══════════════════════════════════════════════════════
// ROMAN GRAPHIQUE / LIVRE ILLUSTRÉ (nouveau, module pages illustrées)
// Un manuscrit "roman graphique" (db.docType === 'roman_graphique') utilise
// db.pages au lieu de db.chapters : chaque page est une mise en page libre
// d'images et de blocs de texte (voir GRAPHIC_GABARITS ci-dessous pour les
// gabarits de départ). Les images elles-mêmes ne sont JAMAIS stockées ici
// (voir js/images.js) — seule une référence (imageId) l'est, pour ne pas
// alourdir le document synchronisé (localStorage + API Gist).
// ═══════════════════════════════════════════════════════
// ═══════════════════════════════════════════════════════
// REGISTRE DES TYPES DE DOCUMENT (v9.85.0, audit AUD-09-002 / 003)
// Avant : chaque gestionnaire global (Ctrl+S, Ctrl+Z, Ctrl+Y, Ctrl+E, Ctrl+F, ouverture, déconnexion) testait
// `db.docType === 'roman_graphique'` — 18 endroits dans 6 fichiers. Oublier un endroit plantait (v9.13.0 : Ctrl+S, Ctrl+Z ;
// v9.84.1 : Ctrl+F sur `db.chapters` inexistant). Désormais le type DIT ce qu'il sait faire et les gestionnaires l'interrogent :
// ajouter un type (bande dessinée…) = ajouter une entrée ici, sans retoucher les gestionnaires.
// Aide et raccourcis (fenêtre « ? ») : chaque type liste SES raccourcis (shortcuts), une note éventuelle, et dit s'il a des visites.
// Les actions sont des fonctions paresseuses : graphicnovel.js, editor.js… sont chargés après ce fichier.
// Un test (lot-aud09-3) interdit de comparer `docType` à 'roman_graphique' hors de ce fichier et de graphicnovel.js.
// ═══════════════════════════════════════════════════════
function _docPlainText(html) { return String(html == null ? '' : html).replace(/<[^>]*>/g, ' '); }
// Occurrences de q (déjà en minuscules) dans un texte : { total, snippets } (3 extraits au plus).
function _docFindInText(text, q) {
  const lower = text.toLowerCase(); let idx = 0; const occs = [];
  while ((idx = lower.indexOf(q, idx)) !== -1) { occs.push(idx); idx++; }
  const snippets = occs.slice(0, 3).map(pos => {
    const s = Math.max(0, pos - 60), e = Math.min(text.length, pos + q.length + 60);
    return text.slice(s, e).replace(/\s+/g, ' ').trim();
  });
  return { total: occs.length, snippets };
}
// ═══════════════════════════════════════════════════════
// PLUSIEURS ONGLETS (v10.4.0, AUD-12 DEC-025 — relecture croisée) : chaque onglet garde sa propre copie du manuscrit en
// mémoire ; deux onglets sur le même manuscrit s'écrasaient sans message (reproduit). Verrous du navigateur (Web Locks),
// libérés tout seuls à la fermeture de l'onglet ; sans cette fonction du navigateur, comportement d'avant.
// ═══════════════════════════════════════════════════════
function tabLocks() { return typeof navigator !== 'undefined' && navigator.locks ? navigator.locks : null; }
// Lecture-modification-écriture d'un index partagé : un seul onglet à la fois.
function withTabLock(name, fn) { const locks = tabLocks(); return locks ? locks.request('plume_' + name, () => fn()) : fn(); }
let _docTab = null; // manuscrit réservé par CET onglet : { name, release }
function releaseDocTab() { if (_docTab) { _docTab.release(); _docTab = null; } }
// false : déjà ouvert dans un autre onglet (la réservation précédente de cet onglet est alors conservée).
async function claimDocTab(docId) {
  const name = 'plume_doc_' + docId, locks = tabLocks();
  if (!locks || (_docTab && _docTab.name === name)) return true;
  return new Promise(resolve => {
    locks.request(name, { ifAvailable: true }, lock => {
      if (!lock) { resolve(false); return undefined; }
      return new Promise(release => { releaseDocTab(); _docTab = { name, release }; resolve(true); });
    }).catch(() => resolve(true));
  });
}

const DOC_TYPES = {
  texte: {
    label: 'Texte',
    shortcuts: [['Gras', 'Ctrl+B'], ['Italique', 'Ctrl+I'], ['Souligné', 'Ctrl+U'], ['Annuler', 'Ctrl+Z'], ['Rétablir', 'Ctrl+Y'],
      ['Réordonner un chapitre (focus dessus)', 'Alt+↑/↓'], ['Rechercher dans tout le projet', 'Ctrl+F'], ['Sauvegarder immédiatement', 'Ctrl+S'], ['Exporter le manuscrit', 'Ctrl+E']],
    shortcutsNote: '',
    tours: true,                // premiers pas et visite complète décrivent l'éditeur de texte
    saveNow() { flushCurrentChapter(); save(); },
    async saveForClose() { flushCurrentChapter(); await save(); if (typeof flushDocumentMeta === 'function') await flushDocumentMeta(); },
    undo() { undoEdit(); },
    redo() { redoEdit(); },
    exportShortcut() { exportFromEditor('doc'); },
    open() { initApp(); },
    refreshView: true,          // l'éditeur peut être réaffiché depuis `db` (refreshEditorFromDb)
    protectedFromHotReload: false,
    // Résultats de la recherche globale dans le contenu principal : [{ total, icon, label, snippets, go }]
    search(q) {
      const out = [];
      (db.chapters || []).forEach((ch, i) => {
        const r = _docFindInText(_docPlainText(ch.content), q);
        if (r.total) out.push({ total: r.total, icon: 'book-open', label: ch.title, snippets: r.snippets, go: () => changeCh(i) });
      });
      return out;
    }
  },
  roman_graphique: {
    label: 'Roman graphique',
    shortcuts: [['Déplacer le bloc sélectionné de 1 %', 'Flèches'], ['Déplacer de 5 %', 'Maj+Flèches'], ['Supprimer le bloc sélectionné', 'Suppr'],
      ['Déplacer une page (focus sur son numéro)', 'Alt+↑/↓'], ['Annuler', 'Ctrl+Z'], ['Rétablir', 'Ctrl+Y'],
      ['Rechercher dans le texte des pages', 'Ctrl+F'], ['Mode Lecture : page précédente ou suivante', '←/→'], ['Sauvegarder immédiatement', 'Ctrl+S'], ['Exporter le livre', 'Ctrl+E']],
    shortcutsNote: 'Le placement libre des images et des textes se fait sur grand écran (plus de 900 px de large). Sur tablette ou téléphone, vous choisissez un gabarit et remplacez les images.',
    tours: false,               // premiers pas et visite complète ne décrivent pas cet écran
    saveNow() { saveGraphicNovel(true); },
    async saveForClose() { await saveGraphicNovel(true); },
    undo() { gnUndo(); },
    redo() { gnRedo(); },
    exportShortcut() { if (typeof gnOpenBookExportModal === 'function') gnOpenBookExportModal(); },
    open() { openGraphicNovelScreen(); },
    refreshView: false,
    protectedFromHotReload: true, // pas de rechargement à chaud de l'éditeur du roman graphique
    search(q) {
      const out = [];
      (db.pages || []).forEach((p, i) => {
        const text = (p.elements || []).filter(el => el.type === 'text').map(el => _docPlainText(el.content)).join(' ');
        const r = _docFindInText(text, q);
        if (r.total) out.push({ total: r.total, icon: 'book-open', label: 'Page ' + (i + 1), snippets: r.snippets, go: () => gnSetActivePage(i) });
      });
      return out;
    }
  }
};
// Type d'un document (ou d'une entrée d'index) ; un type inconnu ou absent se comporte comme « texte ».
function docTypeOf(d) { return DOC_TYPES[d && d.docType] || DOC_TYPES.texte; }
function isGraphicDoc(d) { return !!d && d.docType === 'roman_graphique'; }

function genPageId() {
  return (crypto.randomUUID ? crypto.randomUUID() : 'pg_'+Date.now().toString(36)+Math.random().toString(36).slice(2,8));
}
function genElementId() {
  return (crypto.randomUUID ? crypto.randomUUID() : 'el_'+Date.now().toString(36)+Math.random().toString(36).slice(2,8));
}

function makeImageElement(x, y, w, h) {
  // focusX/focusY : position du pan à l'intérieur du cadre (0-100, 50=centré).
  // zoom : 100 = l'image couvre juste le cadre (recadrage minimal), >100 rapproche.
  // frameShape : forme du cadre visible ('rect' | 'rounded' | 'oval') — l'image
  // reste rectangulaire, seul le cadre qui la découpe change de forme.
  return { id: genElementId(), type:'image', x, y, w, h, rotation:0,
    imageId:null, imageW:0, imageH:0, fit:'cover', focusX:50, focusY:50, zoom:100, frameShape:'rect', alt:'' };
}
// GN_TEXT_FONTS : clés stables (jamais renommées, seul le libellé peut
// changer) — voir graphicnovel.js pour le mappage clé → police CSS.
function makeTextElement(x, y, w, h, extra) {
  return Object.assign({ id: genElementId(), type:'text', x, y, w, h, rotation:0,
    content:'', fontFamily:'palatino', fontSize:16, align:'left', bold:false, italic:false,
    lineHeight:1.5, letterSpacing:0, color:'', background:'', bgOpacity:0, textEffect:'none' }, extra||{});
}

// Gabarits de départ : positions/tailles en % de la page. Chaque gabarit
// instancie de vrais éléments (via makeImageElement/makeTextElement) — une
// fois posés, ils restent librement déplaçables/redimensionnables, le
// gabarit n'est qu'un point de départ, pas une contrainte figée.
const GRAPHIC_GABARITS = {
  plein: { label:'Pleine page', build: () => [
    makeImageElement(0, 0, 100, 76),
    makeTextElement(6, 80, 88, 16)
  ]},
  split: { label:'Image + texte', build: () => [
    makeImageElement(0, 0, 54, 100),
    makeTextElement(60, 10, 36, 80)
  ]},
  duo: { label:'Duo, texte sous chacune', build: () => [
    makeImageElement(0, 0, 47, 58), makeTextElement(0, 60, 47, 15),
    makeImageElement(53, 0, 47, 58), makeTextElement(53, 60, 47, 15)
  ]},
  duoEmpile: { label:'Duo empilé + texte', build: () => [
    makeImageElement(0, 0, 56, 44), makeImageElement(0, 48, 56, 44),
    makeTextElement(60, 4, 36, 92)
  ]},
  quatuor: { label:'Quatre images, texte sous chacune', build: () => [
    makeImageElement(2, 2, 46, 34), makeTextElement(2, 37, 46, 9),
    makeImageElement(52, 2, 46, 34), makeTextElement(52, 37, 46, 9),
    makeImageElement(2, 50, 46, 34), makeTextElement(2, 85, 46, 9),
    makeImageElement(52, 50, 46, 34), makeTextElement(52, 85, 46, 9)
  ]},
  texteSeul: { label:'Texte seul', build: () => [
    makeTextElement(14, 32, 72, 36, { fontSize:26, align:'center' })
  ]}
};
const GRAPHIC_GABARIT_ORDER = ['plein','split','duo','duoEmpile','quatuor','texteSeul'];

function defaultGraphicPage(gabaritKey) {
  const key = GRAPHIC_GABARITS[gabaritKey] ? gabaritKey : 'plein';
  return { id: genPageId(), background:'#f4ecd8', elements: GRAPHIC_GABARITS[key].build() };
}

function DEFAULT_DB_GRAPHIC() {
  return {
    _schemaVersion: SCHEMA_VERSION,
    docType: 'roman_graphique',
    title: '',
    pages: [ defaultGraphicPage('texteSeul') ],
    trash: [], history:{}, plugins:{}, customGabarits: [],
    darkMode:true, gistId:'', sessionStats:{},
    accentPalette:'marine-or', paperMode:false,
    projectType:'fantasy', wordCountRebased:true
  };
}

// v9.26.0 (audit AUD-01-018) — Un manuscrit enregistré par une version PLUS
// RÉCENTE de Plume (appareil déjà mis à jour) ne doit jamais être ouvert ni
// réécrit par une version plus ancienne : elle ne connaît pas ses champs et
// rabaisserait son numéro de schéma, ce qui ferait rejouer des migrations sur
// des données déjà migrées. On refuse avec un message clair.
const SCHEMA_TOO_NEW_MESSAGE = "Ce projet a été enregistré par une version plus récente de Plume. Mettez l'application à jour (rechargez la page puis acceptez la mise à jour) avant de l'ouvrir.";
function migrateDb(data) {
  const v = data._schemaVersion || 1;
  if (v > SCHEMA_VERSION) throw new Error(SCHEMA_TOO_NEW_MESSAGE);
  if (v < 2) {
    if (!data.timeline) data.timeline = [];
    if (!data.tabOrder) data.tabOrder = [];
    if (!data.weakWords) data.weakWords = ['juste','très'];
  }
  if (v < 3) {
    if (!data.history) data.history = {};
    if (!data.plugins) data.plugins = {};
    if (!data.sessionStats) data.sessionStats = {};
  }
  if (v < 4) {
    // Attribution d'un identifiant stable à chaque chapitre + migration de l'historique
    // (auparavant indexé par position, ce qui cassait tout en cas de suppression/réorganisation)
    const oldHistory = data.history || {};
    const newHistory = {};
    (data.chapters||[]).forEach((ch, idx) => {
      if (!ch.id) ch.id = genChapterId();
      if (oldHistory[String(idx)]) newHistory[ch.id] = oldHistory[String(idx)];
    });
    data.history = newHistory;
  }
  if (v < 5) {
    // Ajout du statut par chapitre (brouillon / à revoir / final)
    (data.chapters||[]).forEach(ch => { if (!ch.status) ch.status = 'draft'; });
  }
  if (v < 6) {
    // Corbeille des chapitres supprimés + objectifs hebdomadaire/mensuel
    if (!data.trash) data.trash = [];
    if (typeof data.weeklyGoal !== 'number') data.weeklyGoal = 3000;
    if (typeof data.monthlyGoal !== 'number') data.monthlyGoal = 12000;
  }
  if (v < 7) {
    // Titre du manuscrit (bibliothèque multi-manuscrits, nouveau v7.2.0)
    if (typeof data.title !== 'string') data.title = '';
  }
  if (v < 8) {
    // Regroupement des 16 anciens onglets en 7 catégories (v7.4.0) — l'ordre
    // à plat n'a plus de sens, on le remplace par le nouvel ordre par défaut.
    // Aucune donnée n'est perdue : seul l'ordre d'affichage des onglets est
    // réinitialisé (un éventuel réordonnancement manuel des onglets ne sera
    // pas conservé).
    data.tabOrder = ['tab-map','tab-sprint','tab-univers','tab-ia-memoire','tab-analysegroup','tab-systeme','tab-config'];
  }
  if (v < 9) {
    // Apparence personnalisable : palette de couleurs, thème papier, police
    // d'écriture (v7.7.0). Valeurs par défaut = rendu identique à avant.
    if (!data.accentPalette) data.accentPalette = 'marine-or';
    if (typeof data.paperMode !== 'boolean') data.paperMode = false;
    if (!data.editorFont) data.editorFont = 'literata';
  }
  if (v < 10) {
    // Tags libres sur les chapitres (v7.8.0), en plus du statut fixe.
    (data.chapters||[]).forEach(ch => { if (!Array.isArray(ch.tags)) ch.tags = []; });
  }
  if (v < 11) {
    // Objectif de mots pour le manuscrit entier, affiché en barre de
    // progression sur la carte bibliothèque (v7.9.0).
    if (typeof data.wordGoal !== 'number') data.wordGoal = 0;
  }
  if (v < 12) {
    // Statistiques avancées (v7.12.0, Lot 9) : activité par heure de la
    // journée (pour "meilleur moment d'écriture").
    // Note v7.16.0 : ce palier ajoutait aussi un `data.autoGistInterval`
    // (intervalle de sauvegarde Gist par MANUSCRIT) — devenu un vestige dès
    // la v7.14.0, remplacé par `libsettings.autoGistInterval` (par PROFIL,
    // voir library.js). Le champ n'est plus jamais lu ; on ne l'écrit plus
    // non plus ici. Un `data.autoGistInterval` déjà présent dans un document
    // existant reste tel quel (inoffensif, simplement ignoré).
    if (!Array.isArray(data.hourlyActivity) || data.hourlyActivity.length !== 24) data.hourlyActivity = new Array(24).fill(0);
  }
  if (v < 13) {
    // Correction (audit) : personnages/lieux/quêtes n'avaient pas d'identifiant
    // stable, et les liens entre eux (.links[].idx) référençaient une simple
    // POSITION dans le tableau — supprimer un élément décalait les index
    // suivants et faisait pointer silencieusement les liens vers le mauvais
    // élément. Idem pour db.timeline[].chapterIdx. Même classe de bug déjà
    // corrigée pour les chapitres en v<4 (voir plus haut) ; on l'applique ici
    // à chars/places/quests et à la chronologie.
    ['chars','places','quests'].forEach(type => {
      (data[type]||[]).forEach(item => { if (!item.id) item.id = genChapterId(); });
    });
    ['chars','places','quests'].forEach(type => {
      (data[type]||[]).forEach(item => {
        if (Array.isArray(item.links)) {
          item.links = item.links.map(l => {
            if (l.id !== undefined) return l; // déjà au nouveau format
            const target = (data[l.type]||[])[l.idx];
            return target ? { type:l.type, id:target.id } : null;
          }).filter(Boolean);
        }
      });
    });
    (data.timeline||[]).forEach(evt => {
      if (evt.chapterIdx !== undefined && evt.chapterId === undefined) {
        const ch = (data.chapters||[])[evt.chapterIdx];
        if (ch) evt.chapterId = ch.id;
        delete evt.chapterIdx;
      }
    });
  }
  if (v < 14) {
    // Réorganisation des onglets (audit ergonomie v7.36.0) : Structure rejoint
    // Analyse, Sprint rejoint Config, tous deux en sous-onglets — ils ne sont
    // plus des identifiants valides de premier niveau.
    if (Array.isArray(data.tabOrder)) {
      data.tabOrder = data.tabOrder.filter(id => id !== 'tab-map' && id !== 'tab-sprint');
    }
    // Type de projet (adapte le vocabulaire de l'app, ex. "Quêtes" → "Intrigues").
    if (typeof data.projectType !== 'string') data.projectType = 'fantasy';
    // Objectif de mots et notes de recherche par chapitre (nouveau).
    (data.chapters||[]).forEach(ch => {
      if (typeof ch.wordGoal !== 'number') ch.wordGoal = 0;
      if (typeof ch.researchNotes !== 'string') ch.researchNotes = '';
    });
  }
  if (v < 15) {
    // Module Roman graphique / livre illustré (nouveau) : tout document
    // existant est un document "texte" classique — db.pages n'existe que
    // pour les nouveaux manuscrits créés en roman graphique (voir
    // DEFAULT_DB_GRAPHIC ci-dessus). Champ ajouté ici uniquement pour que
    // le reste du code puisse toujours lire data.docType sans vérifier
    // s'il existe.
    if (typeof data.docType !== 'string') data.docType = 'texte';
    if (!Array.isArray(data.pages)) data.pages = [];
  }
  if (v < 16) {
    // Cadrage avancé des images (pan/zoom/rotation/forme du cadre) : les
    // roman graphiques créés avant cette version ont des images sans ces
    // champs — on les complète avec des valeurs neutres (cadrage inchangé,
    // cadre rectangulaire) pour ne rien déplacer visuellement à l'ouverture.
    (data.pages||[]).forEach(pg => {
      (pg.elements||[]).forEach(el => {
        if (el.type !== 'image') return;
        if (typeof el.focusX !== 'number') el.focusX = 50;
        if (typeof el.focusY !== 'number') el.focusY = 50;
        if (typeof el.zoom !== 'number') el.zoom = 100;
        if (typeof el.frameShape !== 'string') el.frameShape = 'rect';
        if (typeof el.rotation !== 'number') el.rotation = 0;
      });
    });
  }
  if (v < 17) {
    // Mise en forme professionnelle du texte + déplacement libre : les
    // blocs de texte créés avant cette version n'ont pas ces champs —
    // valeurs neutres pour ne rien changer visuellement à l'ouverture.
    (data.pages||[]).forEach(pg => {
      (pg.elements||[]).forEach(el => {
        if (el.type !== 'text') return;
        if (typeof el.bold !== 'boolean') el.bold = false;
        if (typeof el.italic !== 'boolean') el.italic = false;
        if (typeof el.lineHeight !== 'number') el.lineHeight = 1.5;
        if (typeof el.letterSpacing !== 'number') el.letterSpacing = 0;
        if (typeof el.bgOpacity !== 'number') el.bgOpacity = 0;
        if (typeof el.textEffect !== 'string') el.textEffect = 'none';
      });
    });
  }
  data._schemaVersion = SCHEMA_VERSION;
  rebaseWordStats(data);
  return data;
}

const DEFAULT_DB = () => ({
  _schemaVersion: SCHEMA_VERSION,
  docType: 'texte',
  pages: [],
  title: '',
  chapters: [{ id: genChapterId(), title:'Chapitre 1', content:'', tension:20, summary:'', status:'draft', tags:[], wordGoal:0, researchNotes:'' }],
  chars:[], places:[], quests:[], timeline:[], history:{}, plugins:{},
  weakWords:['juste','très'],
  tabOrder:['tab-univers','tab-ia-memoire','tab-analysegroup','tab-systeme','tab-config'],
  darkMode:true, gistId:'', dailyGoal:500, goalUnit:'words', dailyMinutes:30, weeklyGoal:3000, monthlyGoal:12000, sessionStats:{}, activeDays:{}, aiIgnored:[], sprint:null, trash:[],
  accentPalette:'marine-or', paperMode:false, editorFont:'literata', wordGoal:0,
  hourlyActivity: new Array(24).fill(0),
  projectType:'fantasy', wordCountRebased:true
});
