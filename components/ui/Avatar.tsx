import type { CSSProperties } from 'react'
import styles from './Avatar.module.css'

function hue(name: string) {
  let sum = 0
  for (const char of name) sum = (sum * 31 + char.codePointAt(0)!) % 360
  return sum
}

export function Avatar({ name, size = 36 }: { name: string; size?: number }) {
  const initial = [...name.trim()][0]?.toUpperCase() ?? '?'
  return (
    <span
      className={styles.avatar}
      style={{ '--hue': hue(name), '--size': `${size}px` } as CSSProperties}
      aria-hidden="true"
    >
      {initial}
    </span>
  )
}

export function AvatarStack({ names, limit = 6 }: { names: string[]; limit?: number }) {
  const rest = names.length - limit
  return (
    <span className={styles.stack}>
      {names.slice(0, limit).map((name, index) => (
        <Avatar key={`${name}-${index}`} name={name} size={30} />
      ))}
      {rest > 0 ? <span className={styles.more}>+{rest}</span> : null}
    </span>
  )
}
