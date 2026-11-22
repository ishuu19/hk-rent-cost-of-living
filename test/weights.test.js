import test from 'node:test';
import assert from 'node:assert/strict';
import { areaWeights, DEFAULTS } from '../src/score/score.js';

test('area weights add up to 1 at every quality level and follow the priority order', () => {
  for (const q of ['Low', 'Balanced', 'High']) {
    const w = areaWeights(q), sum = Object.values(w).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - 1) < 1e-9, `${q}: ${sum}`);
  }
  const b = areaWeights('Balanced');
  assert.ok(b.S > b.C && b.C > b.Q && b.Q > b.V, 'listings > commute > quality > vibe');
  assert.deepEqual(DEFAULTS.areaWeights, { S: 0.30, C: 0.25, Q: 0.20, V: 0.10, A: 0.10, G: 0.05 });
  assert.equal(areaWeights('Low').Q, 0.10); assert.equal(areaWeights('High').Q, 0.30);
});
