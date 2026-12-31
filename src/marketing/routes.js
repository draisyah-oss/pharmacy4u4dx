// /marketing – the 2027 marketing plan (change request 15): the goal, the two leads and the campaign
// calendar. Everyone with a login reads it; admin (Dr Aisyah) and app_settings marketing_editors edit it.
const express = require('express');
const calc = require('../calc');
const { audit, back, num, parseOptional } = require('../admin/common');
const { loadReviews } = require('./reviews');
const { mentionsSalary, SALARY_MESSAGE } = require('../privacy');

const YEAR = 2027;
const TEXTS = ['occasion', 'work', 'channels'];

async function canEdit(db, user) {
  if (user.role === 'admin') return true;
  const row = (await db.query("SELECT value FROM app_settings WHERE key = 'marketing_editors'")).rows[0];
  try { return JSON.parse(row.value).includes(user.username); } catch { return false; }
}

function marketingRoutes(db, { now, fmt, fetchImpl = fetch, env = process.env }) {
  const router = express.Router();
  const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);

  router.get('/marketing', wrap(async (req, res) => {
    const months = (await db.query('SELECT * FROM marketing_plan WHERE month LIKE $1 ORDER BY month', [`${YEAR}-%`])).rows
      .map((m) => ({ ...m, month: m.month.trim(), budget: num(m.budget) }));
    // Customers a day per branch come from Admin → Targets (support_targets), so there is one place to change them.
    const branches = (await db.query(
      `SELECT b.code, max(t.target) FILTER (WHERE t.month = '${YEAR}-01') AS jan, max(t.target) FILTER (WHERE t.month = '${YEAR}-10') AS oct
       FROM branches b LEFT JOIN support_targets t ON t.branch_id = b.id AND t.code = 'customers'
       WHERE b.active GROUP BY b.id, b.code, b.sort_order ORDER BY b.sort_order`)).rows.map((b) => ({ code: b.code, jan: num(b.jan), oct: num(b.oct) }));
    const total = (k) => (branches.every((b) => b[k] !== null) ? branches.reduce((a, b) => a + b[k], 0) : null);
    res.render('marketing', {
      title: 'Marketing plan', fmt, year: YEAR, months, branches, goal: { jan: total('jan'), oct: total('oct') },
      reviews: await loadReviews(db, { month: calc.monthOf(calc.todayInMalaysia(now())), env, fetchImpl }), isAdmin: req.user.role === 'admin',
      thisMonth: calc.monthOf(calc.todayInMalaysia(now())), editor: await canEdit(db, req.user), ok: req.query.ok || null, err: req.query.err || null,
    });
  }));

  router.post('/marketing/:month', wrap(async (req, res) => {
    if (!(await canEdit(db, req.user))) return res.status(403).render('message', { title: 'Marketing plan', message: 'Only Dr Aisyah, Afifah and admin can change the marketing plan.' });
    const old = (await db.query('SELECT * FROM marketing_plan WHERE month = $1', [req.params.month])).rows[0];
    if (!old) return res.status(404).render('message', { title: 'Marketing plan', message: 'That month isn’t in the plan.' });
    const next = {};
    for (const k of TEXTS) next[k] = String(req.body[k] ?? '').trim().slice(0, 600) || null;
    if (mentionsSalary(...Object.values(next))) return back(res, '/marketing', { err: SALARY_MESSAGE });
    const b = parseOptional(req.body.budget);
    if (b.error) return back(res, '/marketing', { err: `Budget: ${b.error}. Nothing was saved.` });
    next.budget = b.value;
    const before = { occasion: old.occasion, work: old.work, channels: old.channels, budget: num(old.budget) };
    if (Object.keys(next).every((k) => next[k] === before[k])) return back(res, '/marketing', { ok: 'No changes.' });
    await db.transaction(async (tx) => {
      await tx.query('UPDATE marketing_plan SET occasion = $2, work = $3, channels = $4, budget = $5, updated_at = $6, updated_by = $7 WHERE month = $1',
        [req.params.month, next.occasion, next.work, next.channels, next.budget, now(), req.user.id]);
      await audit(tx, req.user, 'update', 'marketing_plan', req.params.month, before, next);
    });
    back(res, '/marketing', { ok: 'Marketing plan saved.' });
  }));
  return router;
}
module.exports = { marketingRoutes };
