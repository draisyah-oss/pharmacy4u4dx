// The 2027 plan (change requests 1 and 2, approved by Dr Aisyah on 31 Dec 2026). Loaded once
// (app_settings flag year_2027_v1); after that Admin → Targets is where numbers change.
// 2026 is only closed, never deleted: its measures and boxes get end_date 2026-12-31.
const calc = require('../calc');

const MONTHS = Array.from({ length: 12 }, (_, i) => `2027-${String(i + 1).padStart(2, '0')}`);
const steps = (jan, feb, mar, q2, q3, q4) => [jan, feb, mar, q2, q2, q2, q3, q3, q3, q4, q4, q4];
const flat = (h1, q3, q4) => steps(h1, h1, h1, h1, q3, q4);

// RM a month. walkin + zakat + shopee = the branch total.
const SALES = {
  WM: { walkin: flat(50000, 63000, 66000), zakat: flat(25000, 25000, 25000) },
  JH: { walkin: flat(50000, 58000, 60000), zakat: flat(25000, 25000, 25000) },
  BR: { walkin: flat(43000, 47000, 50000), zakat: flat(6000, 6000, 6000), shopee: flat(7000, 8000, 10000) },
  Bangi: { walkin: flat(55000, 63000, 66000), zakat: flat(0, 4000, 5000) },
  Ampang: { walkin: steps(30000, 35000, 40000, 45000, 50000, 50000) },
};
const B2B = 5000;
const COMPANY = steps(296000, 301000, 306000, 311000, 354000, 368000);

// Customers a day and basket: January and October only; regular visits: January only. Other months: Not set.
const SUPPORT = {
  WM: { customers: [60, 75], basket: [30, 32], regular_visits: 1116 },
  BR: { customers: [60, 65], basket: [25, 28], regular_visits: 1116 },
  JH: { customers: [65, 70], basket: [28, 31], regular_visits: 1209 },
  Bangi: { customers: [65, 75], basket: [30, 32], regular_visits: 1209 },
  Ampang: { customers: [30, 47], basket: [33, 35], regular_visits: 558 },
};

// Measures that carry on (sales only – the two leads per branch come with request 4), by daily box.
const KEEP_SALES = ['walkin', 'zakat', 'shopee', 'grab', 'wa', 'alpine'];
// Boxes that stay on Daily entry: sales, transactions, Grab orders and the POCT counts.
const KEEP_BOXES = [...KEEP_SALES, 'tx', 'graord', 'poct'];
const END = '2026-12-31';
const START = '2027-01-01';

const rm = (n) => `RM${n.toLocaleString('en-MY')}`;
const WIGS = [
  ['company', null, 'Monthly sales', rm(296000), rm(368000), 'October 2027', 'Afifah', 'sales'],
  ['company', null, 'Walk-in gross margin', '30%', '33%', '31 December 2027', 'Afifah', null],
  ['company', null, 'Tier A lines out of stock', '25%', '0%', '31 March 2027', 'Alia', null],
  ['company', null, 'Zakat, institutional and B2B a month', rm(61000), rm(66000), 'October 2027', 'Branch managers, Alia', 'other_income'],
  ['company', null, 'Shopee sales a month', rm(7000), rm(10000), 'October 2027', 'Amirah', 'shopee'],
  ['company', null, 'Active programme patients (IMAN Fit)', '0', '150', '31 December 2027', 'Dr Aisyah, Afifah; Hafizah from March', null],
  ['branch', 'WM', 'Branch sales a month', rm(75000), rm(91000), 'October 2027', 'Hafizah; Mazlina from 18 March', 'sales'],
  ['branch', 'JH', 'Branch sales a month', rm(75000), rm(85000), 'October 2027', 'Yaya', 'sales'],
  ['branch', 'BR', 'Branch sales a month, with Shopee', rm(56000), rm(66000), 'October 2027', 'Amirah', 'sales'],
  ['branch', 'Bangi', 'Branch sales a month', rm(55000), rm(71000), 'October 2027', 'Aimi', 'sales'],
  ['branch', 'Ampang', 'Branch sales a month', rm(30000), rm(50000), 'July 2027, held to December', 'Hafiz', 'sales'],
  ['department', null, 'Retail: company sales a month', rm(296000), rm(368000), 'October 2027', 'Afifah', 'sales'],
  ['department', null, 'Inventory: Tier A out of stock', '25%', '0%', '31 March 2027', 'Alia, Syarafana', null],
  ['department', null, 'Inventory: branch request to shelf', '7 working days', '3 working days', '31 March 2027', 'Alia, Syarafana', null],
  ['department', null, 'B2B: MYA Clinic’s monthly order supplied in full', null, '12 months of 12', 'December 2027', 'Alia', null],
  ['department', null, 'Shopee: sales a month', rm(7000), rm(10000), 'October 2027', 'Amirah', 'shopee'],
  ['department', null, 'Marketing: walk-in customers a day', '280', '332', 'October 2027', 'Dr Aisyah in Q1, with Afifah', null],
  ['department', null, 'People and strategy: performance reviews held', '0%', '100%', '31 January 2027', 'Hanin', null],
  ['department', null, 'HR and admin: every shift covered', null, '5 of 5 branches', '28 February 2027', 'Iman', null],
  ['department', null, 'Finance: accounts closed', null, 'By day 10, every month', 'Every month', 'Aqilah (Finance)', null],
  ['department', null, 'IMAN Fit: active programme patients', '0', '150', 'December 2027', 'Dr Aisyah, Afifah; Hafizah from March', null],
];

