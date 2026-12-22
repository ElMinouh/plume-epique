// ═══════════════════════════════════════════════════════
// AUD-12 DEC-022 : l'unique empreinte de la CSP (style-src) n'était expliquée nulle part.
// Elle autorise la feuille de style que html2canvas insère pendant les exports en image (masquage des pseudo-éléments
// de la copie de la page). Garde-fou : une mise à jour de la bibliothèque qui change ce texte ferait échouer ce test.
// ═══════════════════════════════════════════════════════
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

// Reconstitue la feuille de style à partir de la bibliothèque réellement servie.
function styleHtml2canvas() {
  const fichier = fs.readdirSync(path.join(ROOT, 'vendor')).find(f => /^html2canvas-.*\.min\.js$/.test(f));
  const corps = read('vendor/' + fichier).match(/___html2canvas___pseudoelement_after",\w+='((?:[^'\\]|\\.)*)'/)[1].replace(/\\n/g, '\n');
  return '.___html2canvas___pseudoelement_before:before' + corps + '\n         .___html2canvas___pseudoelement_after:after' + corps;
}

describe('AUD-12 DEC-022 : empreinte de style de la CSP', () => {
  const csp = read('_headers').split('\n').find(l => l.trim().startsWith('Content-Security-Policy:'));
  const styleSrc = csp.match(/style-src ([^;]*)/)[1].trim().split(/\s+/);

  it('style-src n\'autorise que les fichiers du site et la feuille de style de html2canvas', () => {
    const attendue = crypto.createHash('sha256').update(styleHtml2canvas()).digest('base64');
    expect(styleSrc).toEqual(["'self'", `'sha256-${attendue}'`]);
  });
});
