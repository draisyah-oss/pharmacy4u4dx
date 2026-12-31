// 31 Dec 2026 (Dr Aisyah: "match Grab in 4DX and the sheet"): from 1 January 2027 walk-in includes Grab,
// as in the sales sheet – the 2027 targets have no separate Grab line. The walk-in box takes the sheet's
// whole till Total, so Grab is no longer added on top in branch total sales. The Grab box stays, as an
// "of which". 2026 days keep walk-in without Grab. Runs once, after the 2027 plan (src/db/year2027.js).
const { salesFieldsOf } = require('../lib/period');

const START = '2027-01-01';
const FLAG = 'walkin_with_grab_2027_v1';

async function walkinWithGrabOnce(db, log = () => {}) {
  if ((await db.query('SELECT 1 FROM app_settings WHERE key = $1', [FLAG])).rows.length) return;
  await db.transaction(async (tx) => {
    for (const b of (await tx.query('SELECT * FROM branches')).rows) {
      const fields = salesFieldsOf(b)(START);
      if (fields.includes('walkin') && fields.includes('grab')) {
        const from = typeof b.sales_fields_from === 'string' ? JSON.parse(b.sales_fields_from) : b.sales_fields_from || [];
        const next = [...from.filter((x) => x.from !== START), { from: START, fields: fields.filter((f) => f !== 'grab') }];
        await tx.query('UPDATE branches SET sales_fields_from = $2 WHERE id = $1', [b.id, JSON.stringify(next)]);
      }
      const sheet = typeof b.sales_sheet === 'string' ? JSON.parse(b.sales_sheet) : b.sales_sheet;
      if (sheet && sheet.columns && sheet.columns.walkin) {
        sheet.columns_from = [...(sheet.columns_from || []).filter((x) => x.from !== START), { from: START, columns: { walkin: 'Total' } }];
        await tx.query('UPDATE branches SET sales_sheet = $2 WHERE id = $1', [b.id, JSON.stringify(sheet)]);
      }
    }
    await tx.query("UPDATE daily_fields SET label = 'Walk-in sales (RM, incl. Grab from 2027)' WHERE key = 'walkin' AND label = 'Walk-in sales (RM)'");
    await tx.query("UPDATE measures SET label = label || ' – incl. Grab from 2027' WHERE numerator_field = 'walkin' AND label NOT LIKE '%incl. Grab%'");
    await tx.query('INSERT INTO app_settings (key, value) VALUES ($1, $2)', [FLAG, new Date().toISOString()]);
    await tx.query("INSERT INTO audit_log (action, table_name, record_key, new_value) VALUES ('seed', 'branches', 'Walk-in includes Grab from 1 Jan 2027, as in the sales sheet (Dr Aisyah, 31 Dec 2026)', NULL)");
  });
  log('Walk-in includes Grab from 1 January 2027.');
}

module.exports = { walkinWithGrabOnce };
