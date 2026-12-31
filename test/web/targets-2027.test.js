// The 2027 sales targets (31 Dec 2026): loaded once on start, never over an Admin edit; 2026 unchanged;
// the Targets page shows one year at a time; January's YTD target starts at 0.

const test = require('node:test');
const assert = require('node:assert/strict');
const { createDb } = require('../../src/db');
const { prepareDatabase } = require('../../src/db/setup');
const { createApp } = require('../../src/app');
const T27 = require('../../src/db/targets2027');
const { ytdTargetsAt } = require('../../src/sales/data');

let db; let server; let base; let before2026;
const all2026 = async () => JSON.stringify([
  (await db.query("SELECT * FROM measure_targets WHERE month LIKE '2026%' ORDER BY measure_id, month")).rows,
  (await db.query("SELECT * FROM branch_month_targets WHERE month LIKE '2026%' ORDER BY branch_id, month")).rows,
  (await db.query("SELECT * FROM company_month_targets WHERE month LIKE '2026%' ORDER BY month")).rows]);
const measure = async (code, m, month) => {
  const r = (await db.query('SELECT t.target, t.weekend_target FROM measure_targets t JOIN measures m ON m.id = t.measure_id JOIN branches b ON b.id = m.branch_id WHERE b.code = $1 AND m.code = $2 AND t.month = $3', [code, m, month])).rows[0];
  return r ? { target: Number(r.target), weekend: r.weekend_target } : null;
};
const total = async (code, month) => Number((await db.query('SELECT t.total_sales_target AS v FROM branch_month_targets t JOIN branches b ON b.id = t.branch_id WHERE b.code = $1 AND t.month = $2', [code, month])).rows[0].v);

test.before(async () => {
  process.env.ADMIN_PASSWORD = 'admin-pass-1';
  db = await createDb({ url: '', localDir: 'memory' });
  await prepareDatabase(db, { log: () => {} });
  before2026 = await all2026();
  server = createApp(db, { now: () => new Date('2027-01-05T21:00:00+08:00') }).listen(0);
  base = `http://localhost:${server.address().port}`;
});
test.after(async () => { server.close(); await db.close(); });

test('month totals and the year match the agreed sheet', async () => {
  const company = (await db.query("SELECT month, total_sales_target AS v FROM company_month_targets WHERE month LIKE '2027%' ORDER BY month")).rows.map((r) => Number(r.v));
  assert.deepEqual(company, [296000, 301000, 306000, 311000, 311000, 311000, 354000, 354000, 354000, 368000, 368000, 368000]);
  assert.equal(company.reduce((a, n) => a + n, 0), 4002000);
  const year = Object.fromEntries((await db.query("SELECT b.code, sum(t.total_sales_target) AS v FROM branch_month_targets t JOIN branches b ON b.id = t.branch_id WHERE t.month LIKE '2027%' GROUP BY b.code")).rows.map((r) => [r.code, Number(r.v)]));
  assert.deepEqual(year, { WM: 987000, JH: 954000, BR: 717000, Bangi: 744000, Ampang: 540000 });
  assert.equal(await total('Ampang', '2027-07'), 50000);
});

test('walk-in a day, zakat, amount to claim and Shopee', async () => {
  assert.deepEqual(await measure('WM', 'T1', '2027-01'), { target: 1612.9, weekend: null });
  assert.equal((await measure('Ampang', 'T1', '2027-02')).target, 1250); // 35,000 / 28
  assert.equal((await measure('BR', 'T1', '2027-01')).weekend, null);
  assert.equal((await measure('WM', 'W5', '2027-06')).target, 25000);
  assert.equal((await measure('JH', 'ZC1', '2027-01')).target, 25000);
  assert.equal((await measure('BR', 'A5', '2027-12')).target, 6000);
  assert.equal((await measure('BR', 'M3', '2027-10')).target, 10000);
  assert.equal(await measure('Ampang', 'Y0', '2027-01'), null); // not in the agreed targets
});

test('runs once, keeps Admin edits and leaves 2026 alone', async () => {
  await db.query("UPDATE company_month_targets SET total_sales_target = 300000 WHERE month = '2027-01'");
  await db.query("DELETE FROM company_month_targets WHERE month = '2027-02'");
  await prepareDatabase(db, { log: () => {} });
  assert.equal((await db.query("SELECT 1 FROM company_month_targets WHERE month = '2027-02'")).rows.length, 0);
  await db.query('DELETE FROM app_settings WHERE key = $1', [T27.FLAG]);
  await T27.loadOnce(db);
  const v = async (m) => Number((await db.query('SELECT total_sales_target AS v FROM company_month_targets WHERE month = $1', [m])).rows[0].v);
  assert.equal(await v('2027-01'), 300000);
  assert.equal(await v('2027-02'), 301000);
  assert.equal(await all2026(), before2026);
  await db.query("UPDATE company_month_targets SET total_sales_target = 296000 WHERE month = '2027-01'");
});

test("January's YTD target starts at 0, not at December's figure", async () => {
  assert.equal((await ytdTargetsAt(db, '2027-01-10')).WM, Math.round(75000 * 10 / 31));
  assert.equal((await ytdTargetsAt(db, '2027-01-31')).WM, 75000);
  assert.equal((await ytdTargetsAt(db, '2027-02-28')).WM, 150000);
});

test('Targets page: this year first, 2026 one tap away, saving one year leaves the other', async () => {
  const r = await fetch(`${base}/login/password`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'username=admin&password=admin-pass-1' });
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  const get = async (p) => (await fetch(base + p, { headers: { cookie } })).text();
  const now = await get('/admin/targets?branch=WM');
  assert.match(now, /name="bt\[2027-01\]\[total\]" value="75000"/);
  assert.doesNotMatch(now, /bt\[2026-12\]/);
  assert.match(now, /year=2026/);
  assert.match(await get('/admin/targets?branch=WM&year=2026'), /name="bt\[2026-12\]\[total\]" value="85000"/);
  assert.match(await get('/admin/targets?branch=HQ'), /name="ct\[2027-01\]" value="296000"/);
  const csrf = now.match(/name="_csrf" value="([^"]+)"/)[1];
  const p = await fetch(`${base}/admin/targets`, { method: 'POST', redirect: 'manual', headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ _csrf: csrf, branch: 'WM', year: '2027', 'bt[2027-01][total]': '76000', 'bt[2027-01][ytd]': '75000' }).toString() });
  assert.equal(p.status, 302);
  assert.match(p.headers.get('location'), /year=2027/);
  assert.equal(await total('WM', '2027-01'), 76000);
  assert.equal(await all2026(), before2026);
});
