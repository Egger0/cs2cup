import { OAUTH_PROVIDER_NAMES, type OAuthProvider } from './oauth-providers.ts'

const messages = {
  cancelled: '已取消授权，可以重新发起绑定。',
  conflict: '此平台账号已绑定到其他站内账号，或当前账号已绑定该平台的另一个账号。',
  invalid_credential: '平台授权凭证无效或已过期，请重新发起绑定。',
  last_method: '请先设置可用的密码、添加通行密钥或绑定另一个可用平台，再解除此绑定。',
  not_found: '这项绑定已变化，请刷新页面后重试。',
  reauth: '请退出并用当前站内账号已有的登录方式重新登录，再管理第三方账号。',
  request: '无法确认请求来源，请刷新页面后重试。',
  restricted: '请先完成账号恢复，再管理第三方账号。',
  session: '当前登录会话已失效或发生变化，请重新登录。',
  state: '绑定请求已过期或无法确认，请重新发起绑定。',
  unavailable: '暂时无法绑定此平台，请稍后重试。',
  unlink_unavailable: '暂时无法解除绑定，请稍后重试。',
} as const

export function oauthLinkFeedback(provider: OAuthProvider, result: unknown) {
  if (result === 'linked') return `已绑定 ${OAUTH_PROVIDER_NAMES[provider]}。`
  if (result === 'unlinked') return `已解除 ${OAUTH_PROVIDER_NAMES[provider]} 绑定。`
  return typeof result === 'string' && Object.hasOwn(messages, result)
    ? messages[result as keyof typeof messages]
    : null
}

export function oauthLinkTarget(provider: OAuthProvider, result: string) {
  return `/account/security?${new URLSearchParams({ oauthProvider: provider, oauthLink: result })}#oauth-accounts`
}
