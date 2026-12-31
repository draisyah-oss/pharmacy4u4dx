// 31 Dec 2026 (CEO: "in first page, tomorrow on 1st January, show excitement"): a New Year welcome on
// the login page and the home page, on its day only. The goals come from the database.
const calc = require('../calc');
const isNewYear = (today) => today === '2027-01-01';

async function newYearCard(db, { today, branch = null }) {
  if (!isNewYear(today)) return null;
  const month = calc.monthOf(today);
  const one = async (sql, args) => { const r = (await db.query(sql, args)).rows[0]; return r && r.v !== null ? Number(r.v) : null; };
  const goal = branch ? await one('SELECT total_sales_target AS v FROM branch_month_targets WHERE branch_id = $1 AND month = $2', [branch.id, month])
    : await one('SELECT total_sales_target AS v FROM company_month_targets WHERE month = $1', [month]);
  return { year: today.slice(0, 4), who: branch ? branch.name : 'Pharmacy4U', goal, day: branch && goal ? goal / calc.daysInMonth(month) : null, staff: Boolean(branch) };
}

// Days in a row, up to yesterday (plus today once something is in), that the branch's own people
// filled in at least one box – numbers from the sales sheet don't count.
async function fillStreak(db, { branchId, today }) {
  const days = new Set((await db.query(
    `SELECT DISTINCT entry_date FROM daily_entries WHERE branch_id = $1 AND entry_date BETWEEN $2 AND $3 AND source <> 'sheet' AND entered_by IS NOT NULL`,
    [branchId, calc.addDays(today, -120), today])).rows.map((r) => r.entry_date));
  let n = days.has(today) ? 1 : 0;
  for (let d = calc.addDays(today, -1); days.has(d); d = calc.addDays(d, -1)) n++;
  return n;
}
module.exports = { isNewYear, newYearCard, fillStreak };
