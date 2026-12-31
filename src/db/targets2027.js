// The 2027 sales targets, agreed by the branches at the 30 December 2026 workshop; Ampang raised by
// Dr Aisyah on 31 December so the year reaches RM4,002,000. Source: Google Sheet "2027 WIG AND LEAD
// MEASURES Branch Targets", tab "2027 by branch" (the same numbers are in the sales sheet's Total Sales tab).
//
// Loaded once on start (flag targets_2027_v1). Only months with no target yet are filled, so anything
// changed in Admin → Targets stays. 2026 is not touched.

const { daysInMonth } = require('../calc/dates');

const FLAG = 'targets_2027_v1';
const MONTHS = Array.from({ length: 12 }, (_, i) => `2027-${String(i + 1).padStart(2, '0')}`);
const quarters = (q1, q2, q3, q4) => [q1, q1, q1, q2, q2, q2, q3, q3, q3, q4, q4, q4];

// RM a month, January to December.
const WALKIN = {
  WM: quarters(50000, 50000, 63000, 66000),
  JH: quarters(50000, 50000, 58000, 60000),
  BR: quarters(43000, 43000, 47000, 50000),
  Bangi: quarters(55000, 55000, 63000, 66000),
  Ampang: [30000, 35000, 40000, 45000, 45000, 45000, 50000, 50000, 50000, 50000, 50000, 50000],
};
const ZAKAT = {
  WM: quarters(25000, 25000, 25000, 25000),
  JH: quarters(25000, 25000, 25000, 25000),
  BR: quarters(6000, 6000, 6000, 6000),
  Bangi: quarters(0, 0, 4000, 5000), // no zakat box on Bangi's Daily entry yet – counts in its month total only
};
const SHOPEE = { BR: quarters(7000, 7000, 8000, 10000) };
const B2B = quarters(5000, 5000, 5000, 5000);

const branchTotal = (code, i) => WALKIN[code][i] + (ZAKAT[code] ? ZAKAT[code][i] : 0) + (SHOPEE[code] ? SHOPEE[code][i] : 0);
const companyTotal = (i) => Object.keys(WALKIN).reduce((a, code) => a + branchTotal(code, i), 0) + B2B[i];

async function loadOnce(db, log = () => {}) {
  if ((await db.query('SELECT 1 FROM app_settings WHERE key = $1', [FLAG])).rows.length) return;
  await db.transaction(async (tx) => {
    // Fill a measure's month only where there is no target yet.
    const fill = (measureId, month, target) => tx.query(
      `INSERT INTO measure_targets (measure_id, month, target) VALUES ($1, $2, $3)
       ON CONFLICT (measure_id, month) DO UPDATE SET target = COALESCE(measure_targets.target, EXCLUDED.target)`, [measureId, month, target]);
    for (const code of Object.keys(WALKIN)) {
      const b = (await tx.query('SELECT id FROM branches WHERE code = $1', [code])).rows[0];
      if (!b) continue;
      const active = async (field) => (await tx.query(
        "SELECT id, code, target_per FROM measures WHERE branch_id = $1 AND active AND calc = 'sum' AND numerator_field = $2", [b.id, field])).rows;
      const walkin = (await active('walkin')).filter((m) => m.target_per === 'day');
      // Zakat sales, and the zakat tracker's "amount to claim" (ZC1), which starts at the zakat sales target.
      const zakat = [...await active('zakat'), ...await active('zclaim')].filter((m) => m.target_per === 'month');
      const shopee = (await active('shopee')).filter((m) => m.target_per === 'month');
      let ytd = 0;
      for (const [i, month] of MONTHS.entries()) {
        const total = branchTotal(code, i);
        ytd += total;
        await tx.query(
          `INSERT INTO branch_month_targets (branch_id, month, total_sales_target, ytd_target_month_end) VALUES ($1, $2, $3, $4)
           ON CONFLICT (branch_id, month) DO UPDATE SET
             total_sales_target = COALESCE(branch_month_targets.total_sales_target, EXCLUDED.total_sales_target),
             ytd_target_month_end = COALESCE(branch_month_targets.ytd_target_month_end, EXCLUDED.ytd_target_month_end)`, [b.id, month, total, ytd]);
        const perDay = Math.round((WALKIN[code][i] / daysInMonth(month)) * 100) / 100;
        for (const m of walkin) await fill(m.id, month, perDay);
        if (code !== 'Bangi' && ZAKAT[code]) for (const m of zakat) await fill(m.id, month, ZAKAT[code][i]);
        if (SHOPEE[code]) for (const m of shopee) await fill(m.id, month, SHOPEE[code][i]);
      }
    }
    for (const [i, month] of MONTHS.entries()) {
      await tx.query(
        `INSERT INTO company_month_targets (month, total_sales_target) VALUES ($1, $2)
         ON CONFLICT (month) DO UPDATE SET total_sales_target = COALESCE(company_month_targets.total_sales_target, EXCLUDED.total_sales_target)`, [month, companyTotal(i)]);
    }
    await tx.query("INSERT INTO audit_log (action, table_name, record_key, new_value) VALUES ('seed', 'branch_month_targets', '2027 sales targets: RM4,002,000 for the year (Dr Aisyah, 31 Dec 2026)', NULL)");
    await tx.query('INSERT INTO app_settings (key, value) VALUES ($1, $2)', [FLAG, new Date().toISOString()]);
  });
  log('2027 sales targets loaded (RM4,002,000 for the year).');
}

module.exports = { loadOnce, FLAG, MONTHS, WALKIN, ZAKAT, SHOPEE, B2B, branchTotal, companyTotal };
