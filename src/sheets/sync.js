// Sales sheet → daily entries.
//
// For each branch with a `sales_sheet` setting ({ tab, columns }), read its daily tab and
// write the mapped numbers (walk-in, transactions, zakat, Shopee, Alpine, Grab orders…) into
// daily_entries with source = 'sheet'. Only days from the tracker start up to today are
// taken – earlier days are in the before-tracker figure, and future rows in the sheet are
// templates. Every change is written to the audit log. Staff can't type these fields while
// the link is on; the sheet is the one place to fix them.

const calc = require('../calc');
const { parseSalesTab, missingColumns } = require('./parse');
const { loadServiceAccount, readTabs } = require('./google');
const { mentionsSalary } = require('../privacy');
const summary = require('./summary');

// The sheet's own summary tabs (daily totals, year table). Names can be changed in app_settings.
const SUMMARY_TABS = { daily: 'Overall Daily Sales', monthly: 'Total Sales' };

// Each year has its own Google file from 2027 on (app_settings sales_sheet_years, {"2027": "<sheet id>"}).
// The main sheet (sales_sheet_id) covers every day before the first of those years. A year's file is read
// only once that year has started. → [{ sheetId, from, to, year }], oldest first (from / to null = open).
function sheetPlan({ mainId, years, today }) {
  const list = Object.entries(years || {}).filter(([y, id]) => /^20\d\d$/.test(y) && id && `${y}-01-01` <= today).sort();
  const out = [];
  if (mainId) out.push({ sheetId: mainId, from: null, to: list.length ? `${Number(list[0][0]) - 1}-12-31` : null, year: null });
  for (const [y, id] of list) out.push({ sheetId: id, from: `${y}-01-01`, to: `${y}-12-31`, year: Number(y) });
  return out;
}

async function readSummaryTabs(db, { readRows }) {
  const s = await sheetSettings(db);
  const tabs = { daily: s.sales_summary_daily_tab || SUMMARY_TABS.daily, monthly: s.sales_summary_monthly_tab || SUMMARY_TABS.monthly };
  if (mentionsSalary(tabs.daily, tabs.monthly)) throw new Error('Summary tab names mention salaries – not read (privacy rule).');
  const data = await readRows([tabs.daily, tabs.monthly]);
  const codes = (await db.query('SELECT code FROM branches ORDER BY sort_order')).rows.map((r) => r.code);
  return {
    daily: data[tabs.daily] ? summary.parseOverallDaily(data[tabs.daily], codes) : null,
    monthly: data[tabs.monthly] ? { years: summary.parseTotalSalesYears(data[tabs.monthly], codes) } : null,
  };
}

// sources: one { readRows, year } per file (see sheetPlan). A year's own file gives that year; every
// earlier year comes from the main sheet, or from a year's file when the main sheet doesn't have it.
async function syncSummaryTabs(db, { readRows, sources = [{ readRows, year: null }], today }) {
  const read = [];
  for (const src of sources) read.push({ year: src.year, ...(await readSummaryTabs(db, src)) }); // one fails → keep the stored copy
  const ownYears = new Set(read.map((r) => r.year).filter(Boolean));
  const inFile = (r, y) => (r.year ? y === r.year : !ownYears.has(y));
  const daily = read.some((r) => r.daily)
    ? read.flatMap((r) => (r.daily || []).filter((d) => inFile(r, Number(d.date.slice(0, 4))))) : null;
  let monthly = null;
  if (read.some((r) => r.monthly)) {
    const by = new Map();
    for (const r of read) for (const y of (r.monthly || { years: [] }).years) if (inFile(r, y.year)) by.set(y.year, y);
    for (const r of read) for (const y of (r.monthly || { years: [] }).years) if (!by.has(y.year) && !ownYears.has(y.year)) by.set(y.year, y);
    monthly = { years: [...by.values()].sort((a, b) => b.year - a.year) };
  }
  await summary.storeSummary(db, { daily, monthly, today });
  const thisYear = monthly && monthly.years.find((y) => y.year === Number(today.slice(0, 4)));
  return { days: daily ? daily.length : 0, months: thisYear ? thisYear.months.length : 0, years: monthly ? monthly.years.map((y) => y.year) : [] };
}

