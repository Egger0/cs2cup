'use client'

import { useActionState } from 'react'
import { qqStardustBindingAction } from './qq-actions'
import styles from './wallet.module.css'

export function QqStardustBinding({ bound }: { bound: boolean }) {
  const [state, action, pending] = useActionState(qqStardustBindingAction, {})
  return (
    <div id="qq-stardust-binding" className={styles.qqBinding}>
      <h3>QQ 绑定</h3>
      {bound || state.bound ? (
        <p>QQ 已绑定，可以直接在群里签到和使用星尘竞猜。</p>
      ) : (
        <>
          <p>绑定一次即可在 QQ 群里签到和使用星尘竞猜。</p>
          <form action={action}>
            <button name="intent" value="start" type="submit" disabled={pending}>
              {state.code ? '重新生成绑定指令' : '生成绑定指令'}
            </button>
          </form>
          {state.code ? (
            <>
              <p>在社团 QQ 群 @机器人并发送以下指令，10 分钟内有效。</p>
              <code>/绑定 {state.code}</code>
              <form action={action}>
                <label>
                  你本人那条消息收到的机器人回执
                  <input
                    name="receipt"
                    maxLength={24}
                    pattern="[0-9a-fA-F]{24}"
                    required
                    autoComplete="off"
                  />
                </label>
                <button type="submit" disabled={pending}>
                  确认绑定
                </button>
              </form>
            </>
          ) : null}
        </>
      )}
      {state.message ? <p role="status">{state.message}</p> : null}
    </div>
  )
}
