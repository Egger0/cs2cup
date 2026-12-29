import assert from 'node:assert/strict'
import { handleQqAnnounce } from '../lib/qq-announce.ts'
import { createMigratedDatabase, d1Adapter } from './sqlite-fixture.mjs'

export async function assertQqAnnounceImage() {
  const sqlite = await createMigratedDatabase()
  const database = d1Adapter(sqlite)
  const now = Date.parse('2026-12-28T12:00:00+08:00')
  const token = 'secret-muse-announce-image-token-2026'
  const groupOpenId = 'GROUP_OPEN_ID_001'
  const posterUrl = 'https://cn.nbtesportsclub.online/posters/spring-cup.png'
  const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46])
  const jpegBase64 = Buffer.from(jpegBytes).toString('base64')
  const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])
  const pngBase64 = Buffer.from(pngBytes).toString('base64')

  const events = []
  let textCount = 0
  let singleCount = 0
  let failSingle = false

  const delivery = {
    async sendGroupMessage(group, content) {
      textCount += 1
      events.push({ kind: 'text', group, content })
      return { messageId: `text-${textCount}`, timestamp: String(1798430400 + textCount) }
    },
    async sendGroupImage() {
      events.push({ kind: 'split-image' })
      throw new Error('Split image delivery must not be used by announce')
    },
    async sendGroupMessageWithImage(group, content, imageUrl) {
      events.push({ kind: 'single', group, content, imageUrl })
      if (failSingle) throw new Error('QQ markdown image upload internal detail')
      singleCount += 1
      return { messageId: `single-${singleCount}`, timestamp: String(1798430500 + singleCount) }
    },
    async sendGroupMessageWithImageBytes(group, content, imageBytes) {
      events.push({
        kind: 'single-bytes',
        group,
        content,
        bytes: Array.from(new Uint8Array(imageBytes)),
      })
      if (failSingle) throw new Error('QQ inline image upload internal detail')
      singleCount += 1
      return { messageId: `single-${singleCount}`, timestamp: String(1798430500 + singleCount) }
    },
  }

  const send = (body, offsetMs = 0) =>
    handleQqAnnounce(
      new Request('https://cn.nbtesportsclub.online/api/qq/announce', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      }),
      { database, delivery, groupOpenId, token, now: now + offsetMs },
    )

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
      assert.equal(
        (await send({ key: 'muse-announce:2026-12-28:bad-img', content: '海报通知', imageUrl }))
          .status,
        400,
      )
    }
    assert.equal(events.length, 0)

    const textOnly = await send(
      { key: 'muse-announce:2026-12-28:text-only', content: '纯文字通知' },
      1000,
    )
    assert.equal(textOnly.status, 200)
    const textOnlyJson = await textOnly.json()
    assert.deepEqual(textOnlyJson, {
      sent: true,
      mode: 'text',
      messageId: 'text-1',
      timestamp: '1798430401',
    })
    assert.equal('imageMessageId' in textOnlyJson, false)
    assert.deepEqual(events, [{ kind: 'text', group: groupOpenId, content: '纯文字通知' }])
    assert.equal(
      (
        await send(
          { key: 'muse-announce:2026-12-28:text-only', content: '纯文字通知', imageUrl: posterUrl },
          2000,
        )
      ).status,
      409,
    )

    events.length = 0
    const withImage = await send(
      {
        key: 'muse-announce:2026-12-28:poster',
        content: '春季赛海报通知',
        imageUrl: `  ${posterUrl}  `,
      },
      3000,
    )
    assert.equal(withImage.status, 200)
    assert.deepEqual(await withImage.json(), {
      sent: true,
      mode: 'single',
      messageId: 'single-1',
      timestamp: '1798430501',
      imageMessageId: 'single-1',
    })
    assert.deepEqual(events, [
      { kind: 'single', group: groupOpenId, content: '春季赛海报通知', imageUrl: posterUrl },
    ])

    events.length = 0
    const replayWithImage = await send(
      { key: 'muse-announce:2026-12-28:poster', content: '春季赛海报通知', imageUrl: posterUrl },
      3500,
    )
    assert.equal(replayWithImage.status, 200)
    assert.deepEqual(await replayWithImage.json(), {
      sent: true,
      mode: 'single',
      messageId: 'single-1',
      timestamp: '1798430501',
      imageMessageId: 'single-1',
    })
    assert.equal(events.length, 0)
    assert.equal(
      (
        await send(
          {
            key: 'muse-announce:2026-12-28:poster',
            content: '春季赛海报通知',
            imageUrl: 'https://cn.nbtesportsclub.online/posters/other.png',
          },
          4000,
        )
      ).status,
      409,
    )
    assert.equal(
      (await send({ key: 'muse-announce:2026-12-28:poster', content: '春季赛海报通知' }, 4500))
        .status,
      409,
    )

    events.length = 0
    failSingle = true
    const failedSingle = await send(
      {
        key: 'muse-announce:2026-12-28:poster-retry',
        content: '单条失败不拆分',
        imageUrl: posterUrl,
      },
      5000,
    )
    assert.equal(failedSingle.status, 502)
    assert.deepEqual(
      {
        ...sqlite
          .prepare(
            'SELECT state, qq_message_id, qq_accepted_at FROM qq_announce_log WHERE idempotency_key=?',
          )
          .get('muse-announce:2026-12-28:poster-retry'),
      },
      { state: 'failed', qq_message_id: null, qq_accepted_at: null },
    )
    assert.deepEqual(events, [
      { kind: 'single', group: groupOpenId, content: '单条失败不拆分', imageUrl: posterUrl },
    ])

    events.length = 0
    failSingle = false
    const retriedSingle = await send(
      {
        key: 'muse-announce:2026-12-28:poster-retry',
        content: '单条失败不拆分',
        imageUrl: posterUrl,
      },
      6000,
    )
    assert.equal(retriedSingle.status, 200)
    assert.deepEqual(await retriedSingle.json(), {
      sent: true,
      mode: 'single',
      messageId: 'single-2',
      timestamp: '1798430502',
      imageMessageId: 'single-2',
    })

    for (const invalidInline of [
      { key: 'muse-announce:2026-12-30:b1', content: 'x', imageBase64: '' },
      { key: 'muse-announce:2026-12-30:b2', content: 'x', imageBase64: 'not*base64' },
      {
        key: 'muse-announce:2026-12-30:b3',
        content: 'x',
        imageBase64: `data:image/jpeg;base64,${jpegBase64}`,
      },
      {
        key: 'muse-announce:2026-12-30:b4',
        content: 'x',
        imageBase64: Buffer.from('<html>403</html>').toString('base64'),
      },
      {
        key: 'muse-announce:2026-12-30:b5',
        content: 'x',
        imageBase64: jpegBase64,
        imageContentType: 'image/png',
      },
      { key: 'muse-announce:2026-12-30:b6', content: 'x', imageContentType: 'image/jpeg' },
      {
        key: 'muse-announce:2026-12-30:b7',
        content: 'x',
        imageUrl: posterUrl,
        imageBase64: jpegBase64,
      },
      {
        key: 'muse-announce:2026-12-30:b8',
        content: 'x',
        imageBase64: Buffer.alloc(5 * 1024 * 1024 + 1, 0xff).toString('base64'),
      },
    ]) {
      assert.equal((await send(invalidInline, 7000)).status, 400)
    }

    events.length = 0
    const inlineOk = await send(
      {
        key: 'muse-announce:2026-12-30:hltv-inline',
        content: 'HLTV Top 20 #14 HeavyGod',
        imageBase64: jpegBase64,
        imageContentType: 'image/jpeg',
      },
      8000,
    )
    assert.equal(inlineOk.status, 200)
    assert.deepEqual(await inlineOk.json(), {
      sent: true,
      mode: 'single',
      messageId: 'single-3',
      timestamp: '1798430503',
      imageMessageId: 'single-3',
    })
    assert.deepEqual(events, [
      {
        kind: 'single-bytes',
        group: groupOpenId,
        content: 'HLTV Top 20 #14 HeavyGod',
        bytes: Array.from(jpegBytes),
      },
    ])

    events.length = 0
    assert.equal(
      (
        await send(
          {
            key: 'muse-announce:2026-12-30:hltv-inline',
            content: 'HLTV Top 20 #14 HeavyGod',
            imageBase64: jpegBase64,
          },
          8500,
        )
      ).status,
      200,
    )
    assert.equal(events.length, 0)
    assert.equal(
      (
        await send(
          {
            key: 'muse-announce:2026-12-30:hltv-inline',
            content: 'HLTV Top 20 #14 HeavyGod',
            imageBase64: pngBase64,
          },
          8600,
        )
      ).status,
      409,
    )

    events.length = 0
    failSingle = true
    assert.equal(
      (
        await send(
          {
            key: 'muse-announce:2026-12-30:hltv-inline-fail',
            content: '直传失败不降级',
            imageBase64: pngBase64,
          },
          9000,
        )
      ).status,
      502,
    )
    assert.equal(events.length, 1)
    assert.equal(events[0].kind, 'single-bytes')
  } finally {
    sqlite.close()
  }
}