async function sheetSettings(db) {
  const { rows } = await db.query("SELECT key, value FROM app_settings WHERE key LIKE 'sales_sheet_%'");
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

async function setSetting(db, key, value) {
  await db.query(
    `INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [key, value]
  );
}

async function linkedBranches(db) {
  const { rows } = await db.query(
    "SELECT id, code, name, sales_sheet FROM branches WHERE active AND sales_sheet IS NOT NULL ORDER BY sort_order");
  return rows
    .map((b) => ({ ...b, sales_sheet: typeof b.sales_sheet === 'string' ? JSON.parse(b.sales_sheet) : b.sales_sheet }))
    .filter((b) => b.sales_sheet && b.sales_sheet.tab && b.sales_sheet.columns)
    .filter((b) => !mentionsSalary(b.sales_sheet.tab))
    // Privacy rule: never read a salary/pay column, even if one were mapped by mistake.
    .map((b) => ({
      ...b,
      sales_sheet: {
        ...b.sales_sheet,
        columns: Object.fromEntries(Object.entries(b.sales_sheet.columns).filter(([k, h]) => !mentionsSalary(k, JSON.stringify(h)))),
      },
    }));
}

// readRows(tabs) → { tabName: rows }. Injected so tests don't need Google.
// What a box takes from the sheet can change from a date: sales_sheet.columns_from
// [{ from: '2027-01-01', columns: { walkin: 'Total' } }] (only the boxes that change).
function parseByDate(rows, cfg) {
  const later = (cfg.columns_from || []).slice().sort((a, b) => (a.from < b.from ? -1 : 1));
  const periods = [{ from: '', columns: cfg.columns }];
  for (const p of later) periods.push({ from: p.from, columns: { ...periods[periods.length - 1].columns, ...p.columns } });
  return periods.flatMap((p, i) => {
    const next = periods[i + 1];
    return parseSalesTab(rows, p.columns).filter((d) => d.date >= p.from && (!next || d.date < next.from));
  });
}

async function syncSalesSheet(db, { readRows, today, trackerStart }) {
  const branches = await linkedBranches(db);
  const tabs = [...new Set(branches.map((b) => b.sales_sheet.tab))];
  const data = await readRows(tabs);
  const summary = { changed: 0, unchanged: 0, removed: 0, days: 0, branches: {}, missing: [] };

  await db.transaction(async (tx) => {
    for (const b of branches) {
      const rows = data[b.sales_sheet.tab];
      if (!rows) throw new Error(`The sales sheet has no tab called “${b.sales_sheet.tab}”.`);
      const fields = Object.keys(b.sales_sheet.columns);
      for (const m of missingColumns(rows, b.sales_sheet.columns)) summary.missing.push(`${b.code} (${b.sales_sheet.tab}) – ${m}`);
      const parsed = parseByDate(rows, b.sales_sheet).filter((d) => d.date >= trackerStart && d.date <= today);
      const stats = { changed: 0, days: parsed.length };

      const existing = new Map(
        (await tx.query(
          `SELECT entry_date, field_key, value, source FROM daily_entries
           WHERE branch_id = $1 AND field_key = ANY($2) AND entry_date BETWEEN $3 AND $4`,
          [b.id, fields, trackerStart, today]
        )).rows.map((r) => [`${r.entry_date}|${r.field_key}`, r])
      );

      for (const day of parsed) {
        for (const field of fields) {
          const key = `${day.date}|${field}`;
          const before = existing.get(key);
          const value = day.values[field];
          const recordKey = `${b.code} ${day.date} ${field}`;
          if (value === undefined) {
            // Cleared in the sheet: remove a number that came from the sheet earlier.
            if (before && before.source === 'sheet') {
              await tx.query('DELETE FROM daily_entries WHERE branch_id = $1 AND entry_date = $2 AND field_key = $3', [b.id, day.date, field]);
              await tx.query(
                `INSERT INTO audit_log (action, table_name, record_key, old_value, new_value)
                 VALUES ('sheet_delete', 'daily_entries', $1, $2, NULL)`, [recordKey, JSON.stringify(Number(before.value))]);
              summary.removed++;
            }
            continue;
          }
          if (before && Number(before.value) === value && before.source === 'sheet') { summary.unchanged++; continue; }
          await tx.query(
            `INSERT INTO daily_entries (branch_id, entry_date, field_key, value, entered_by, source, updated_at)
             VALUES ($1, $2, $3, $4, NULL, 'sheet', now())
             ON CONFLICT (branch_id, entry_date, field_key)
             DO UPDATE SET value = EXCLUDED.value, entered_by = NULL, source = 'sheet', updated_at = now()`,
            [b.id, day.date, field, value]
          );
          await tx.query(
            `INSERT INTO audit_log (action, table_name, record_key, old_value, new_value)
             VALUES ('sheet_sync', 'daily_entries', $1, $2, $3)`,
            [recordKey, before ? JSON.stringify(Number(before.value)) : null, JSON.stringify(value)]
          );
          summary.changed++;
          stats.changed++;
        }
      }
      summary.days += parsed.length;
      summary.branches[b.code] = stats;
    }
  });
  return summary;
}

// The live connection: is it set up, and a function that syncs now.
function createSalesSheetLink(db, { env = process.env, now = () => new Date(), fetchImpl = fetch, log = console.log } = {}) {
  let account = null;
  let configError = null;
  try { account = loadServiceAccount(env); } catch (err) { configError = err.message; }
  let running = null;

  async function sheetId() {
    if (env.GOOGLE_SALES_SHEET_ID) return env.GOOGLE_SALES_SHEET_ID;
    return (await sheetSettings(db)).sales_sheet_id || null;
  }

  // { "2027": "<sheet id>" } – empty when unset or not valid JSON.
  async function yearSheets() {
    try { return JSON.parse((await sheetSettings(db)).sales_sheet_years || '{}') || {}; } catch { return {}; }
  }

  async function enabled() {
    return Boolean(account && (await sheetId()));
  }

  async function syncNow() {
    if (running) return running; // one sync at a time
    running = (async () => {
      const id = await sheetId();
      if (!account || !id) throw new Error(configError || 'The sales sheet link is not set up yet (see README → Sales sheet).');
      const today = calc.todayInMalaysia(now());
      const start = (await db.query("SELECT value FROM app_settings WHERE key = 'tracker_start_date'")).rows[0].value;
      const plan = sheetPlan({ mainId: id, years: await yearSheets(), today });
      const reader = (sid) => (tabs) => readTabs({ account, sheetId: sid, tabs, fetchImpl });
      const summary = { changed: 0, unchanged: 0, removed: 0, days: 0, branches: {}, missing: [] };
      const errors = [];
      // Each file on its own: a new year's file that isn't shared yet mustn't stop the other one.
      for (const p of plan) {
        try {
          const r = await syncSalesSheet(db, { readRows: reader(p.sheetId), today: p.to && p.to < today ? p.to : today, trackerStart: p.from && p.from > start ? p.from : start });
          for (const k of ['changed', 'unchanged', 'removed', 'days']) summary[k] += r[k];
          summary.branches = r.branches; // the newest file's
          summary.missing = r.missing;
        } catch (err) {
          errors.push(p.year ? `${p.year} sales sheet: ${err.message}` : err.message);
        }
      }
      try {
        if (errors.length) throw new Error(errors.join(' · '));
        await setSetting(db, 'sales_sheet_last_sync', new Date().toISOString());
        await setSetting(db, 'sales_sheet_last_error', '');
        await setSetting(db, 'sales_sheet_missing', summary.missing.join('\n'));
        if (summary.missing.length) log(`Sales sheet columns not found: ${summary.missing.join('; ')}`);
        // Summary tabs separately: a renamed summary tab mustn't stop the daily numbers.
        try {
          await syncSummaryTabs(db, { sources: plan.map((p) => ({ readRows: reader(p.sheetId), year: p.year })), today });
          await setSetting(db, 'sales_summary_last_error', '');
        } catch (err) {
          await setSetting(db, 'sales_summary_last_error', err.message);
          log(`Sales sheet summary tabs not read: ${err.message}`);
        }
        if (summary.changed || summary.removed) log(`Sales sheet: ${summary.changed} numbers updated, ${summary.removed} removed.`);
        return summary;
      } catch (err) {
        await setSetting(db, 'sales_sheet_last_error', err.message);
        throw err;
      }
    })().finally(() => { running = null; });
    return running;
  }

  async function status() {
    const s = await sheetSettings(db);
    return {
      enabled: await enabled(),
      serviceAccountEmail: account ? account.email : null,
      configError,
      sheetId: await sheetId(),
      lastSync: s.sales_sheet_last_sync || null,
      lastError: s.sales_sheet_last_error || null,
      summaryError: s.sales_summary_last_error || null,
      missing: s.sales_sheet_missing ? s.sales_sheet_missing.split('\n') : [],
    };
  }

  // Sync on start and every `minutes` after that. Errors are logged, not fatal.
  function schedule(minutes = 10) {
    const run = () => syncNow().catch((err) => log(`Sales sheet sync failed: ${err.message}`));
    enabled().then((on) => {
      if (!on) { log('Sales sheet link: not set up (walk-in, transactions etc. are typed in the app).'); return; }
      log(`Sales sheet link: on – syncing every ${minutes} minutes as ${account.email}.`);
      run();
      setInterval(run, minutes * 60 * 1000).unref();
    });
  }

  return { enabled, syncNow, status, schedule };
}

// Which fields of a branch come from the sheet (empty when the link is off).
async function sheetFieldsFor(db, branchId, link) {
  if (!link || !(await link.enabled())) return new Set();
  const { rows } = await db.query('SELECT sales_sheet FROM branches WHERE id = $1', [branchId]);
  const cfg = rows[0] && rows[0].sales_sheet;
  const obj = typeof cfg === 'string' ? JSON.parse(cfg) : cfg;
  return new Set(obj && obj.columns ? Object.keys(obj.columns) : []);
}

// Change request #4 (14 Dec, approved by the CEO 10 Nov): a sales-sheet box is read-only on a day only
// once the sheet has filled it (source = 'sheet'). Before that, staff can type it or tap +1 during the
// day; at closing the sync writes the sheet's number over theirs (the sheet still wins).
async function sheetLockedFor(db, branchId, date, link) {
  const all = await sheetFieldsFor(db, branchId, link);
  if (!all.size) return { all, locked: all };
  const { rows } = await db.query(
    "SELECT field_key FROM daily_entries WHERE branch_id = $1 AND entry_date = $2 AND source = 'sheet' AND field_key = ANY($3)",
    [branchId, date, [...all]]);
  return { all, locked: new Set(rows.map((r) => r.field_key)) };
}

module.exports = { syncSalesSheet, syncSummaryTabs, sheetPlan, createSalesSheetLink, sheetFieldsFor, sheetLockedFor, linkedBranches, SUMMARY_TABS };
