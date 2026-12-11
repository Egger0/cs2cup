import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

const localModule = source => ({
  url: `data:text/javascript,${encodeURIComponent(source)}`,
  shortCircuit: true,
})

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL?.endsWith('/lib/qq-club-commands.ts')) {
      if (specifier === './loadout-reach.ts')
        return localModule("export const loadoutDigest = async () => '改枪码查询结果'")
      if (specifier === './queries/public/tournaments.ts')
        return localModule('export const getCurrentTournament = async () => null')
    }
    if (context.parentURL?.includes('/app/api/qq/')) {
      if (specifier === 'next/server')
        return localModule('export class NextResponse extends Response {}')
      if (specifier === '@opennextjs/cloudflare')
        return localModule('export const getCloudflareContext = () => globalThis.qqFixture')
      if (specifier === '@/lib/cloudflare-bindings')
        return localModule(`
          export const cloudflareEnvironment = () => globalThis.qqFixture.env
          export const cloudflareBindings = () => ({ db: globalThis.qqFixture.db })
        `)
      if (specifier.startsWith('@/lib/'))
        return nextResolve(new URL(`../${specifier.slice(2)}.ts`, import.meta.url).href, context)
    }
    return nextResolve(specifier, context)
  },
})

export async function assertQqClubService({ clubPost, env, group, member }) {
  const club = data =>
    clubPost(
      new Request('https://local.test/api/qq/club-service', {
        method: 'POST',
        headers: { 'QQ-CLUB-SERVICE-CALL': 'true' },
        body: JSON.stringify({ group, ...data }),
      }),
    )
  const receipt = { action: 'claim', id: 'split-test-receipt' }
  assert.equal((await club(receipt)).status, 404)
  env.QQ_CLUB_SERVICE_CALL = true
  assert.equal((await club({ ...receipt, group: 'other' })).status, 403)
  assert.equal((await club(receipt)).status, 204)
  assert.equal((await club(receipt)).status, 409)
  assert.equal(
    (await club({ action: 'command', member, command: { kind: 'check_in' } })).status,
    200,
  )
  assert.match(
    await (await club({ action: 'command', member, command: { kind: 'stardust' } })).text(),
    /请先发送/,
  )
  assert.equal((await club({ action: 'command', member, content: '/签到' })).status, 400)
  assert.equal((await club({ action: 'command', member, command: { kind: 'help' } })).status, 400)
  assert.equal(
    (
      await club({
        action: 'command',
        member,
        command: { kind: 'pro_stardust_pick', matchId: 240, winnerSide: 'C', stake: 50 },
      })
    ).status,
    400,
  )
  assert.equal((await club({ action: 'today' })).status, 200)
  delete env.QQ_CLUB_SERVICE_CALL
}

export function requestQqClub(clubPost, payload, accept) {
  return clubPost(
    new Request('https://local.test/api/qq/club-service', {
      method: 'POST',
      headers: accept ? { accept } : {},
      body: JSON.stringify(payload),
    }),
  )
}

export async function assertQqChatActivity({ clubPost, env, group, member }) {
  const club = data =>
    clubPost(
      new Request('https://local.test/api/qq/club-service', {
        method: 'POST',
        body: JSON.stringify({ group, member, ...data }),
      }),
    )
  const query = async () =>
    (await club({ action: 'command', command: { kind: 'stardust' } })).text()
  const midnight = Date.parse('2026-12-10T00:00:00+08:00')
  const reward = (i, options) =>
    club({
      action: 'chat-reward',
      id: `chat-${i}`,
      contentHash: i.toString(16).padStart(64, '0'),
      sentAt: midnight - 1,
      ...options,
    })
  const originalNow = Date.now
  env.QQ_CLUB_SERVICE_CALL = true
  Date.now = () => midnight - 1
  try {
    const before = Number((await query()).match(/我的星尘：(\d+)/)?.[1])
    assert.equal((await reward(0, { contentHash: 'not-a-hash' })).status, 400)
    assert.equal((await reward(0, { member: 'unbound' })).status, 204)
    assert.equal((await reward(1)).status, 204)
    assert.equal((await reward(1)).status, 204)
    assert.equal((await reward(1, { id: 'copied-content' })).status, 204)
    assert.match(await query(), /今日发言奖励：5 \/ 100 星尘（1 \/ 20 条）/)
    const batch = await Promise.all(Array.from({ length: 22 }, (_, index) => reward(index + 2)))
    assert.ok(batch.every(response => response.status === 204))
    const capped = await query()
    assert.match(capped, /今日发言奖励：100 \/ 100 星尘（20 \/ 20 条）/)
    assert.ok(capped.startsWith(`我的星尘：${before + 100}\n`))

    Date.now = () => midnight
    assert.match(await query(), /今日发言奖励：0 \/ 100 星尘（0 \/ 20 条）/)
    await reward(1, { id: 'next-day-same-content', sentAt: midnight })
    assert.match(await query(), /今日发言奖励：5 \/ 100 星尘（1 \/ 20 条）/)
  } finally {
    Date.now = originalNow
    delete env.QQ_CLUB_SERVICE_CALL
  }
}
