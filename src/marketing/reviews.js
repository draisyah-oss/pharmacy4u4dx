// Google reviews per branch, read from Google itself (Places API, Place Details) when someone opens the
// Marketing plan. Google's terms: never store or cache ratings and counts – only the place id is kept.
// Railway variable GOOGLE_PLACES_API_KEY; missing → links to Google only.
// Cost guard: Google gives 1,000 of these calls a month free, so the app stops at MONTHLY_CAP (counted in
// app_settings google_places_calls) and shows the links until the next month.
const MONTHLY_CAP = 900;
const FIELDS = 'rating,userRatingCount';
const KEY = 'google_places_calls';

const links = (id) => ({
  see: `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(id)}`,
  write: `https://search.google.com/local/writereview?placeid=${encodeURIComponent(id)}`,
});

// Take n calls from this month's allowance; false when they don't fit.
async function takeCalls(db, month, n) {
  return db.transaction(async (tx) => {
    await tx.query('INSERT INTO app_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING', [KEY, JSON.stringify({ month, used: 0 })]);
    const row = (await tx.query('SELECT value FROM app_settings WHERE key = $1 FOR UPDATE', [KEY])).rows[0];
    let v; try { v = JSON.parse(row.value); } catch { v = {}; }
    const used = v.month === month ? Number(v.used) || 0 : 0;
    if (used + n > MONTHLY_CAP) return false;
    await tx.query('UPDATE app_settings SET value = $2 WHERE key = $1', [KEY, JSON.stringify({ month, used: used + n })]);
    return true;
  });
}

async function loadReviews(db, { month, env = process.env, fetchImpl = fetch, log = console.error }) {
  const rows = (await db.query('SELECT code, name, google_place_id AS id FROM branches WHERE active AND google_place_id IS NOT NULL ORDER BY sort_order')).rows
    .map((b) => ({ code: b.code, name: b.name, id: b.id, ...links(b.id), rating: null, count: null }));
  const key = String(env.GOOGLE_PLACES_API_KEY || '').trim();
  const out = (state) => ({ state, rows: rows.map(({ id, ...r }) => r), total: rows.length && rows.every((r) => r.count !== null) ? rows.reduce((a, r) => a + r.count, 0) : null });
  if (!rows.length) return out('none');
  if (!key) return out('off');
  if (!(await takeCalls(db, month, rows.length))) return out('cap');
  await Promise.all(rows.map(async (r) => {
    try {
      const res = await fetchImpl(`https://places.googleapis.com/v1/places/${encodeURIComponent(r.id)}`, {
        headers: { 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': FIELDS }, signal: AbortSignal.timeout(5000),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((j.error && j.error.message) || `HTTP ${res.status}`);
      r.rating = typeof j.rating === 'number' ? j.rating : null;
      r.count = typeof j.userRatingCount === 'number' ? j.userRatingCount : 0;
    } catch (err) { log(`Google reviews ${r.code}: ${String(err.message).split(key).join('***')}`); }
  }));
  return out(rows.every((r) => r.count === null) ? 'error' : 'live');
}
module.exports = { loadReviews, MONTHLY_CAP };
