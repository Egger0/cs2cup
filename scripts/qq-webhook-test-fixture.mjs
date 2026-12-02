import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

const localModule = source => ({
  url: `data:text/javascript,${encodeURIComponent(source)}`,
  shortCircuit: true,
})

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL?.endsWith('/app/api/qq/webhook/route.ts')) {
      if (specifier === 'next/server')
        return localModule('export class NextResponse extends Response {}')
      if (specifier === '@opennextjs/cloudflare')
        return localModule('export const getCloudflareContext = () => globalThis.qqFixture')
      if (specifier === '@/lib/cloudflare-bindings')
        return localModule(`
          export const cloudflareEnvironment = () => globalThis.qqFixture.env
          export const cloudflareBindings = () => ({ db: globalThis.qqFixture.db })
        `)
      if (
        [
          'schedule',
          'loadout-reach',
          'queries/public/matches',
          'queries/public/tournaments',
          'queries/participant-next-match',
        ].includes(specifier.slice('@/lib/'.length))
      )
        return localModule(`
          const unexpected = () => { throw new Error('Unexpected public query') }
          export const buildScheduleEntries = unexpected, loadoutDigest = unexpected,
            getMatches = unexpected, getPublicTeams = unexpected, getCurrentTournament = unexpected,
            accountNextMatchFromDatabase = unexpected
        `)
      if (specifier.startsWith('@/lib/'))
        return nextResolve(new URL(`../${specifier.slice(2)}.ts`, import.meta.url).href, context)
    }
    return nextResolve(specifier, context)
  },
})

export async function assertUnboundWebhookReplies({ db, database, group, member }) {
  const originalFetch = globalThis.fetch
  const { qqWebhookVerification } = await import('../lib/qq-bot.ts')
  const { POST } = await import('../app/api/qq/webhook/route.ts')
  const env = {
    QQ_BOT_APP_ID: 'test-app',
    QQ_BOT_APP_SECRET: 'test-webhook-secret',
    QQ_BOT_ALLOWED_GROUP_OPEN_ID: group,
  }
  const tasks = []
  const replies = []
  globalThis.qqFixture = { env, db, ctx: { waitUntil: task => tasks.push(task) } }
  globalThis.fetch = async (url, init) => {
    if (new URL(url).pathname.endsWith('/getAppAccessToken'))
      return Response.json({ access_token: 'test-access-token', expires_in: 60 })
    assert.equal(new URL(url).pathname, `/v2/groups/${group}/messages`)
    replies.push(JSON.parse(init.body).content)
    return Response.json({})
  }
  try {
    for (const content of [
      '/签到',
      '/我的赛程',
      '/我的报名',
      '/星尘',
      '/星尘竞猜 240 A 11',
      '/解绑',
      '/绑定 Reviewer.User',
    ]) {
      const body = JSON.stringify({
        id: 'test-event',
        t: 'GROUP_AT_MESSAGE_CREATE',
        d: {
          id: 'test-message',
          group_openid: group,
          content,
          author: { member_openid: member },
        },
      })
      const timestamp = String(Date.now())
      const { signature } = qqWebhookVerification(
        { d: { plain_token: body, event_ts: timestamp } },
        env.QQ_BOT_APP_SECRET,
      )
      const response = await POST(
        new Request('https://local.test/api/qq/webhook', {
          method: 'POST',
          body,
          headers: {
            'x-bot-appid': env.QQ_BOT_APP_ID,
            'x-signature-timestamp': timestamp,
            'x-signature-ed25519': signature,
          },
        }),
      )
      assert.equal(response.status, 204)
      await tasks.pop()
      if (content.startsWith('/绑定')) assert.match(replies.pop(), /首次绑定请登录官网/)
      else assert.equal(replies.pop(), '请先发送“/绑定 你的用户名”。', content)
    }
    assert.equal(
      database.prepare('SELECT 1 FROM qq_account_link WHERE member_openid = ?').get(member),
      undefined,
    )
  } finally {
    globalThis.fetch = originalFetch
    delete globalThis.qqFixture
  }
}
