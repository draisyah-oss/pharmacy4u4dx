-- 054 – Change request #7 (14 Dec 2026, CEO): last week's HQ focuses are reviewed at the Monday
-- HQ WIG session like commitments – Done / Partly / No.
ALTER TABLE hq_focus ADD COLUMN IF NOT EXISTS done text CHECK (done IN ('yes', 'partly', 'no'));
