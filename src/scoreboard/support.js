// Supporting numbers under a branch's WIG from 2027 (not leads): customers a day, basket, regular
// visits, and at Ampang the B2B line (counted once, in the company total – not in Ampang's total).
const calc = require('../calc');

async function supportFor(db, { branch, month, asOf }) {
  if (month < '2027-01') return null;
  const rows = (await db.query('SELECT branch_id, code, target FROM support_targets WHERE month = $1 AND (branch_id = $2 OR branch_id IS NULL)', [month, branch.id])).rows;
  const goal = (code) => { const r = rows.find((x) => x.code === code); return r && r.target !== null ? Number(r.target) : null; };
  const day = (await db.query(
    `SELECT entry_date, max(value) FILTER (WHERE field_key = 'tx') AS tx, max(value) FILTER (WHERE field_key = 'walkin') AS walkin
     FROM daily_entries WHERE branch_id = $1 AND entry_date BETWEEN $2 AND $3 AND field_key IN ('tx', 'walkin') GROUP BY entry_date`,
    [branch.id, calc.monthStart(month), asOf])).rows.filter((r) => r.tx !== null && Number(r.tx) > 0);
  const tx = day.reduce((a, r) => a + Number(r.tx), 0);
  const both = day.filter((r) => r.walkin !== null);
  const out = [
    { code: 'customers', label: 'Customers a day', now: day.length ? tx / day.length : null, goal: goal('customers') },
    { code: 'basket', label: 'Average basket', money: true, now: both.length ? both.reduce((a, r) => a + Number(r.walkin), 0) / both.reduce((a, r) => a + Number(r.tx), 0) : null, goal: goal('basket') },
    { code: 'regular_visits', label: 'Regular customers’ visits this month', now: null, goal: goal('regular_visits') },
  ];
  if (branch.code === 'Ampang') {
    const b2b = (await require('../group/company').b2bWeeksFor(db, month, asOf)).reduce((a, w) => a + w.value, 0);
    out.push({ code: 'b2b', label: 'B2B, MYA Clinic (in the company total, not in Ampang’s)', money: true, now: b2b, goal: goal('b2b') });
  }
  return out;
}
module.exports = { supportFor };
