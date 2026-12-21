'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Button } from '@/components/ui'
import type { CheckInMode } from '@/lib/stardust'
import { checkInForStardustAction } from './actions'
import styles from './wallet.module.css'

export function StardustCheckInButton({ checkedIn }: { checkedIn: boolean }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null)

  const checkIn = (mode: CheckInMode) =>
    startTransition(async () => {
      const result = await checkInForStardustAction(mode).catch(() => ({
        ok: false as const,
        error: '网络异常，请稍后重试。',
      }))
      setFeedback(
        result.ok ? { ok: true, text: result.message } : { ok: false, text: result.error },
      )
      if (result.ok) router.refresh()
    })

  return (
    <div className={styles.checkIn}>
      {checkedIn ? (
        <Button type="button" variant="ghost" disabled>
          今日已签到
        </Button>
      ) : (
        <div className={styles.checkInChoices}>
          <Button
            type="button"
            variant="primary"
            disabled={pending}
            onClick={() => checkIn('steady')}
          >
            每日签到 +10
          </Button>
          <Button type="button" variant="ghost" disabled={pending} onClick={() => checkIn('lucky')}>
            随机签到 +1–20 或 777
          </Button>
        </div>
      )}
      <p
        className={feedback && !feedback.ok ? styles.error : styles.hint}
        role={feedback?.ok === false ? 'alert' : 'status'}
      >
        {feedback?.text ??
          (pending
            ? '签到中…'
            : '每天二选一。随机签到平均略高于 10，还有 0.15% 概率抽中 777 星尘超级大奖。QQ 群里发送「签到」或「随机签到」同样有效。')}
      </p>
    </div>
  )
}
