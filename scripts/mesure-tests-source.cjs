// AUD-12 DEC-012 : part des assertions qui portent sur le TEXTE du code source.
// Mesure approchée (analyse de texte), utile pour suivre une tendance, pas au test près.
//   node scripts/mesure-tests-source.cjs
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'tests', 'vitest');
const LECTURE = /readFileSync|\b(read|readJs|readTestFile)\(/;

let total = 0, surTexte = 0, fichiers = 0;
for (const nom of fs.readdirSync(DIR).filter(f => f.endsWith('.test.js'))) {
  const src = fs.readFileSync(path.join(DIR, nom), 'utf8');
  // Variables qui reçoivent le contenu d'un fichier (les fonctions de lecture sont exclues).
  const textes = new Set();
  for (const m of src.matchAll(/\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*([^;\n]*)/g)) {
    if (LECTURE.test(m[2]) && !m[2].includes('=>') && !/runInContext|new Function/.test(m[2])) textes.add(m[1]);
  }
  const vise = textes.size ? new RegExp('(?<![\\w$.])(' + [...textes].map(v => v.replace(/\$/g, '\\$')).join('|') + ')(?![\\w$])') : null;
  let ici = 0;
  for (const ligne of src.split('\n')) {
    for (const bloc of ligne.split(/(?=\bexpect\()/).filter(b => b.startsWith('expect('))) {
      total++;
      const sujet = bloc.split(/\)\s*\.(?:not\.)?to[A-Z]/)[0];
      if (LECTURE.test(sujet) || (vise && vise.test(sujet))) ici++;
    }
  }
  surTexte += ici;
  if (ici) fichiers++;
}
console.log(`Assertions : ${total}`);
console.log(`Portant sur le texte du code : ${surTexte} (${(100 * surTexte / total).toFixed(1)} %)`);
console.log(`Fichiers concernés : ${fichiers}`);
