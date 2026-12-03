import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { migrationFiles } from './sqlite-fixture.mjs'

export async function assertStardustStakesMigration() {
  const database = new DatabaseSync(':memory:')
  const migration = '0066_pro_stardust_balance_stakes.sql'
  const readMigration = name =>
    readFile(new URL('../cloudflare/d1/' + name, import.meta.url), 'utf8')
  try {
    for (const file of await migrationFiles()) {
      if (file === migration) break
      database.exec(await readMigration(file))
    }
    const guard = database
      .prepare("SELECT sql FROM sqlite_schema WHERE name = 'pro_stardust_pick_guard'")
      .get().sql
    database
      .prepare(
        `INSERT INTO identity_account
          (id, webauthn_user_handle, display_name, status, verification_state, created_at, updated_at)
         VALUES (?, ?, 'Fixture', 'active', 'verified', 1, 1)`,
      )
      .run('A'.repeat(43), '1'.repeat(43))
    database.exec(`
      INSERT INTO pro_stardust_match
        (id, event_id, event, team_a_id, team_b_id, team_a, team_b, best_of, closes_at, settled_at, score_a, score_b)
      VALUES
        (501, 'event', 'Fixture', 'a', 'b', 'Alpha', 'Bravo', 3, 1000, NULL, NULL, NULL),
        (502, 'event', 'Fixture', 'a', 'b', 'Alpha', 'Bravo', 3, 1000, 3000, 2, 1);
      DROP TRIGGER pro_stardust_pick_guard;
      INSERT INTO pro_stardust_pick
        (match_id, account_id, score_a, score_b, stake, placed_at, payout, winner_side)
      SELECT 501, id, 0, 0, 60, 500, NULL, 'A' FROM identity_account
      UNION ALL
      SELECT 502, id, 2, 1, 25, 450, 35, NULL FROM identity_account;
      INSERT INTO pro_stardust_delivery (match_id, attempts, next_attempt_at) VALUES (502, 1, 4000);
    `)
    database.exec(guard)
    const picks = () => database.prepare('SELECT * FROM pro_stardust_pick ORDER BY match_id').all()
    const balances = () => database.prepare('SELECT * FROM stardust_balance').all()
    const pending = () => database.prepare('SELECT * FROM pro_stardust_delivery').all()
    const before = [picks(), balances(), pending()]

    database.exec('BEGIN IMMEDIATE')
    database.exec(await readMigration(migration))
    database.exec('COMMIT')

    assert.deepEqual([picks(), balances(), pending()], before)
    database.exec(await readMigration('0067_pro_stardust_pinnacle.sql'))
    assert.deepEqual(
      picks().map(row => row.odds_milli),
      [2000, 2000],
    )
    assert.deepEqual([balances(), pending()], before.slice(1))
    assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), [])
    database.exec(
      'UPDATE pro_stardust_match SET settled_at = 3100, score_a = 2, score_b = 0 WHERE id = 501',
    )
    assert.equal(picks()[0].payout, 120)
    assert.equal(pending().length, 2)
  } finally {
    database.close()
  }
}
