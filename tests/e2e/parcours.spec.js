// ═══════════════════════════════════════════════════════
// PARCOURS NAVIGATEUR (audit AUD-09-001) : ce que la suite Vitest (Node) ne peut pas voir.
// Cause : la v9.84.0 est partie en ligne avec TOUTE la page inactive (`inert` posé par erreur après l'ouverture d'un
// manuscrit) alors que 1 109 tests étaient verts. Ces scénarios ouvrent un vrai Chromium sur une copie locale servie
// par tests/e2e/serveur.mjs, avec un profil de TEST créé à chaque scénario (contexte neuf, aucune donnée réelle, aucune synchro).
// Lancer : `npm run e2e`. Exécuté aussi par la CI (étape « Parcours navigateur »).
// ═══════════════════════════════════════════════════════
import { test, expect } from '@playwright/test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const AXE = require.resolve('axe-core/axe.min.js');
const MDP_TEST = 'Essai-e2e-Plume-9482!';   // valeur de test, propre à ces scénarios, sans lien avec un vrai compte

// Erreurs de la page (exceptions + console.error), hors bruit connu du navigateur de test.
function surveillerErreurs(page) {
  const erreurs = [];
  page.on('pageerror', e => erreurs.push('pageerror: ' + e.message));
  page.on('console', m => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (/Failed to load resource|favicon|service ?worker/i.test(t)) return;
    erreurs.push('console: ' + t);
  });
  return erreurs;
}

// Écran d'accueil → « cet appareil seulement » → profil de test → bibliothèque.
async function ouvrirBibliotheque(page) {
  await page.goto('/index.html');
  await page.click('#sync-key-skip-btn');
  await page.fill('#cp-name', 'Testeur');
  await page.fill('#cp-pwd', MDP_TEST);
  await page.fill('#cp-pwd2', MDP_TEST);
  await page.fill('#cp-answer', 'reponse-test-e2e');
  await page.click('#cp-submit');
  await page.check('#rc-ack');
  await page.click('#rc-continue');
  await expect(page.locator('#library-new-btn')).toBeVisible();
}

async function creerProjet(page, libelle) {
  await page.click('#library-new-btn');
  await page.click(`text=${libelle}`);
}

async function saisirDernierBloc(page, texte) {
  await page.locator('#gn-canvas [contenteditable="true"]').last().click();
  await page.keyboard.type(texte);
}

const nbInert = page => page.evaluate(() => document.querySelectorAll('[inert]').length);

// Pause plus longue que le second passage du détecteur de fenêtres (240 ms, notifications.js) : on contrôle l'état STABLE.
const stabiliser = page => page.waitForTimeout(500);

const debordementHorizontal = page => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

async function violationsAxe(page, ecran) {
  await page.addScriptTag({ path: AXE });
  const r = await page.evaluate(async () => {
    const res = await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag22aa'] });
    if (res.passes.length < 20) throw new Error('axe-core a évalué seulement ' + res.passes.length + ' règles : contrôle non fiable');
    return res.violations.map(v => ({ id: v.id, impact: v.impact, n: v.nodes.length, cible: (v.nodes[0] && v.nodes[0].target.join(' ')) || '' }));
  });
  test.info().annotations.push({ type: 'axe ' + ecran, description: r.map(v => `${v.id}(${v.impact}) x${v.n} ${v.cible}`).join(' | ') || 'aucune violation' });
  return r;
}

