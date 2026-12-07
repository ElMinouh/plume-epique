'use strict';
// v9.34.0 (AUD-02-020) — champ d'objectif vidé ou invalide : on ne change rien (avant, 500/3000/12000
// étaient enregistrés dès qu'on effaçait le champ pour retaper une valeur).
function readGoalInput(el) {
  const n = parseInt(el.value, 10);
  return n >= 1 ? n : null;
}
// v9.80.0 (AUD-08-003) : « aujourd'hui » = total actuel − total à la PREMIÈRE ouverture du jour (db.dayStart).
// Avant, la base était le total à l'ouverture du manuscrit (sessionWordsStart) : fermer puis rouvrir
// remettait « aujourd'hui » et l'objectif journalier à 0. sessionWordsStart reste la base de « Cette séance ».
function dayStartWords(totalW) {
  const today = getTodayKey();
  if (!db.dayStart || db.dayStart.k !== today) db.dayStart = { k: today, w: totalW };
  return db.dayStart.w;
}
function wordsToday(totalW) { return Math.max(0, totalW - dayStartWords(totalW)); }
// v9.97.0 (AUD-11-001) : l'objectif du jour est atteint par les mots NETS ou par 20 minutes de saisie effective
// (db.activeDays) : un jour passé à couper et reformuler vaut un jour d'écriture, comme dans la série (AUD-10-004).
const EFFORT_GOAL_SECONDS = 20 * 60;
function activeSecondsToday() { return Math.round((db.activeDays || {})[getTodayKey()] || 0); }
// v9.98.0 (AUD-11-007) : l'auteur choisit la mesure de son objectif du jour : mots (défaut, comportement de la v9.97.0),
// minutes de saisie, ou aucun objectif (ni barre ni message ; série et statistiques restent). Champs db.goalUnit / db.dailyMinutes.
const GOAL_UNITS = ['words', 'minutes', 'none'];
function goalUnit() { return GOAL_UNITS.includes(db.goalUnit) ? db.goalUnit : 'words'; }
function dailyMinutesGoal() { return db.dailyMinutes >= 1 ? db.dailyMinutes : 30; }
function dayGoalPct(todayW, goal) {
  const u = goalUnit();
  if (u === 'none') return 0;
  if (u === 'minutes') return Math.min(100, Math.round(activeSecondsToday() / (dailyMinutesGoal() * 60) * 100));
  return Math.min(100, Math.max(Math.round(todayW / goal * 100), Math.round(activeSecondsToday() / EFFORT_GOAL_SECONDS * 100)));
}
function applyGoalUnitUI() {
  const u = goalUnit(), g = id => document.getElementById(id);
  if (document.body) document.body.classList.toggle('goal-none', u === 'none');
  const sel = g('goal-unit-sel'); if (sel) sel.value = u;
  const w = g('goal-words-row'); if (w) w.hidden = u !== 'words';
  const m = g('goal-minutes-row'); if (m) m.hidden = u !== 'minutes';
  const bar = g('goal-bar-wrap'), lbl = g('goal-label'); if (bar) bar.hidden = u === 'none'; if (lbl) lbl.hidden = u === 'none';
  const mi = g('daily-minutes-input'); if (mi) mi.value = dailyMinutesGoal();
}
function setGoalUnit(v) {
  if (!GOAL_UNITS.includes(v)) return;
  db.goalUnit = v; debouncedSave(); applyGoalUnitUI(); updateDailyStats();
}
// v9.97.0 (AUD-11-017) : mode « sans chiffres » (préférence d'APPAREIL, comme la durée du sprint) : masque les compteurs et
// la barre d'objectif de la barre latérale et les messages d'objectif. Le panneau Statistiques reste consultable.
const HIDE_COUNTERS_KEY = 'plume_hide_counters';
function hideCountersPref() { try { return localStorage.getItem(HIDE_COUNTERS_KEY) === '1'; } catch (e) { return false; } }
function setHideCountersPref(v) {
  try { if (v) localStorage.setItem(HIDE_COUNTERS_KEY, '1'); else localStorage.removeItem(HIDE_COUNTERS_KEY); } catch (e) { /* valable pour cette session */ }
  applyHideCounters();
}
function applyHideCounters() {
  const on = hideCountersPref();
  if (document.body) document.body.classList.toggle('hide-counters', on);
  const cb = document.getElementById('hide-counters-cb'); if (cb) cb.checked = on;
}
// v9.80.0 (AUD-08-004) : db.sessionStats[jour] est un TOTAL cumulé ; le graphique « mots par jour » doit tracer
// l'écart avec le dernier total connu avant ce jour (0 si le jour n'a pas d'entrée), et « aujourd'hui » via dayStart.
function dailyWordsSeries(n, totalW) {
  const stats = db.sessionStats || {}, keys = Object.keys(stats).sort(), out = [], today = getTodayKey();
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(); d.setDate(d.getDate() - i); const key = dateKey(d);
    if (key === today && db.dayStart && db.dayStart.k === today && typeof totalW === 'number') { out.push(Math.max(0, totalW - db.dayStart.w)); continue; }
    if (typeof stats[key] !== 'number') { out.push(0); continue; }
    const prev = keys.filter(k => k < key).pop();
    out.push(Math.max(0, stats[key] - (prev !== undefined ? stats[prev] : 0)));
  }
  return out;
}
// v9.83.0 (AUD-08-017) : au changement de thème, les graphiques déjà tracés reprennent les couleurs du thème.
function refreshThemedCharts() {
  const c = chartPalette()[0];
  try {
    if (typeof longChart !== 'undefined' && longChart) { const d = longChart.data.datasets[0]; d.borderColor = c; d.backgroundColor = withAlpha(c, .5); longChart.update('none'); }
    if (typeof sessionChart !== 'undefined' && sessionChart) { const d = sessionChart.data.datasets[0]; d.borderColor = c; d.backgroundColor = withAlpha(c, .5); sessionChart.update('none'); }
    if (typeof tensionChart !== 'undefined' && tensionChart) { const d = tensionChart.data.datasets[0]; d.borderColor = c; d.backgroundColor = withAlpha(c, .08); if (tensionChart.data.datasets[1]) tensionChart.data.datasets[1].borderColor = chartPalette()[1]; tensionChart.update('none'); }
  } catch (e) { /* purement cosmétique */ }
}
// v9.90.0 (AUD-10-014) : temps de saisie effectif de la séance (en mémoire, jamais enregistré). À chaque appel
// (chaque frappe), on ajoute l'écart avec l'appel précédent s'il est inférieur à 60 s ; une pause plus longue
// ne compte pas. Repart de zéro quand la séance change (sessionStartTime est réinitialisé à l'ouverture).
const ACTIVE_GAP_MAX_MS = 60000;
let _activeMs = 0, _activeLastTs = 0, _activeForStart = null;
function trackActiveTime(now) {
  if (_activeForStart !== sessionStartTime) { _activeForStart = sessionStartTime; _activeMs = 0; _activeLastTs = 0; }
  if (_activeLastTs && now - _activeLastTs < ACTIVE_GAP_MAX_MS) { const d = now - _activeLastTs; _activeMs += d; recordActiveSeconds(d); }
  _activeLastTs = now;
}
// v9.91.0 (AUD-10-004) : db.activeDays[jour] = secondes de saisie effective ce jour-là. Un jour passé à couper et
// reformuler (total de mots en baisse) est un vrai jour d'écriture : la série ne doit plus dépendre du gain net.
// Champ DÉRIVÉ (comme sessionStats) : exclu de l'arbitrage de synchro et de l'empreinte du Gist.
function recordActiveSeconds(deltaMs) {
  if (!db || (!db.chapters && !db.pages)) return; // v9.101.0 (AUD-11-002) : le roman graphique (db.pages) compte aussi
  if (!db.activeDays) db.activeDays = {};
  const k = getTodayKey();
  db.activeDays[k] = Math.round(((db.activeDays[k] || 0) + deltaMs / 1000) * 10) / 10;
}
const ACTIVE_DAY_MIN_SECONDS = 60; // un jour compte comme « jour d'écriture » à partir d'une minute de saisie
function activeTypingMs() {
  if (_activeForStart !== sessionStartTime) return 0;
  return _activeMs;
}
function updateDailyStats() {
  // Garde db.chapters (v9.15.0) : undefined pour un roman graphique — cette
  // fonction est spécifique aux manuscrits texte, gnUpdateDailyStats()
  // (graphicnovel.js) est son équivalent pour l'autre docType.
  if (!db.chapters) return;
  const today = getTodayKey();
  const totalW = chaptersTotalWords(db.chapters);
  if (!db.sessionStats) db.sessionStats = {};
  db.sessionStats[today] = totalW;
  // v7.12.0 (Lot 9) : accumulation de l'activité par heure de la journée,
  // pour la statistique « meilleur moment d'écriture ». On compare au total
  // connu lors du dernier appel de CETTE session (pas au total d'une session
  // précédente) pour ne jamais attribuer les mots déjà écrits avant à
  // l'heure actuelle — voir trackHourlyActivity() ci-dessous.
  trackHourlyActivity(totalW);
  const todayW = wordsToday(totalW);
  const netToday = totalW - dayStartWords(totalW);
  const el_total = document.getElementById('total-words'), el_today = document.getElementById('today-words');
  if (el_total) el_total.innerText = totalW;
  // v9.97.0 (AUD-11-001) : une journée de coupes n'est plus affichée « 0 » : le net signé est montré (comme dans Statistiques).
  if (el_today) el_today.innerText = netToday < 0 ? '−' + Math.abs(netToday) : todayW;
  const goal = db.dailyGoal || 500, pct = dayGoalPct(todayW, goal);
  ['goal-bar','sidebar-goal-bar'].forEach(id => { const el=document.getElementById(id); if(el) el.style.width=pct+'%'; });
  const lbl = document.getElementById('goal-label'); if (lbl) lbl.textContent = pct + ' %';
  // Correction (audit) : updateDailyStats() est appelée à CHAQUE frappe (via liveCounter()) : on ne félicite
  // qu'une fois par jour (_goalCelebratedDay). v9.97.0 (AUD-11-015) : la barre se met à jour tout de suite, mais le
  // message attend 3 s sans frappe (et la sortie des modes Focus et Lecture) pour ne pas couper la phrase en cours.
  if (pct >= 100 && _goalCelebratedDay !== today) scheduleGoalMessage(today);
  updateGoalsUI(totalW);
  updateEstimatedFinishDate();
}
let _goalCelebratedDay = null, _goalMsgTimer = null;
const GOAL_MSG_DELAY_MS = 3000;
function scheduleGoalMessage(today) {
  clearTimeout(_goalMsgTimer);
  _goalMsgTimer = setTimeout(() => { _goalMsgTimer = null; emitGoalMessage(today); }, GOAL_MSG_DELAY_MS);
}
function emitGoalMessage(today) {
  if (_goalCelebratedDay === today || getTodayKey() !== today || !db.chapters) return;
  const totalW = chaptersTotalWords(db.chapters), todayW = wordsToday(totalW);
  if (goalUnit() === 'none') { _goalCelebratedDay = today; return; }
  if (dayGoalPct(todayW, db.dailyGoal || 500) < 100) return; // l'auteur a supprimé du texte entre-temps
  if (hideCountersPref()) { _goalCelebratedDay = today; return; } // AUD-11-017 : « sans chiffres », aucun message
  const immersif = ['focus-overlay', 'reading-overlay'].some(id => { const el = document.getElementById(id); return !!(el && el.classList.contains('active')); });
  if (immersif) { scheduleGoalMessage(today); return; }
  _goalCelebratedDay = today;
  // v9.91.0 (AUD-10-005) : message factuel (ce qui est accompli, où en est la révision) au lieu d'un éloge vide.
  const min = Math.round(activeSecondsToday() / 60), net = totalW - dayStartWords(totalW);
  if (goalUnit() === 'minutes') toast('Objectif atteint : ' + min + ' ' + plur(min, 'minute', 'minutes') + " de saisie aujourd'hui." + revisionSentence(), 'success');
  else if (todayW >= (db.dailyGoal || 500)) toast('Objectif atteint : ' + todayW + ' ' + plur(todayW, 'mot', 'mots') + " aujourd'hui." + revisionSentence(), 'success');
  else toast('Séance accomplie : ' + min + ' ' + plur(min, 'minute', 'minutes') + ' de saisie, ' + (net > 0 ? '+' : net < 0 ? '−' : '') + Math.abs(net) + ' ' + plur(Math.abs(net), 'mot', 'mots') + '.' + revisionSentence(), 'success');
}

