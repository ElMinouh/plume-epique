'use strict';
// ═══════════════════════════════════════════════════════
// RECHERCHER ET REMPLACER DANS LE ROMAN GRAPHIQUE (v10.6.0, AUD-12 DEC-020) — renommer un personnage dans tout le livre.
// Module ESM chargé à la demande (bouton « Remplacer », voir gnOpenReplace dans graphicnovel.js) : aucun import, il lit les
// globals de l'app et n'expose que window.GN_REMPLACER.open().
// Périmètre : les blocs de texte de toutes les pages (ni le titre du livre, ni les textes alternatifs, ni la corbeille).
// Même règle de recherche que l'éditeur de texte (frRegex, js/findreplace.js). Un seul « Annuler » défait tout.
// ═══════════════════════════════════════════════════════

const blocsTexte = () => (db.pages || []).flatMap((page, i) => (page.elements || []).filter(el => el.type === 'text').map(el => ({ el, page: i })));

function compter(requete, opts) {
  let total = 0;
  const pages = new Set();
  if (requete) blocsTexte().forEach(({ el, page }) => {
    const n = (String(el.content || '').match(frRegex(requete, opts)) || []).length;
    if (n) { total += n; pages.add(page); }
  });
  return { total, pages: pages.size };
}

function ouvrirRemplacement() {
  if (document.getElementById('gn-replace-overlay')) return;
  const overlay = document.createElement('div');
  overlay.id = 'gn-replace-overlay';
  overlay.className = 'gn-modal-overlay';
  overlay.innerHTML = `
    <div class="gn-modal gn-replace" role="dialog" aria-modal="true" aria-label="Rechercher et remplacer">
      <h3>Rechercher et remplacer</h3>
      <p class="gn-modal-sub">Dans les blocs de texte de toutes les pages. « Annuler » défait tous les remplacements d'un coup.</p>
      <input class="field" data-champ="cherche" aria-label="Texte à rechercher" placeholder="Rechercher...">
      <input class="field" data-champ="nouveau" aria-label="Texte de remplacement" placeholder="Remplacer par...">
      <label class="gn-replace-option"><input type="checkbox" data-champ="casse"> Respecter la casse</label>
      <label class="gn-replace-option"><input type="checkbox" data-champ="mot"> Mot entier</label>
      <p class="gn-replace-count" aria-live="polite"></p>
      <div class="gn-modal-actions">
        <button type="button" class="action-btn btn-secondary" data-act="fermer">Fermer</button>
        <button type="button" class="action-btn btn-danger" data-act="remplacer">Tout remplacer</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);
  const champ = n => overlay.querySelector(`[data-champ="${n}"]`);
  const options = () => ({ matchCase: champ('casse').checked, wholeWord: champ('mot').checked });
  const bouton = overlay.querySelector('[data-act="remplacer"]');

  const actualiser = () => {
    const requete = champ('cherche').value, { total, pages } = compter(requete, options());
    overlay.querySelector('.gn-replace-count').textContent = !requete ? '' : !total ? 'Aucune occurrence'
      : `${total} ${plur(total, 'occurrence', 'occurrences')} sur ${pages} ${plur(pages, 'page', 'pages')}`;
    bouton.disabled = !total;
  };
  const fermer = () => { gnCleanupModalA11y(overlay); overlay.remove(); };

  async function remplacer() {
    const requete = champ('cherche').value, nouveau = champ('nouveau').value, opts = options();
    const { total } = compter(requete, opts);
    if (!total) return;
    bouton.disabled = true;
    await saveGraphicNovel(true); // la frappe encore en attente forme sa propre étape d'annulation
    blocsTexte().forEach(({ el }) => { el.content = String(el.content || '').replace(frRegex(requete, opts), () => nouveau); });
    await saveGraphicNovel(true);
    gnRenderCanvas();
    gnRenderPagesSidebar();
    gnRenderLayers();
    fermer(); // après le remplacement : la fenêtre reste tant que rien n'est fait
    toast(`${total} ${plur(total, 'remplacement effectué', 'remplacements effectués')}.`, 'success');
  }

  overlay.addEventListener('input', actualiser);
  overlay.addEventListener('change', actualiser);
  overlay.addEventListener('click', e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'fermer') fermer();
    if (act === 'remplacer') remplacer();
  });
  overlay.addEventListener('keydown', e => e.stopPropagation()); // les raccourcis d'édition ne visent pas la page derrière
  gnWireModalA11y(overlay, fermer);
  actualiser();
  champ('cherche').focus();
}

window.GN_REMPLACER = { open: ouvrirRemplacement };