test.describe('Parcours navigateur', () => {
  test('la bibliothèque se charge sans erreur', async ({ page }) => {
    const erreurs = surveillerErreurs(page);
    await ouvrirBibliotheque(page);
    expect(await page.title()).toContain('Plume');
    await stabiliser(page);
    expect(await nbInert(page)).toBe(0);
    expect(erreurs).toEqual([]);
  });

  // La régression de la v9.84.0 : après l'ouverture d'un manuscrit, la page entière restait `inert` (fenêtres fermées prises pour ouvertes).
  test('ouvrir un manuscrit laisse la page utilisable (non inerte) et les clics répondent', async ({ page }) => {
    const erreurs = surveillerErreurs(page);
    await ouvrirBibliotheque(page);
    await creerProjet(page, 'Texte seul');
    await expect(page.locator('#add-chapter-btn')).toBeVisible();
    await stabiliser(page);
    expect(await nbInert(page), 'aucun élément ne doit rester inert').toBe(0);
    const avant = await page.locator('#chapter-list > *').count();
    await page.click('#add-chapter-btn');
    await expect.poll(() => page.locator('#chapter-list > *').count()).toBeGreaterThan(avant);
    expect(erreurs).toEqual([]);
  });

  // AUD-10-011 / 012 : un profil neuf voit la carte « Premiers pas » ; écrire valide la 1re mission ; le niveau « Débuter » masque
  // des onglets sans rien casser, « Tout voir » les rend ; « Passer » ferme la carte.
  test('premiers pas : missions validées par l\'action, niveaux d\'usage, aucune erreur ni élément inerte', async ({ page }) => {
    const erreurs = surveillerErreurs(page);
    await ouvrirBibliotheque(page);
    await creerProjet(page, 'Texte seul');
    await expect(page.locator('#add-chapter-btn')).toBeVisible();
    await expect(page.locator('#missions-card')).toBeVisible();
    await expect(page.locator('#missions-progress')).toHaveText('0 sur 3');
    await page.click('#writer');
    await page.keyboard.type('Une première phrase de test.');
    await expect(page.locator('#missions-progress')).toHaveText('1 sur 3');
    await expect(page.locator('.tab-btn[data-tab-id="tab-ia-memoire"]')).toBeVisible();
    await page.click('#missions-card [data-level="debuter"]');
    await expect(page.locator('.tab-btn[data-tab-id="tab-ia-memoire"]')).toBeHidden();
    await expect(page.locator('.tab-btn[data-tab-id="tab-analysegroup"]')).toBeHidden();
    await expect(page.locator('.tab-btn[data-tab-id="tab-univers"]')).toBeVisible();
    await page.click('#missions-card [data-level="tout"]');
    await expect(page.locator('.tab-btn[data-tab-id="tab-ia-memoire"]')).toBeVisible();
    await page.click('#missions-skip-btn');
    await expect(page.locator('#missions-card')).toBeHidden();
    await stabiliser(page);
    expect(await nbInert(page)).toBe(0);
    expect(erreurs).toEqual([]);
  });

  // AUD-10-013 : modèle de plan facultatif sur la courbe de tension, repères d'échelle, fiche de scène.
  test('aide au plan : modèle de courbe, repères du curseur et fiche de scène, sans erreur', async ({ page }) => {
    const erreurs = surveillerErreurs(page);
    await ouvrirBibliotheque(page);
    await creerProjet(page, 'Texte seul');
    await expect(page.locator('#add-chapter-btn')).toBeVisible();
    await expect(page.locator('#tension-anchors')).toHaveText('0 calme · 50 tendu · 100 paroxysme');
    await page.click('#missions-skip-btn');
    await page.click('.tab-btn[data-tab-id="tab-analysegroup"]');
    await page.click('.subtab-btn[data-subtab="tab-map"]');
    await expect(page.locator('#plan-model-sel')).toBeVisible();
    await page.selectOption('#plan-model-sel', 'actes');
    await expect.poll(() => page.evaluate(() => tensionChart && tensionChart.data.datasets.length)).toBe(2);
    await page.selectOption('#plan-model-sel', 'aucun');
    await expect.poll(() => page.evaluate(() => tensionChart.data.datasets.length)).toBe(1);
    await page.click('#panel-close-btn');
    await page.click('#chapter-notes-toggle-btn');
    await page.fill('#scene-but', 'Ouvrir la porte');
    await page.fill('#scene-obstacle', 'Elle est verrouillée');
    expect(await page.evaluate(() => db.chapters[0].scene)).toEqual({ but: 'Ouvrir la porte', obstacle: 'Elle est verrouillée', enjeu: '' });
    await stabiliser(page);
    expect(await nbInert(page)).toBe(0);
    expect(erreurs).toEqual([]);
  });

  test('projet d\'exemple : « Nouveau projet » → « Essayer avec un projet d\'exemple » ouvre un manuscrit rempli', async ({ page }) => {
    const erreurs = surveillerErreurs(page);
    await ouvrirBibliotheque(page);
    await page.click('#library-new-btn');
    await page.click('#gn-type-example');
    await expect(page.locator('#add-chapter-btn')).toBeVisible();
    await expect(page.locator('#chapter-list > *')).toHaveCount(3);
    expect(await page.evaluate(() => db.title)).toContain('Projet d\'exemple');
    expect(await page.evaluate(() => db.chars.length)).toBe(2);
    await stabiliser(page);
    expect(await nbInert(page)).toBe(0);
    expect(erreurs).toEqual([]);
  });

  // AUD-10-008 : la fenêtre de saisie « Remarque de relecture » s'ouvre PAR-DESSUS le mode Lecture (z-index) ; à la fermeture
  // des deux, plus rien n'est inert (même classe de bug que la v9.84.0).
  test('mode Lecture : « Noter la sélection » ouvre la saisie au premier plan, et tout se referme proprement', async ({ page }) => {
    const erreurs = surveillerErreurs(page);
    await ouvrirBibliotheque(page);
    await creerProjet(page, 'Texte seul');
    await expect(page.locator('#add-chapter-btn')).toBeVisible();
    await page.click('#writer');
    await page.keyboard.type('Marie ouvrit la porte et regarda dehors.');
    await stabiliser(page);
    await page.evaluate(() => enterReadingMode());
    await expect(page.locator('#reading-overlay.active')).toBeVisible();
    await page.evaluate(() => {
      const w = document.createTreeWalker(document.querySelector('#reading-content .reading-chapter'), NodeFilter.SHOW_TEXT);
      let t; while ((t = w.nextNode())) if (t.textContent.includes('la porte')) break;
      const i = t.textContent.indexOf('la porte');
      const r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + 8);
      const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    });
    await page.click('#reading-note-btn');
    await expect(page.locator('#confirm-modal-overlay.active')).toBeVisible();
    const dessus = await page.evaluate(() => { const m = document.getElementById('confirm-modal-overlay').getBoundingClientRect(); const e = document.elementFromPoint(m.x + m.width / 2, m.y + m.height / 2); return !!e && !!e.closest('#confirm-modal-overlay'); });
    expect(dessus, 'la saisie doit être AU-DESSUS du mode Lecture').toBe(true);
    await page.fill('#confirm-modal-input', 'Porte déjà ouverte ?');
    await page.click('#confirm-modal-confirm-btn');
    await expect(page.locator('#confirm-modal-overlay.active')).toHaveCount(0);
    await expect(page.locator('#reading-overlay.active')).toBeVisible();
    await page.click('#reading-close-btn');
    await expect(page.locator('#reading-overlay.active')).toHaveCount(0);
    await stabiliser(page);
    expect(await nbInert(page), 'fenêtres fermées : plus rien d\'inert').toBe(0);
    await page.click('#chapter-notes-toggle-btn');
    await expect(page.locator('#chapter-remarks-list')).toContainText('Porte déjà ouverte ?');
    await expect(page.locator('#chapter-notes-badge')).toHaveText(' (1)');
    expect(erreurs).toEqual([]);
  });

  test('ouvrir puis fermer une fenêtre (recherche) rend la page à l\'état normal', async ({ page }) => {
    const erreurs = surveillerErreurs(page);
    await ouvrirBibliotheque(page);
    await creerProjet(page, 'Texte seul');
    await expect(page.locator('#add-chapter-btn')).toBeVisible();
    await stabiliser(page);
    await page.keyboard.press('Control+f');
    await expect(page.locator('#search-overlay.active')).toBeVisible();
    await stabiliser(page);
    expect(await nbInert(page), 'fenêtre ouverte : le reste de la page est inerte').toBeGreaterThan(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('#search-overlay.active')).toHaveCount(0);
    await stabiliser(page);
    expect(await nbInert(page), 'fenêtre fermée : plus rien d\'inert').toBe(0);
    await page.click('#add-chapter-btn');
    expect(erreurs).toEqual([]);
  });

  test('roman graphique : l\'écran s\'ouvre, sans élément inerte ni erreur', async ({ page }) => {
    const erreurs = surveillerErreurs(page);
    await ouvrirBibliotheque(page);
    await creerProjet(page, 'Roman graphique');
    await expect(page.locator('#graphicnovel-screen')).toBeVisible();
    await expect(page.locator('#gn-add-text-btn')).toBeVisible();
    await stabiliser(page);
    expect(await nbInert(page)).toBe(0);
    await page.click('#gn-add-text-btn');
    expect(erreurs).toEqual([]);
  });

  // AUD-12 DEC-019 : curseur « Tension » de 24 px au moins (WCAG 2.5.8) ; barre d'outils sur 2 rangées au plus, volet ouvert, à 900 px.
  test('éditeur : curseur Tension de 24 px et barre d\'outils sur deux rangées au plus volet ouvert', async ({ page }) => {
    const erreurs = surveillerErreurs(page);
    await page.setViewportSize({ width: 900, height: 900 });
    await ouvrirBibliotheque(page);
    await creerProjet(page, 'Texte seul');
    await expect(page.locator('#tension-slider')).toBeVisible();
    const h = await page.locator('#tension-slider').evaluate(e => e.getBoundingClientRect().height);
    expect(h).toBeGreaterThanOrEqual(24);
    await page.evaluate(() => { const b = document.querySelector('.tab-btn'); toggleTab(b.getAttribute('aria-controls') || b.dataset.tab, b, true); });
    await page.waitForTimeout(400);
    const rangees = await page.evaluate(() => {
      const tb = document.querySelector('[role=toolbar]');
      return new Set([...tb.children].filter(b => b.offsetParent && b.getBoundingClientRect().height > 0).map(b => Math.round(b.getBoundingClientRect().top / 6))).size;
    });
    expect(rangees).toBeLessThanOrEqual(2);
    expect(erreurs).toEqual([]);
  });

  // AUD-12 DEC-005 : le code des exports est chargé à la demande (js/gn-export.js), au premier clic.
  test('roman graphique : les fenêtres d\'export se chargent à la demande, sans erreur', async ({ page }) => {
    const erreurs = surveillerErreurs(page);
    await ouvrirBibliotheque(page);
    await creerProjet(page, 'Roman graphique');
    await expect(page.locator('#graphicnovel-screen')).toBeVisible();
    expect(await page.evaluate(() => typeof window.GN_EXPORT)).toBe('undefined');
    await page.click('#gn-export-menu-btn');
    await page.click('#gn-export-book-btn');
    await expect(page.locator('#gn-export-book-overlay')).toBeVisible();
    expect(await page.evaluate(() => typeof window.GN_EXPORT)).toBe('object');
    await page.keyboard.press('Escape');
    await page.click('#gn-export-menu-btn');
    await page.click('#gn-export-btn');
    await expect(page.locator('#gn-export-opts-overlay')).toBeVisible();
    expect(erreurs).toEqual([]);
  });

  // AUD-12 DEC-005 : le panneau Système (js/lib-systeme.js) est chargé à la demande, au premier usage.
  test('bibliothèque : le panneau Système se charge à la demande, ses onglets fonctionnent', async ({ page }) => {
    const erreurs = surveillerErreurs(page);
    await ouvrirBibliotheque(page);
    expect(await page.evaluate(() => typeof globalThis.LIB_SYS)).toBe('undefined');
    await page.click('#library-system-btn');
    await expect(page.locator('#library-system-overlay')).toBeVisible();
    expect(await page.evaluate(() => typeof globalThis.LIB_SYS)).toBe('object');
    await page.click('#lib-systab-sync');
    await expect(page.locator('#lib-systab-sync')).toHaveAttribute('aria-selected', 'true');
    await page.click('#lib-systab-github');
    await expect(page.locator('#lib-systab-github')).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Escape');
    await expect(page.locator('#library-system-overlay')).toBeHidden();
    expect(erreurs).toEqual([]);
  });

  // AUD-11-002 : objectif du livre en pages ; la carte de bibliothèque affiche la progression en pages.
  test('roman graphique : objectif en pages, texte d\'état et barre sur la carte de la bibliothèque', async ({ page }) => {
    const erreurs = surveillerErreurs(page);
    await ouvrirBibliotheque(page);
    await creerProjet(page, 'Roman graphique');
    await expect(page.locator('#graphicnovel-screen')).toBeVisible();
    await expect(page.locator('#gn-goal-info')).toContainText('Aucun objectif');
    await page.fill('#gn-page-goal', '4');
    await expect(page.locator('#gn-goal-info')).toContainText('1 / 4 pages');
    await page.click('#gn-page-add');
    await expect(page.locator('#gn-goal-info')).toContainText('2 / 4 pages');
    await page.click('#gn-back-btn');
    await expect(page.locator('.library-progress-label')).toContainText('/ 4 pages');
    expect(erreurs).toEqual([]);
  });

  // AUD-09-003 : Ctrl+F sur un roman graphique lisait db.chapters (inexistant pour ce type) et levait une exception.
  test('roman graphique : Ctrl+F ouvre la recherche et saisir un mot ne provoque aucune erreur', async ({ page }) => {
    const erreurs = surveillerErreurs(page);
    await ouvrirBibliotheque(page);
    await creerProjet(page, 'Roman graphique');
    await expect(page.locator('#gn-add-text-btn')).toBeVisible();
    await stabiliser(page);
    await page.keyboard.press('Control+f');
    await expect(page.locator('#search-overlay.active')).toBeVisible();
    await page.fill('#search-input', 'abc');
    await stabiliser(page);
    expect(erreurs).toEqual([]);
  });

  // AUD-09-002 : les raccourcis globaux passent par le registre des types ; aucun ne doit lever d'exception, sur les deux types.
  for (const [libelle, pret] of [['Texte seul', '#add-chapter-btn'], ['Roman graphique', '#gn-add-text-btn']]) {
    test(`raccourcis globaux (Ctrl+S, Z, Y, E, F) sans erreur : ${libelle}`, async ({ page }) => {
      const erreurs = surveillerErreurs(page);
      await ouvrirBibliotheque(page);
      await creerProjet(page, libelle);
      await expect(page.locator(pret)).toBeVisible();
      await stabiliser(page);
      for (const k of ['Control+s', 'Control+z', 'Control+y', 'Control+Shift+z']) { await page.keyboard.press(k); await page.waitForTimeout(150); }
      await page.keyboard.press('Control+e');
      await page.waitForTimeout(300);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Control+f');
      await expect(page.locator('#search-overlay.active')).toBeVisible();
      await page.keyboard.press('Escape');
      await stabiliser(page);
      expect(await nbInert(page)).toBe(0);
      expect(erreurs).toEqual([]);
    });
  }

  // AUD-09-004 : thème et aide restent accessibles dans le roman graphique, et l'aide décrit CE type de document.
  test('roman graphique : le thème bascule et l\'aide liste les raccourcis du livre illustré', async ({ page }) => {
    const erreurs = surveillerErreurs(page);
    await ouvrirBibliotheque(page);
    await creerProjet(page, 'Roman graphique');
    await expect(page.locator('#gn-theme-btn')).toBeVisible();
    await stabiliser(page);
    const sombreAvant = await page.evaluate(() => document.body.classList.contains('dark-mode'));
    await page.click('#gn-theme-btn');
    await page.waitForTimeout(600);
    expect(await page.evaluate(() => document.body.classList.contains('dark-mode'))).toBe(!sombreAvant);
    await page.click('#gn-theme-btn');
    await page.waitForTimeout(600);
    expect(await page.evaluate(() => document.body.classList.contains('dark-mode'))).toBe(sombreAvant);
    await page.click('#gn-help-btn');
    await expect(page.locator('#shortcuts-overlay.active')).toBeVisible();
    await expect(page.locator('#shortcuts-rows')).toContainText('Supprimer le bloc sélectionné');
    await expect(page.locator('#shortcuts-rows')).not.toContainText('Gras');
    await expect(page.locator('#help-tour-btn')).toBeHidden();
    await expect(page.locator('#shortcuts-note')).toContainText('grand écran');
    await page.keyboard.press('Escape');
    await expect(page.locator('#shortcuts-overlay.active')).toHaveCount(0);
    await stabiliser(page);
    expect(await nbInert(page)).toBe(0);
    expect(erreurs).toEqual([]);
  });

  test('texte : l\'aide liste les raccourcis de l\'éditeur et propose les visites', async ({ page }) => {
    const erreurs = surveillerErreurs(page);
    await ouvrirBibliotheque(page);
    await creerProjet(page, 'Texte seul');
    await expect(page.locator('#shortcuts-hint-btn')).toBeVisible();
    await stabiliser(page);
    await page.click('#shortcuts-hint-btn');
    await expect(page.locator('#shortcuts-overlay.active')).toBeVisible();
    await expect(page.locator('#shortcuts-rows')).toContainText('Gras');
    await expect(page.locator('#help-tour-btn')).toBeVisible();
    await page.keyboard.press('Escape');
    expect(erreurs).toEqual([]);
  });

  // AUD-09-009 : le correcteur du navigateur est actif par défaut dans l'éditeur (un choix déjà fait reste prioritaire).
  // AUD-12 DEC-020 (parité) : les planches désactivaient le correcteur d'office, quel que soit le réglage.
  for (const [reglage, attendu] of [[null, true], ['off', false]]) {
    test(`roman graphique : blocs de texte et titre suivent le réglage du correcteur (${reglage || 'par défaut'})`, async ({ page }) => {
      const erreurs = surveillerErreurs(page);
      if (reglage) await page.addInitScript(v => localStorage.setItem('plume_spellcheck', v), reglage);
      await ouvrirBibliotheque(page);
      await creerProjet(page, 'Roman graphique');
      await page.click('#gn-add-text-btn');
      const bloc = page.locator('#gn-canvas [contenteditable="true"]').first();
      await expect(bloc).toBeVisible();
      expect(await bloc.evaluate(el => el.spellcheck)).toBe(attendu);
      expect(await page.locator('#gn-doc-title').evaluate(el => el.spellcheck)).toBe(attendu);
      expect(erreurs).toEqual([]);
    });
  }

  // AUD-12 DEC-020 (parité, lot 2) : feuilleter le livre sans les outils, en lecture seule.
  test('roman graphique : le mode Lecture affiche les pages sans outils, se feuillette et se ferme sans rien modifier', async ({ page }) => {
    const erreurs = surveillerErreurs(page);
    await ouvrirBibliotheque(page);
    await creerProjet(page, 'Roman graphique');
    await page.click('#gn-add-text-btn');
    await saisirDernierBloc(page, 'Première planche');
    await page.click('#gn-page-add');
    await page.click('#gn-add-text-btn');
    await saisirDernierBloc(page, 'Seconde planche');
    await page.click('#gn-page-prev');
    const avant = await page.evaluate(() => JSON.stringify(db.pages));

    await page.click('#gn-read-btn');
    const lecture = page.locator('#gn-reading-overlay');
    const planche = lecture.locator('.gn-page-canvas');
    await expect(planche).toContainText('Première planche');
    await expect(lecture.locator('.gn-read-label')).toHaveText('Page 1 sur 2');
    expect(await planche.locator('[contenteditable="true"], button, .gn-handle, .gn-mini-toolbar, .gn-safe-zone, .gn-zone-empty').count()).toBe(0);
    expect(await page.evaluate(() => document.getElementById('gn-reading-overlay').contains(document.activeElement))).toBe(true);
    const boite = await planche.boundingBox();
    expect(boite.height).toBeLessThanOrEqual(page.viewportSize().height);
    await page.keyboard.press('ArrowRight');
    await expect(planche).toContainText('Seconde planche');
    await expect(lecture.locator('.gn-read-label')).toHaveText('Page 2 sur 2');
    await page.keyboard.press('ArrowRight');
    await expect(lecture.locator('.gn-read-label')).toHaveText('Page 2 sur 2');
    await page.keyboard.press('Delete');
    await page.keyboard.press('Control+z');
    await lecture.getByRole('button', { name: 'Page précédente' }).click();
    await expect(planche).toContainText('Première planche');
    await page.addScriptTag({ path: AXE });
    expect(await page.evaluate(async () => (await axe.run('#gn-reading-overlay', { runOnly: ['wcag2a', 'wcag2aa', 'wcag22aa'] })).violations.map(v => v.id))).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(lecture).toHaveCount(0);
    expect(await page.evaluate(() => JSON.stringify(db.pages))).toBe(avant);
    await stabiliser(page);
    expect(await nbInert(page)).toBe(0);
    expect(erreurs).toEqual([]);
  });

  // Perte de texte trouvée au lot 2 de DEC-020 : les poignées du bloc sélectionné faisaient croire à un débordement,
  // l'étiquette « texte tronqué » apparaissait sur un bloc vide, le curseur s'y plaçait et la frappe était perdue.
  test('roman graphique : le texte tapé juste après l\'ajout d\'un bloc est enregistré, et « texte tronqué » ne signale qu\'un vrai débordement', async ({ page }) => {
    const erreurs = surveillerErreurs(page);
    await ouvrirBibliotheque(page);
    await creerProjet(page, 'Roman graphique');
    await page.click('#gn-add-text-btn');
    const bloc = page.locator('#gn-canvas [contenteditable="true"].gn-zone').last();
    const alerte = bloc.locator('.gn-overflow-warn');
    await expect(bloc).toBeVisible();
    await expect(alerte).toHaveCount(0);
    await saisirDernierBloc(page, 'Bonjour');
    const dernier = () => page.evaluate(() => db.pages[0].elements[db.pages[0].elements.length - 1].content);
    expect(await dernier()).toBe('Bonjour');
    await expect(alerte).toHaveCount(0);
    await page.keyboard.type(' et une phrase bien trop longue pour tenir dans ce petit cadre'.repeat(4));
    await expect(alerte).toHaveCount(1);
    await page.keyboard.type(' FIN');
    expect((await dernier()).endsWith(' FIN')).toBe(true);
    expect(await dernier()).not.toContain('tronqué');
    expect(erreurs).toEqual([]);
  });

  // AUD-12 DEC-020 (parité, lot 3) : renommer un personnage dans tout le livre, annulable en une fois.
  test('roman graphique : remplacer agit sur toutes les pages, annonce le nombre et s\'annule en une fois', async ({ page }) => {
    const erreurs = surveillerErreurs(page);
    await ouvrirBibliotheque(page);
    await creerProjet(page, 'Roman graphique');
    await page.click('#gn-add-text-btn');
    await saisirDernierBloc(page, 'Léa rit. Léandre dort.');
    await page.click('#gn-page-add');
    await page.click('#gn-add-text-btn');
    await saisirDernierBloc(page, 'léa part avec Léa.');
    const textes = () => page.evaluate(() => db.pages.map(p => p.elements.map(e => e.content).join('')));
    const avant = ['Léa rit. Léandre dort.', 'léa part avec Léa.'];

    await page.click('#gn-replace-btn');
    const fenetre = page.getByRole('dialog', { name: 'Rechercher et remplacer' }).filter({ visible: true });
    await fenetre.getByLabel('Texte à rechercher').fill('Léa');
    await expect(fenetre.locator('.gn-replace-count')).toHaveText('4 occurrences sur 2 pages');
    await fenetre.getByLabel('Mot entier').check();
    await expect(fenetre.locator('.gn-replace-count')).toHaveText('3 occurrences sur 2 pages');
    await fenetre.getByLabel('Respecter la casse').check();
    await expect(fenetre.locator('.gn-replace-count')).toHaveText('2 occurrences sur 2 pages');
    await fenetre.getByLabel('Respecter la casse').uncheck();
    await fenetre.getByLabel('Texte de remplacement').fill('Zoé');
    await page.addScriptTag({ path: AXE });
    expect(await page.evaluate(async () => (await axe.run('#gn-replace-overlay', { runOnly: ['wcag2a', 'wcag2aa', 'wcag22aa'] })).violations.map(v => v.id))).toEqual([]);
    await fenetre.getByRole('button', { name: 'Tout remplacer' }).click();
    await expect(page.locator('#gn-replace-overlay')).toHaveCount(0);
    expect(await textes()).toEqual(['Zoé rit. Léandre dort.', 'Zoé part avec Zoé.']);
    await expect(page.locator('#gn-canvas')).toContainText('Zoé part avec Zoé.');
    await page.click('#gn-undo-btn');
    expect(await textes()).toEqual(avant);
    await stabiliser(page);
    expect(await nbInert(page)).toBe(0);
    expect(erreurs).toEqual([]);
  });

  test('éditeur : la correction orthographique est activée par défaut', async ({ page }) => {
    const erreurs = surveillerErreurs(page);
    await ouvrirBibliotheque(page);
    await creerProjet(page, 'Texte seul');
    await expect(page.locator('#writer')).toBeVisible();
    expect(await page.evaluate(() => document.getElementById('writer').spellcheck)).toBe(true);
    expect(erreurs).toEqual([]);
  });

  // AUD-09-008 : une durée de connexion longue demande une confirmation qui nomme le risque ; refuser rétablit la durée précédente.
  test('Rester connecté : « Toujours » demande confirmation, refuser rétablit la durée', async ({ page }) => {
    const erreurs = surveillerErreurs(page);
    await ouvrirBibliotheque(page);
    await page.click('#setup-tour-later-btn'); // la bulle de configuration initiale recouvre le menu Compte à la première ouverture
    await page.click('#library-account-btn');
    await page.click('#library-my-profile-btn');
    await expect(page.locator('#mp-session-duration')).toBeVisible();
    expect(await page.inputValue('#mp-session-duration')).toBe('720');
    await page.selectOption('#mp-session-duration', '-1');
    await expect(page.locator('#confirm-modal-overlay.active')).toBeVisible();
    await expect(page.locator('#confirm-modal-message')).toContainText('sans mot de passe');
    await page.click('#confirm-modal-cancel-btn');
    await expect(page.locator('#confirm-modal-overlay.active')).toHaveCount(0);
    expect(await page.inputValue('#mp-session-duration')).toBe('720');
    // une durée courte ne demande rien
    await page.selectOption('#mp-session-duration', '360');
    await page.waitForTimeout(500);
    await expect(page.locator('#confirm-modal-overlay.active')).toHaveCount(0);
    // une durée longue confirmée est enregistrée
    await page.selectOption('#mp-session-duration', '10080');
    await expect(page.locator('#confirm-modal-overlay.active')).toBeVisible();
    await page.click('#confirm-modal-confirm-btn');
    await page.waitForTimeout(600);
    expect(await page.inputValue('#mp-session-duration')).toBe('10080');
    expect(erreurs).toEqual([]);
  });

  test.describe('téléphone (375 px)', () => {
    test.use({ viewport: { width: 375, height: 812 } });
    test('bibliothèque et éditeur sans défilement horizontal', async ({ page }) => {
      const erreurs = surveillerErreurs(page);
      await ouvrirBibliotheque(page);
      await stabiliser(page);
      expect(await debordementHorizontal(page), 'bibliothèque').toBeLessThanOrEqual(0);
      await creerProjet(page, 'Texte seul');
      await expect(page.locator('#fmt-bold-btn')).toBeVisible();
      await stabiliser(page);
      expect(await nbInert(page)).toBe(0);
      expect(await debordementHorizontal(page), 'éditeur').toBeLessThanOrEqual(0);
      expect(erreurs).toEqual([]);
    });
  });

  // axe-core (WCAG 2.2 AA) : on BLOQUE sur « critical » ; les autres niveaux sont listés dans le rapport (annotations) pour suivi.
  test('accessibilité (axe-core) : aucune violation critique sur la bibliothèque, l\'éditeur et le roman graphique', async ({ page }) => {
    await ouvrirBibliotheque(page);
    await stabiliser(page);
    const biblio = await violationsAxe(page, 'bibliothèque');
    await creerProjet(page, 'Texte seul');
    await expect(page.locator('#add-chapter-btn')).toBeVisible();
    await stabiliser(page);
    const editeur = await violationsAxe(page, 'éditeur');
    await page.click('#back-to-library-btn');
    await expect(page.locator('#library-new-btn')).toBeVisible();
    await creerProjet(page, 'Roman graphique');
    await expect(page.locator('#gn-add-text-btn')).toBeVisible();
    await stabiliser(page);
    const gn = await violationsAxe(page, 'roman graphique');
    const critiques = [...biblio, ...editeur, ...gn].filter(v => v.impact === 'critical');
    expect(critiques, JSON.stringify(critiques)).toEqual([]);
  });
});

