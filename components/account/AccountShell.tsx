import type { ReactNode } from 'react'
import themeStyles from '@/app/site-theme.module.css'
import { SectionTabs } from '@/components/layout/SectionTabs'
import { accountSections, type AccountAccess, type AccountNavLink } from '@/lib/account-navigation'
import { AccountSignOut } from './AccountSignOut'
import styles from './AccountShell.module.css'

export function AccountShell({
  access,
  identity,
  sections,
  signOut,
  title,
  lede,
  children,
}: {
  access: AccountAccess | null
  identity: string
  sections?: AccountNavLink[]
  signOut?: ReactNode
  title: string
  lede?: string
  children: ReactNode
}) {
  return (
    <>
      <header className={`${themeStyles.dark} ${styles.band}`} data-arrival>
        <div className={styles.bandInner}>
          <span className={styles.avatar} aria-hidden="true">
            {[...identity][0]}
          </span>
          <div className={styles.heading}>
            <h1>{title}</h1>
            <p>{lede ?? identity}</p>
          </div>
          <div className={styles.signOut}>{signOut ?? <AccountSignOut />}</div>
        </div>
      </header>
      <div className={styles.sheet}>
        <SectionTabs tabs={sections ?? (access ? accountSections(access) : [])} label="账号导航" />
        <div className={styles.main}>{children}</div>
      </div>
    </>
  )
}
