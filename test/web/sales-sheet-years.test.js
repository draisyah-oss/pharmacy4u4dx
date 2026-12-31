// From 2027 each year has its own sales file: the 2026 file is read to 31 Dec 2026, the 2027 file from 1 Jan.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'test-password-1';
const { createDb } = require('../../src/db');
const { prepareDatabase } = require('../../src/db/setup');
const { createSalesSheetLink, sheetPlan } = require('../../src/sheets/sync');
const { parseTotalSalesYears } = require('../../src/sheets/summary');

const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
const env = { GOOGLE_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: 'app@example.test', private_key: privateKey }) };
const HEAD = ['Day', 'Date', 'GrabMart', 'Transaction', 'Cash', 'QR/Online', 'Card', 'GrabMart Sales (RM)', 'Total', 'AOV', 'Zakat', 'Shopee Sales', 'Alpine'];
const day = (date, total) => ['', date, 1, 10, total, 0, 0, 0, total, 1, '', '', ''];
const MONTHLY = ['', 'Bulan', 'Retail WM', 'Retail BR', 'Retail JH', 'Retail Bangi', 'Retail Ampang', 'B2B', 'TOTAL M'];
const year = (label, jan) => [label, MONTHLY, ['Q1', 'Jan', jan, '', '', '', '', '', jan], ['Total', '', jan]];

let db; let main; let y27; let files; let asked; let blocked;
test.before(async () => {
  db = await createDb({ url: '', localDir: 'memory' });
  await prepareDatabase(db, { log: () => {} });
  main = (await db.query("SELECT value FROM app_settings WHERE key = 'sales_sheet_id'")).rows[0].value;
  y27 = JSON.parse((await db.query("SELECT value FROM app_settings WHERE key = 'sales_sheet_years'")).rows[0].value)['2027'];
  files = {
    [main]: { daily: [HEAD, [...day('31/12/2026', 1200).slice(0, 7), 100, 1300, 1], day('1/1/2027', 9999)],
      overall: [['', 'WM', 'BR', 'Total'], ['31/12/2026', 1200, 1200, 2400], ['1/1/2027', 9999, 9999, 19998]],
      total: [...year(['', '2026 Actual Sales'], 41574), [], ['', '2026 Target'], MONTHLY, ['Q1', 'Jan', 55000, '', '', '', '', '', 55000]] },
    [y27]: { daily: [HEAD, day('31/12/2026', 7777), [...day('1/1/2027', 1500).slice(0, 7), 100, 1600, 1]],
      overall: [['', 'WM', 'BR', 'Total'], ['31/12/2026', 7777, 7777, 15554], ['1/1/2027', 1600, 1600, 3200]],
      total: [...year(['2027', '2027 Actual Sales'], 1600), [], ...year(['2026'], 1), [], ...year(['2025'], 44344)] },
  };
});
test.after(() => db.close());

const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });
async function fetchImpl(url) {
  if (String(url).includes('oauth2')) return reply(200, { access_token: 't' });
  const u = new URL(url); const id = decodeURIComponent(u.pathname.split('/')[3]);
  asked.add(id);
  if (blocked === id) return reply(403, { error: { message: 'The caller does not have permission' } });
  return reply(200, { valueRanges: u.searchParams.getAll('ranges').map((r) => ({ values: /Overall/.test(r) ? files[id].overall : /Total Sales/.test(r) ? files[id].total : files[id].daily })) });
}
const sync = async (now) => { asked = new Set(); return createSalesSheetLink(db, { env, now: () => new Date(now), fetchImpl, log: () => {} }).syncNow(); };
const walkin = async (date) => { const r = (await db.query("SELECT value FROM daily_entries e JOIN branches b ON b.id = e.branch_id WHERE b.code = 'WM' AND e.entry_date = $1 AND e.field_key = 'walkin'", [date])).rows[0]; return r ? Number(r.value) : null; };

test('the plan splits the days between the files', () => {
  assert.deepEqual(sheetPlan({ mainId: 'A', years: { 2027: 'B' }, today: '2026-12-31' }), [{ sheetId: 'A', from: null, to: null, year: null }]);
  assert.deepEqual(sheetPlan({ mainId: 'A', years: { 2027: 'B' }, today: '2027-01-01' }), [
    { sheetId: 'A', from: null, to: '2026-12-31', year: null }, { sheetId: 'B', from: '2027-01-01', to: '2027-12-31', year: 2027 }]);
});

test('31 December: only the 2026 file is read', async () => {
  await sync('2026-12-31T22:00:00+08:00');
  assert.deepEqual([...asked], [main]);
  assert.equal(await walkin('2026-12-31'), 1200);
  assert.equal(await walkin('2027-01-01'), null);
});

test('1 January: each day comes from its own file, years too', async () => {
  await sync('2027-01-01T22:00:00+08:00');
  assert.deepEqual([...asked].sort(), [main, y27].sort());
  assert.equal(await walkin('2026-12-31'), 1200);
  assert.equal(await walkin('2027-01-01'), 1600);
  const rows = (await db.query("SELECT kind, period, amount FROM sheet_sales_summary WHERE code = 'WM' ORDER BY kind, period")).rows.map((r) => [r.kind, r.period, Number(r.amount)]);
  assert.deepEqual(rows, [['daily', '2026-12-31', 1200], ['daily', '2027-01-01', 1600], ['monthly', '2025-01', 44344], ['monthly', '2026-01', 41574], ['monthly', '2027-01', 1600]]);
});

test('walk-in: without Grab in 2026, with Grab in 2027 – and Grab is counted once in branch sales', async () => {
  const { salesFieldsOf } = require('../../src/lib/period');
  const branches = (await db.query('SELECT * FROM branches ORDER BY sort_order')).rows;
  for (const b of branches) {
    assert.ok(salesFieldsOf(b)('2026-12-31').includes('grab'), b.code);
    assert.ok(!salesFieldsOf(b)('2027-01-01').includes('grab') && salesFieldsOf(b)('2027-01-01').includes('walkin'), b.code);
  }
  const wm = branches.find((b) => b.code === 'WM');
  const total = async (date) => Number((await db.query('SELECT sum(value) AS s FROM daily_entries WHERE branch_id = $1 AND entry_date = $2 AND field_key = ANY($3)', [wm.id, date, salesFieldsOf(wm)(date)])).rows[0].s);
  assert.equal(await total('2026-12-31'), 1300); // 1,200 walk-in + 100 Grab
  assert.equal(await total('2027-01-01'), 1600); // the till Total
});

test('a 2027 file that isn’t shared yet: 2026 still syncs and the error says which file', async () => {
  blocked = y27; files[main].daily[1] = day('31/12/2026', 1300);
  await assert.rejects(sync('2027-01-01T23:00:00+08:00'), /2027 sales sheet: .*Share it \(Viewer\) with app@example.test/);
  blocked = null;
  assert.equal(await walkin('2026-12-31'), 1300);
  assert.equal(await walkin('2027-01-01'), 1600);
});

test('a year in the table’s title counts; a target table doesn’t', () => {
  assert.deepEqual(parseTotalSalesYears(files[main].total, ['WM', 'BR', 'JH', 'Bangi', 'Ampang']).map((y) => [y.year, y.months[0].total]), [[2026, 41574]]);
});
