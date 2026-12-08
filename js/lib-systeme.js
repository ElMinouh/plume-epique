'use strict';
// ═══════════════════════════════════════════════════════
// PANNEAU « SYSTÈME » DE LA BIBLIOTHÈQUE ET INTERFACE DES CONFLITS DE SYNCHRONISATION
// v10.2.0 (AUD-12 DEC-005) : extrait de js/library.js (124 Ko). Module ESM chargé à la demande
// (premier usage du panneau Système, voir ensureLibSysteme dans library.js), sans import : il lit
// les globals de l'app. Les accès aux sauvegardes de conflit utilisés par la synchronisation
// (listConflictBackups, removeConflictBackup, getActiveConflictBackups…) restent dans library.js.
// ═══════════════════════════════════════════════════════

function showSystemTab(name) {
  document.querySelectorAll('#library-system-overlay .lib-systab').forEach(b => {
    const on = b.dataset.systab === name;
    b.classList.toggle('active', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); b.tabIndex = on ? 0 : -1;
  });
  document.querySelectorAll('#library-system-overlay .lib-sys-pane').forEach(p => p.classList.toggle('active', p.id === 'lib-sys-' + name));
  document.getElementById('lib-sys-doc-zone').classList.toggle('u-d-none', name === 'sync');
}
async function openLibrarySystemPanel(preselectDocId, tab) {
  document.getElementById('lib-gh-token').value = _cloudToken || '';
  document.getElementById('lib-auto-gist-interval').value = String(_libSettings.autoGistInterval ?? 15);
  document.getElementById('lib-cloud-status').textContent = '';
  const list = await loadDocList();
  const sorted = liveDocuments(list).sort((a,b)=>b.lastModified-a.lastModified);
  const optionsHtml = sorted.map(d => `<option value="${escapeHtml(d.id)}">${DOMPurify.sanitize(d.title || 'Sans titre')}</option>`).join('');
  const sel = document.getElementById('lib-system-doc-select');
  sel.innerHTML = optionsHtml;
  if (preselectDocId) sel.value = preselectDocId;
  await refreshLibSystemDocStatus(sel.value);

  // Bloc "Clé de synchronisation" : toujours réaffiché en lecture seule
  const syncKeyInput = document.getElementById('lib-sync-key-input');
  syncKeyInput.readOnly = true;
  syncKeyInput.type = 'password';
  syncKeyInput.value = getSyncKey() || '';
  syncKeyInput.placeholder = getSyncKey() ? '' : 'Aucune clé enregistrée sur cet appareil';
  document.getElementById('lib-sync-key-change-btn').innerHTML = icon('pencil') + ' Changer la clé';
  document.getElementById('lib-sync-key-status').textContent = '';
  renderLastSyncStatus();
    renderSyncUsage();
  if (typeof renderOfflineStatus === 'function') renderOfflineStatus(); // v9.76.0 (AUD-07-006)
  await renderConflictBackups();

  showSystemTab(tab || (_setupTourActive ? 'github' : 'files'));
  document.getElementById('library-system-overlay').classList.add('active');

  if (_setupTourActive) {
    showSetupBubble('#lib-gh-token', 'Collez ici votre jeton d\'accès GitHub personnel, puis vérifiez-le : vos projets seront alors sauvegardés automatiquement, à l\'abri d\'une panne ou d\'une perte d\'appareil.', 'Sauvegarde automatique');
  }
}

