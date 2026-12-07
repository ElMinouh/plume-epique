// ═══════════════════════════════════════════════════════
// LOT 5 de l'audit AUD-11 (v9.100.0) : progression sur la durée.   004 vues 12 semaines, 12 mois, depuis le début · 016 jours d'écriture sur 90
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
const mk = () => ({ chapters: [{ words: 1600 }], sessionStats: { [dk(10)]: 1000, [dk(3)]: 1500, [dk(0)]: 1600 }, activeDays: { [dk(10)]: 600, [dk(3)]: 600, [dk(0)]: 600 } });

describe('AUD-11-004 : progression sur la durée', () => {
  it('séries hebdomadaires : la semaine en cours est la dernière, la précédente porte les 1000 mots du jour -10', () => {
    const w = app(mk()).weeklyWordsSeries(12, 1600);
    expect(w.length).toBe(12);
    expect(w[11]).toBe(600);
    expect(w[10]).toBe(1000);
    expect(w.slice(0, 10).every(v => v === 0)).toBe(true);
  });
  it('12 libellés de semaine', () => { expect(app(mk()).weekLabels(12).length).toBe(12); });
  it('par mois : 12 entrées, le dernier est le mois en cours, le total des mots est conservé', () => {
    const m = app(mk()).monthlyStats(12, 1600);
    expect(m.length).toBe(12);
    expect(m[11].key).toBe(dk(0).slice(0, 7));
    expect(m.reduce((a, r) => a + r.words, 0)).toBe(1600);
    expect(m.reduce((a, r) => a + r.days, 0)).toBe(3);
  });
  it('depuis le début : premier jour, total, jours d\'écriture et meilleure semaine', () => {
    const c = app(mk()), s = c.sinceStartSummary(1600);
    expect(s.first).toBe(dk(10));
    expect(s.days).toBe(3);
    expect(s.best).toBe(1000);
    const t = c.longTermText(s);
    expect(t).toContain('Depuis le');
    expect(t).toContain('1600 mots au total');
    expect(t).toContain('3 jours d\'écriture');
    expect(t).toContain('meilleure semaine : 1000 mots');
  });
  it('sans aucune donnée : pas de résumé, pas de plantage', () => {
    const c = app({ chapters: [], sessionStats: {}, activeDays: {} });
    expect(c.sinceStartSummary(0)).toBeNull();
    expect(c.longTermText(null)).toBe('');
    expect(c.monthlyStats(12, 0).every(r => r.words === 0 && r.days === 0)).toBe(true);
  });
  it('renderLongTerm remplit le résumé et la liste mensuelle (mois sans activité omis) et décrit le graphique', () => {
    const c = app(mk()), lis = [];
    c.els['long-summary'] = { textContent: '' };
    c.els['month-list'] = { textContent: 'x', appendChild: li => lis.push(li.textContent) };
    c.document.createElement = () => ({ textContent: '' });
    c.document.getElementById = id => c.els[id] || null;
    let alt = null; c.setChartAlt = (id, t, h, rows) => { alt = { id, rows }; };
    c.renderLongTerm(1600);
    expect(c.els['long-summary'].textContent).toContain('Depuis le');
    expect(lis.length).toBeGreaterThanOrEqual(1);
    expect(lis.length).toBeLessThanOrEqual(2);
    expect(lis[0]).toMatch(/jours? d'écriture, \d+ mots?/);
    expect(alt.id).toBe('longChart');
    expect(alt.rows.length).toBe(12);
  });
  it('index.html : canvas, résumé et liste ; appel depuis renderStats ; graphique recoloré au changement de thème', () => {
    const h = read('index.html');
    ['id="longChart"', 'id="long-summary"', 'id="month-list"'].forEach(x => expect(h).toContain(x));
    const s = read('js/stats.js');
    expect(s).toContain('renderLongTerm(totalW); // v9.100.0');
    expect(s).toContain("typeof longChart !== 'undefined' && longChart");
  });
});

describe('AUD-11-016 : jours d\'écriture sur 90 jours (seule mesure d\'engagement, locale)', () => {
  it('compte les jours d\'écriture des 90 derniers jours, au-delà ignoré', () => {
    const c = app({ chapters: [], sessionStats: {}, activeDays: { [dk(0)]: 120, [dk(40)]: 120, [dk(89)]: 120, [dk(95)]: 120 } });
    expect(c.writingDaysIn(90)).toBe(3);
    expect(c.writingDaysIn(30)).toBe(1);
  });
  it('la carte Statistiques « Jours d\'écriture (90 derniers) » s\'affiche', () => {
    const c = app({ ...mk(), dayStart: { k: dk(0), w: 1500 } });
    c.els['stats-grid'] = { innerHTML: '' }; c.document.getElementById = id => c.els[id] || null; c.renderStats();
    expect(c.els['stats-grid'].innerHTML).toContain('Jours d\'écriture (90 derniers)');
    expect(c.els['stats-grid'].innerHTML).toContain('3 / 90');
  });
  it('aucune donnée n\'est envoyée : la fonction ne touche ni le réseau ni le stockage', () => {
    const src = read('js/stats.js'), i = src.indexOf('function writingDaysIn'), j = src.indexOf('\n}', i);
    expect(src.slice(i, j)).not.toMatch(/fetch|localStorage|XMLHttpRequest|sendBeacon/);
  });
});
