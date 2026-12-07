// ═══════════════════════════════════════════════════════
// LOT 7 de l'audit AUD-11 (v9.101.0) : le roman graphique compte comme l'écriture.   002 temps de saisie, objectif en pages, carte de bibliothèque
// ═══════════════════════════════════════════════════════
import { describe, it, expect } from 'vitest';
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');

function app(db, { store = {}, active = [] } = {}) {
  const els = {};
  const ctx = {
    document: { body: { classList: { toggle(c, on) { ctx.bodyClasses[c] = on; } } },
      getElementById: id => els[id] || (['focus-overlay', 'reading-overlay'].includes(id) ? { classList: { contains: c => active.includes(id) } } : null) },
    bodyClasses: {}, toasts: [], timers: [],
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    setTimeout: fn => { ctx.timers.push(fn); return ctx.timers.length; }, clearTimeout: n => { if (n) ctx.timers[n - 1] = null; },
    toast: (m, t) => ctx.toasts.push({ m, t }), save() {}, debouncedSave() {}, sessionStartTime: Date.now(), sessionWordsStart: 0,
    chaptersTotalWords: chs => (chs || []).reduce((n, c) => n + (c.words || 0), 0), getWordCount: () => 0,
    updateGoalsUI() {}, updateEstimatedFinishDate() {}, setChartAlt() {}, ensureLib: () => Promise.resolve(false)
  };
  vm.createContext(ctx);
  const sch = read('js/schema.js');
  const grab = nom => { const i = sch.indexOf('function ' + nom); return sch.slice(i, sch.indexOf('\n}', i) + 2); };
  const one = nom => { const i = sch.indexOf('function ' + nom); return sch.slice(i, sch.indexOf('\n', i) + 1); };
  vm.runInContext(grab('dateKey') + one('plur') + one('getTodayKey'), ctx);
  ctx.db = db;
  vm.runInContext(read('js/stats.js').replace('let _lastHourlyWordCount = null;', 'var _lastHourlyWordCount = null;'), ctx);
  ctx.els = els; ctx.store = store;
  ctx.flush = () => { const t = ctx.timers.filter(Boolean); ctx.timers = []; t.forEach(f => f()); };
  return ctx;
}
const dk = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const gnDb = (over = {}) => ({ docType: 'roman_graphique', pages: [{ elements: [] }, { elements: [] }], sessionStats: {}, activeDays: {}, ...over });

describe('AUD-11-002 : le livre illustré alimente le temps de saisie', () => {
  it('une modification de page compte du temps d\'écriture (avant : rien, car db.chapters est absent)', () => {
    const c = app(gnDb());
    c.sessionStartTime = 1; c.trackActiveTime(1000); c.trackActiveTime(11000); // 10 s d'activité
    expect(c.db.activeDays[dk(0)]).toBe(10);
  });
  it('un texte sans chapitres ni pages (document inconnu) ne crée rien', () => {
    const c = app({ sessionStats: {}, activeDays: {} });
    c.sessionStartTime = 1; c.trackActiveTime(1000); c.trackActiveTime(11000);
    expect(c.db.activeDays).toEqual({});
  });
  it('trois jours de composition sans aucun mot ajouté forment une série de 3 jours', () => {
    const c = app(gnDb({ activeDays: { [dk(2)]: 300, [dk(1)]: 300, [dk(0)]: 300 } }));
    expect(c.computeWritingStreak()).toBe(3);
  });
  it('gnUpdateDailyStats appelle trackActiveTime avant d\'enregistrer le total', () => {
    const g = read('js/graphicnovel.js'), i = g.indexOf('function gnUpdateDailyStats'), j = g.indexOf('\n}', i);
    const corps = g.slice(i, j);
    expect(corps).toContain('trackActiveTime(Date.now())');
    expect(corps.indexOf('trackActiveTime')).toBeLessThan(corps.indexOf('sessionStats'));
  });
});

describe('AUD-11-002 : objectif du livre en pages', () => {
  const ctx = (() => {
    const c = vm.createContext({});
    const sch = read('js/schema.js'), k = sch.indexOf('function plur'); vm.runInContext(sch.slice(k, sch.indexOf('\n', k) + 1), c);
    const g = read('js/graphicnovel.js'), i = g.indexOf('function gnGoalText'); vm.runInContext(g.slice(i, g.indexOf('\n}\n', i) + 3), c);
    return c;
  })();
  it('sans objectif : phrase neutre ; avec objectif : pages et pourcentage plafonné', () => {
    expect(vm.runInContext('gnGoalText(5, 0)', ctx)).toContain('Aucun objectif');
    expect(vm.runInContext('gnGoalText(14, 32)', ctx)).toBe('14 / 32 pages · 44 %');
    expect(vm.runInContext('gnGoalText(40, 32)', ctx)).toBe('40 / 32 pages · 100 %');
    expect(vm.runInContext('gnGoalText(1, 1)', ctx)).toBe('1 / 1 page · 100 %');
  });
  it('index de bibliothèque : pageGoal enregistré et pris en compte dans la signature de métadonnées', () => {
    const g = read('js/graphicnovel.js');
    expect(g).toContain('entry.pageGoal = db.pageGoal || 0;');
    expect(g).toContain("'\\u0000' + (db.pageGoal || 0) + '\\u0000'");
  });
  it('la carte de bibliothèque affiche la progression en pages pour un livre illustré et en mots pour un texte', () => {
    const l = read('js/library.js');
    expect(l).toContain("const goal = isGraphicDoc(d) ? (d.pageGoal || 0) : (d.wordGoal || 0);");
    expect(l).toContain("const done = isGraphicDoc(d) ? (d.chapterCount || 0) : (d.wordCount || 0);");
    expect(l).toContain("${done} / ${goal} ${unit} · ${pct}%");
    expect(l).not.toContain('${d.wordCount||0} / ${goal} mots');
  });
  it('écran du livre : champ, texte d\'état, saisie branchée et rendu à chaque changement de pages', () => {
    const g = read('js/graphicnovel.js');
    ['id="gn-page-goal"', 'id="gn-goal-info"'].forEach(x => expect(g).toContain(x));
    expect(g).toContain("getElementById('gn-page-goal').addEventListener('input'");
    const i = g.indexOf('function gnRenderPagesSidebar'), j = g.indexOf('\n}\n', i);
    expect(g.slice(i, j)).toContain('gnRenderGoal();');
  });
  it('graphicnovel.js reste sous le plafond de 150 Ko', () => {
    expect(fs.statSync(path.join(ROOT, 'js/graphicnovel.js')).size).toBeLessThan(150 * 1024);
  });
});