async function renderConflictBackups() {
  const cont = document.getElementById('lib-conflict-list');
  const badge = document.getElementById('lib-conflict-count');
  if (!cont || !badge) return;
  const rows = await getActiveConflictBackups();
  badge.textContent = String(rows.length);
  badge.classList.toggle('u-d-none', rows.length === 0);
  const tabBadge = document.getElementById('lib-systab-conflict-count');
  if (tabBadge) { tabBadge.textContent = String(rows.length); tabBadge.classList.toggle('u-d-none', rows.length === 0); }
  const deleteAllBtn = document.getElementById('lib-conflict-delete-all');
  if (deleteAllBtn) deleteAllBtn.classList.toggle('u-d-none', rows.length === 0);
  if (!rows.length) {
    cont.innerHTML = `<p class="u-fs-xs u-c-v-text-muted u-m-0">Aucune sauvegarde de conflit en attente.</p>`;
    return;
  }

  cont.innerHTML = rows.map(b => `
    <div class="u-d-flex u-ai-center u-gap-8px u-p-10px u-br-2 u-bd-1px-solid-v-border${b.awaiting ? ' conflict-row-awaiting' : ''}">
      <div class="u-flex-1 u-minw-0">
        <p class="u-fs-base u-m-0">${DOMPurify.sanitize(b.title || 'Sans titre')}
          ${b.awaiting ? '<span class="mp-badge conflict-badge-awaiting">En attente de votre choix</span>' : ''}
        </p>
        <p class="u-fs-xs u-c-v-text-muted u-m-4px-0-0">Détectée le ${new Date(b.ts).toLocaleString('fr')}</p>
        ${b.awaiting ? '<p class="u-fs-xs u-c-v-text-muted u-m-2px-0-0">Synchro de ce projet en pause jusqu\'à votre décision.</p>' : ''}
      </div>
      <button class="action-btn btn-sm" data-conflict-compare="${b.key}" data-conflict-docid="${b.docId}" title="Comparer les deux versions avant de choisir">${icon('search')} Comparer</button>
      <button class="action-btn btn-danger btn-sm" data-conflict-delete="${b.key}" data-conflict-docid="${b.docId}" title="Supprimer cette sauvegarde">${icon('trash-2')}</button>
    </div>`).join('');
  cont.querySelectorAll('[data-conflict-delete]').forEach(btn => {
    btn.addEventListener('click', () => deleteConflictBackup(btn.dataset.conflictDelete, btn.dataset.conflictDocid));
  });
  cont.querySelectorAll('[data-conflict-compare]').forEach(btn => {
    btn.addEventListener('click', () => compareConflictBackup(btn.dataset.conflictCompare, btn.dataset.conflictDocid));
  });
}

// v9.3.0 — Déchiffre une enveloppe de manuscrit pour l'inspecter (comparaison
// de conflit). Correction d'un bug de la v9.2.0 : la comparaison lisait
// directement `.chapters` sur l'enveloppe CHIFFRÉE, où ce champ n'existe pas —
// les deux textes comparés étaient donc toujours vides, d'où le « 0 mot
// ajouté » affiché même après avoir écrit des pages (remonté le 29/07/2026).
async function decryptEnvelopeForCompare(env) {
  if (!env) return null;
  if (!env._enc) return env; // ancien format en clair
  if (!_dataKey || !env.data) return null;
  try {
    const plain = await Crypto.decrypt(env.data, _dataKey);
    return plain === null ? null : JSON.parse(plain);
  } catch(e) { return null; }
}
function manuscriptPlainText(data) {
  return ((data && data.chapters) || []).map(c => getPlainText(c.content)).join('\n');
}
function manuscriptWordCount(data) {
  return ((data && data.chapters) || []).reduce((s, c) => s + chapterWordCount(c), 0);
}

async function compareConflictBackup(key, docId) {
  const backupEnv = await getConflictBackupPayload(key);
  if (backupEnv === undefined) { toast('Sauvegarde introuvable.', 'error'); return; }
  const localEnv = await readLocalOnly(docDataKey(_currentProfileId, docId));
  const backupData = await decryptEnvelopeForCompare(backupEnv);
  const localData = await decryptEnvelopeForCompare(localEnv);
  if (!backupData || !localData) {
    toast('Impossible de lire ces versions (profil différent ?).', 'error');
    return;
  }

  const fmt = ts => ts ? new Date(ts).toLocaleString('fr') : 'date inconnue';
  document.getElementById('conflict-diff-local-words').textContent = manuscriptWordCount(localData) + ' mots';
  document.getElementById('conflict-diff-local-date').textContent = fmt(localEnv && localEnv._ts);
  document.getElementById('conflict-diff-remote-words').textContent = manuscriptWordCount(backupData) + ' mots';
  document.getElementById('conflict-diff-remote-date').textContent = fmt(backupEnv && backupEnv._ts);
  document.getElementById('conflict-diff-title').textContent = localData.title || backupData.title || 'Ce projet';
  document.getElementById('conflict-diff-content').innerHTML =
    computeDiff(manuscriptPlainText(localData), manuscriptPlainText(backupData));

  document.getElementById('conflict-diff-keep-local-btn').onclick = () => resolveConflictKeepLocal(key, docId);
  document.getElementById('conflict-diff-keep-backup-btn').onclick = () => resolveConflictKeepBackup(key, docId);
  document.getElementById('conflict-diff-overlay').classList.add('active');
}

