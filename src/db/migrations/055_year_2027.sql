-- 055 – 2027 as a new year (change requests of 31 Dec 2026, approved by the CEO).
-- Measures, daily boxes and HQ measures get a start and end date, so 2026 ones stop on 31 Dec 2026
-- but stay on every 2026 week, trend and export. Nothing is deleted.
ALTER TABLE measures ADD COLUMN IF NOT EXISTS start_date date;
ALTER TABLE measures ADD COLUMN IF NOT EXISTS end_date date;
ALTER TABLE daily_fields ADD COLUMN IF NOT EXISTS start_date date;
ALTER TABLE daily_fields ADD COLUMN IF NOT EXISTS end_date date;
ALTER TABLE hq_measures ADD COLUMN IF NOT EXISTS start_date date;
ALTER TABLE hq_measures ADD COLUMN IF NOT EXISTS end_date date;
-- A running total's own last day (before: the last month with a target, which 2027 would have moved).
ALTER TABLE running_totals ADD COLUMN IF NOT EXISTS end_date date;
-- Which boxes add up to branch total sales from a date on: [{"from":"2027-01-01","fields":[…]}].
-- Days before the first entry keep using total_sales_fields.
ALTER TABLE branches ADD COLUMN IF NOT EXISTS sales_fields_from jsonb NOT NULL DEFAULT '[]';

-- Company, branch and department WIGs per year.
CREATE TABLE wigs (
  id         serial PRIMARY KEY,
  year       integer NOT NULL,
  scope      text NOT NULL CHECK (scope IN ('company', 'branch', 'department')),
  branch_id  integer REFERENCES branches(id),
  name       text NOT NULL CHECK (NOT p4u_mentions_salary(name)),
  goal_from  text,
  goal_to    text,
  by_when    text,
  owner      text,
  source     text,               -- which number shows as "now": sales, shopee, other_income; null = no data yet
  sort_order integer NOT NULL DEFAULT 0,
  active     boolean NOT NULL DEFAULT true
);
CREATE INDEX wigs_year ON wigs (year, scope, sort_order);

-- Supporting monthly goals (customers a day, basket, regular visits per branch; B2B for the company).
CREATE TABLE support_targets (
  id        serial PRIMARY KEY,
  branch_id integer REFERENCES branches(id),
  code      text NOT NULL CHECK (code IN ('customers', 'basket', 'regular_visits', 'b2b')),
  month     char(7) NOT NULL CHECK (month ~ '^\d{4}-\d{2}$'),
  target    numeric
);
CREATE UNIQUE INDEX support_targets_one ON support_targets (COALESCE(branch_id, 0), code, month);
