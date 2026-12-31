-- 056 – 2027 marketing plan (change request 15, approved by the CEO on 31 Dec 2026).
-- One row a month; empty budget or channels shows "Not set".
CREATE TABLE marketing_plan (
  month      char(7) PRIMARY KEY CHECK (month ~ '^\d{4}-\d{2}$'),
  occasion   text CHECK (NOT p4u_mentions_salary(occasion)),
  work       text CHECK (NOT p4u_mentions_salary(work)),
  channels   text CHECK (NOT p4u_mentions_salary(channels)),
  budget     numeric CHECK (budget >= 0),
  updated_at timestamptz,
  updated_by integer REFERENCES users(id)
);
INSERT INTO marketing_plan (month, occasion, work) VALUES
 ('2027-01', '4 Jan: school term starts. 10 Jan: January posts and Ramadan plan sent for approval. 15 Jan: IMAN Fit trial opens', 'Children’s health and vitamins; invite customers to the trial'),
 ('2027-02', '6 Feb: Chinese New Year. 8 Feb: Ramadan hours start. Counter screening starts', 'Medicine and meal timing while fasting; screening before Ramadan'),
 ('2027-03', '4 Mar: World Obesity Day. 10–11 Mar: Aidilfitri, shops closed', 'Raya opening hours; IMAN Fit push, the main focus month'),
 ('2027-04', '7 Apr: World Health Day', 'POCT screening in every branch'),
 ('2027-05', '17 May: World Hypertension Day and Aidiladha, shops closed', 'Blood pressure checks in the week before'),
 ('2027-06', '6 Jun: Shopee 6.6', 'Shopee videos with Amirah'),
 ('2027-07', NULL, 'Customers’ stories, with written consent'),
 ('2027-08', '31 Aug: National Day', 'Merdeka 70 offer, 7%'),
 ('2027-09', '9 Sep: Shopee 9.9. 29 Sep: World Heart Day', 'Heart health screening'),
 ('2027-10', '10 Oct: World Mental Health Day, with Jeda. 28 Oct: Deepavali', 'Mental health talk or post with Jeda; check the 332 goal'),
 ('2027-11', '11 Nov: Shopee 11.11. 14 Nov: World Diabetes Day', 'Glucose checks'),
 ('2027-12', '12 Dec: Shopee 12.12', 'Year-end sale');
-- Who edits besides admin (Dr Aisyah is admin): login usernames.
INSERT INTO app_settings (key, value) VALUES ('marketing_editors', '["afifah"]') ON CONFLICT (key) DO NOTHING;
