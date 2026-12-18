import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { AccountShell } from '@/components/account/AccountShell'
import { cloudflareBindings } from '@/lib/cloudflare-bindings'
import { currentTimeMillis } from '@/lib/current-time'
import { accountHasWorkAccess } from '@/lib/identity/account-security-state'
import { getAuthContext } from '@/lib/identity/kernel'

import { stardustWallet } from '@/lib/stardust'
import { StardustWallet } from './StardustWallet'
import { Slots } from './Slots'
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: '星尘玩法',
  robots: { index: false, follow: false, nocache: true },
  referrer: 'no-referrer',
}

export default async function StardustPage() {
  const context = await getAuthContext()
  if (context.kind === 'anonymous') redirect('/login?redirectKey=stardust')
  if (context.session.recoveryRestricted) redirect('/account/security?recovery=1')
  const database = cloudflareBindings().db
  const [wallet, workAccess] = await Promise.all([
    stardustWallet(database, context.account.id, currentTimeMillis()),
    accountHasWorkAccess(database, context.account.id, currentTimeMillis()),
  ])

  return (
    <AccountShell
      access={{ hasWorkAccess: workAccess, recoveryRestricted: false }}
      identity={context.account.displayName}
      title="星尘玩法"
    >
      <StardustWallet wallet={wallet} accountId={context.account.id} />
      <Slots balance={wallet.balance} />
    </AccountShell>
  )
}