// ═══════════════════════════════════════════════════════
// OBJECTIFS HEBDOMADAIRE & MENSUEL (nouveau v6.2.0)
// db.sessionStats stocke le total cumulé de mots par jour ; on retrouve le
// nombre de mots écrits sur les N derniers jours en soustrayant le total
// enregistré juste avant le début de la période.
// ═══════════════════════════════════════════════════════
function getWordsInLastNDays(n, totalW) {
  // Correction v7.16.0 : le `cutoff.setHours(0,0,0,0)` (minuit LOCAL) suivi
  // d'un `.toISOString()` (qui convertit en UTC) décalait la clé d'un jour
  // pour tout fuseau horaire en avance sur UTC (Europe, Asie...), puisque
  // minuit local devient 22h/23h la veille en UTC. `getTodayKey()` et
  // `db.sessionStats` n'ont eux jamais zéro l'heure — cutoffKey doit rester
  // sur la même convention (voir aussi computeWritingStreak() ci-dessous).
  const cutoff = new Date(); cutoff.setDate(cutoff.getDate()-n);
  const cutoffKey = dateKey(cutoff);
  const before = Object.entries(db.sessionStats||{}).filter(([k]) => k < cutoffKey).sort((a,b)=>b[0].localeCompare(a[0]));
  const baseline = before.length ? before[0][1] : 0;
  return Math.max(0, totalW - baseline);
}
function updateGoalsUI(totalW) {
  // Garde db.chapters (v9.15.0) : appelée sans argument (tabs.js), le repli
  // ci-dessous lisait db.chapters sans condition — undefined pour un roman
  // graphique.
  totalW = totalW ?? (db.chapters ? chaptersTotalWords(db.chapters) : 0);
  const weekW = getWordsInLastNDays(7, totalW), monthW = getWordsInLastNDays(30, totalW);
  const wGoal = db.weeklyGoal || 3000, mGoal = db.monthlyGoal || 12000;  const wPct = Math.min(100, Math.round(weekW/wGoal*100)), mPct = Math.min(100, Math.round(monthW/mGoal*100));
  const wBar = document.getElementById('week-goal-bar'); if (wBar) wBar.style.width = wPct+'%';
  const wLbl = document.getElementById('week-goal-label'); if (wLbl) wLbl.textContent = `${weekW} / ${wGoal} mots (${wPct}%)`;
  const mBar = document.getElementById('month-goal-bar'); if (mBar) mBar.style.width = mPct+'%';
  const mLbl = document.getElementById('month-goal-label'); if (mLbl) mLbl.textContent = `${monthW} / ${mGoal} mots (${mPct}%)`;
  renderGoalSuggestion(totalW);
  renderRevisionSummary();
}

