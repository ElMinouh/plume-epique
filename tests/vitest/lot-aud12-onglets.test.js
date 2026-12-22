// AUD-12 DEC-025 (relecture croisée) : protections entre onglets et ordre d'écriture de la migration mono-profil.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const lire = f => readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const corps = (src, debut) => { const i = src.indexOf(debut); expect(i, debut).toBeGreaterThan(-1); return src.slice(i, src.indexOf('\n}', i)); };

describe('plusieurs onglets', () => {
  it('les deux index partagés sont modifiés sous un verrou commun aux onglets', () => {
    expect(corps(lire('js/library.js'), 'async function mutateDocList')).toContain('withTabLock(');
    expect(corps(lire('js/profiles.js'), 'async function mutateProfilesIndex')).toContain('withTabLock(');
  });
  it('tout manuscrit ouvert ou créé est d\'abord réservé à l\'onglet', () => {
    const library = lire('js/library.js');
    expect(corps(library, 'async function openDocument')).toContain('claimDocTab(');
    expect(corps(library, 'async function createNewTextDocument')).toContain('claimDocTab(');
    expect(lire('js/graphicnovel.js').split('_currentDocumentId = docId')[0]).toContain('claimDocTab(');
    expect(corps(library, 'function showLibraryScreen')).toContain('releaseDocTab(');
  });
});

describe('migration mono-profil', () => {
  it('le manuscrit est écrit avant la liste des profils (un arrêt entre les deux ne fait rien purger)', () => {
    const f = corps(lire('js/profiles.js'), 'async function submitMigration');
    expect(f.indexOf('persistData(docDataKey(')).toBeGreaterThan(-1);
    expect(f.indexOf('persistData(docListKey(')).toBeLessThan(f.indexOf('mutateProfilesIndex('));
  });
});
