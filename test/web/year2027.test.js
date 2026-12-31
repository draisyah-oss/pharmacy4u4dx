// 31 Dec 2026: the 2027 plan (change requests 1 and 2), the New Year welcome and the celebrations.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createDb } = require('../../src/db');
const { prepareDatabase } = require('../../src/db/setup');
const { createApp } = require('../../src/app');
const { year2027Once } = require('../../src/db/year2027');
const { loadBranch } = require('../../src/daily/data');
const { inPeriod } = require('../../src/lib/period');

process.env.ADMIN_PASSWORD = 'admin-pass-1';
let db; let server; let base; let clock = '2027-01-01T09:00:00+08:00';
const jar = new Map();
async function hit(path, { method = 'GET', form = null } = {}) {
  const res = await fetch(base + path, { method, redirect: 'manual', headers: { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) }, body: form ? new URLSearchParams(form).toString() : undefined });
  for (const c of res.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split('='); jar.set(k, v); }
  return { status: res.status, text: await res.text(), location: res.headers.get('location') };
}
const csrf = (t) => (t.match(/name="_csrf" value="([^"]+)"/) || [])[1];

test.before(async () => {
  db = await createDb({ url: '', localDir: 'memory' });
  await prepareDatabase(db, { log: () => {} });
  const app = createApp(db, { now: () => new Date(clock) });
  await new Promise((ok) => { server = app.listen(0, ok); });
  base = `http://127.0.0.1:${server.address().port}`;
  const page = await hit('/login?mode=password');
  const r = await hit('/login/password', { method: 'POST', form: { _csrf: csrf(page.text), username: 'admin', password: 'admin-pass-1' } });
  assert.equal(r.status, 302);
  assert.doesNotMatch(r.location, /login/, r.location);
});
test.after(async () => { server.close(); await db.close(); });

test('targets: every branch, month and year total is the approved one', async () => {
  const rows = (await db.query("SELECT b.code, trim(t.month) AS month, t.total_sales_target AS v, t.ytd_target_month_end AS y FROM branch_month_targets t JOIN branches b ON b.id = t.branch_id WHERE t.month LIKE '2027-%'")).rows;
  assert.equal(rows.length, 60);
  const year = {}; const month = {};
  for (const r of rows) { year[r.code] = (year[r.code] || 0) + Number(r.v); month[r.month] = (month[r.month] || 0) + Number(r.v); if (r.month === '2027-12') assert.equal(Number(r.y), { WM: 987000, JH: 954000, BR: 717000, Bangi: 744000, Ampang: 540000 }[r.code]); }
  assert.deepEqual(year, { WM: 987000, JH: 954000, BR: 717000, Bangi: 744000, Ampang: 540000 });
  const company = (await db.query("SELECT trim(month) AS month, total_sales_target AS v FROM company_month_targets WHERE month LIKE '2027-%'")).rows;
  assert.equal(company.reduce((a, r) => a + Number(r.v), 0), 4002000);
  for (const r of company) assert.equal(Number(r.v), month[r.month] + 5000, r.month);
});

test('2026 closes, nothing is deleted; running it again changes nothing', async () => {
  const open = (await db.query('SELECT b.code AS b, m.* FROM measures m JOIN branches b ON b.id = m.branch_id WHERE m.active')).rows;
  const on = (d) => open.filter((m) => inPeriod(m, d));
  assert.ok(on('2026-12-28').length > on('2027-01-04').length + 20);
  assert.ok(on('2027-01-04').every((m) => m.calc === 'sum' && m.unit === 'RM'), on('2027-01-04').map((m) => `${m.b} ${m.code}`).join());
  assert.equal((await db.query("SELECT code FROM hq_measures WHERE active AND (end_date IS NULL OR end_date >= '2027-01-04')")).rows.map((r) => r.code).join(), 'b2b');
  assert.equal(await year2027Once(db), false);
});