// v9.91.0 (AUD-10-005) — objectifs calibrés sur le rythme réel, sans rien changer automatiquement.
// Médiane des mots écrits les jours d'écriture des 14 derniers jours (aujourd'hui exclu, journée incomplète), + 15 %,
// arrondie à 50. Moins de 3 jours d'écriture : pas de suggestion.
function median(arr) {
  const a = arr.slice().sort((x, y) => x - y), n = a.length;
  return n ? (n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2) : 0;
}
function suggestedDailyGoal(totalW) {
  const jours = dailyWordsSeries(15, totalW).slice(0, 14).filter(w => w > 0);
  if (jours.length < 3) return null;
  return Math.max(100, Math.round(median(jours) * 1.15 / 50) * 50);
}
function renderGoalSuggestion(totalW) {
  const row = document.getElementById('goal-suggestion');
  if (!row) return;
  const s = suggestedDailyGoal(totalW);
  const txt = document.getElementById('goal-suggestion-text'), btn = document.getElementById('goal-suggestion-apply');
  if (goalUnit() !== 'words' || s === null || s === (db.dailyGoal || 500)) { row.hidden = true; return; }
  row.hidden = false;
  if (txt) txt.textContent = `Suggestion d'après vos 14 derniers jours : ${s} mots par jour.`;
  if (btn) btn.dataset.goal = String(s);
}
function applyGoalSuggestion() {
  const btn = document.getElementById('goal-suggestion-apply');
  const v = btn ? parseInt(btn.dataset.goal, 10) : NaN;
  if (!(v >= 1)) return;
  db.dailyGoal = v;
  const input = document.getElementById('daily-goal-input'); if (input) input.value = v;
  debouncedSave(); updateDailyStats();
}
// Avancement de la révision, calculé à partir des statuts existants (aucune donnée de plus).
function revisionCounts() {
  const chs = db.chapters || [];
  const c = { draft: 0, review: 0, final: 0, total: chs.length };
  chs.forEach(ch => { const s = ch.status === 'final' || ch.status === 'review' ? ch.status : 'draft'; c[s]++; });
  return c;
}
function revisionSentence() {
  const c = revisionCounts();
  if (c.total < 2) return '';
  return ` Révision : ${c.final} ${plur(c.final, 'chapitre', 'chapitres')} sur ${c.total} en Final.`;
}
// v9.94.0 (AUD-10-009) : passes de relecture faites / possibles (4 par chapitre : structure, continuité, style, langue).
function reviewPassesCount() {
  const chs = db.chapters || [];
  let faites = 0;
  chs.forEach(ch => { const p = ch.passes && typeof ch.passes === 'object' ? ch.passes : {}; ['structure', 'continuite', 'style', 'langue'].forEach(k => { if (typeof p[k] === 'string' && p[k]) faites++; }); });
  return { faites, total: chs.length * 4 };
}
function renderRevisionSummary() {
  const el = document.getElementById('revision-summary');
  if (!el || !db.chapters) return;
  const c = revisionCounts();
  el.textContent = `Révision : ${c.final} Final, ${c.review} À revoir, ${c.draft} Brouillon (${c.total} ${plur(c.total, 'chapitre', 'chapitres')}). Passes de relecture : ${reviewPassesCount().faites} sur ${reviewPassesCount().total}.`;
}

