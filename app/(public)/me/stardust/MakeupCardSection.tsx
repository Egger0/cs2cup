'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Button } from '@/components/ui'
import { buyMakeupCardAction } from './actions'
import styles from './wallet.module.css'

export function MakeupCardSection({
  cards,
  balance,
  price,
}: {
  cards: number
  balance: number
  price: number
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null)

  const buy = () =>
    startTransition(async () => {
      const result = await buyMakeupCardAction().catch(() => ({
        ok: false as const,
        error: '网络异常，请稍后重试。',
      }))
      setFeedback(
        result.ok ? { ok: true, text: result.message } : { ok: false, text: result.error },
      )
      if (result.ok) router.refresh()
    })

  return (
    <div className={styles.makeupCard}>
      <div className={styles.makeupRow}>
        <p className={styles.makeupCount}>
          补签卡：<strong>{cards}</strong> 张
        </p>
        <Button type="button" variant="ghost" disabled={pending || balance < price} onClick={buy}>
          {pending ? '购买中…' : `购买补签卡（${price} 星尘）`}
        </Button>
      </div>
      <p
        className={feedback && !feedback.ok ? styles.error : styles.hint}
        role={feedback?.ok === false ? 'alert' : 'status'}
      >
        {feedback?.text ??
          '在 QQ 群发送 /补签 可消耗 1 张补签卡，补签近 7 天内最近漏签的 1 天并恢复连续签到天数。'}
      </p>
    </div>
  )
}