test('Bangi: BN online and bulk count in 2026, not from 1 January 2027', async () => {
  const { salesFieldsOf } = require('../../src/lib/period');
  const f = salesFieldsOf(await loadBranch(db, 'Bangi'));
  assert.ok(f('2026-12-31').includes('bulk'));
  assert.deepEqual([...f('2027-01-01')].sort(), ['walkin', 'zakat']);
});

test('1 January: welcome on the first page and the login page, gone on 2 January', async () => {
  assert.match((await hit('/')).text, /Happy New Year 2027[\s\S]*296,000/);
  const cookies = new Map(jar); jar.clear();
  assert.match((await hit('/login')).text, /Happy New Year 2027/);
  jar.clear(); for (const [k, v] of cookies) jar.set(k, v);
  clock = '2027-01-02T09:00:00+08:00';
  assert.doesNotMatch((await hit('/')).text, /Happy New Year/);
  clock = '2027-01-01T09:00:00+08:00';
});

test('pages in 2027: WIGs, scoreboards, daily entry, sales, HQ, month, group', async () => {
  // Until the first number of 1 January is in, the scoreboard counts through 31 December (2026 goal).
  assert.doesNotMatch((await hit('/scoreboard?branch=WM')).text, /Supporting numbers/);
  for (const b of (await db.query('SELECT id FROM branches WHERE active')).rows) for (const [k, v] of [['walkin', 1000], ['tx', 40]]) {
    await db.query("INSERT INTO daily_entries (branch_id, entry_date, field_key, value, source) VALUES ($1, '2027-01-01', $2, $3, 'app')", [b.id, k, v]);
  }
  assert.match((await hit('/wigs')).location, /^\/company/);
  const w = await hit('/company');
  assert.equal(w.status, 200); assert.match(w.text, /Tier A lines out of stock/); assert.match(w.text, /this month so far/);
  for (const c of ['WM', 'BR', 'JH', 'Bangi', 'Ampang']) {
    const s = await hit(`/scoreboard?branch=${c}`);
    assert.equal(s.status, 200, c); assert.match(s.text, /October 2027|July 2027/); assert.match(s.text, /Supporting numbers/);
    const d = await hit(`/daily?branch=${c}`);
    assert.equal(d.status, 200, c); assert.match(d.text, /boxes filled in/);
    assert.equal((await hit(`/month?branch=${c}`)).status, 200, c);
  }
  assert.match((await hit('/scoreboard?branch=WM')).text, /2,419/);
  assert.match((await hit('/scoreboard?branch=Ampang')).text, /968[\s\S]*MYA Clinic/);
  const old = await hit('/scoreboard?branch=WM&week=2026-12-21');
  assert.equal(old.status, 200); assert.doesNotMatch(old.text, /Supporting numbers|October 2027/);
  for (const p of ['/sales', '/sales?month=2026-12', '/group', '/hq', '/hq/today', '/hq/scoreboard', '/oos/scoreboard', '/branch/measures?branch=WM', '/weekly?branch=WM', '/commitments?branch=WM']) assert.equal((await hit(p)).status, 200, p);
  assert.match((await hit('/sales?month=2026-12')).text, /aria-current="true"[^>]*>2026</);
});

test('Admin → Targets: pick 2027, change one month, see it; 2026 untouched', async () => {
  const p = await hit('/admin/targets?branch=WM&year=2027');
  assert.equal(p.status, 200);
  const before = (await db.query("SELECT sum(target) AS s FROM measure_targets WHERE month LIKE '2026-%'")).rows[0].s;
  const r = await hit('/admin/targets', { method: 'POST', form: { _csrf: csrf(p.text), branch: 'WM', year: '2027', 'sp[customers][2027-02]': '61' } });
  assert.match(r.location || '', /year=2027/); assert.match(decodeURIComponent(r.location), /Saved 1 target/);
  assert.match((await hit('/admin/targets?branch=WM&year=2027')).text, /value="61"/);
  assert.equal((await db.query("SELECT sum(target) AS s FROM measure_targets WHERE month LIKE '2026-%'")).rows[0].s, before);
  assert.equal((await hit('/admin/targets?branch=HQ&year=2027')).status, 200);
  assert.equal((await hit('/admin/targets?branch=WM&year=2026')).status, 200);
});

