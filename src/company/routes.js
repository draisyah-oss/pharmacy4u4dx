// /company – "Our company": the org chart, the WIGs and the lead measures of every branch and department on
// one page, for everyone with a login (31 Dec 2026, CEO). Replaces /wigs. Admin edits the chart here.
const express = require('express');
const calc = require('../calc');
const { requireAdmin, audit, back } = require('../admin/common');
const { mentionsSalary, SALARY_MESSAGE } = require('../privacy');

function companyRoutes(db, { now, fmt }) {
  const router = express.Router();
  const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);

  router.get('/wigs', (req, res) => res.redirect('/company#wigs'));
  router.get('/company', wrap(async (req, res) => {
    const today = calc.todayInMalaysia(now());
    const year = Math.max(2027, Number(today.slice(0, 4)));
    const people = (await db.query('SELECT * FROM org_chart WHERE active ORDER BY sort_order, id')).rows;
    const under = (id) => people.filter((p) => p.reports_to === id).map((p) => ({ ...p, team: under(p.id) }));
    const leads = (await db.query('SELECT l.*, b.name AS branch_name FROM plan_leads l LEFT JOIN branches b ON b.id = l.branch_id WHERE l.year = $1 ORDER BY l.sort_order', [year])).rows
      .map((l) => ({ ...l, number: l.number === null ? null : Number(l.number) }));
    const teams = [];
    for (const l of leads) { let t = teams.find((x) => x.team === l.team); if (!t) teams.push(t = { team: l.team, name: l.branch_name || l.team, branch: Boolean(l.branch_id), leads: [] }); t.leads.push(l); }
    res.render('company', {
      title: 'Our company', year, fmt, people, tops: under(null), teams,
      wigs: await require('../wig/year').loadWigs(db, { year, today }), started: today >= '2027-01-04',
      editor: req.user.role === 'admin', ok: req.query.ok || null, err: req.query.err || null,
    });
  }));

  // Org chart: change a person, add one, or take one off (kept, not shown).
  router.post('/company/people', requireAdmin, wrap(async (req, res) => {
    const to = (o) => back(res, '/company', o);
    const id = Number(req.body.id) || null;
    const all = (await db.query('SELECT * FROM org_chart WHERE active')).rows;
    const old = id ? all.find((p) => p.id === id) : null;
    if (id && !old) return to({ err: 'That person isn’t on the chart any more.' });
    if (req.body.op === 'remove') {
      if (!old) return to({ err: 'Pick a person.' });
      if (all.some((p) => p.reports_to === id)) return to({ err: `${old.name} still has people reporting to them – move them first.` });
      await db.transaction(async (tx) => { await tx.query('UPDATE org_chart SET active = false WHERE id = $1', [id]); await audit(tx, req.user, 'remove', 'org_chart', old.name, old, null); });
      return to({ ok: `${old.name} is off the chart.` });
    }
    const v = {}; for (const k of ['name', 'title', 'note']) v[k] = String(req.body[k] ?? '').trim().slice(0, 120) || null;
    if (!v.name) return to({ err: 'Type a name.' });
    if (mentionsSalary(v.name, v.title, v.note)) return to({ err: SALARY_MESSAGE });
    const boss = Number(req.body.reports_to) || null;
    if (boss && !all.some((p) => p.id === boss)) return to({ err: 'Pick who they report to from the list.' });
    // Nobody can report to themselves or to someone below them.
    for (let b = boss; b; b = (all.find((p) => p.id === b) || {}).reports_to) if (b === id) return to({ err: `${v.name} can’t report to someone in their own team.` });
    await db.transaction(async (tx) => {
      if (old) await tx.query('UPDATE org_chart SET name = $2, title = $3, note = $4, reports_to = $5 WHERE id = $1', [id, v.name, v.title, v.note, boss]);
      else await tx.query('INSERT INTO org_chart (name, title, note, reports_to, sort_order) VALUES ($1,$2,$3,$4,(SELECT COALESCE(max(sort_order), 0) + 1 FROM org_chart))', [v.name, v.title, v.note, boss]);
      await audit(tx, req.user, old ? 'update' : 'insert', 'org_chart', v.name, old && { name: old.name, title: old.title, note: old.note, reports_to: old.reports_to }, { ...v, reports_to: boss });
    });
    to({ ok: 'Org chart saved.' });
  }));
  return router;
}
module.exports = { companyRoutes };
