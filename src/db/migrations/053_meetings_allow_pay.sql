-- 30 Nov 2026 (CEO): Meetings may talk about pay (gaji, salary, EPF/KWSP, SOCSO, payroll…).
-- Each meeting group is private to its members, so the salary guard is lifted for the Meetings
-- tables only. Everywhere else (daily entry, measures, scoreboards, exports, quotations…) the
-- p4u_mentions_salary CHECKs stay.
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.conrelid::regclass AS tbl, c.conname
    FROM pg_constraint c
    WHERE c.contype = 'c'
      AND c.conrelid::regclass::text IN ('meeting_groups', 'meetings', 'actions', 'action_updates', 'decisions',
        'agenda_items', 'meeting_updates', 'private_notes', 'followups', 'meeting_events')
      AND pg_get_constraintdef(c.oid) LIKE '%p4u_mentions_salary%'
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tbl, r.conname);
  END LOOP;
END $$;
