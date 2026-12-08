'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { LOADOUT_MODES, codeSharedAt, parsePastedLoadout } from '@/lib/delta-loadouts'
import { siteDayKey } from '@/lib/datetime'
import { lookupLoadoutCodeAction } from './actions'
import styles from './LoadoutLookup.module.css'

type Found = Awaited<ReturnType<typeof lookupLoadoutCodeAction>>
type LookupResult = { slug: string; code: string; attempt: number } & (
  | { status: 'checked'; result: Found }
  | { status: 'failed' }
)

export function useLoadoutLookup(slug: string, value: string) {
  const [lookup, setLookup] = useState<LookupResult | null>(null)
  const [attempt, setAttempt] = useState(0)
  const parsed = value.trim() ? parsePastedLoadout(value) : null
  const code = parsed?.code ?? null
  useEffect(() => {
    if (!code) return
    let cancelled = false
    const timer = setTimeout(() => {
      lookupLoadoutCodeAction(slug, code).then(
        result => {
          if (!cancelled) setLookup({ slug, code, attempt, status: 'checked', result })
        },
        () => {
          if (!cancelled) setLookup({ slug, code, attempt, status: 'failed' })
        },
      )
    }, 250)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [slug, code, attempt])
  const current =
    lookup?.slug === slug && lookup.code === code && lookup.attempt === attempt ? lookup : null
  return {
    parsed,
    status: parsed ? (current?.status ?? 'pending') : 'idle',
    found: current?.status === 'checked' ? current.result : null,
    retry: () => setAttempt(value => value + 1),
  }
}

export function LoadoutLookup({ slug }: { slug: string }) {
  const [value, setValue] = useState('')
  const { parsed, found, status, retry } = useLoadoutLookup(slug, value)
  const sharedAt = parsed ? codeSharedAt(parsed.code) : null

  return (
    <div className={styles.lookup}>
      <label className={styles.field}>
        <span>查码</span>
        <input
          id="loadout-lookup"
          value={value}
          onChange={event => setValue(event.target.value)}
          placeholder="贴一串改枪码，看看它是什么方案"
          spellCheck={false}
          autoComplete="off"
        />
      </label>
      <p className={styles.result} aria-live="polite">
        {!value.trim() ? null : !parsed ? (
          '还没认出改枪码：需要完整串，或末尾 21 位码。'
        ) : status === 'pending' ? (
          '正在查询这套改枪码…'
        ) : status === 'failed' ? (
          <>
            查询失败，请稍后重试。{' '}
            <button type="button" onClick={retry}>
              重试
            </button>
          </>
        ) : found ? (
          <>
            已收录{found.source === 'official' ? '在官方精选' : `，由 ${found.authorName} 分享`}：
            <Link href={`/games/${slug}/loadouts/${found.id}`}>「{found.title}」→</Link>
          </>
        ) : (
          <>
            {parsed.weapon?.short ?? '未知武器'}
            {parsed.mode ? ` · ${LOADOUT_MODES[parsed.mode]}` : ''}
            {sharedAt ? ` · 分享于 ${siteDayKey(sharedAt)}` : ''} · 站里还没有这套，
            <Link
              href={`/games/${slug}/loadouts?paste=${encodeURIComponent(value.trim())}#loadout-submit`}
            >
              投稿收录 →
            </Link>
          </>
        )}
      </p>
    </div>
  )
}
