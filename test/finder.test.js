// Website analysis: runs the real scorer on the repo's local data snapshot (no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readTable } from '../src/sheets/client.js';
import { loadReference, historyRowToRaw, normalizeAll, postProcess } from '../src/jobs/pipeline.js';
import { analyse, loadData, meta } from '../src/web/finder.js';
import { bootstrapMedianCI, mannWhitney, wilson, rankStability, rng } from '../src/web/stats.js';
import { hktToDate } from '../src/clean/parse.js';

test('stats: Mann-Whitney finds a clear shift, bootstrap brackets the median, Wilson sane', () => {
  const r = rng(3), x = Array.from({ length: 60 }, () => 50 + r() * 10), y = Array.from({ length: 60 }, () => 40 + r() * 10);
  const m = mannWhitney(x, y);
  assert.ok(m.p < 0.001 && m.effect > 0.8);
  assert.ok(mannWhitney(x, x.map(v => v + 0.0001)).p > 0.5);
  const ci = bootstrapMedianCI(x, { seed: 1 });
  assert.ok(ci.lo <= ci.median && ci.median <= ci.hi);
  const w = wilson(5, 20); assert.ok(w.lo < 0.25 && w.hi > 0.25 && w.lo > 0.05);
  assert.equal(mannWhitney([1, 2], [3, 4, 5]), null);
});

test('stats: a district that wins on every criterion is always first', () => {
  const ranking = [{ district: 'A', components: { x: 0.9, y: 0.9 } }, { district: 'B', components: { x: 0.2, y: 0.3 } }, { district: 'C', components: { x: 0.1, y: 0.4 } }];
  const s = rankStability(ranking, { x: 0.5, y: 0.5 }, { draws: 300 });
  assert.equal(s.rows[0].district, 'A'); assert.equal(s.rows[0].pFirst, 1);
  assert.deepEqual(s.leaveOut.map(l => l.top3[0]), ['A', 'A']);
});

test('analyse: full result on the local snapshot', async () => {
  const now = hktToDate('2026-11-18 20:00');
  const { gaz, tables } = await loadReference('local');
  const hist = await readTable('Listings_History', { source: 'local' });
  const { reps } = postProcess(normalizeAll(hist.map(historyRowToRaw), gaz, now), now);
  const data = await loadData({ now, source: 'local', listings: reps });
  assert.ok(meta(data).schools.length > 3 && meta(data).workplaces.length > 20);
  const out = await analyse({ income: 15000, school: 'HKBU', work: 'Mong Kok', vibe: 'Quiet', qol: 'High', rentBudget: 8000, groceryBudget: 3000, household: 1, minBeds: 0, minSize: 250, priority: 'School' }, data, { now });
  assert.equal(out.areas.length, 3);
  assert.equal(out.ranking.length, 18);
  assert.ok(out.areas[0].score >= out.areas[1].score);
  assert.equal(out.areas[0].district, out.ranking.filter(a => a.enough)[0].district);
  assert.equal(out.trends.rent.length, 3);
  assert.ok(out.trends.rent[0].points.length > 12);
  assert.equal(out.evidence.stability.rows.length, out.ranking.filter(a => a.enough).length);
  assert.ok(out.evidence.fit && out.evidence.fit.perArea.length === 3);
  assert.ok(out.areas.every(a => a.listings.length > 0 && a.listings.every(l => l.rent > 0)));
  assert.ok(JSON.stringify(out).length < 400000);
});

test('website files: assets exist and modules parse', async () => {
  const fs = await import('node:fs'), vm = await import('node:vm');
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  for (const f of ['css/app.css', 'js/main.js', 'js/views.js', 'js/charts.js', 'js/util.js', 'js/theme.js', 'ops.html']) assert.ok(fs.existsSync(new URL(`../public/${f}`, import.meta.url)), f);
  assert.match(html, /href="\/css\/app\.css"/); assert.match(html, /src="\/js\/main\.js"/);
  for (const f of ['main', 'sheetview', 'views', 'charts', 'util']) assert.doesNotThrow(() => new vm.SourceTextModule(fs.readFileSync(new URL(`../public/js/${f}.js`, import.meta.url), 'utf8')), f);
  // every form field the API reads exists in the form
  for (const n of ['name', 'income', 'school', 'work', 'vibe', 'qol', 'rentBudget', 'groceryBudget', 'household', 'minBeds', 'minSize', 'priority', 'mode', 'workTime', 'schoolTime']) assert.ok(html.includes(`name="${n}"`), n);
});