// v9.3.0 — Fermeture sans trancher : demande explicite de l'utilisateur.
// La synchro de ce manuscrit reste en pause et la sauvegarde est conservée :
// on peut y revenir plus tard sans que rien n'ait été écrasé entre-temps.
function closeConflictDiff() {
  document.getElementById('conflict-diff-overlay').classList.remove('active');
}

// ── Résolution : on garde la version de CET appareil ──
async function resolveConflictKeepLocal(key, docId) {
  const dataKey = docDataKey(_currentProfileId, docId);
  await removeConflictBackup(key);
  removeConflictPausedKey(dataKey);
  // La version locale devient la référence : on la renvoie au serveur, qui
  // l'imposera à l'autre appareil à sa prochaine synchronisation.
  const local = await readLocalOnly(dataKey);
  if (local) queueSyncPush(dataKey, local);
  closeConflictDiff();
  await renderConflictBackups();
  await renderLibrarySyncBadge();
  toast('Version de cet appareil conservée et synchronisée.', 'success');
}

// ── Résolution : on garde la version de l'autre appareil ──
async function resolveConflictKeepBackup(key, docId) {
  const dataKey = docDataKey(_currentProfileId, docId);
  const payload = await getConflictBackupPayload(key);
  if (payload === undefined) { toast('Sauvegarde introuvable (déjà supprimée ?).', 'error'); await renderConflictBackups(); return; }
  await writeLocalOnly(dataKey, payload);
  await markRemoteAdopted(dataKey, payload);
  cancelScheduledPush(dataKey); // v9.53.2
  await removeConflictBackup(key);
  removeConflictPausedKey(dataKey);
  closeConflictDiff();
  await renderConflictBackups();
  await renderLibrarySyncBadge();
  await renderLibraryScreen();
  toast('Version de l\'autre appareil adoptée.', 'success');
}

async function deleteConflictBackup(key, docId) {
  if (!(await showConfirmModal({ title: 'Supprimer cette sauvegarde de conflit ?', message: 'La version de cet appareil sera conservée et synchronisée.', confirmLabel: 'Supprimer la sauvegarde', danger: true }))) return;
  await removeConflictBackup(key);
  // v9.3.0 — Supprimer la sauvegarde revient à trancher en faveur de cet
  // appareil : la synchro de ce manuscrit doit donc reprendre, sinon elle
  // resterait bloquée en attente d'un arbitrage devenu sans objet.
  if (docId) {
    const dataKey = docDataKey(_currentProfileId, docId);
    removeConflictPausedKey(dataKey);
    const local = await readLocalOnly(dataKey);
    if (local) queueSyncPush(dataKey, local);
  }
  await renderConflictBackups();
  await renderLibrarySyncBadge();
  toast('Sauvegarde supprimée.', 'success');
}
// v7.40.0 — Demande explicite de l'utilisateur : vider le bloc en un clic
// plutôt que de supprimer chaque sauvegarde une par une.
async function deleteAllConflictBackups() {
  const backups = await listConflictBackups();
  if (!backups.length) return;
  const ok = await showConfirmModal({
    title: 'Supprimer toutes les sauvegardes de conflit ?',
    message: `${backups.length} ${plur(backups.length,'sauvegarde sera supprimée','sauvegardes seront supprimées')} définitivement, sans possibilité de récupération.`,
    confirmLabel: 'Tout supprimer',
    danger: true
  });
  if (!ok) return;
  for (const b of backups) {
    await removeConflictBackup(b.key);
    // v9.3.0 — Idem deleteConflictBackup() : lever la pause, sinon la synchro
    // de ces manuscrits resterait bloquée indéfiniment.
    const dataKey = docDataKey(_currentProfileId, b.docId);
    removeConflictPausedKey(dataKey);
    const local = await readLocalOnly(dataKey);
    if (local) queueSyncPush(dataKey, local);
  }
  await renderConflictBackups();
  await renderLibrarySyncBadge();
  toast('Sauvegardes de conflit supprimées.', 'success');
}

