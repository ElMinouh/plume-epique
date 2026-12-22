// ═══════════════════════════════════════════════════════
// Gabarits du roman graphique (v10.6.1) : sous 900 px la page était écrasée dans une bande d'environ 50 px et « Appliquer à
// cette page » / « Ajouter une image » étaient hors d'atteinte ; la barre d'outils coupait « Exporter » vers 900 px.
// ═══════════════════════════════════════════════════════
import { test, expect } from '@playwright/test';

const MDP_TEST = 'Essai-e2e-Plume-9482!';

async function ouvrirRomanGraphique(page) {
  await page.goto('/index.html');
  await page.click('#sync-key-skip-btn');
  await page.fill('#cp-name', 'Testeur');
  await page.fill('#cp-pwd', MDP_TEST);
  await page.fill('#cp-pwd2', MDP_TEST);
  await page.fill('#cp-answer', 'reponse-test-e2e');
  await page.click('#cp-submit');
  await page.check('#rc-ack');
  await page.click('#rc-continue');
  await page.click('#library-new-btn');
  await page.click('text=Roman graphique');
  await expect(page.locator('#gn-add-text-btn')).toBeVisible();
}

// Vrai si l'élément est entier dans la fenêtre et au premier plan en son centre (rien ne le recouvre ni ne le rogne).
const atteignable = loc => loc.evaluate(el => {
  el.scrollIntoView({ block: 'nearest' });
  const r = el.getBoundingClientRect();
  const dessus = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  return r.x >= 0 && r.right <= innerWidth && r.y >= 0 && r.bottom <= innerHeight && el.contains(dessus);
});

for (const [largeur, hauteur] of [[1280, 720], [1024, 700], [900, 700], [375, 700]]) {
  test(`roman graphique ${largeur} px : un gabarit donne une page lisible avec des zones d'image utilisables`, async ({ page }) => {
    await page.setViewportSize({ width: largeur, height: hauteur });
    await ouvrirRomanGraphique(page);
    for (const id of ['#gn-back-btn', '#gn-add-image-btn', '#gn-read-btn', '#gn-replace-btn', '#gn-export-menu-btn']) {
      expect(await atteignable(page.locator(id)), id).toBe(true);
    }
    await page.locator('.gn-gab[data-key="duo"]').click();
    const hauteurPage = () => page.locator('#gn-canvas').evaluate(c => c.parentElement.clientHeight);
    expect(await hauteurPage()).toBeGreaterThan(250);
    await expect.poll(() => atteignable(page.locator('#gn-apply-gab'))).toBe(true);
    await page.click('#gn-apply-gab');
    const zones = page.locator('#gn-canvas .gn-zone-empty');
    await expect(zones).toHaveCount(2);
    expect(await atteignable(zones.first())).toBe(true);
  });
}

test('roman graphique : appliquer un gabarit sur une page remplie demande confirmation', async ({ page }) => {
  await ouvrirRomanGraphique(page);
  await page.click('#gn-add-text-btn');
  await page.locator('#gn-canvas [contenteditable="true"]').last().click();
  await page.keyboard.type('Un texte à garder');
  const textes = () => page.evaluate(() => db.pages[0].elements.map(e => e.content || '').join('|'));
  await page.locator('.gn-gab[data-key="duo"]').click();
  await expect.poll(textes).toContain('garder');
  await page.click('#gn-apply-gab');
  await page.click('#confirm-modal-cancel-btn');
  expect(await textes()).toContain('garder');
  await page.click('#gn-apply-gab');
  await page.getByRole('button', { name: 'Remplacer la page' }).click();
  await expect(page.locator('#gn-canvas .gn-zone-empty')).toHaveCount(2);
  expect(await textes()).not.toContain('garder');
});

test('roman graphique : les boutons d\'outils portent leur libellé sur grand écran, l\'icône seule en dessous', async ({ page }) => {
  await ouvrirRomanGraphique(page);
  const libelle = page.locator('#gn-add-image-btn .gn-btn-label');
  await expect(libelle).toBeVisible();   // 1280 px
  await page.setViewportSize({ width: 1024, height: 700 });
  await expect(libelle).toBeHidden();
});
