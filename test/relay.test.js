// Sheets relay mode (apps-script/Relay.gs) with a stubbed web app.
import test from 'node:test';
import assert from 'node:assert/strict';

test('client talks to the Apps Script relay when SHEETS_RELAY_URL is set', async () => {
  process.env.SHEETS_RELAY_URL = 'https://script.google.com/macros/s/TEST/exec';
  process.env.SHEETS_RELAY_KEY = 'k1';
  const tabs = { Finder: [['a', 'b']] };
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const req = JSON.parse(opts.body); calls.push(req.op);
    if (req.key !== 'k1') return new Response(JSON.stringify({ error: 'unauthorized' }));
    if (req.op === 'writeTable') { tabs[req.tab] = req.rows; return new Response(JSON.stringify({ ok: true })); }
    if (req.op === 'readTable') return new Response(JSON.stringify({ values: tabs[req.tab] || [] }));
    if (req.op === 'readRange') return new Response(JSON.stringify({ values: [['x', 1]] }));
    if (req.op === 'writeRange' || req.op === 'appendRows') return new Response(JSON.stringify({ ok: true }));
    return new Response(JSON.stringify({ error: 'unknown op' }));
  };
  try {
    const c = await import('../src/sheets/client.js?relay');
    await c.writeTable('District_Profile', [['district', 'n'], ['Wan Chai', 3], ['Eastern', null]]);
    assert.deepEqual(tabs.District_Profile[2], ['Eastern', '']);
    const rows = await c.readTable('District_Profile');
    assert.deepEqual(rows[0], { district: 'Wan Chai', n: 3 });
    assert.deepEqual(await c.readRange("'Finder'!A5:B19"), [['x', 1]]);
    await c.writeRange("'Finder'!C19", [['Done']]);
    await c.appendRows('Run_Log', [[1, 2]]);
    assert.deepEqual(calls, ['writeTable', 'readTable', 'readRange', 'writeRange', 'appendRows']);
    process.env.SHEETS_RELAY_KEY = 'wrong';
    await assert.rejects(c.readTable('X'), /unauthorized/);
  } finally { globalThis.fetch = realFetch; delete process.env.SHEETS_RELAY_URL; delete process.env.SHEETS_RELAY_KEY; }
});