// v7.25.0 — Rend visible le résultat de la dernière tentative de
// synchronisation multi-appareils (voir _lastSyncStatus dans router.js) :
// un échec silencieux (Worker injoignable, hors-ligne...) était auparavant
// invisible pour l'utilisateur, alors que "ça n'a pas l'air de synchroniser"
// est justement le genre de souci qu'on veut pouvoir diagnostiquer soi-même.
function renderLastSyncStatus() {
  const el = document.getElementById('lib-last-sync-status');
  if (!el) return;
  if (!getSyncKey()) { el.textContent = ''; return; }
  const status = getLastSyncStatus();
  if (status.ok === null) { el.textContent = 'Aucune synchronisation tentée depuis l\'ouverture de la page.'; el.style.color = 'var(--text-muted)'; return; }
  const when = formatRelativeDate(status.ts).replace('Modifié ', '');
  if (status.ok) { el.textContent = 'Dernière synchro réussie : ' + when; el.style.color = 'var(--success)'; }
  else { el.textContent = 'Dernière tentative de synchro échouée (' + when + ') — l\'app continue de fonctionner en local, réessai automatique à la prochaine sauvegarde.'; el.style.color = 'var(--danger)'; }
}
// v9.29.0 (audit AUD-01-016) — occupation du stockage de synchronisation, lue auprès du Worker
// (nombres et octets seulement) : de quoi voir venir un dépassement avant qu'il ne bloque la synchro.
async function renderSyncUsage() {
  const el = document.getElementById('lib-sync-usage');
  if (!el) return;
  el.textContent = '';
  if (!getSyncKey()) return;
  try {
    const resp = await fetchWithTimeout(SYNC_WORKER_URL + '?key=__usage__', { headers: { 'Authorization': 'Bearer ' + getSyncKey() }, timeoutMs: 8000 });
    if (!resp.ok) return;
    const u = await resp.json();
    if (u.storage !== 'd1') { el.textContent = 'Stockage de synchronisation : ancien mode (KV).'; return; }
    el.textContent = `Serveur : ${u.manuscripts} ${plur(u.manuscripts,'projet','projets')}, images ${formatMo(u.imagesBytes)} sur ${formatMo(u.imagesBudget)} de budget, ${formatMo(u.totalBytes)} au total (limite gratuite de la base : ${formatMo(u.dbLimit)}).`;
  } catch (e) { /* mesure purement informative */ }
}
function closeLibrarySystemPanel() {
  document.getElementById('library-system-overlay').classList.remove('active');
  // Fermer le panneau sans token = « plus tard » : plus de bulle orpheline (AUD-03-001).
  if (_setupTourActive) endSetupTour();
  renderGithubReminder();
}
async function refreshLibSystemDocStatus(docId) {
  const statusEl = document.getElementById('lib-doc-gist-status');
  if (!docId) { statusEl.textContent = ''; return; }
  try {
    const mData = await loadManuscriptData(docId);
    const list = await loadDocList();
    const entry = list.documents.find(d => d.id === docId);
    statusEl.textContent = mData.gistId
      ? `Gist : ${mData.gistId}${gistSyncStamp(docId, entry) ? ' · dernière sauvegarde ' + formatRelativeDate(gistSyncStamp(docId, entry)).replace('Modifié ','') : ''}`
      : 'Pas encore de sauvegarde GitHub pour ce projet (créée au premier « Sauver »).';
  } catch(e) { statusEl.textContent = ''; }
}
async function libExportCurrent() { return libExportDoc(document.getElementById('lib-system-doc-select').value); }
// v9.45.0 (AUD-03-014) : le ⋮ de la carte ouvre directement la fenêtre d'export (avant : le panneau Système, puis « Exporter »).
async function libExportDoc(docId) {
  if (!docId) { toast('Aucun projet sélectionné.', 'error'); return; }
  try {
    const mData = await loadManuscriptData(docId);
    // v9.35.0 (AUD-02-016) : un roman graphique n'a pas de chapitres, son export est dans son propre écran.
    if (isGraphicDoc(mData) || !Array.isArray(mData.chapters)) { toast("Ce projet est un roman graphique : utilisez l'export de son écran (bouton Exporter).", 'info'); return; }
    openExportSelect(mData.chapters, mData.title);
  } catch(e) { toastError("L'export du projet", e); }
}


globalThis.LIB_SYS = { showSystemTab, openLibrarySystemPanel, renderConflictBackups, decryptEnvelopeForCompare, manuscriptPlainText, manuscriptWordCount, compareConflictBackup, closeConflictDiff, resolveConflictKeepLocal, resolveConflictKeepBackup, deleteConflictBackup, deleteAllConflictBackups, renderLastSyncStatus, renderSyncUsage, closeLibrarySystemPanel, refreshLibSystemDocStatus, libExportCurrent, libExportDoc };