// v7.36.0 (ergonomie) — À partir de l'objectif de mots du manuscrit et du
// rythme réel des 7 derniers jours (déjà calculé par getWordsInLastNDays,
// utilisé par ailleurs pour l'objectif hebdomadaire), estime une date de
// fin réaliste. Purement indicatif : aucune donnée persistée.
function updateEstimatedFinishDate() {
  const el = document.getElementById('finish-date-estimate');
  if (!el) return;
  const goal = db.wordGoal || 0;
  if (!goal) { el.textContent = ''; return; }
  const totalW = chaptersTotalWords(db.chapters);
  const remaining = goal - totalW;
  if (remaining <= 0) { el.textContent = 'Objectif de mots déjà atteint !'; return; }
  // v9.91.0 (AUD-10-015) : une date unique tirée d'UNE semaine est trop optimiste (biais de planification). Fourchette
  // fondée sur les 30 derniers jours : quartiles des mots écrits les jours d'écriture, ramenés au rythme par jour
  // calendaire (part de jours d'écriture). Moins de 5 jours d'écriture : pas d'estimation.
  const jours = dailyWordsSeries(31, totalW).slice(0, 30).filter(w => w > 0);
  if (jours.length < 5) { el.textContent = `Il reste ${remaining} ${plur(remaining, 'mot', 'mots')} pour atteindre l'objectif (pas assez de jours d'écriture récents pour estimer une date : il en faut au moins 5 sur les 30 derniers).`; return; }
  const tri = jours.slice().sort((a, b) => a - b), part = jours.length / 30;
  const q = p => tri[Math.min(tri.length - 1, Math.floor(p * (tri.length - 1)))];
  const rapide = q(0.75) * part, lent = q(0.25) * part;
  const fmt = d => d.toLocaleDateString('fr', { day: 'numeric', month: 'long', year: d.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined });
  const dans = jr => { const d = new Date(); d.setDate(d.getDate() + Math.ceil(jr)); return d; };
  const tot = remaining / lent;
  if (tot > 1095) { el.textContent = 'À votre rythme récent, l\'objectif de mots dépasse trois ans (écriture seule, révision non incluse).'; return; }
  el.textContent = `Écriture terminée entre le ${fmt(dans(remaining / rapide))} et le ${fmt(dans(tot))} d'après les 30 derniers jours (révision non incluse).`;
}

// ═══════════════════════════════════════════════════════
// STATISTIQUES AVANCÉES (nouveau v7.12.0, Lot 9)
// Deux nouvelles mesures, affichées comme 2 cartes de plus dans le
// #stats-grid existant (même composant .stat-card, aucun nouveau style) :
//   - Série de jours consécutifs d'écriture (« streak »).
//   - Meilleur moment de la journée pour écrire (heure la plus productive).
// ═══════════════════════════════════════════════════════

