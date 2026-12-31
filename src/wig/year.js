// The year's WIGs (table wigs): company, branches and departments, with what the app can already
// measure this month. No number in the app yet → "No data yet", never a guess.
const calc = require('../calc');
const { salesFieldsOf } = require('../lib/period');

async function branchWigText(db, branch, date) {
  const w = (await db.query("SELECT * FROM wigs WHERE year = $1 AND scope = 'branch' AND branch_id = $2 AND active ORDER BY sort_order LIMIT 1", [Number(date.slice(0, 4)), branch.id])).rows[0];
  if (!w) return date < '2027-01-01' ? branch.wig : null; // 2026 weeks keep the 2026 goal
  return `${w.name}: ${w.goal_from} to ${w.goal_to} by ${w.by_when}`;
}

async function loadWigs(db, { year, today }) {
  const rows = (await db.query(`SELECT w.*, b.code AS branch_code, b.name AS branch_name FROM wigs w LEFT JOIN branches b ON b.id = w.branch_id
    WHERE w.year = $1 AND w.active ORDER BY w.sort_order`, [year])).rows;
  if (!rows.length || Number(today.slice(0, 4)) !== year) return rows;
  const month = calc.monthOf(today); const from = calc.monthStart(month);
  const branches = (await db.query('SELECT * FROM branches WHERE active')).rows;
  const entries = (await db.query('SELECT branch_id, entry_date, field_key, value FROM daily_entries WHERE entry_date BETWEEN $1 AND $2', [from, today])).rows;
  const b2b = (await require('../group/company').b2bWeeksFor(db, month, today)).reduce((a, w) => a + w.value, 0);
  const sum = (f) => entries.reduce((a, e) => a + (f(e) ? Number(e.value) : 0), 0);
  const on = new Map(branches.map((b) => [b.id, salesFieldsOf(b)]));
  const counts = (e) => on.has(e.branch_id) && on.get(e.branch_id)(e.entry_date).includes(e.field_key);
  const br = branches.find((b) => b.code === 'BR');
  for (const w of rows) {
    if (w.source === 'sales') w.now = w.branch_id ? sum((e) => e.branch_id === w.branch_id && counts(e)) : sum(counts) + b2b;
    else if (w.source === 'shopee') w.now = sum((e) => br && e.branch_id === br.id && e.field_key === 'shopee');
    else if (w.source === 'other_income') w.now = sum((e) => e.field_key === 'zakat' && counts(e)) + b2b;
  }
  return rows;
}
module.exports = { branchWigText, loadWigs };