async function year2027Once(db, log = () => {}) {
  const FLAG = 'year_2027_v1';
  if ((await db.query('SELECT 1 FROM app_settings WHERE key = $1', [FLAG])).rows.length) return false;
  await db.transaction(async (tx) => {
    const branches = new Map((await tx.query('SELECT * FROM branches')).rows.map((b) => [b.code, b]));
    const target = (id, month, value) => tx.query(
      `INSERT INTO measure_targets (measure_id, month, target) VALUES ($1, $2, $3)
       ON CONFLICT (measure_id, month) DO UPDATE SET target = EXCLUDED.target, weekend_target = NULL`, [id, month, value]);

    // Running totals ended with the last month that had a target: 31 Dec 2026. Say so before 2027 is added.
    await tx.query('UPDATE running_totals SET end_date = $1 WHERE end_date IS NULL', [END]);

    for (const [code, parts] of Object.entries(SALES)) {
      const b = branches.get(code);
      if (!b) continue;
      // Bangi: a zakat box and measure for its July target; BN online and bulk stop counting (CEO, 31 Dec).
      if (code === 'Bangi' && !(await tx.query("SELECT 1 FROM daily_fields WHERE branch_id = $1 AND key = 'zakat'", [b.id])).rows.length) {
        const aimi = (await tx.query("SELECT id FROM people WHERE branch_id = $1 AND name = 'Aimi' AND active", [b.id])).rows[0];
        await tx.query(`INSERT INTO daily_fields (branch_id, key, label, owner_name, person_id, type, sort_order, start_date)
          VALUES ($1, 'zakat', 'Zakat sales (RM)', $2, $3, 'money', 900, $4)`, [b.id, aimi ? 'Aimi' : 'Team', aimi ? aimi.id : null, START]);
        await tx.query(`INSERT INTO measures (branch_id, code, owner_name, person_id, label, kind, unit, target_per, calc, numerator_field, sort_order, start_date)
          VALUES ($1, 'ZK', $2, $3, 'Zakat sales', 'Stream', 'RM', 'month', 'sum', 'zakat', 900, $4)`, [b.id, aimi ? 'Aimi' : 'Team', aimi ? aimi.id : null, START]);
      }
      if (code === 'Bangi') await tx.query('UPDATE branches SET sales_fields_from = $2 WHERE id = $1', [b.id, JSON.stringify([{ from: START, fields: ['walkin', 'zakat', 'grab'] }])]);

      const measures = (await tx.query('SELECT * FROM measures WHERE branch_id = $1 ORDER BY active DESC, sort_order', [b.id])).rows;
      const carry = new Set();
      for (const field of KEEP_SALES) {
        const m = measures.find((x) => x.numerator_field === field && x.calc === 'sum' && !/^ZC/.test(x.code));
        if (!m || (!m.active && !parts[field])) continue;
        carry.add(m.id);
        // BR's zakat measure went off the scoreboard in 2026: back from 1 January only.
        if (!m.active) await tx.query('UPDATE measures SET active = true, start_date = $2 WHERE id = $1', [m.id, START]);
        for (const [i, month] of MONTHS.entries()) {
          const v = parts[field] ? parts[field][i] : null;
          await target(m.id, month, v === null || v === 0 ? null : m.target_per === 'day' ? v / calc.daysInMonth(month) : v);
        }
      }
      for (const m of measures) {
        if (m.active && !carry.has(m.id)) await tx.query('UPDATE measures SET end_date = $2 WHERE id = $1 AND end_date IS NULL', [m.id, END]);
      }
      const poct = new Set(measures.filter((m) => /\bPOCT\b/.test(m.label)).map((m) => m.numerator_field));
      const fields = (await tx.query('SELECT id, key FROM daily_fields WHERE branch_id = $1 AND active', [b.id])).rows;
      for (const f of fields) {
        if (!KEEP_BOXES.includes(f.key) && !poct.has(f.key)) await tx.query('UPDATE daily_fields SET end_date = $2 WHERE id = $1 AND end_date IS NULL', [f.id, END]);
      }

      let ytd = 0;
      for (const [i, month] of MONTHS.entries()) {
        const total = Object.values(parts).reduce((a, p) => a + p[i], 0);
        ytd += total;
        await tx.query(`INSERT INTO branch_month_targets (branch_id, month, total_sales_target, ytd_target_month_end) VALUES ($1, $2, $3, $4)
          ON CONFLICT (branch_id, month) DO UPDATE SET total_sales_target = EXCLUDED.total_sales_target, ytd_target_month_end = EXCLUDED.ytd_target_month_end`, [b.id, month, total, ytd]);
      }
      const s = SUPPORT[code];
      const put = (c, month, v) => tx.query('INSERT INTO support_targets (branch_id, code, month, target) VALUES ($1, $2, $3, $4)', [b.id, c, month, v]);
      for (const c of ['customers', 'basket']) { await put(c, '2027-01', s[c][0]); await put(c, '2027-10', s[c][1]); }
      await put('regular_visits', '2027-01', s.regular_visits);
    }

    for (const [i, month] of MONTHS.entries()) {
      await tx.query(`INSERT INTO company_month_targets (month, total_sales_target) VALUES ($1, $2)
        ON CONFLICT (month) DO UPDATE SET total_sales_target = EXCLUDED.total_sales_target`, [month, COMPANY[i]]);
      await tx.query("INSERT INTO support_targets (branch_id, code, month, target) VALUES (NULL, 'b2b', $1, $2)", [month, B2B]);
    }

    // HQ: 2026 measures end; only the weekly B2B sales number carries on (company sales needs it).
    await tx.query("UPDATE hq_measures SET end_date = $1 WHERE active AND code <> 'b2b' AND end_date IS NULL", [END]);

    for (const [i, [scope, code, name, from, to, by, owner, source]] of WIGS.entries()) {
      await tx.query(`INSERT INTO wigs (year, scope, branch_id, name, goal_from, goal_to, by_when, owner, source, sort_order)
        VALUES (2027, $1, $2, $3, $4, $5, $6, $7, $8, $9)`, [scope, code ? (branches.get(code) || {}).id ?? null : null, name, from, to, by, owner, source, i + 1]);
    }
    await tx.query('INSERT INTO app_settings (key, value) VALUES ($1, $2)', [FLAG, new Date().toISOString()]);
    await tx.query("INSERT INTO audit_log (action, table_name, record_key, new_value) VALUES ('seed', 'measures', '2027 plan loaded; 2026 measures and WIGs closed on 31 Dec 2026 (approved by the CEO, 31 Dec 2026)', NULL)");
  });
  log('Loaded the 2027 plan: targets and WIGs. 2026 measures end on 31 Dec 2026 (history kept).');
  return true;
}

module.exports = { year2027Once, SALES, COMPANY, B2B, MONTHS };
