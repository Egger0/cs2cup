import assert from 'node:assert/strict'

export function signedWebhookDispatch({ POST, env, qqWebhookVerification, tasks, replies }) {
  return async event => {
    const body = JSON.stringify(event)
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
    return replies.pop()
  }
}

export async function assertQqHelpMenu({ send, dispatch, group, member, acks, reject }) {
  const menu = await send('/帮助', 'help-message', { eventType: 'GROUP_MESSAGE_CREATE' })
  assert.equal(menu.msg_type, 2)
  assert.equal(menu.msg_id, 'help-message')
  assert.match(menu.markdown.content, /蛋酥功能菜单/)
  const buttons = menu.keyboard.content.rows.flatMap(row => row.buttons)
  assert.deepEqual(
    buttons.map(button => button.render_data.label),
    ['签到与星尘', '职业赛事', 'KOOK 语音', '三角洲改枪码', '前往官网注册', 'KOOK 频道'],
  )
  const links = menu.keyboard.content.rows[2].buttons
  assert.deepEqual(
    links.map(({ action }) => [action.type, action.permission.type, action.data]),
    [
      [0, 2, 'https://cn.nbtesportsclub.online/register'],
      [0, 2, 'https://kook.vip/aifTYw'],
    ],
  )
  const data = buttons[1].action.data
  assert.equal(buttons[1].action.type, 1)
  const event = {
    id: 'INTERACTION_CREATE:test-help-click',
    t: 'INTERACTION_CREATE',
    d: {
      id: 'test-help-click',
      type: 11,
      chat_type: 1,
      group_openid: group,
      group_member_openid: member,
      data: { type: 11, resolved: { button_data: data } },
    },
  }
  const page = await dispatch(event)
  assert.deepEqual(acks, [
    { path: '/interactions/test-help-click', method: 'PUT', payload: { code: 0 } },
  ])
  assert.equal(page.event_id, 'INTERACTION_CREATE:test-help-click')
  assert.match(page.markdown.content, /## 职业赛事/)
  assert.ok(page.markdown.content.includes(encodeURIComponent('/今日赛事')))
  assert.equal(page.keyboard.content.rows[0].buttons[0].action.data, 'help:main')
  assert.equal(await dispatch(event), undefined)
  assert.equal(
    await dispatch({ ...event, d: { ...event.d, id: 'wrong-group', group_openid: 'other' } }),
    undefined,
  )
  assert.equal(
    await dispatch({
      ...event,
      d: { ...event.d, id: 'unrelated-button', data: { resolved: { button_data: 'help:other' } } },
    }),
    undefined,
  )
  assert.equal(acks.length, 1)
  reject()
  const fallback = await send('/帮助', 'keyboard-unavailable')
  assert.equal(fallback.msg_type, 0)
  assert.match(fallback.content, /\/今日赛事/)
  for (const { action } of links) assert.ok(fallback.content.includes(action.data))
}
