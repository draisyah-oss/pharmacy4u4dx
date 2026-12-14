// 14 Dec 2026: change requests #4 (sales-sheet boxes open until the sheet fills them), #6 (today's sales so
// far) and #7 (HQ WIG session: focuses reviewed, no overwrites from an older page, current "To move" list,
// CEO reminder for unmarked commitments).
const test = require('node:test');
const assert = require('node:assert/strict');

const { createDb } = require('../../src/db');
const { migrate } = require('../../src/db/migrate');
const { prepareDatabase } = require('../../src/db/setup');

process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin-pass-1';
let db;
const link = { enabled: async () => true };

test.before(async () => {
  db = await createDb({ url: '', localDir: 'memory' });
  await migrate(db);
  await prepareDatabase(db, { log: () => {} });
});
test.after(async () => { await db.close(); });

const wm = async () => (await db.query("SELECT * FROM branches WHERE code = 'WM'")).rows[0];
const admin = async () => (await db.query("SELECT * FROM users WHERE username = 'admin'")).rows[0];

test('#4: a sales-sheet box is locked on a day only once the sheet filled it; +1 works before that', async () => {
  const { sheetLockedFor } = require('../../src/sheets/sync');
  const tally = require('../../src/daily/tally');
  const b = await wm();
  await db.query("INSERT INTO daily_entries (branch_id, entry_date, field_key, value, source) VALUES ($1, '2026-12-13', 'tx', 80, 'sheet')", [b.id]);
  const closed = await sheetLockedFor(db, b.id, '2026-12-13', link);
  assert.ok(closed.all.has('tx') && closed.locked.has('tx'), 'yesterday: the sheet has it');
  const open = await sheetLockedFor(db, b.id, '2026-12-14', link);
  assert.ok(open.all.has('tx') && !open.locked.has('tx'), 'today: not in the sheet yet');
  const user = await admin();
  const r = await tally.addTally(db, { branch: b, date: '2026-12-14', user, tap: tally.parseTap('tx:+1'), sheetFields: open.locked });
  assert.equal(r.value, 1, JSON.stringify(r));
  const blocked = await tally.addTally(db, { branch: b, date: '2026-12-13', user, tap: tally.parseTap('tx:+1'), sheetFields: closed.locked });
  assert.match(blocked.error, /sales sheet/);
  // Not linked → nothing is a sheet box.
  const off = await sheetLockedFor(db, b.id, '2026-12-14', { enabled: async () => false });
  assert.equal(off.all.size, 0);
});

test('#6: today so far = walk-in typed on Daily entry today (company and per branch)', async () => {
  const { todaySoFar } = require('../../src/sales/data');
  const b = await wm();
  const jh = (await db.query("SELECT * FROM branches WHERE code = 'JH'")).rows[0];
  assert.equal(await todaySoFar(db, '2026-12-15', null), null, 'nothing typed');
  await db.query("INSERT INTO daily_entries (branch_id, entry_date, field_key, value, source) VALUES ($1, '2026-12-15', 'walkin', 1200.5, 'app'), ($2, '2026-12-15', 'walkin', 800, 'app')", [b.id, jh.id]);
  assert.deepEqual(await todaySoFar(db, '2026-12-15', null), { date: '2026-12-15', amount: 2000.5 });
  assert.deepEqual(await todaySoFar(db, '2026-12-15', 'WM'), { date: '2026-12-15', amount: 1200.5 });
});

test('#7: "To move" has no project milestones or Classroom aims', async () => {
  const team = require('../../src/hq/team');
  for (const p of await team.hqPeople(db)) {
    const m = await team.movesFor(db, p);
    assert.ok(!m.some((x) => /^classroom\b/i.test(x)), `${p.name}: ${m.join(' | ')}`);
    assert.ok(!m.some((x) => /Competency checklist|Blueprint approved|10 SOPs approved/.test(x)), `${p.name}: ${m.join(' | ')}`);
  }
});

test('#7: an untouched box from an older page never wipes a commitment; a real clash asks to reload', async () => {
  const team = require('../../src/hq/team');
  const people = await team.hqPeople(db);
  const p = people[1];
  const ceo = await admin();
  const week = '2026-12-14';
  await db.query('INSERT INTO hq_commitments (week_start, person_id, slot, commitment) VALUES ($1, $2, 1, $3)', [week, p.id, 'Typed on my phone']);
  // The CEO's page was opened before it was typed: the box showed empty and was left empty.
  let r = await team.saveCommitments(db, ceo, { week, people, body: { c: { [`p${p.id}`]: { text: '', moves: '', by: '', orig: '' } } } });
  assert.ok(!r.errors, JSON.stringify(r.errors));
  assert.equal((await db.query('SELECT commitment FROM hq_commitments WHERE week_start = $1 AND person_id = $2', [week, p.id])).rows[0].commitment, 'Typed on my phone');
  // The CEO typed something different in that stale box → asked to reload, nothing overwritten.
  r = await team.saveCommitments(db, ceo, { week, people, body: { c: { [`p${p.id}`]: { text: 'CEO version', moves: '', by: '', orig: '' } } } });
  assert.match(r.errors[p.id], /Changed by someone else/);
  // From a fresh page (orig = what is stored) a change saves; no "To move" is fine.
  r = await team.saveCommitments(db, ceo, { week, people, body: { c: { [`p${p.id}`]: { text: 'Updated', moves: '', by: '', orig: 'Typed on my phone‖‖' } } } });
  assert.ok(!r.errors && r.saved === 1, JSON.stringify(r));
});

test('#7: last week’s focuses get Done / Partly / No; the CEO is reminded until everything is marked', async () => {
  const team = require('../../src/hq/team');
  const wig = require('../../src/wig/data');
  const { buildNeeds } = require('../../src/lib/needs');
  const people = await team.hqPeople(db);
  const p = people[1];
  const ceo = { ...(await admin()), is_super: true };
  await db.query("INSERT INTO hq_focus (week_start, person_id, slot, focus, status) VALUES ('2026-12-07', $1, 1, 'Focus operation Ampang', 'approved')", [p.id]);
  const titles = async () => (await buildNeeds(db, ceo, { at: new Date('2026-12-14T03:00:00Z') })).items.map((i) => i.title).join(' | ');
  assert.match(await titles(), /Last week’s HQ commitments not marked/);
  const r = await wig.saveFocusDone(db, ceo, { week: '2026-12-14', people, body: { fdone: { [`p${p.id}s1`]: 'partly' } }, canActFor: () => true });
  assert.equal(r.saved, 1);
  assert.equal((await db.query("SELECT done FROM hq_focus WHERE week_start = '2026-12-07' AND person_id = $1", [p.id])).rows[0].done, 'partly');
});