// Accumule le nombre de mots écrits dans la tranche horaire courante.
// _lastHourlyWordCount n'est PAS persisté : à chaque rechargement de page,
// le premier appel sert uniquement de référence (aucun mot n'est attribué
// à l'heure actuelle), pour ne jamais compter les mots déjà écrits avant
// l'ouverture de cette session comme si l'utilisateur venait de les taper.
let _lastHourlyWordCount = null;
function trackHourlyActivity(totalW) {
  if (_lastHourlyWordCount === null) { _lastHourlyWordCount = totalW; return; }
  const delta = totalW - _lastHourlyWordCount;
  _lastHourlyWordCount = totalW;
  if (delta > 0) {
    if (!Array.isArray(db.hourlyActivity) || db.hourlyActivity.length !== 24) db.hourlyActivity = new Array(24).fill(0);
    db.hourlyActivity[new Date().getHours()] += delta;
    // v9.99.0 (AUD-11-011) : même activité, par JOUR, sur 90 jours glissants (champ dérivé, exclu de la synchro).
    if (!db.hourlyDays || typeof db.hourlyDays !== 'object') db.hourlyDays = {};
    const k = getTodayKey(), h = new Date().getHours();
    if (!Array.isArray(db.hourlyDays[k]) || db.hourlyDays[k].length !== 24) db.hourlyDays[k] = new Array(24).fill(0);
    db.hourlyDays[k][h] += delta;
    pruneHourlyDays();
  }
}
const HOURLY_DAYS_KEPT = 90;
function pruneHourlyDays() {
  const ks = Object.keys(db.hourlyDays || {});
  if (ks.length <= HOURLY_DAYS_KEPT + 5) return;
  const cut = new Date(); cut.setDate(cut.getDate() - HOURLY_DAYS_KEPT); const cutKey = dateKey(cut);
  ks.forEach(k => { if (k < cutKey) delete db.hourlyDays[k]; });
}

// Série de jours d'écriture (v9.91.0, AUD-10-004). Un jour compte s'il compte au moins une minute de saisie effective
// (db.activeDays) OU, pour les jours d'avant cette version, si le total de mots a progressé par rapport au jour précédent
// connu (règle historique : la série déjà acquise ne baisse jamais). Avant, SEULE la progression nette comptait : une
// journée à couper et reformuler (total en baisse) cassait la série, donc l'outil décourageait la révision. Un jour de
// répit est toléré : la série ne se rompt qu'après DEUX jours consécutifs sans écriture (Lally et al., 2010 : une
// occasion manquée isolée n'abîme pas une habitude). On part d'aujourd'hui ; un jour d'aujourd'hui encore vide ne
// compte pas comme manqué tant qu'hier est un jour d'écriture.
function isWritingDay(key, stats, active) {
  if ((active[key] || 0) >= ACTIVE_DAY_MIN_SECONDS) return true;
  if (!(key in stats)) return false;
  const prev = new Date(key + 'T12:00:00'); prev.setDate(prev.getDate() - 1);
  const prevKey = dateKey(prev);
  return stats[key] > ((prevKey in stats) ? stats[prevKey] : 0);
}
function computeWritingStreak() {
  const stats = db.sessionStats || {}, active = db.activeDays || {};
  // Correction v7.16.0 : getTodayKey()/dateKey() ne remettent jamais l'heure à zéro (pas de décalage UTC).
  let d = new Date();
  let streak = 0, manques = 0;
  for (let i = 0; i < 3650; i++) {
    if (isWritingDay(dateKey(d), stats, active)) { streak++; manques = 0; }
    else if (++manques >= 2) break;
    d.setDate(d.getDate() - 1);
  }
  return streak;
}

// v9.98.0 (AUD-11-005) : mémoire de la série, calculée à la volée depuis les données existantes (aucun champ de plus,
// rien à synchroniser). Même règle que computeWritingStreak : un jour compte s'il est un jour d'écriture ; deux jours
// consécutifs sans écriture rompent la série. La meilleure série n'est jamais inférieure à la série en cours.
function earliestDayKey(stats, active) {
  const ks = Object.keys(stats).concat(Object.keys(active)).filter(k => /^\d{4}-\d{2}-\d{2}$/.test(k)).sort();
  return ks.length ? ks[0] : null;
}
function computeBestStreak() {
  const stats = db.sessionStats || {}, active = db.activeDays || {}, first = earliestDayKey(stats, active);
  if (!first) return 0;
  const d = new Date(first + 'T12:00:00'), fin = dateKey(new Date());
  let run = 0, best = 0, manques = 0;
  for (let i = 0; i < 3650; i++) {
    const k = dateKey(d);
    if (isWritingDay(k, stats, active)) { run++; manques = 0; if (run > best) best = run; }
    else if (++manques >= 2) run = 0;
    if (k >= fin) break;
    d.setDate(d.getDate() + 1);
  }
  return Math.max(best, computeWritingStreak());
}
// Nombre de jours d'écriture parmi les n derniers jours (aujourd'hui compris) : une mesure qui ne retombe jamais à 0 d'un coup.
function writingDaysIn(n) {
  const stats = db.sessionStats || {}, active = db.activeDays || {}, d = new Date();
  let c = 0;
  for (let i = 0; i < n; i++) { if (isWritingDay(dateKey(d), stats, active)) c++; d.setDate(d.getDate() - 1); }
  return c;
}
// Message de reprise, neutre : seulement quand une série d'au moins 7 jours vient de se rompre. Jamais d'éloge ni de reproche.
function streakNote(streak, best) {
  if (best >= 7 && streak <= 1 && best > streak) return 'Meilleure série : ' + best + " jours. Une nouvelle série commence dès qu'une minute de saisie est écrite.";
  return '';
}

