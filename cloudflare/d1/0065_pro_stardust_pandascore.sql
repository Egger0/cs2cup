ALTER TABLE pro_stardust_match ADD COLUMN pandascore_id INTEGER
  CHECK (pandascore_id IS NULL OR pandascore_id > 0);

CREATE UNIQUE INDEX pro_stardust_pandascore_match
ON pro_stardust_match(pandascore_id) WHERE pandascore_id IS NOT NULL;
