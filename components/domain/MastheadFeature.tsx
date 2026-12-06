import Link from 'next/link'
import type { ReactNode } from 'react'
import { Icon } from '@/components/ui/Icon'
import styles from './MastheadFeature.module.css'

export function MastheadFeature({
  kicker,
  title,
  href,
  action,
  children,
}: {
  kicker: string
  title: string
  href: string
  action: string
  children?: ReactNode
}) {
  return (
    <section className={styles.feature} aria-label={kicker}>
      <p className={styles.kicker}>{kicker}</p>
      <h2 className={styles.title}>{title}</h2>
      {children ? <div className={styles.body}>{children}</div> : null}
      <Link href={href} className={styles.action}>
        {action} <Icon name="arrow" size={16} />
      </Link>
    </section>
  )
}
