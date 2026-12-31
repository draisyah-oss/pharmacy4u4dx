// "Our company" page, loaded once (flag company_page_v1): the org chart Dr Aisyah confirmed on 31 Dec 2026
// (request 13) and the 2027 lead measures she approved (request 4). Admin edits the chart on /company.
// The hidden DDA check is left out on purpose: it must not show on any screen.
const HEADS = [
  // [name, title, note, reports to, unit, team]
  ['Dr Aisyah', 'CEO', 'Marketing in Q1; IMAN Fit with Afifah', null],
  ['Afifah', 'Head of Retail', 'Five branches; supports Marketing', 'Dr Aisyah'],
  ['Alia', 'Head of Inventory and BN; B2B', 'Ampang pharmacist in charge', 'Dr Aisyah'],
  ['Hanin', 'Chief of Staff', 'People and strategy', 'Dr Aisyah'],
  ['Aqilah (Finance)', 'Finance Executive', null, 'Dr Aisyah'],
  ['Hafizah', 'Branch manager', null, 'Afifah', 'WM', ['Mazlina', 'Hazera', 'Salina']],
  ['Yaya', 'Branch manager', null, 'Afifah', 'JH', ['Nabihah']],
  ['Amirah', 'Branch manager', 'Shopee', 'Afifah', 'BR', ['Ainur', 'Alya', 'Aqilah (BR)']],
  ['Aimi', 'Branch manager', null, 'Afifah', 'Bangi', ['Salasilah']],
  ['Hafiz', 'Branch manager', null, 'Afifah', 'Ampang', ['Aishah', 'Farah']],
  ['Syarafana', 'Inventory', null, 'Alia'],
  ['Iman', 'HR and Admin Executive', null, 'Hanin'],
];
// [branch code or null, team, lead, number (null = Not set), every, note]
const LEADS = [
  ['WM', 'WM', 'Add-on offered to a customer', null],
  ['WM', 'WM', 'Open zakat cases followed up this week', null],
  ['JH', 'JH', 'POCT package done', 24],
  ['JH', 'JH', 'Open zakat cases followed up this week', null],
  ['BR', 'BR', 'POCT done, with a product recommendation', 10],
  ['BR', 'BR', 'Customer requests fulfilled within 3 days', null],
  ['Bangi', 'Bangi', 'PWP offered to a customer', null],
  ['Bangi', 'Bangi', 'Social media posts published', 2],
  ['Ampang', 'Ampang', 'Matching add-on offered to a customer', 84],
  ['Ampang', 'Ampang', 'POCT package done, with a product recommendation', 4],
  [null, 'Retail', 'Branch visits with a coaching note', null],
  [null, 'Retail', 'Branches whose two leads were checked', null],
  [null, 'Inventory', 'Branch checks of Tier A against the next 30 days of sales', 25],
  [null, 'Inventory', 'Stuck Tier A items given a way forward the same day', 15],
  [null, 'B2B', 'MYA Clinic’s next list checked and gaps ordered', 1],
  [null, 'Shopee', 'Short videos added to listings', 2],
  [null, 'Shopee', 'Listings checked for stock', 14],
  [null, 'Marketing', 'Approved posts and videos published', 5],
  [null, 'Marketing', 'New Google reviews, all branches', 10],
  [null, 'People', 'Performance reviews held', null, 'week', 'January only'],
  [null, 'People', 'Self-review forms collected', null, 'week', 'January only'],
  [null, 'HR', 'Staff records updated in the HRMS', 5],
  [null, 'HR', 'Branch rosters checked 2 weeks ahead, gaps covered', 5],
  [null, 'Finance', 'Cash flow report sent, every Friday', null],
  [null, 'Finance', 'Budget check sent, every Friday', null],
  [null, 'IMAN Fit', 'Customers screened at Pharmacy4U, all branches', 35, 'month', 'From 1 February'],
  [null, 'IMAN Fit', 'Day 3 and day 7 follow-ups to trial users', 20, 'month', 'From 15 January'],
];

async function companyPageOnce(db, log = () => {}) {
  const FLAG = 'company_page_v1';
  if ((await db.query('SELECT 1 FROM app_settings WHERE key = $1', [FLAG])).rows.length) return false;
  await db.transaction(async (tx) => {
    const branch = new Map((await tx.query('SELECT id, code FROM branches')).rows.map((b) => [b.code, b.id]));
    const ids = {}; let n = 0;
    const add = async (name, title, note, boss, unit = null) => {
      ids[name] = (await tx.query('INSERT INTO org_chart (name, title, note, unit, reports_to, sort_order) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
        [name, title, note, unit, boss ? ids[boss] : null, ++n])).rows[0].id;
    };
    for (const [name, title, note, boss, unit, team] of HEADS) {
      await add(name, title, note, boss, unit);
      for (const t of team || []) {
        // Their job as People & logins has it; Mazlina's record there is still Ampang's.
        const job = (await tx.query('SELECT role FROM people WHERE branch_id = $1 AND name = $2 AND active', [branch.get(unit) || 0, t.replace(/ \(.*\)$/, '')])).rows[0];
        await add(t, job ? job.role : `${unit} team`, null, name);
      }
    }
    for (const [i, [code, team, name, number, every, note]] of LEADS.entries()) {
      await tx.query('INSERT INTO plan_leads (year, branch_id, team, name, number, every, note, sort_order) VALUES (2027,$1,$2,$3,$4,$5,$6,$7)',
        [code ? branch.get(code) || null : null, team, name, number, every || 'week', note || null, i + 1]);
    }
    // The wiki checklist is off (CEO, same day): its lines leave the weekly check-in lists; pages and ticks stay.
    await tx.query("UPDATE hq_daily_tasks SET active = false WHERE active AND label LIKE 'Company wiki:%'");
    await tx.query('INSERT INTO app_settings (key, value) VALUES ($1, $2)', [FLAG, new Date().toISOString()]);
    await tx.query("INSERT INTO audit_log (action, table_name, record_key, new_value) VALUES ('seed', 'org_chart', 'Our company page: org chart and 2027 leads (approved by the CEO, 31 Dec 2026)', NULL)");
  });
  log('Loaded the org chart and the 2027 lead measures for Our company.');
  return true;
}
module.exports = { companyPageOnce };
