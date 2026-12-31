// Year-to-date and daily sales as the Google sales sheet shows them ("Total Sales" and
// "Overall Daily Sales" tabs), for the Sales page and the scoreboards.

const { loadSummary, loadYears } = require('../sheets/summary');

const monthOf = (iso) => iso.slice(0, 7);
const prevMonth = (m) => { const [y, mo] = m.split('-').map(Number); return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`; };
const daysIn = (m) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).getUTCDate();

// YTD target per branch up to `asOf`: last month-end's YTD target plus this month's share by days
// (Admin → Targets "YTD target at month end"). { WM: 652000, … }
async function ytdTargetsAt(db, asOf) {
  const m = monthOf(asOf);
  const rows = (await db.query(
    `SELECT b.code, trim(t.month) AS month, t.ytd_target_month_end AS ytd, t.total_sales_target AS mt FROM branch_month_targets t
     JOIN branches b ON b.id = t.branch_id WHERE trim(t.month) IN ($1, $2)`, [m, prevMonth(m)])).rows;
  const by = {};
  for (const r of rows) {
    const t = (by[r.code] ||= {});
    if (r.ytd !== null) t[r.month === m ? 'now' : 'prev'] = Number(r.ytd);
    if (r.month === m && r.mt !== null) t.month = Number(r.mt);
  }
  const share = Number(asOf.slice(8)) / daysIn(m);
  const out = {};
  for (const [code, t] of Object.entries(by)) {
    if (t.now === undefined) continue;
    // Last month-end: its own YTD target, else this month-end's less this month's sales target.
    // January starts the year at 0 – December's year-to-date target belongs to last year.
    const prev = m.endsWith('-01') ? 0 : t.prev ?? ( t.month !== undefined ? t.now - t.month : null);
    out[code] = prev === null ? t.now : Math.round(prev + (t.now - prev) * share);
  }
  return out;
}

// Everything the Sales page needs for one year and one chosen month.
async function buildSalesView(db, { today, month, chart = 'TOTAL' }) {
  const year = month.slice(0, 4);
  const branches = (await db.query('SELECT id, code, name FROM branches WHERE active ORDER BY sort_order')).rows;
  const sum = await loadSummary(db, { year, month });

  // YTD target to the latest day in the sheet, so a half-done month isn't judged on the full month.
  const upTo = year < today.slice(0, 4) ? `${year}-12-31` : today; // a past year: its last day
  const newest = await latestDay(db, upTo);
  const latest = newest && newest.date.startsWith(year) ? newest : null;
  const ytdAsOf = latest ? latest.date : upTo;
  const ytdTarget = await ytdTargetsAt(db, ytdAsOf);
  const ytdTargetBranches = Object.keys(ytdTarget).length ? Object.values(ytdTarget).reduce((a, n) => a + n, 0) : null;

  const syncedAt = (await db.query('SELECT max(synced_at) AS at FROM sheet_sales_summary')).rows[0].at;
  const codes = branches.map((b) => b.code);
  const history = await yearOnYear(db, today, codes.includes(chart) ? chart : 'TOTAL');
  return { ...sum, year, month, branches, ytdTarget, ytdTargetBranches, ytdAsOf, latest, syncedAt, history };
}

// The newest day in the daily tab up to today: { date, WM: …, TOTAL: … } or null.
async function latestDay(db, today) {
  const { rows } = await db.query(
    `SELECT period, code, amount FROM sheet_sales_summary
     WHERE kind = 'daily' AND period = (SELECT max(period) FROM sheet_sales_summary WHERE kind = 'daily' AND period <= $1)`, [today]);
  if (!rows.length) return null;
  const day = { date: rows[0].period };
  for (const r of rows) day[r.code] = r.amount === null ? null : Number(r.amount);
  return day;
}

// A small "year so far" summary for a scoreboard. code: a branch code, or null for the company.
async function sheetYearCard(db, { today, code = null }) {
  const year = today.slice(0, 4);
  const sum = await loadSummary(db, { year, month: monthOf(today) });
  if (!sum.hasData) return null;
  const key = code || 'TOTAL';
  const latest = await latestDay(db, today);
  const target = code ? ((await ytdTargetsAt(db, latest && latest.date.startsWith(year) ? latest.date : today))[code] ?? null) : null;
  const ytd = sum.ytd[key] ?? null;
  return {
    year, code, today, ytd, target, pct: target && ytd !== null ? ytd / target : null,
    month: sum.monthTotals[key] ?? null,
    latest: latest ? { date: latest.date, amount: latest[key] ?? null } : null,
    todaySoFar: latest && latest.date === today ? null : await todaySoFar(db, today, code),
    b2b: code ? null : (sum.ytd.B2B ?? null),
  };
}

// Change request #6 (14 Dec, CEO): the sales sheet only has today's row after closing, so until then the
// card also shows today's walk-in sales typed on Daily entry so far (box "walkin"). null when nothing
// has been typed today.
async function todaySoFar(db, today, code = null) {
  const { rows } = await db.query(
    `SELECT count(*)::int AS n, coalesce(sum(e.value), 0) AS amount FROM daily_entries e JOIN branches b ON b.id = e.branch_id
     WHERE b.active AND e.entry_date = $1 AND e.field_key = 'walkin' AND ($2::text IS NULL OR b.code = $2)`, [today, code]);
  return rows[0].n ? { date: today, amount: Number(rows[0].amount) } : null;
}

// Progress since the first year in the sheet: year totals, growth on the year before, and a fair
// like-for-like for this year (the same full months last year, e.g. Jan–Sep 2026 vs Jan–Sep 2025).
// code: 'TOTAL' (company) or a branch code – the chart and like-for-like follow it; the year table
// stays company-wide. Years where that branch has no sales (not open yet) are left out of its chart.
async function yearOnYear(db, today, code = 'TOTAL') {
  const { years, byYear } = await loadYears(db);
  if (!years.length) return null;
  const thisYear = Number(today.slice(0, 4));
  const fullMonths = Number(today.slice(5, 7)) - 1; // months finished this year
  const sumMonths = (y, upTo, code = 'TOTAL', from = 1) => {
    const Y = byYear[y]; if (!Y) return null;
    let t = 0; let any = false;
    for (let m = from; m <= upTo; m++) { const v = Y.months[String(m).padStart(2, '0')]?.[code]; if (v !== null && v !== undefined) { t += v; any = true; } }
    return any ? t : null;
  };
  const rows = years.map((y, i) => {
    const total = byYear[y].total;
    const prev = i ? byYear[years[i - 1]].total.TOTAL : null;
    const partial = y === thisYear;
    return {
      year: y, total, partial, lastMonth: byYear[y].lastMonth,
      growth: !partial && prev ? total.TOTAL / prev - 1 : null,
    };
  });
  let likeForLike = null;
  if (byYear[thisYear] && byYear[thisYear - 1] && fullMonths >= 1) {
    // Start from the first month last year had sales (a branch that opened mid-year, e.g. JH in May 2025).
    let from = 1;
    while (from <= fullMonths && !(byYear[thisYear - 1].months[String(from).padStart(2, '0')]?.[code] > 0)) from++;
    const now = sumMonths(thisYear, fullMonths, code, from); const before = sumMonths(thisYear - 1, fullMonths, code, from);
    if (from <= fullMonths && now !== null && before) likeForLike = { from, months: fullMonths, year: thisYear, now, before, growth: now / before - 1 };
  }
  // Month sales per year for the chart: { 2025: [Jan…Dec or null] }
  const all = Object.fromEntries(years.map((y) => [y, Array.from({ length: 12 }, (_, m) => {
    const v = byYear[y].months[String(m + 1).padStart(2, '0')]?.[code];
    return v === undefined || v === null || (y === thisYear && m + 1 > Number(today.slice(5, 7))) ? null : v;
  })]));
  // Months before a branch opened show as 0 in the sheet – leave them off the line.
  for (const y of years) { for (let m = 0; m < 12 && !all[y][m]; m++) all[y][m] = null; }
  const chartYears = years.filter((y) => all[y].some((v) => v));
  const lines = Object.fromEntries(chartYears.map((y) => [y, all[y]]));
  return { years, chartYears, code, rows, likeForLike, lines, thisYear, currentMonth: Number(today.slice(5, 7)) };
}

module.exports = { yearOnYear, buildSalesView, sheetYearCard, latestDay, ytdTargetsAt, todaySoFar };
