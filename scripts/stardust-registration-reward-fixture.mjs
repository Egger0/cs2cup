import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { migrationFiles } from './sqlite-fixture.mjs'

export async function assertStardustRegistrationReward() {
  const database = new DatabaseSync(':memory:')
  const migration = '0073_stardust_registration_reward.sql'
  const readMigration = file =>
    readFile(new URL(`../cloudflare/d1/${file}`, import.meta.url), 'utf8')
  try {
    for (const file of await migrationFiles()) {
      if (file === migration) break
      database.exec(await readMigration(file))
    }
    const historical = 'H'.repeat(43)
    const registered = 'R'.repeat(43)
    const insert = database.prepare(
      `INSERT INTO identity_account
         (id, webauthn_user_handle, display_name, status, verification_state, created_at, updated_at)
       VALUES (?, ?, 'Registration fixture', 'active', 'legacy_unverified', 1, 1)`,
    )
    const balance = id =>
      database.prepare('SELECT balance FROM stardust_balance WHERE account_id = ?').get(id)?.balance
    insert.run(historical, historical)
    database
      .prepare("INSERT INTO stardust_adjustment VALUES ('prior', ?, 25, 'Fixture', 1)")
      .run(historical)

    const sql = await readMigration(migration)
    database.exec(sql)
    assert.equal(balance(historical), 313)
    database.exec('BEGIN IMMEDIATE')
    insert.run(registered, registered)
    assert.equal(balance(registered), 288)
    database.exec('ROLLBACK')
    assert.equal(balance(registered), undefined)
    insert.run(registered, registered)
    database.exec(sql)
    assert.equal(balance(historical), 313)
    assert.equal(balance(registered), 288)
    assert.equal(
      database
        .prepare("SELECT count(*) AS count FROM stardust_adjustment WHERE reason = '注册奖励'")
        .get().count,
      2,
    )
    assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), [])
  } finally {
    database.close()
  }
}
