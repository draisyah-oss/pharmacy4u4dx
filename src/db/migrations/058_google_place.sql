-- 058 – each branch's Google place id (31 Dec 2026, CEO: show the latest Google reviews, from Google itself).
-- Only the id is stored: Google's terms don't allow keeping ratings or review counts.
ALTER TABLE branches ADD COLUMN IF NOT EXISTS google_place_id text;
