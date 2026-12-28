import assert from 'node:assert/strict'
import { handleQqAnnounce } from '../lib/qq-announce.ts'
import { createMigratedDatabase, d1Adapter } from './sqlite-fixture.mjs'

export async function assertQqAnnounceImage() {
  const sqlite = await createMigratedDatabase()
  const database = d1Adapter(sqlite)
  const now = Date.parse('2026-12-28T12:00:00+08:00')
  const token = 'secret-muse-announce-image-token-2026'
  const groupOpenId = 'GROUP_OPEN_ID_001'
  const authHeaders = { authorization: `Bearer ${token}` }
  const posterUrl = 'https://cn.nbtesportsclub.online/posters/spring-cup.png'

  const post = body =>
    new Request('https://cn.nbtesportsclub.online/api/qq/announce', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...authHeaders },
      body: JSON.stringify(body),
    })

  const events = []
  let textCount = 0
  let imageCount = 0
  let failImage = false

  const delivery = {
    async sendGroupMessage(group, content) {
      textCount += 1
      events.push({ kind: 'text', group, content })
      return {
        messageId: `text-${textCount}`,
        timestamp: String(1798430400 + textCount),
      }
    },
    async sendGroupImage(group, imageUrl) {
      events.push({ kind: 'image', group, imageUrl })
      if (failImage) throw new Error('QQ media upload internal detail')
      imageCount += 1
      return {
        messageId: `img-${imageCount}`,
        timestamp: String(1798430500 + imageCount),
      }
    },
  }

  const options = (offsetMs = 0) => ({
    database,
    delivery,
    groupOpenId,
    token,
    now: now + offsetMs,
  })

  try {
    for (const imageUrl of [
      'http://cn.nbtesportsclub.online/poster.png',
      'not-a-url',
      '',
      '   ',
      null,
      42,
      'https://cn.nbtesportsclub.online/a b.png',
      `https://cn.nbtesportsclub.online/${'a'.repeat(2020)}`,
    ]) {
      const rejected = await handleQqAnnounce(
        post({ key: 'muse-announce:2026-12-28:bad-img', content: '海报通知', imageUrl }),
        options(),
      )
      assert.equal(rejected.status, 400)
    }
    assert.equal(events.length, 0)

    const textOnly = await handleQqAnnounce(
      post({ key: 'muse-announce:2026-12-28:text-only', content: '纯文字通知' }),
      options(1000),
    )
    assert.equal(textOnly.status, 200)
    const textOnlyJson = await textOnly.json()
    assert.deepEqual(textOnlyJson, {
      sent: true,
      messageId: 'text-1',
      timestamp: '1798430401',
    })
    assert.equal('imageMessageId' in textOnlyJson, false)
    assert.deepEqual(events, [{ kind: 'text', group: groupOpenId, content: '纯文字通知' }])

    const addImageConflict = await handleQqAnnounce(
      post({
        key: 'muse-announce:2026-12-28:text-only',
        content: '纯文字通知',
        imageUrl: posterUrl,
      }),
      options(2000),
    )
    assert.equal(addImageConflict.status, 409)

    events.length = 0
    const withImage = await handleQqAnnounce(
      post({
        key: 'muse-announce:2026-12-28:poster',
        content: '春季赛海报通知',
        imageUrl: `  ${posterUrl}  `,
      }),
      options(3000),
    )
    assert.equal(withImage.status, 200)
    assert.deepEqual(await withImage.json(), {
      sent: true,
      messageId: 'text-2',
      timestamp: '1798430402',
      imageMessageId: 'img-1',
    })
    assert.deepEqual(events, [
      { kind: 'text', group: groupOpenId, content: '春季赛海报通知' },
      { kind: 'image', group: groupOpenId, imageUrl: posterUrl },
    ])

    const changedImage = await handleQqAnnounce(
      post({
        key: 'muse-announce:2026-12-28:poster',
        content: '春季赛海报通知',
        imageUrl: 'https://cn.nbtesportsclub.online/posters/other.png',
      }),
      options(4000),
    )
    assert.equal(changedImage.status, 409)

    const droppedImage = await handleQqAnnounce(
      post({ key: 'muse-announce:2026-12-28:poster', content: '春季赛海报通知' }),
      options(4500),
    )
    assert.equal(droppedImage.status, 409)

    events.length = 0
    failImage = true
    const failedImage = await handleQqAnnounce(
      post({
        key: 'muse-announce:2026-12-28:poster-retry',
        content: '带图失败重试',
        imageUrl: posterUrl,
      }),
      options(5000),
    )
    assert.equal(failedImage.status, 502)
    assert.deepEqual(
      {
        ...sqlite
          .prepare(
            'SELECT state, qq_message_id, qq_accepted_at FROM qq_announce_log WHERE idempotency_key=?',
          )
          .get('muse-announce:2026-12-28:poster-retry'),
      },
      { state: 'failed', qq_message_id: 'text-3', qq_accepted_at: '1798430403' },
    )
    assert.deepEqual(events, [
      { kind: 'text', group: groupOpenId, content: '带图失败重试' },
      { kind: 'image', group: groupOpenId, imageUrl: posterUrl },
    ])

    events.length = 0
    failImage = false
    const retriedImage = await handleQqAnnounce(
      post({
        key: 'muse-announce:2026-12-28:poster-retry',
        content: '带图失败重试',
        imageUrl: posterUrl,
      }),
      options(6000),
    )
    assert.equal(retriedImage.status, 200)
    assert.deepEqual(await retriedImage.json(), {
      sent: true,
      messageId: 'text-4',
      timestamp: '1798430404',
      imageMessageId: 'img-2',
    })
    assert.deepEqual(events, [
      { kind: 'text', group: groupOpenId, content: '带图失败重试' },
      { kind: 'image', group: groupOpenId, imageUrl: posterUrl },
    ])
  } finally {
    sqlite.close()
  }
}
