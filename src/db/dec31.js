// One-time changes of 31 Dec 2026 (evening), each behind its own app_settings flag.
const PLACES = { // Google's ids for the five branches (BR is listed on Google as "Pharmacy4U Semenyih")
  WM: 'ChIJFdM_DiA3zDERtaq65mOCBZU', JH: 'ChIJw-J55IjJzTERkTS3wRQPiOk', BR: 'ChIJtY0ZzJjPzTERAbNZiQghIbs',
  Bangi: 'ChIJiQZRTqvJzTEREJ8GRVomnEM', Ampang: 'ChIJxYAvw2k3zDER0iiUvmCtCv4',
};
const flagged = async (db, flag) => (await db.query('SELECT 1 FROM app_settings WHERE key = $1', [flag])).rows.length > 0;
const setFlag = (tx, flag) => tx.query('INSERT INTO app_settings (key, value) VALUES ($1, $2)', [flag, new Date().toISOString()]);

async function googlePlacesOnce(db) {
  if (await flagged(db, 'google_places_v1')) return false;
  await db.transaction(async (tx) => {
    for (const [code, id] of Object.entries(PLACES)) await tx.query('UPDATE branches SET google_place_id = $2 WHERE code = $1 AND google_place_id IS NULL', [code, id]);
    await setFlag(tx, 'google_places_v1');
  });
  return true;
}

// CEO: "Remove Fariz from the 4DX". His login, his places in the team lists and meeting groups go; what he
// entered in 2026 stays under his name. Work still open in his name is not given to anyone: it is logged.
async function farizOffOnce(db, log = () => {}) {
  const FLAG = 'fariz_off_v1';
  if (await flagged(db, FLAG)) return false;
  const p = (await db.query("SELECT id FROM people WHERE branch_id IS NULL AND name = 'Fariz'")).rows[0];
  await db.transaction(async (tx) => {
    if (p) {
      await tx.query('UPDATE people SET active = false WHERE id = $1', [p.id]);
      await tx.query('UPDATE users SET active = false WHERE person_id = $1', [p.id]);
      await tx.query("DELETE FROM sessions WHERE (data->>'userId')::int IN (SELECT id FROM users WHERE person_id = $1)", [p.id]);
      await tx.query('UPDATE hq_daily_tasks SET active = false WHERE person_id = $1', [p.id]);
      await tx.query('DELETE FROM meeting_group_members WHERE user_id IN (SELECT id FROM users WHERE person_id = $1)', [p.id]);
      await tx.query("UPDATE org_chart SET active = false WHERE name = 'Fariz'");
      for (const key of ['inventory_team', 'oos_needs_off', 'payments_team', 'hq_departments']) {
        const row = (await tx.query('SELECT value FROM app_settings WHERE key = $1', [key])).rows[0];
        if (!row || !row.value) continue;
        let v; try { v = JSON.parse(row.value); } catch { continue; }
        if (!Array.isArray(v)) continue;
        const next = key === 'hq_departments' ? v.map((d) => ({ ...d, people: (d.people || []).filter((n) => n !== 'Fariz') })) : v.filter((n) => n !== 'Fariz');
        await tx.query('UPDATE app_settings SET value = $2 WHERE key = $1', [key, JSON.stringify(next)]);
      }
      const n = async (sql, args) => (await tx.query(sql, args)).rows[0].n;
      const open = {
        meeting_actions: await n("SELECT count(*)::int AS n FROM actions WHERE status <> 'dn' AND owner_user_id IN (SELECT id FROM users WHERE person_id = $1)", [p.id]),
        branch_actions: await n("SELECT count(*)::int AS n FROM hq_actions WHERE status = 'Open' AND owner_person_id = $1", [p.id]),
        projects: await n("SELECT count(*)::int AS n FROM hq_projects WHERE active AND status <> 'Done' AND owner ILIKE '%Fariz%'", []),
        project_steps: await n("SELECT count(*)::int AS n FROM hq_project_steps WHERE done_at IS NULL AND owner ILIKE '%Fariz%'", []),
      };
      await tx.query("INSERT INTO audit_log (action, table_name, record_key, old_value, new_value) VALUES ('deactivate', 'people', 'HQ Fariz (removed from 4DX, CEO 31 Dec 2026)', 'true', $1)", [JSON.stringify({ active: false, still_open: open })]);
      log(`Fariz removed from 4DX. Still open in his name: ${JSON.stringify(open)}`);
    }
    await setFlag(tx, FLAG);
  });
  return true;
}
module.exports = { googlePlacesOnce, farizOffOnce };
