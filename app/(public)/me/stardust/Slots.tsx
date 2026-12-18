'use client'
import { useRef, useState, useTransition } from 'react'
import { Button } from '@/components/ui'
import { PRIZES, SPIN_COST } from '@/lib/slot-rules'
import { spinAction } from './actions'
import styles from './slots.module.css'

export function Slots({ balance }: { balance: number }) {
  const [pending, start] = useTransition()
  const [symbols, setSymbols] = useState('◆☾★')
  const [message, setMessage] = useState('每次消耗 10 星尘，最高可得 175 星尘。')
  const [retry, setRetry] = useState<string | null>(null)
  const locked = useRef(false)
  const short = balance < SPIN_COST && !retry
  function play() {
    if (locked.current) return
    locked.current = true
    start(async () => {
      try {
        const id = retry ?? crypto.randomUUID()
        setRetry(id)
        const [result] = await Promise.all([
          spinAction(id),
          new Promise(resolve => setTimeout(resolve, 650)),
        ])
        setRetry(null)
        if (result.ok) {
          setSymbols(result.symbols)
          setMessage(
            `获得 ${result.reward} 星尘 · 净${result.delta > 0 ? '增' : '减'} ${Math.abs(result.delta)} · 余额 ${result.balance}`,
          )
        } else setMessage(result.error)
      } catch {
        setMessage('结果尚未确认，请重试查看同一局。')
      } finally {
        locked.current = false
      }
    })
  }
  return (
    <section className={styles.machine} aria-labelledby="slot-title">
      <div className={styles.console}>
        <h2 id="slot-title">星尘老虎机</h2>
        <div className={styles.reels} aria-hidden="true" data-rolling={pending}>
          {['left', 'center', 'right'].map((key, i) => (
            <span key={key}>
              <b>{pending ? '◆\n☾\n✦\n★\n8\n◆' : symbols[i]}</b>
            </span>
          ))}
        </div>
        <p role="status">{pending ? '转动中…' : message}</p>
        <Button type="button" variant="primary" disabled={pending || short} onClick={play}>
          {pending ? '转动中…' : retry ? '重试本局' : short ? '星尘不足' : '转一次 · 10 星尘'}
        </Button>
      </div>
      <div className={styles.rules}>
        <h3>奖励与概率</h3>
        <table>
          <thead>
            <tr>
              <th>组合</th>
              <th>奖励（星尘）</th>
              <th>概率</th>
            </tr>
          </thead>
          <tbody>
            {PRIZES.map(p => (
              <tr key={p.reward}>
                <td>{p.reward ? p.symbols : '未连线'}</td>
                <td>{p.reward}</td>
                <td>{p.percent}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
