import assert from 'node:assert/strict'
import { createMigratedDatabase } from './sqlite-fixture.mjs'
import { qqCommand } from '../lib/qq-bot.ts'
import {
  qqScoreBoard,
  qqScorePickList,
  readScorePick,
  recordQqScorePick,
  sendQqScoreResults,
} from '../lib/qq-score-picks.ts'

assert.deepEqual(qqCommand('<@bot> /猜比分 #10 2：1'), {
  kind: 'score_pick',
  matchId: 10,
  scoreA: 2,
  scoreB: 1,
})
assert.equal(qqCommand('/竞猜').kind, 'score_pick_list')
assert.equal(qqCommand('/猜比分 10 2-1').kind, 'score_pick_help')
assert.deepEqual(qqCommand('/榜单'), { kind: 'score_board', matchId: null })

const sqlite = await createMigratedDatabase()
const database = {
  prepare(query) {
    const statement = sqlite.prepare(query)
    return {
      bind(...values) {
        return {
          async all() {
            return { results: statement.all(...values) }
          },
          async first() {
            return statement.get(...values) ?? null
          },
          async run() {
            return statement.run(...values)
          },
        }
      },
    }
  },
}
const realFetch = globalThis.fetch
const group = 'group1'
const playerA = 'A'.repeat(43)
const playerB = 'B'.repeat(43)
const now = Date.parse('2026-12-01T10:00:00Z')
const config = { appId: 'app', appSecret: 'secret' }
const sent = []
let failed = false
globalThis.fetch = async (url, options) => {
  if (String(url).endsWith('/getAppAccessToken')) {
    return Response.json({ access_token: 'test-token', expires_in: 300 })
  }
  assert.match(String(url), /\/groups\/group1\/messages$/)
  if (failed) return new Response(null, { status: 429 })
  const body = JSON.parse(options.body)
  assert.equal(body.msg_id, undefined)
  sent.push(body.content)
  return Response.json({ id: String(sent.length) })
}

try {
  sqlite.exec(`
    INSERT INTO game (id, slug, name) VALUES (1, 'cs2', 'CS2');
    INSERT INTO tournament (id, slug, title, game_id, season, edition, status, team_cap)
    VALUES (1, 'cup', 'Cup', 1, '2026', 1, 'running', 4);
    INSERT INTO team (id, tournament_id, name, tag, captain, contact, status)
    VALUES (1, 1, 'Alpha', 'A', 'a', '', 'approved'), (2, 1, 'Bravo', 'B', 'b', '', 'approved');
    INSERT INTO match (id, tournament_id, round, slot, round_label, best_of, team_a_id, team_b_id, scheduled_at)
    VALUES (10, 1, 1, 1, 'Final', 3, 1, 2, '2026-12-01T11:00:00Z');
  `)
  const addAccount = sqlite.prepare(`
    INSERT INTO identity_account (id, webauthn_user_handle, display_name, status, verification_state)
    VALUES (?, ?, ?, 'active', 'verified')
  `)
  addAccount.run(playerA, playerA, 'Alpha fan')
  addAccount.run(playerB, playerB, 'Bravo fan')

  const pick = (accountId, messageId, scoreA, scoreB, time = now) =>
    recordQqScorePick(
      database,
      { groupOpenId: group, accountId, messageId, matchId: 10, scoreA, scoreB },
      time,
    ).then(result => result.message)
  assert.match(await qqScorePickList(database, now), /#10.*A vs B/)
  assert.match(await pick(playerA, 'invalid', 3, 1), /比分不符合/)
  assert.match(await pick(playerA, 'old', 2, 0), /已记录/)
  const web = {
    groupOpenId: group,
    accountId: playerA,
    messageId: 'web:uuid',
    matchId: 10,
    scoreA: 2,
    scoreB: 1,
  }
  assert.equal((await recordQqScorePick(database, { ...web, teamA: 2, teamB: 1 }, now)).ok, false)
  assert.equal((await recordQqScorePick(database, { ...web, teamA: 1, teamB: 2 }, now)).ok, true)
  assert.equal((await readScorePick(database, group, 10, playerA, now)).scoreB, 1)
  assert.equal((await readScorePick(database, group, 10, null, now)).scoreA, null)
  assert.match(await pick(playerA, 'old', 2, 0), /已记录/)
  assert.match(await pick(playerB, 'other', 2, 0), /已记录/)
  assert.match(await pick(playerB, 'closed', 1, 2, now + 3600000), /已截止/)
  assert.equal(await qqScoreBoard(database, group, 10), null)

  sqlite.exec('UPDATE match SET score_a = 1, score_b = 0 WHERE id = 10')
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM qq_score_result_delivery').get().n, 0)
  sqlite.exec('UPDATE match SET score_a = 2, score_b = 1, winner_team_id = 1 WHERE id = 10')
  const board = await qqScoreBoard(database, group, null)
  const closed = await readScorePick(database, group, 10, playerA, now)
  assert.equal(closed.open, 0)
  assert.equal(closed.scoreA, 2)
  assert.match(board, /Alpha fan · 3 分/)
  assert.match(board, /Bravo fan · 1 分/)
  assert.equal(await qqScoreBoard(database, 'another-group', 10), null)

  failed = true
  await sendQqScoreResults(config, database, group, now)
  failed = false
  await sendQqScoreResults(config, database, group, now)
  assert.equal(sent.length, 0)
  await sendQqScoreResults(config, database, group, now + 15 * 60_000)
  assert.deepEqual(sent, [board])
  sqlite.exec('UPDATE match SET score_a = 2, score_b = 1, winner_team_id = 1 WHERE id = 10')
  await sendQqScoreResults(config, database, group, now + 30 * 60_000)
  assert.equal(sent.length, 1)

  sqlite.exec('UPDATE match SET score_a = 2, score_b = 0 WHERE id = 10')
  await sendQqScoreResults(config, database, group, now + 30 * 60_000)
  assert.equal(sent.length, 2)
  assert.match(sent[1], /^赛果更正/)
  assert.match(sent[1], /Bravo fan · 3 分/)
} finally {
  globalThis.fetch = realFetch
  sqlite.close()
}
console.log('QQ score pick tests passed')
