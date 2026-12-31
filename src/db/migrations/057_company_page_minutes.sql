-- 057 – 31 Dec 2026 (CEO): minutes need no approval; the wiki checklist is off; the "Our company" page.

-- 1. Minutes are final as soon as they are saved. 'approved' now reads "Minutes saved" in the app; the ones
--    still waiting are closed too (approved_by stays empty: nobody approved them).
UPDATE meetings SET status = 'approved', approved_at = now(), updated_at = now() WHERE status = 'draft';

-- 2. Org chart (change request 13) and the lead measures of 2027, shown on /company.
CREATE TABLE org_chart (
  id         serial PRIMARY KEY,
  name       text NOT NULL CHECK (NOT p4u_mentions_salary(name)),
  title      text CHECK (NOT p4u_mentions_salary(title)),
  note       text CHECK (NOT p4u_mentions_salary(note)),
  unit       text,                                   -- branch name for a branch manager's team
  reports_to integer REFERENCES org_chart(id),
  sort_order integer NOT NULL DEFAULT 0,
  active     boolean NOT NULL DEFAULT true           -- false = left; kept, not shown
);
CREATE TABLE plan_leads (
  id         serial PRIMARY KEY,
  year       integer NOT NULL,
  branch_id  integer REFERENCES branches(id),        -- null = a department
  team       text NOT NULL,
  name       text NOT NULL CHECK (NOT p4u_mentions_salary(name)),
  number     numeric,                                -- null = Not set
  every      text NOT NULL DEFAULT 'week' CHECK (every IN ('week', 'month')),
  note       text,
  sort_order integer NOT NULL DEFAULT 0
);
CREATE INDEX plan_leads_year ON plan_leads (year, sort_order);