// v9.100.0 (AUD-11-004) : progression sur la durée, calculée depuis db.sessionStats et db.activeDays existants (aucun
// champ de plus, rien à synchroniser). Comparaison à soi-même uniquement : jamais d'autre point de repère que l'historique
// de l'auteur. Trois vues : 12 semaines (graphique + tableau), 12 mois (liste), « depuis le début » (résumé).
let longChart;
const LONG_WEEKS = 12, LONG_MONTHS = 12;
function weeklyWordsSeries(nWeeks, totalW) {
  const jours = dailyWordsSeries(nWeeks * 7, totalW), out = [];
  for (let w = 0; w < nWeeks; w++) out.push(jours.slice(w * 7, w * 7 + 7).reduce((a, b) => a + b, 0));
  return out;
}
function weekLabels(nWeeks) {
  const out = [];
  for (let w = nWeeks - 1; w >= 0; w--) { const d = new Date(); d.setDate(d.getDate() - (w * 7 + 6)); out.push(d.toLocaleDateString('fr', { day: 'numeric', month: 'short' })); }
  return out;
}
// Par mois civil (le mois en cours inclus) : mots écrits et jours d'écriture. Remonte au plus à 366 jours.
function monthlyStats(nMonths, totalW) {
  const stats = db.sessionStats || {}, active = db.activeDays || {};
  const jours = dailyWordsSeries(366, totalW), res = [], idx = {};
  for (let m = nMonths - 1; m >= 0; m--) {
    const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - m);
    const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    idx[key] = res.length; res.push({ key, label: d.toLocaleDateString('fr', { month: 'long', year: 'numeric' }), words: 0, days: 0 });
  }
  const d = new Date(); d.setDate(d.getDate() - 365);
  for (let i = 0; i < 366; i++) {
    const k = dateKey(d), mk = k.slice(0, 7);
    if (mk in idx) { const r = res[idx[mk]]; r.words += jours[i] || 0; if (isWritingDay(k, stats, active)) r.days++; }
    d.setDate(d.getDate() + 1);
  }
  return res;
}
// Depuis le premier jour connu : total de mots, jours d'écriture, meilleure semaine (7 jours consécutifs alignés sur aujourd'hui).
function sinceStartSummary(totalW) {
  const stats = db.sessionStats || {}, active = db.activeDays || {}, first = earliestDayKey(stats, active);
  if (!first) return null;
  const d = new Date(first + 'T12:00:00'), fin = dateKey(new Date());
  let days = 0;
  for (let i = 0; i < 3650; i++) { const k = dateKey(d); if (isWritingDay(k, stats, active)) days++; if (k >= fin) break; d.setDate(d.getDate() + 1); }
  const span = Math.max(7, Math.min(728, Math.round((new Date(fin + 'T12:00:00') - new Date(first + 'T12:00:00')) / 864e5) + 1));
  const nW = Math.ceil(span / 7), best = Math.max(0, ...weeklyWordsSeries(nW, totalW));
  return { first, totalW, days, best };
}
function longTermText(s) {
  if (!s) return '';
  const f = new Date(s.first + 'T12:00:00').toLocaleDateString('fr', { day: 'numeric', month: 'long', year: 'numeric' });
  return 'Depuis le ' + f + ' : ' + s.totalW + ' ' + plur(s.totalW, 'mot', 'mots') + ' au total, ' + s.days + ' ' + plur(s.days, "jour d'écriture", "jours d'écriture") + ', meilleure semaine : ' + s.best + ' ' + plur(s.best, 'mot', 'mots') + '.';
}
function renderLongTerm(totalW) {
  const sum = document.getElementById('long-summary'), list = document.getElementById('month-list');
  const resume = sinceStartSummary(totalW);
  if (sum) sum.textContent = longTermText(resume);
  if (list) {
    list.textContent = '';
    monthlyStats(LONG_MONTHS, totalW).filter(r => r.words > 0 || r.days > 0).reverse().forEach(r => {
      const li = document.createElement('li');
      li.textContent = r.label + ' : ' + r.days + ' ' + plur(r.days, "jour d'écriture", "jours d'écriture") + ', ' + r.words + ' ' + plur(r.words, 'mot', 'mots');
      list.appendChild(li);
    });
  }
  const labels = weekLabels(LONG_WEEKS), counts = weeklyWordsSeries(LONG_WEEKS, totalW);
  if (typeof setChartAlt === 'function') setChartAlt('longChart', 'Mots écrits par semaine sur les 12 dernières semaines', ['Semaine commençant le', 'Mots'], labels.map((l, i) => [l, counts[i]]));
  if (typeof ensureLib !== 'function' || !document.getElementById('longChart')) return;
  ensureLib('chart').then(ok => { if (!ok) return;
    if (longChart) { longChart.data.labels = labels; longChart.data.datasets[0].data = counts; longChart.update(); return; }
    const c = chartPalette()[0];
    longChart = new Chart(document.getElementById('longChart').getContext('2d'), { type: 'bar', data: { labels, datasets: [{ label: 'Mots par semaine', data: counts, backgroundColor: withAlpha(c, .5), borderColor: c, borderWidth: 1 }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } } });
  });
}

// Heure de la journée où le plus de mots ont été accumulés (toutes sessions
// confondues depuis que cette statistique existe). Retourne null tant qu'il
// n'y a pas encore assez de données (évite d'afficher "0h" par défaut).
// v9.99.0 (AUD-11-011) : créneau sur les 90 derniers jours (un changement d'horaires se voit en quelques semaines) ;
// tant qu'il n'y a pas de données récentes, repli sur le cumul historique. Retourne { hour, recent } ou null.
function bestWritingSlot() {
  const days = db.hourlyDays || {}, cut = new Date(); cut.setDate(cut.getDate() - HOURLY_DAYS_KEPT);
  const cutKey = dateKey(cut), sum = new Array(24).fill(0);
  Object.keys(days).forEach(k => { if (k >= cutKey && Array.isArray(days[k])) days[k].forEach((v, h) => { if (h < 24 && v > 0) sum[h] += v; }); });
  if (sum.some(v => v > 0)) { let b = 0; sum.forEach((v, h) => { if (v > sum[b]) b = h; }); return { hour: b, recent: true }; }
  const old = computeBestWritingHour();
  return old === null ? null : { hour: old, recent: false };
}
function computeBestWritingHour() {
  const arr = db.hourlyActivity;
  if (!Array.isArray(arr) || !arr.some(v => v > 0)) return null;
  let bestHour = 0, bestVal = -1;
  arr.forEach((v,h) => { if (v > bestVal) { bestVal = v; bestHour = h; } });
  return bestHour;
}