// v10.0.0 (AUD-03-001/007, point 5 du bilan AUD-09) : la bulle « Sauvegarde automatique » de la première ouverture ne doit
// jamais empêcher d'atteindre « Compte » (menu déroulé) ni flotter sur le titre quand « Système » est rangé dans « ⋯ ».
test.describe('Bulle de première configuration', () => {
  test('ordinateur : le menu Compte déroulé reste cliquable, la bulle se retire', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await ouvrirBibliotheque(page);
    const bulle = page.locator('#setup-tour-bubble');
    await expect(bulle).toBeVisible();
    await page.click('#library-account-btn');
    await expect(page.locator('#library-logout-btn')).toBeVisible();
    await expect(bulle).toBeHidden();
    const pris = await page.evaluate(() => {
      const r = document.getElementById('library-logout-btn').getBoundingClientRect();
      const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!e && (e.id === 'library-logout-btn' || !!e.closest('#library-logout-btn'));
    });
    expect(pris).toBe(true);
  });

  test('téléphone : la bulle indique le menu ⋯ sans cacher « Nouveau projet » ni le bouton ⋯', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await ouvrirBibliotheque(page);
    const bulle = page.locator('#setup-tour-bubble');
    await expect(bulle).toBeVisible();
    await expect(page.locator('#setup-tour-text')).toContainText('⋯');
    const g = await page.evaluate(() => {
      const r = id => document.getElementById(id).getBoundingClientRect();
      const b = r('setup-tour-bubble');
      const croise = o => !(b.right <= o.left || b.left >= o.right || b.bottom <= o.top || b.top >= o.bottom);
      return { surPlus: croise(r('library-topbar-more-btn')), surNouveau: croise(r('library-new-btn')),
               dansEcran: b.top >= 0 && b.bottom <= window.innerHeight && b.right <= window.innerWidth,
               debord: document.documentElement.scrollWidth - window.innerWidth };
    });
    expect(g.surPlus).toBe(false);
    expect(g.surNouveau).toBe(false);
    expect(g.dansEcran).toBe(true);
    expect(g.debord).toBeLessThanOrEqual(0);
  });
  // AUD-12 DEC-025 (relecture croisée) : deux onglets sur le même manuscrit s'écrasaient sans message (reproduit avant correctif).
  test('deux onglets : le même manuscrit ne s\'ouvre qu\'une fois, et se libère au retour à la bibliothèque', async ({ context, page }) => {
    await ouvrirBibliotheque(page);
    await creerProjet(page, 'Texte seul');
    await expect(page.locator('#add-chapter-btn')).toBeVisible();
    await page.click('#missions-skip-btn');
    const b = await context.newPage();
    const erreurs = surveillerErreurs(b);
    await b.goto('/index.html');
    await b.locator('[data-doc-id]').first().click();
    await expect(b.locator('#toast')).toContainText('autre onglet');
    expect(await b.evaluate(() => document.body.classList.contains('library-mode'))).toBe(true);
    await page.evaluate(() => backToLibrary());
    await b.locator('[data-doc-id]').first().click();
    await expect(b.locator('#writer')).toBeVisible();
    // l'onglet fermé libère aussi le manuscrit
    await page.locator('[data-doc-id]').first().click();
    expect(await page.evaluate(() => document.body.classList.contains('library-mode'))).toBe(true);
    await b.close();
    await page.locator('[data-doc-id]').first().click();
    await expect(page.locator('#writer')).toBeVisible();
    expect(erreurs).toEqual([]);
  });
  // v10.4.1 : la bibliothèque d'import Word (mammoth) est exercée dans un vrai navigateur avec un vrai fichier .docx.
  test('importer un fichier Word : le texte est lu et la fenêtre d\'import s\'ouvre', async ({ page }) => {
    const erreurs = surveillerErreurs(page);
    const { Document, Packer, Paragraph, HeadingLevel } = require('docx');
    const buffer = await Packer.toBuffer(new Document({ sections: [{ children: [
      new Paragraph({ text: 'Chapitre un', heading: HeadingLevel.HEADING_1 }), new Paragraph('Il pleuvait sur la ville.'),
      new Paragraph({ text: 'Chapitre deux', heading: HeadingLevel.HEADING_1 }), new Paragraph('Le soleil revint.')
    ] }] }));
    await ouvrirBibliotheque(page);
    await page.setInputFiles('#lib-import-doc-file', { name: 'essai.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer });
    await expect(page.locator('#docx-import-overlay')).toHaveClass(/active/);
    await expect(page.locator('#docx-split-label')).toContainText('2 chapitres');
    expect(await page.evaluate(() => _docxImportHtml)).toContain('Il pleuvait sur la ville.');
    expect(erreurs).toEqual([]);
  });
});
