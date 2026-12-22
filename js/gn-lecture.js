'use strict';
// ═══════════════════════════════════════════════════════
// MODE LECTURE DU ROMAN GRAPHIQUE (v10.5.0, AUD-12 DEC-020) — feuilleter le livre sans les outils.
// Module ESM chargé à la demande (bouton « Lecture », voir gnOpenReading dans graphicnovel.js) : aucun import, il lit les
// globals de l'app et n'expose que window.GN_LECTURE.open().
// Lecture seule : chaque page est dessinée par gnRenderCanvas (rendu « propre » de l'export) dans SA PROPRE feuille, sans
// toucher à la page en cours d'édition ni enregistrer quoi que ce soit.
// ═══════════════════════════════════════════════════════

const LARGEUR = 440, HAUTEUR = 550; // feuille de référence de l'éditeur (.gn-page-canvas, ratio 4:5) : mêmes retours à la ligne

function ouvrir() {
  if (document.getElementById('gn-reading-overlay')) return;
  const selection = _gnSelectedElId;
  _gnSelectedElId = null; // la touche Suppr ne doit viser aucun bloc pendant la lecture
  let index = _gnActivePage, tour = 0;

  const overlay = document.createElement('div');
  overlay.id = 'gn-reading-overlay';
  overlay.className = 'gn-modal-overlay gn-reading';
  overlay.innerHTML = `
    <div class="gn-read-box gn-modal" role="dialog" aria-modal="true" aria-label="Lecture du livre" tabindex="-1">
      <div class="gn-read-bar">
        <button type="button" class="action-btn btn-secondary btn-sm" data-read="prev" aria-label="Page précédente">‹</button>
        <span class="gn-read-label" aria-live="polite"></span>
        <button type="button" class="action-btn btn-secondary btn-sm" data-read="next" aria-label="Page suivante">›</button>
        <button type="button" class="action-btn btn-ghost btn-sm" data-read="close">${icon('x')} Fermer</button>
      </div>
      <div class="gn-read-stage"><div class="gn-read-sheet"></div></div>
    </div>`;
  document.body.appendChild(overlay);
  const stage = overlay.querySelector('.gn-read-stage'), sheet = overlay.querySelector('.gn-read-sheet');

  const ajuster = () => {
    const s = Math.min(stage.clientWidth / LARGEUR, stage.clientHeight / HAUTEUR);
    sheet.style.width = LARGEUR * s + 'px'; sheet.style.height = HAUTEUR * s + 'px';
    sheet.querySelectorAll('.gn-page-canvas').forEach(p => { p.style.transform = `scale(${s})`; });
  };

  async function afficher() {
    const moi = ++tour, total = db.pages.length;
    overlay.querySelector('.gn-read-label').textContent = `Page ${index + 1} sur ${total}`;
    // aria-disabled plutôt que disabled : un bouton désactivé perdrait le focus clavier.
    overlay.querySelector('[data-read="prev"]').setAttribute('aria-disabled', String(index === 0));
    overlay.querySelector('[data-read="next"]').setAttribute('aria-disabled', String(index >= total - 1));
    const planche = document.createElement('div');
    planche.className = 'gn-page-canvas gn-export-mode gn-read-page';
    sheet.appendChild(planche); // attachée avant le rendu : le cadrage des images a besoin de ses dimensions
    ajuster();
    await gnRenderCanvas(true, planche, db.pages[index]);
    if (moi !== tour) { planche.remove(); return; } // une autre page a été demandée entre-temps
    sheet.querySelectorAll('.gn-page-canvas').forEach(p => { if (p !== planche) p.remove(); });
    planche.classList.add('gn-read-ready');
  }

  const aller = pas => {
    const cible = Math.min(db.pages.length - 1, Math.max(0, index + pas));
    if (cible !== index) { index = cible; afficher(); }
  };
  const fermer = () => {
    window.removeEventListener('resize', ajuster);
    gnCleanupModalA11y(overlay);
    overlay.remove();
    _gnSelectedElId = selection;
  };

  overlay.addEventListener('click', e => {
    const act = e.target.closest('[data-read]')?.dataset.read;
    if (act === 'prev') aller(-1);
    if (act === 'next') aller(1);
    if (act === 'close') fermer();
  });
  // Rien ne doit atteindre les raccourcis d'édition (annuler, supprimer, déplacer) derrière la lecture.
  overlay.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); aller(-1); }
    if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); aller(1); }
    if ((e.ctrlKey || e.metaKey) && e.key !== 'c') e.preventDefault();
  });
  gnWireModalA11y(overlay, fermer);
  window.addEventListener('resize', ajuster);
  afficher();
}

window.GN_LECTURE = { open: ouvrir };
