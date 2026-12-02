import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

const dataModule = code => `data:text/javascript,${encodeURIComponent(code)}`
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'server-only') return { url: dataModule('export {}'), shortCircuit: true }
    return nextResolve(specifier, context)
  },
})

const {
  qqBotConfig,
  qqCommand,
  deferQqWebhookEvent,
  qqGroupMemberAdd,
  qqGroupMessage,
  qqWebhookVerification,
  sendQqGroupMessage,
  verifyQqWebhookSignature,
} = await import('../lib/qq-bot.ts')
const { syncQqGroupCommandPanel } = await import('../lib/qq-command-panel.ts')

assert.deepEqual(qqBotConfig({ QQ_BOT_APP_ID: 'app', QQ_BOT_APP_SECRET: 'secret' }), {
  appId: 'app',
  appSecret: 'secret',
  allowedGroupOpenId: null,
})
assert.deepEqual(
  qqWebhookVerification({ d: { plain_token: 'token', event_ts: 1_725_442_341 } }, 'test-secret'),
  qqWebhookVerification({ d: { plain_token: 'token', event_ts: '1725442341' } }, 'test-secret'),
)

assert.deepEqual(qqCommand(' <@!robot> 签到 '), { kind: 'check_in' })
assert.deepEqual(qqCommand('签到排行'), { kind: 'leaderboard' })
assert.deepEqual(qqCommand('最近赛事'), { kind: 'current_tournament' })
assert.deepEqual(qqCommand(' <@!robot> /签到 '), { kind: 'check_in' })
assert.deepEqual(qqCommand('/签到排行'), { kind: 'leaderboard' })
assert.deepEqual(qqCommand('/最近赛事'), { kind: 'current_tournament' })
assert.deepEqual(qqCommand('<@!robot> /今日赛事'), { kind: 'today_pro_matches' })
assert.deepEqual(qqCommand('/我的赛程'), { kind: 'my_schedule' })
assert.deepEqual(qqCommand('/我的报名'), { kind: 'my_registrations' })
assert.deepEqual(qqCommand('/星尘'), { kind: 'stardust' })
assert.deepEqual(qqCommand('/赛程'), { kind: 'schedule' })
assert.deepEqual(qqCommand('/改枪码'), { kind: 'loadouts', query: '' })
assert.deepEqual(qqCommand(' <@!robot> 改枪码  m4 全面 '), { kind: 'loadouts', query: 'm4 全面' })
assert.equal(qqCommand('改枪码大全'), null)
assert.deepEqual(qqCommand('/绑定 Reviewer.User'), { kind: 'bind' })
assert.deepEqual(qqCommand('/解绑'), { kind: 'unbind' })
assert.equal(qqCommand('绑定 reviewer.user'), null)
assert.deepEqual(qqCommand('/绑定'), { kind: 'bind' })
assert.equal(qqCommand('签到啊'), null)
const background = []
const failures = []
deferQqWebhookEvent(
  { waitUntil: promise => background.push(promise) },
  Promise.reject(new Error('QQ unavailable')),
  (message, error) => failures.push({ message, error: error.message }),
)
await background[0]
assert.deepEqual(failures, [
  { message: '[qq-bot] event handling unavailable', error: 'QQ unavailable' },
])
assert.deepEqual(
  qqGroupMessage({
    id: 'event-1',
    t: 'GROUP_AT_MESSAGE_CREATE',
    d: {
      id: 'message-1',
      group_openid: 'group-1',
      content: '签到',
      author: { member_openid: 'member-1' },
    },
  }),
  {
    eventId: 'event-1',
    messageId: 'message-1',
    groupOpenId: 'group-1',
    memberOpenId: 'member-1',
    content: '签到',
  },
)
assert.equal(qqGroupMessage({ t: 'GROUP_MESSAGE_CREATE', d: {} }), null)
const fullGroupMessage = {
  id: 'full-event',
  t: 'GROUP_MESSAGE_CREATE',
  d: {
    id: 'full-message',
    group_openid: 'group-1',
    content: '<@bot> /今日赛事',
    author: { member_openid: 'member-1' },
    mentions: [{ member_openid: 'bot', is_you: true }],
  },
}
assert.equal(qqGroupMessage(fullGroupMessage)?.messageId, 'full-message')
assert.equal(
  qqGroupMessage({ ...fullGroupMessage, d: { ...fullGroupMessage.d, mentions: [] } }),
  null,
)
assert.equal(
  qqGroupMessage({
    ...fullGroupMessage,
    d: { ...fullGroupMessage.d, mentions: [{ member_openid: 'other-bot', is_you: false }] },
  }),
  null,
)
assert.equal(
  qqGroupMessage({
    ...fullGroupMessage,
    d: { ...fullGroupMessage.d, author: { ...fullGroupMessage.d.author, bot: true } },
  }),
  null,
)
assert.deepEqual(
  qqGroupMemberAdd({
    id: 'event-2',
    t: 'GROUP_MEMBER_ADD',
    d: {
      timestamp: 1_784_276_757,
      group_openid: 'group-1',
      member_openid: 'member-2',
    },
  }),
  {
    eventId: 'event-2',
    groupOpenId: 'group-1',
    memberOpenId: 'member-2',
  },
)
assert.equal(
  qqGroupMemberAdd({
    t: 'GROUP_MEMBER_ADD',
    d: { timestamp: 1_784_276_757, group_openid: 'group-1', member_openid: 'member-2' },
  })?.eventId,
  'GROUP_MEMBER_ADD:group-1:member-2:1784276757',
)
assert.deepEqual(
  qqGroupMemberAdd({
    id: 'outer-event-id',
    event_type: 'GROUP_MEMBER_ADD',
    timestamp: 1_784_276_757,
    group_openid: 'group-1',
    user_openid: 'member-2',
  }),
  {
    eventId: 'outer-event-id',
    groupOpenId: 'group-1',
    memberOpenId: 'member-2',
  },
)
assert.equal(qqGroupMemberAdd({ t: 'GROUP_MEMBER_REMOVE', d: {} }), null)
assert.equal(
  verifyQqWebhookSignature(
    new Headers({
      'x-signature-timestamp': String(Math.floor(Date.now() / 1000)),
      'x-signature-ed25519': '0'.repeat(128),
    }),
    '{}',
    'test-secret',
  ),
  false,
)

