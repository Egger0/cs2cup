import styles from './wallet.module.css'

export function QqStardustBinding({ bound }: { bound: boolean }) {
  return (
    <div id="qq-stardust-binding" className={styles.qqBinding}>
      <h3>QQ 绑定</h3>
      {bound ? (
        <p>QQ 已绑定，可以直接在群里签到和使用星尘竞猜。</p>
      ) : (
        <p>
          在社团 QQ 群发送 <code>/绑定 你的用户名</code>。绑定后即可用同一个账号签到和参与星尘竞猜。
        </p>
      )}
    </div>
  )
}