function renderStats() {
  // Garde db.chapters (v9.15.0) : ce panneau est spécifique aux manuscrits texte.
  if (!db.chapters) return;
  const totalW=chaptersTotalWords(db.chapters);
  const todayW=wordsToday(totalW), sessionW=Math.max(0,totalW-sessionWordsStart), elapsed=Math.round((Date.now()-sessionStartTime)/60000);
  // v9.90.0 (AUD-10-014) : vitesse sur le temps de SAISIE effectif (voir trackActiveTime), plus sur le temps écoulé
  // depuis l'ouverture (pauses, lecture et onglet resté ouvert faussaient la valeur).
  const activeMin = activeTypingMs()/60000;
  // v9.91.0 (AUD-10-004) : « Aujourd'hui » en net SIGNÉ (une journée de coupes n'est plus affichée « 0 ») + minutes de saisie.
  const netToday = totalW - dayStartWords(totalW), minToday = Math.round(((db.activeDays || {})[getTodayKey()] || 0) / 60);
  const netLabel = (netToday > 0 ? '+' : netToday < 0 ? '−' : '') + Math.abs(netToday);
  const wpm=activeMin>=1?Math.round(sessionW/activeMin):0;
  const pct=Math.min(100,Math.round(todayW/(db.dailyGoal||500)*100));
  const streak = computeWritingStreak(), best = computeBestStreak();
  const noteEl = document.getElementById('streak-note');
  if (noteEl) { const t = streakNote(streak, best); noteEl.textContent = t; noteEl.hidden = !t; }
  const slot = bestWritingSlot();
  const bestHourLabel = slot === null ? '—' : (slot.hour.toString().padStart(2,'0') + 'h');
  document.getElementById('stats-grid').innerHTML=[
    {v:totalW,l:'Mots total'},{v:netLabel,l:"Aujourd'hui, net"+(minToday>0?' ('+minToday+' min de saisie)':'')},{v:wpm||'—',l:'Mots/min (saisie effective)'},
    {v:sessionW,l:'Cette séance ('+elapsed+' min)'},{v:pct+'%',l:'Objectif'},{v:db.chapters.length,l:'Chapitres'},
    {v:streak+(streak>1?' jours':' jour'),l:'Série en cours'},{v:best+(best>1?' jours':' jour'),l:'Meilleure série'},
    {v:writingDaysIn(30)+' / 30',l:"Jours d'écriture (30 derniers)"},{v:writingDaysIn(90)+' / 90',l:"Jours d'écriture (90 derniers)"},{v:bestHourLabel,l:(slot && slot.recent) ? 'Créneau le plus productif (3 mois)' : 'Meilleur moment'}
  ].map(s=>`<div class="stat-card"><div class="stat-val">${s.v}</div><div class="stat-label">${s.l}</div></div>`).join('');
  const days=[],counts=dailyWordsSeries(7,totalW);
  for(let i=6;i>=0;i--){const d=new Date();d.setDate(d.getDate()-i);days.push(d.toLocaleDateString('fr',{weekday:'short'}));}
  setChartAlt('sessionChart','Mots écrits par jour sur les 7 derniers jours',['Jour','Mots'],days.map((d,i)=>[d,counts[i]])); // AUD-05-008
  renderLongTerm(totalW); // v9.100.0 (AUD-11-004)
  // v9.76.0 (AUD-07-004) : Chart.js est chargé à la demande.
  ensureLib('chart').then(ok=>{ if(!ok) return;
  if(sessionChart){sessionChart.data.labels=days;sessionChart.data.datasets[0].data=counts;sessionChart.update();}
  else{const ctx=document.getElementById('sessionChart').getContext('2d');sessionChart=new Chart(ctx,{type:'bar',data:{labels:days,datasets:[{label:'Mots',data:counts,backgroundColor:withAlpha(chartPalette()[0],.5),borderColor:chartPalette()[0],borderWidth:1}]},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false}},scales:{y:{beginAtZero:true}}}});}
  });
}