test('Marketing plan: goal, 12 months, Not set; admin edits, staff only read, Afifah can edit', async () => {
  const p = await hit('/marketing');
  assert.equal(p.status, 200); assert.match(p.text, /280[\s\S]*332/);
  assert.equal((p.text.match(/Budget: Not set/g) || []).length, 12);
  const token = csrf(p.text);
  const form = { _csrf: token, occasion: '6 Jun: Shopee 6.6', work: 'Two videos', channels: 'Shopee', budget: '500' };
  assert.match(decodeURIComponent((await hit('/marketing/2027-06', { method: 'POST', form })).location), /saved/);
  assert.match((await hit('/marketing')).text, /Two videos[\s\S]*Budget: RM\s?500/);
  assert.equal((await db.query("SELECT 1 FROM audit_log WHERE table_name = 'marketing_plan'")).rows.length, 1);
  assert.match((await hit('/marketing/2027-06', { method: 'POST', form: { ...form, budget: 'abc' } })).location, /err=/);
  assert.match((await hit('/marketing/2027-06', { method: 'POST', form: { ...form, work: 'gaji' } })).location, /err=/);
  assert.equal((await hit('/marketing/2028-06', { method: 'POST', form })).status, 404);
  const bcrypt = require('bcryptjs');
  await db.query("UPDATE users SET pin_hash = $1 WHERE username = 'yaya'", [bcrypt.hashSync('2468', 4)]);
  await db.query("UPDATE users SET password_hash = $1 WHERE username = 'afifah'", [bcrypt.hashSync('manager-pass-1', 4)]);
  jar.clear(); await hit('/login/pin', { method: 'POST', form: { username: 'yaya', pin: '2468' } });
  const staff = await hit('/marketing');
  assert.equal(staff.status, 200); assert.doesNotMatch(staff.text, /Edit January/);
  const home = await hit('/daily');
  assert.equal((await hit('/marketing/2027-06', { method: 'POST', form: { ...form, _csrf: csrf(home.text) } })).status, 403);
  jar.clear(); await hit('/login/password', { method: 'POST', form: { username: 'afifah', password: 'manager-pass-1' } });
  assert.match((await hit('/marketing')).text, /Edit January/);
});

test('Our company: WIGs, leads and org chart for everyone; admin edits the chart; the hidden DDA check never shows', async () => {
  jar.clear(); await hit('/login/pin', { method: 'POST', form: { username: 'yaya', pin: '2468' } });
  const p = await hit('/company');
  assert.equal(p.status, 200);
  for (const re of [/RM296,000/, /POCT package done/, /24 a week/, /Not set/, /Chief of Staff/, /Aqilah \(Finance\)/, /Org chart/]) assert.match(p.text, re);
  assert.doesNotMatch(p.text, /DDA|Fariz|Azwani|Arinah|Edit the org chart/);
  for (const c of ['WM', 'JH', 'BR', 'Bangi', 'Ampang']) assert.equal((await db.query("SELECT count(*)::int AS n FROM plan_leads l JOIN branches b ON b.id = l.branch_id WHERE b.code = $1", [c])).rows[0].n, 2, c);
  const token = csrf((await hit('/daily')).text);
  assert.equal((await hit('/company/people', { method: 'POST', form: { _csrf: token, name: 'X' } })).status, 403);
  jar.clear(); await hit('/login/password', { method: 'POST', form: { username: 'admin', password: 'admin-pass-1' } });
  const a = await hit('/company'); const t = csrf(a.text);
  const id = async (n) => (await db.query('SELECT id FROM org_chart WHERE name = $1', [n])).rows[0].id;
  const iman = await id('Iman'); const hanin = await id('Hanin');
  assert.match((await hit('/company/people', { method: 'POST', form: { _csrf: t, id: hanin, name: 'Hanin', title: 'Chief of Staff', reports_to: iman } })).location, /err=/, 'no loops');
  assert.match((await hit('/company/people', { method: 'POST', form: { _csrf: t, id: hanin, op: 'remove' } })).location, /err=/, 'team first');
  assert.match((await hit('/company/people', { method: 'POST', form: { _csrf: t, id: iman, name: 'Iman', title: 'HR Lead', reports_to: hanin } })).location, /ok=/);
  assert.match((await hit('/company')).text, /HR Lead/);
  assert.match((await hit('/company/people', { method: 'POST', form: { _csrf: t, id: iman, op: 'remove' } })).location, /ok=/);
  assert.equal((await db.query('SELECT active FROM org_chart WHERE id = $1', [iman])).rows[0].active, false);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM hq_daily_tasks WHERE active AND label LIKE 'Company wiki:%'")).rows[0].n, 0);
});

