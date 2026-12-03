import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { siteDayKey } from '../lib/datetime.ts'
import { saveProFixtureSnapshot } from '../lib/pro-fixtures.ts'
import { assertQqHelpMenu, signedWebhookDispatch } from './qq-help-menu-fixture.mjs'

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
      if (specifier === '@/lib/loadout-reach')
        return localModule("export const loadoutDigest = async () => '改枪码查询结果'")
      if (specifier === '@/lib/queries/public/tournaments')
        return localModule('export const getCurrentTournament = async () => null')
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
  const uploads = []
  const attempts = []
  const acks = []
  let rejectKeyboard = false
  let directError
  let kook = 'occupied'
  const originalNow = Date.now
  const dispatch = signedWebhookDispatch({ POST, env, qqWebhookVerification, tasks, replies })
  globalThis.qqFixture = { env, db, ctx: { waitUntil: task => tasks.push(task) } }
  globalThis.fetch = async (url, init) => {
    const target = new URL(url)
    if (target.hostname === 'www.kookapp.cn') {
      assert.equal(init.headers.Authorization, 'Bot test-kook-token')
      if (kook === 'unavailable') return new Response(null, { status: 429 })
      if (target.pathname.endsWith('/channel/list')) {
        assert.equal(target.searchParams.get('guild_id'), '3715592670073195')
        const id = target.searchParams.get('page')
        return Response.json({
          code: 0,
          data: {
            items: [{ id, name: id === '1' ? '训练 <A>' : '空房', type: 2, is_category: false }],
            meta: { page_total: 2 },
          },
        })
      }
      assert.equal(target.pathname, '/api/v3/channel/user-list')
      const present = kook === 'occupied' && target.searchParams.get('channel_id') === '1'
      return Response.json({
        code: 0,
        data: present
          ? [
              { id: '1', nickname: '小明 & 队友' },
              { id: '2', username: '小王' },
            ]
          : [],
      })
    }
    if (target.pathname.endsWith('/getAppAccessToken'))
      return Response.json({ access_token: 'test-access-token', expires_in: 60 })
    const path = new URL(url).pathname
    const payload = JSON.parse(init.body)
    if (path.startsWith('/interactions/')) {
      acks.push({ path, method: init.method, payload })
      return Response.json({})
    }
    if (path === `/v2/groups/${group}/files`) {
      uploads.push(payload)
      if (payload.srv_send_msg) {
        if (directError) return Response.json({ err_code: directError }, { status: 400 })
        replies.push(payload)
        return Response.json({ id: 'test-image-message' })
      }
      return Response.json({ file_info: 'test-file-info' })
    }
    assert.equal(path, `/v2/groups/${group}/messages`)
    attempts.push(payload)
    if (rejectKeyboard && payload.keyboard)
      return Response.json({ err_code: 40034029 }, { status: 400 })
    if (directError && !payload.msg_id)
      return Response.json({ err_code: directError }, { status: 400 })
    replies.push(payload)
    return Response.json({})
  }
  let sequence = 0
  async function send(
    content,
    messageId = `test-message-${++sequence}`,
    { eventType = 'GROUP_AT_MESSAGE_CREATE', mentions } = {},
  ) {
    return dispatch({
      id: eventType === 'GROUP_AT_MESSAGE_CREATE' ? 'test-event' : undefined,
      t: eventType,
      d: {
        id: messageId,
        group_openid: group,
        content,
        author: { member_openid: member },
        mentions,
      },
    })
  }
  try {
    await assertQqHelpMenu({
      send,
      dispatch,
      group,
      member,
      acks,
      reject: () => (rejectKeyboard = true),
    })
    rejectKeyboard = false
    for (const content of ['/我的赛程', '/星尘榜', '/星尘榜 240', '/赛程', '/我的报名']) {
      assert.equal(await send(`<@bot> ${content}`), undefined, content)
      assert.equal(await send(content, undefined, { eventType: 'GROUP_MESSAGE_CREATE' }), undefined)
    }
    for (const content of ['/签到', '/星尘', '/星尘竞猜 240 A 11', '/解绑']) {
      const messageId = `personal-${++sequence}`
      const reply = await send(content, messageId)
      assert.equal(reply.msg_id, messageId, content)
      assert.equal(reply.msg_seq, 1, content)
      assert.equal(reply.content, '请先发送“/绑定 你的用户名”。', content)
    }
    assert.equal(
      database.prepare('SELECT 1 FROM qq_account_link WHERE member_openid = ?').get(member),
      undefined,
    )
    assert.match((await send('/绑定 no-such-username')).content, /该用户名未注册/)
    assert.match(
      (await send('/绑定 Reviewer.User', undefined, { eventType: 'GROUP_MESSAGE_CREATE' })).content,
      /绑定成功/,
    )
    assert.match((await send('/绑定 Reviewer.User')).content, /这个 QQ 已绑定/)
    assert.match((await send('/签到')).content, /签到成功/)
    assert.match((await send('/星尘')).content, /我的星尘/)
    assert.notEqual((await send('/星尘竞猜 240 A 11')).content, '请先发送“/绑定 你的用户名”。')
    assert.match((await send('/解绑')).content, /已解除当前 QQ 的网站账号绑定/)
    for (const command of ['/签到排行', '/最近赛事', '/改枪码 m4', '/星尘竞猜']) {
      const reply = await send(command)
      assert.ok(reply.content, command)
      assert.deepEqual(reply, { msg_type: 0, content: reply.content }, command)
    }
    assert.deepEqual(await send('/今日赛事'), {
      msg_type: 0,
      content: '职业赛程正在等待首次同步。',
    })
    const now = Date.now()
    const day = siteDayKey(now)
    const midnight = Date.parse(`${day}T00:00:00+08:00`)
    const fixture = {
      external_id: 75,
      tier: 's',
      league: 'PGL Major',
      series: 'Singapore 2026',
      tournament: 'Playoffs',
      scheduled_at: new Date(midnight).toISOString(),
      best_of: 3,
      teams: [
        {
          id: 1,
          name: 'A & B',
          image_url: 'https://cdn-api.pandascore.co/images/team/image/1/logo.png',
        },
        { id: 2, name: 'Bravo' },
      ],
      status: 'finished',
      score: [2, 1],
    }
    await saveProFixtureSnapshot(db, {
      syncedAt: now,
      fixtures: [
        {
          ...fixture,
          external_id: 74,
          scheduled_at: new Date(midnight - 60_000).toISOString(),
          league: 'Previous day',
        },
        fixture,
        {
          ...fixture,
          external_id: 76,
          scheduled_at: new Date(midnight + 60_000).toISOString(),
          status: 'running',
          score: [1, 0],
        },
      ],
    })
    const png =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jFioAAAAASUVORK5CYII='
    let renders = 0
    env.ASSETS = {
      fetch(request) {
        assert.equal(new URL(request.url).pathname, '/fonts/noto-serif-sc-display.woff2')
        return new Response('test-font')
      },
    }
    env.BROWSER = {
      quickAction(action, options) {
        renders++
        assert.equal(action, 'screenshot')
        assert.equal(options.screenshotOptions.fullPage, true)
        assert.ok(options.html.includes(day))
        assert.match(options.html, /data:font\/woff2;base64,dGVzdC1mb250/)
        assert.equal(options.html.match(/<h2>PGL 新加坡 Major 2026 · 淘汰赛<\/h2>/g)?.length, 1)
        assert.equal(options.html.match(/class="match"/g)?.length, 2)
        assert.match(options.html, /已完赛/)
        assert.match(options.html, /2 : 1/)
        assert.match(options.html, /A &amp; B/)
        assert.match(options.html, /\/api\/pro-fixtures\/logos\/1\/[a-f0-9]{16}/)
        assert.doesNotMatch(options.html, /Previous day/)
        return new Response(Buffer.from(png, 'base64'), {
          headers: { 'content-type': 'image/png' },
        })
      },
    }
    const directImage = {
      file_type: 1,
      file_name: 'cs2-today.png',
      file_data: png,
      srv_send_msg: true,
    }
    const fullMode = { eventType: 'GROUP_MESSAGE_CREATE' }
    assert.equal(await send('今日赛事', 'ignored-ordinary-chat', fullMode), undefined)
    const bareLegacy = await send('/签到排行', 'bare-leaderboard', fullMode)
    assert.ok(bareLegacy?.content)
    assert.equal(bareLegacy.msg_id, undefined)
    const textAttempts = attempts.length
    assert.deepEqual(await send('/今日赛事', 'daily-fixtures-full', fullMode), directImage)
    assert.equal(await send('<@bot> /今日赛事', 'daily-fixtures-full'), undefined)
    assert.deepEqual(await send('<@bot> /今日赛事', 'daily-fixtures-at'), directImage)
    assert.deepEqual(uploads.splice(0), [directImage, directImage])
    assert.equal(attempts.length, textAttempts)
    directError = 40034105
    const quotedImage = {
      msg_type: 7,
      media: { file_info: 'test-file-info' },
      msg_id: 'daily-fixtures-denied',
      msg_seq: 1,
    }
    assert.deepEqual(await send('/今日赛事', 'daily-fixtures-denied'), quotedImage)
    assert.deepEqual(attempts.slice(textAttempts), [quotedImage])
    assert.deepEqual(uploads.splice(0), [directImage, { ...directImage, srv_send_msg: false }])
    assert.equal(renders, 1)
    directError = 40034100
    const fallbackText = await send('/签到排行', 'leaderboard-limited')
    const directText = { msg_type: 0, content: fallbackText.content }
    assert.deepEqual(fallbackText, { ...directText, msg_id: 'leaderboard-limited', msg_seq: 1 })
    assert.deepEqual(attempts.slice(-2), [directText, fallbackText])

    directError = undefined
    env.KOOK_BOT_TOKEN = 'test-kook-token'
    env.BROWSER = {
      quickAction(_, { html }) {
        if (kook === 'occupied') {
          assert.match(html, /2 人在线.*1 个活跃频道/)
          assert.match(html, /训练 &lt;A&gt;/)
          assert.match(html, /小明 &amp; 队友/)
        } else {
          assert.match(html, /当前没有人在语音频道/)
        }
        return new Response(Buffer.from(png, 'base64'), {
          headers: { 'content-type': 'image/png' },
        })
      },
    }
    const kookImage = { ...directImage, file_name: 'kook-voice.png' }
    assert.deepEqual(await send('/kook', 'kook-active', fullMode), kookImage)
    kook = 'empty'
    Date.now = () => originalNow() + 30_000
    assert.deepEqual(await send('/kook', 'kook-empty'), kookImage)
    kook = 'unavailable'
    Date.now = () => originalNow() + 60_000
    assert.match((await send('/kook', 'kook-outage')).content, /暂时查不到/)
  } finally {
    Date.now = originalNow
    globalThis.fetch = originalFetch
    delete globalThis.qqFixture
  }
}
