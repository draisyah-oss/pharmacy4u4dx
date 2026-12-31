// 31 Dec 2026: measures, daily boxes and HQ measures can have a first and last day (start_date,
// end_date; empty = no limit). A 2026 measure that ended on 31 Dec 2026 still shows on 2026 weeks.
const inPeriod = (x, from, to = from) => (!x.start_date || x.start_date <= to) && (!x.end_date || x.end_date >= from);
const clip = (x, from, to) => ({
  from: x.start_date && x.start_date > from ? x.start_date : from,
  to: x.end_date && x.end_date < to ? x.end_date : to,
});

// Boxes that add up to branch total sales, by day: (date) → [field keys]. .all = every box used in any period.
function salesFieldsOf(branch) {
  const arr = (v) => (typeof v === 'string' ? JSON.parse(v) : v) || [];
  const base = arr(branch.total_sales_fields);
  const later = arr(branch.sales_fields_from).slice().sort((a, b) => (a.from < b.from ? 1 : -1));
  const f = (date) => (later.find((x) => x.from <= date) || { fields: base }).fields;
  f.between = (from, to) => [...new Set([f(from), ...later.filter((x) => x.from > from && x.from <= to).map((x) => x.fields)].flat())];
  return f;
}
module.exports = { inPeriod, clip, salesFieldsOf };
