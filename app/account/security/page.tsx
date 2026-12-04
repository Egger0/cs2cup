import type { Metadata } from 'next'
import { redirect } from 'next/navigation'

import { AccountShell } from '@/components/account/AccountShell'
import { cloudflareBindings } from '@/lib/cloudflare-bindings'
import { accountHasWorkAccess, accountSecurityState } from '@/lib/identity/account-security-state'
import { isAndroidApp } from '@/lib/android-app'
import { googleClientId } from '@/lib/identity/internal/google-config'
import { listOAuthAccountLinks } from '@/lib/identity/internal/oauth-account-links'
import { enabledOAuthCodeProviders } from '@/lib/identity/internal/oauth-code-config'
import { getAuthContext } from '@/lib/identity/kernel'
import { isOAuthProvider } from '@/lib/identity/oauth-providers'
import { InitialAccountSetup } from './InitialAccountSetup'
import { OAuthAccountLinks } from './OAuthAccountLinks'
import { PasskeyManager } from './PasskeyManager'
import { PasswordManager } from './PasswordManager'
import { RecoveryCodeManager } from './RecoveryCodeManager'
import { SessionManager } from './SessionManager'
import styles from './security.module.css'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: '登录与安全',
  robots: { index: false, follow: false, nocache: true },
  referrer: 'no-referrer',
}

export default async function AccountSecurityPage({
  searchParams,
}: {
  searchParams: Promise<{ oauthProvider?: string | string[]; oauthLink?: string | string[] }>
}) {
  const context = await getAuthContext()
  if (context.kind === 'anonymous') redirect('/login?redirectKey=account_security')
  const database = cloudflareBindings().db
  const account = await accountSecurityState(database, context)
  if (!account) redirect('/login?error=expired&redirectKey=account_security')
  const recovery = context.session.recoveryRestricted
  const [hasWorkAccess, oauthLinks, feedback] = await Promise.all([
    recovery ? false : accountHasWorkAccess(database, account.accountId),
    recovery ? [] : listOAuthAccountLinks(database, account.accountId),
    searchParams,
  ])
  const provider = feedback.oauthProvider
  const needsSetup = account.username === null

  return (
    <AccountShell
      access={{ hasWorkAccess, recoveryRestricted: recovery }}
      identity={account.displayName}
      title="登录与安全"
      lede={
        recovery
          ? '设置一个新密码，之后就能正常使用这个账号。'
          : needsSetup
            ? '设置用户名和密码，之后随时用它登录。'
            : '管理密码、通行密钥、恢复码和已登录的设备。'
      }
    >
      <div className={styles.shell}>
        {!recovery ? (
          <OAuthAccountLinks
            links={oauthLinks}
            googleClientId={(await isAndroidApp()) ? null : googleClientId()}
            codeProviders={enabledOAuthCodeProviders()}
            feedback={
              typeof provider === 'string' && isOAuthProvider(provider)
                ? { provider, result: feedback.oauthLink }
                : null
            }
          />
        ) : null}
        {needsSetup ? (
          <InitialAccountSetup />
        ) : (
          <>
            <PasswordManager recovery={recovery} username={account.username} />
            {!recovery ? (
              <>
                <PasskeyManager />
                <RecoveryCodeManager />
                <SessionManager />
              </>
            ) : null}
          </>
        )}
      </div>
    </AccountShell>
  )
}