const originalFetch = globalThis.fetch
const requests = []
let panels = []
let panelDetail = { target_type: 'specific', group_openids: [], panel: {} }
let rejectUpdate = false
let stalePanel
globalThis.fetch = async (url, init = {}) => {
  requests.push({ url: String(url), init })
  if (String(url).endsWith('/getAppAccessToken')) {
    return new Response(JSON.stringify({ access_token: 'token', expires_in: 300 }))
  }
  const { origin, pathname } = new URL(url)
  assert.equal(
    origin,
    pathname.startsWith('/v2/panels') ? 'https://api.bot.qq.com' : 'https://api.sgroup.qq.com',
  )
  if (String(url).includes('/panels?scope=group'))
    return new Response(JSON.stringify({ records: panels }))
  if (String(url).endsWith('/panels') && init.method === 'POST') {
    const data = JSON.parse(init.body)
    panelDetail = {
      target_type: data.target_type,
      group_openids: data.group_openids,
      panel: data.panel,
    }
  }
  if (String(url).endsWith('/panels/panel-1')) {
    if (init.method === 'GET') {
      if (stalePanel) {
        const stale = stalePanel
        stalePanel = undefined
        return Response.json(stale)
      }
      const items = panelDetail.panel.items
      return Response.json(
        items
          ? {
              ...panelDetail,
              panel: {
                items: items.toReversed().map(item => ({ ...item, name: item.name.slice(1) })),
              },
            }
          : panelDetail,
      )
    }
    if (rejectUpdate) return Response.json({ err_code: 40030020 }, { status: 400 })
    stalePanel = structuredClone(panelDetail)
    panelDetail.panel = JSON.parse(init.body).panel
  }
  if (String(url).endsWith('/panels/panel-1/target')) {
    const { op, group_openids } = JSON.parse(init.body)
    if (op === 'add') panelDetail.group_openids.push(...group_openids)
    else
      panelDetail.group_openids = panelDetail.group_openids.filter(
        id => !group_openids.includes(id),
      )
  }
  return new Response(JSON.stringify({ panel_id: 'panel-1' }))
}
try {
  assert.equal(
    await syncQqGroupCommandPanel({
      appId: 'app',
      appSecret: 'secret',
      allowedGroupOpenId: 'group-1',
    }),
    'created',
  )
  assert.equal(panelDetail.panel.remark, 'nbt-qq-group-commands')
  const names = panelDetail.panel.items.map(item => item.name)
  assert.ok(names.length <= 20)
  for (const name of [
    '/签到',
    '/今日赛事',
    '/星尘竞猜',
    '/星尘榜',
    '/绑定 用户名',
    '/改枪码 武器',
  ]) {
    assert.ok(names.includes(name))
  }
  for (const name of ['/星尘绑定', '/竞猜', '/猜比分', '/榜单']) assert.ok(!names.includes(name))
  const width = value => [...value].reduce((n, char) => n + (char.codePointAt(0) < 128 ? 1 : 2), 0)
  for (const item of panelDetail.panel.items) {
    assert.ok(width(item.name) <= 14, item.name)
    assert.ok(width(item.desc) <= 30, item.desc)
  }
  assert.equal(requests.at(-1).init.method, 'GET')
  panels = [{ panel_id: 'panel-1', panel: { remark: 'nbt-qq-group-commands' } }]
  panelDetail = { target_type: 'specific', group_openids: ['old-group'], panel: {} }
  assert.equal(
    await syncQqGroupCommandPanel({
      appId: 'app',
      appSecret: 'secret',
      allowedGroupOpenId: 'group-1',
    }),
    'updated',
  )
  assert.ok(
    requests.some(
      request =>
        request.url.endsWith('/panels/panel-1/target') &&
        request.init.body === JSON.stringify({ op: 'add', group_openids: ['group-1'] }),
    ),
  )
  assert.ok(
    requests.some(
      request =>
        request.url.endsWith('/panels/panel-1/target') &&
        request.init.body === JSON.stringify({ op: 'del', group_openids: ['old-group'] }),
    ),
  )
  assert.deepEqual(panelDetail.group_openids, ['group-1'])
  assert.deepEqual(
    panelDetail.panel.items.map(item => item.name),
    names,
  )
  const before = requests.length
  assert.equal(
    await syncQqGroupCommandPanel({
      appId: 'app',
      appSecret: 'secret',
      allowedGroupOpenId: 'group-1',
    }),
    'updated',
  )
  assert.ok(requests.slice(before).every(request => request.init.method === 'GET'))
  rejectUpdate = true
  panelDetail.panel.items = []
  await assert.rejects(
    syncQqGroupCommandPanel({ appId: 'app', appSecret: 'secret', allowedGroupOpenId: 'group-1' }),
    { code: 40030020, status: 400 },
  )
  await sendQqGroupMessage(
    { appId: 'app', appSecret: 'secret' },
    'group-1',
    '早安，宁理电竞社！今天记得签到哦',
  )
  assert.deepEqual(JSON.parse(requests.at(-1).init.body), {
    content: '早安，宁理电竞社！今天记得签到哦',
    msg_type: 0,
  })
} finally {
  globalThis.fetch = originalFetch
}

console.log('QQ bot command tests passed')
