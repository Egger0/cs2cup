export const OAUTH_UNLINKED_SIGN_IN_MESSAGE =
  '这个第三方账号已解除绑定。请用其他方式登录站内账号，再在「登录与安全」重新绑定。'

const MESSAGES: Record<string, string> = {
  cancelled: '已取消第三方登录。你可以重新选择登录方式。',
  state: '登录请求已过期或无法确认，请重新发起第三方登录。',
  unavailable: '第三方登录暂时不可用，请稍后重试。',
  invalid_credential: 'Google 登录凭证无效或已过期，请重试。',
  unverified_email: '请使用已验证邮箱的 Google 账号注册。',
  conflict: '无法关联该账号，请使用原来的登录方式或联系社团。',
  unlinked: OAUTH_UNLINKED_SIGN_IN_MESSAGE,
  rate: '尝试过于频繁，请稍后再试。',
}

export function oauthFeedback(code: unknown) {
  return typeof code === 'string' && Object.hasOwn(MESSAGES, code) ? MESSAGES[code] : null
}