test('Fariz is off 4DX everywhere people see it; what he entered stays', async () => {
  const p = (await db.query("SELECT p.active, u.active AS login FROM people p JOIN users u ON u.person_id = p.id WHERE p.name = 'Fariz'")).rows[0];
  assert.deepEqual([p.active, p.login], [false, false]);
  assert.equal((await db.query("SELECT value FROM app_settings WHERE key = 'inventory_team'")).rows[0].value, '["Alia","Syarafana"]');
  assert.doesNotMatch((await db.query("SELECT value FROM app_settings WHERE key = 'hq_departments'")).rows[0].value, /Fariz/);
  const m = (await db.query("SELECT id FROM hq_measures WHERE owner_name = 'Fariz' AND active ORDER BY id LIMIT 1")).rows[0];
  await db.query("INSERT INTO hq_entries (week_start, hq_measure_id, value, total) VALUES ('2026-12-21', $1, 4, 5)", [m.id]);
  for (const u of ['/hq?week=2026-12-28', '/hq/scoreboard?week=2026-12-28', '/hq/commitments', '/hq/today', '/company', '/login?branch=HQ', '/oos/scoreboard']) assert.doesNotMatch((await hit(u)).text, /Fariz/, u);
  assert.match((await hit('/hq/scoreboard?week=2026-12-21')).text, /Fariz/, 'the week he filled in keeps his number');
});

test('Google reviews: read live, never stored; links without a key; stops before the free limit', async () => {
  const { loadReviews, MONTHLY_CAP } = require('../../src/marketing/reviews');
  assert.match((await hit('/marketing')).text, /writereview\?placeid=ChIJ/);
  const off = await loadReviews(db, { month: '2027-01', env: {} });
  assert.deepEqual([off.state, off.rows.length, off.total], ['off', 5, null]);
  const calls = []; const logs = [];
  const fetchImpl = async (url, o) => { calls.push([url, o.headers['X-Goog-FieldMask']]); return { ok: true, json: async () => ({ rating: 4.9, userRatingCount: 10 }) }; };
  const env = { GOOGLE_PLACES_API_KEY: 'k-secret' };
  const live = await loadReviews(db, { month: '2027-01', env, fetchImpl });
  assert.deepEqual([live.state, live.total, live.rows[0].rating], ['live', 50, 4.9]);
  assert.equal(calls.length, 5); assert.equal(calls[0][1], 'rating,userRatingCount');
  const bad = await loadReviews(db, { month: '2027-01', env, fetchImpl: async () => { throw new Error('bad k-secret'); }, log: (x) => logs.push(x) });
  assert.equal(bad.state, 'error'); assert.doesNotMatch(logs.join(), /k-secret/);
  await db.query("UPDATE app_settings SET value = $1 WHERE key = 'google_places_calls'", [JSON.stringify({ month: '2027-01', used: MONTHLY_CAP - 2 })]);
  assert.equal((await loadReviews(db, { month: '2027-01', env, fetchImpl })).state, 'cap');
  assert.equal((await loadReviews(db, { month: '2027-02', env, fetchImpl })).state, 'live', 'a new month starts again');
});