// ═══════════════════════════════════════════════════════
// SPRINT (Pomodoro d'écriture) — persistant depuis v6.0.0
// L'état du sprint (heure de fin + mots de départ) est sauvegardé dans `db`,
// ce qui permet de reprendre le compte à rebours après un rechargement de
// page ou une fermeture accidentelle de l'onglet.
// ═══════════════════════════════════════════════════════
// v9.91.0 (AUD-10-017) : durée au choix (15 / 25 / 45 min), préférence propre à l'APPAREIL (localStorage, comme les
// réglages de confort : aucun effet sur les données ni sur la synchro). La durée du sprint en cours est mémorisée
// dans db.sprint.minutes, pour la reprise après rechargement.
const SPRINT_MINUTES_CHOICES = [5, 15, 25, 45];
// v9.99.0 (AUD-11-008) : les 20 derniers sprints terminés (durée, mots nets), sur l'APPAREIL (comme la durée préférée) :
// la fin d'un sprint se compare à soi-même, à durée égale. Aucune donnée de manuscrit, rien à synchroniser.
const SPRINT_HISTORY_KEY = 'plume_sprint_hist', SPRINT_HISTORY_MAX = 20;
function sprintHistoryLoad() {
  try {
    const v = JSON.parse(localStorage.getItem(SPRINT_HISTORY_KEY) || '[]');
    if (Array.isArray(v)) return v.filter(e => e && SPRINT_MINUTES_CHOICES.includes(e.m) && Number.isFinite(e.w));
  } catch (e) { /* stockage indisponible */ }
  return [];
}
function sprintHistoryAdd(minutes, words) {
  const h = sprintHistoryLoad(); h.push({ m: minutes, w: words, t: Date.now() });
  try { localStorage.setItem(SPRINT_HISTORY_KEY, JSON.stringify(h.slice(-SPRINT_HISTORY_MAX))); } catch (e) { /* sans conséquence */ }
}
function sprintSummary(minutes, words) {
  const sgn = n => (n >= 0 ? '+' : '\u2212') + Math.abs(n);
  let msg = 'Sprint terminé : ' + sgn(words) + ' mots en ' + minutes + ' minutes.';
  const same = sprintHistoryLoad().filter(e => e.m === minutes);
  if (same.length) msg += ' Précédent : ' + sgn(same[same.length - 1].w) + '. Meilleur : ' + sgn(Math.max(...same.map(e => e.w))) + '.';
  return msg;
}
const SPRINT_MINUTES_DEFAULT = 25;
function sprintMinutesPref() {
  try { const v = parseInt(localStorage.getItem('plume_sprint_min'), 10); if (SPRINT_MINUTES_CHOICES.includes(v)) return v; } catch (e) { /* stockage indisponible */ }
  return SPRINT_MINUTES_DEFAULT;
}
function setSprintMinutesPref(v) {
  v = parseInt(v, 10);
  if (!SPRINT_MINUTES_CHOICES.includes(v)) return;
  try { localStorage.setItem('plume_sprint_min', String(v)); } catch (e) { /* sans conséquence */ }
  applySprintDurationUI();
}
function applySprintDurationUI() {
  const sel = document.getElementById('sprint-duration-sel');
  const m = db.sprint ? (db.sprint.minutes || SPRINT_MINUTES_DEFAULT) : sprintMinutesPref();
  if (sel) { sel.value = String(m); sel.disabled = !!db.sprint; }
  const t = document.getElementById('sprint-timer');
  if (t && !db.sprint) t.innerText = fmtSprintTime(m * 60);
}

// v9.46.0 (AUD-03-013) : pastille « ⏱ 18:42 · +230 mots » dans le pied de page pendant un sprint (avant : le chronomètre
// n'existait que dans Config → Sprint, donc invisible quand on écrit) ; la fin du sprint est annoncée (avant : remise à
// zéro silencieuse).
function fmtSprintTime(remaining) { return Math.floor(remaining/60)+':'+(remaining%60).toString().padStart(2,'0'); }
function updateSprintChip(remaining, words) {
  const chip = document.getElementById('sprint-chip');
  if (!chip) return;
  chip.hidden = false;
  document.getElementById('sprint-chip-time').textContent = fmtSprintTime(remaining);
  document.getElementById('sprint-chip-words').textContent = (words >= 0 ? '+' : '') + words;
}
function hideSprintChip() { const chip = document.getElementById('sprint-chip'); if (chip) chip.hidden = true; }

function startSprint() {
  if (sprintInterval) return;
  sprintWordsStart = getWordCount(document.getElementById('writer').innerText);
  const minutes = sprintMinutesPref();
  db.sprint = { endTime: Date.now() + minutes * 60000, wordsStart: sprintWordsStart, minutes };
  save();
  updateSprintChip(minutes * 60, 0);
  runSprintTick();
  applySprintDurationUI();
  toast('Sprint de ' + minutes + ' minutes lancé.', 'info');
}

function runSprintTick() {
  clearInterval(sprintInterval);
  const tick = () => {
    if (!db.sprint) { resetSprint(); return; }
    const remaining = Math.max(0, Math.round((db.sprint.endTime - Date.now()) / 1000));
    const words = getWordCount(document.getElementById('writer').innerText) - db.sprint.wordsStart;
    document.getElementById('sprint-timer').innerText = fmtSprintTime(remaining);
    document.getElementById('sprint-progress').innerText = words;
    updateSprintChip(remaining, words);
    if (remaining <= 0) {
      const minutes = db.sprint.minutes || SPRINT_MINUTES_DEFAULT;
      resetSprint();
      const resume = sprintSummary(minutes, words); sprintHistoryAdd(minutes, words);
      toast(resume, 'success', { sticky: true, kind: 'sprint' });
    }
  };
  sprintInterval = setInterval(tick, 1000);
  tick();
}

function resetSprint() {
  clearInterval(sprintInterval); sprintInterval = null;
  db.sprint = null; save();
  document.getElementById('sprint-progress').innerText = '0';
  applySprintDurationUI();
  hideSprintChip();
}

// Appelée une fois au démarrage de l'app (voir router.js) : reprend un
// sprint encore en cours, ou nettoie silencieusement un sprint expiré.
function resumeSprintIfNeeded() {
  applySprintDurationUI();
  if (!db.sprint) return;
  if (db.sprint.endTime <= Date.now()) { db.sprint = null; save(); hideSprintChip(); toast('Votre sprint d\'écriture est terminé.', 'info'); return; }
  sprintWordsStart = db.sprint.wordsStart;
  runSprintTick();
  toast('Sprint d\'écriture repris.', 'info');
}
