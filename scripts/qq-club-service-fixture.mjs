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
  assert.equal((await club({ action: 'command', member, content: '/签到' })).status, 200)
  assert.match(
    await (await club({ action: 'command', member, content: '/星尘' })).text(),
    /请先发送/,
  )
  assert.equal((await club({ action: 'command', member, content: '/帮助' })).status, 400)
  assert.equal((await club({ action: 'today' })).status, 200)
  delete env.QQ_CLUB_SERVICE_CALL
}
