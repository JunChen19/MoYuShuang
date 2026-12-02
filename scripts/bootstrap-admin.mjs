const { SUPABASE_URL, ACCOUNT_BOOTSTRAP_TOKEN, ADMIN_INITIAL_PASSWORD, ADMIN_NEW_PASSWORD } = process.env

if (!SUPABASE_URL || !ACCOUNT_BOOTSTRAP_TOKEN || !ADMIN_INITIAL_PASSWORD || !ADMIN_NEW_PASSWORD) {
  console.error('请在受限运行环境提供 SUPABASE_URL、ACCOUNT_BOOTSTRAP_TOKEN、ADMIN_INITIAL_PASSWORD 和 ADMIN_NEW_PASSWORD。')
  process.exit(1)
}

try {
  const endpoint = new URL('/functions/v1/account', SUPABASE_URL)
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname)
  if (endpoint.protocol !== 'https:' && !(local && endpoint.protocol === 'http:')) {
    throw new Error('HTTPS is required')
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-bootstrap-token': ACCOUNT_BOOTSTRAP_TOKEN,
      ...(process.env.SUPABASE_PUBLISHABLE_KEY && { apikey: process.env.SUPABASE_PUBLISHABLE_KEY }),
    },
    body: JSON.stringify({
      action: 'bootstrap',
      initialPassword: ADMIN_INITIAL_PASSWORD,
      newPassword: ADMIN_NEW_PASSWORD,
    }),
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  })

  const result = await response.json()
  if (response.ok && result.status === 'configured') {
    console.log('管理员已完成首次改密。')
  } else if (response.ok && result.status === 'already_configured') {
    console.log('管理员帐号已完成初始化。')
  } else {
    const messages = {
      invalid_bootstrap_passwords: '初始密码至少 8 个字符，新密码至少 9 个字符。两者须不同且均不超过 72 个 UTF-8 字节。',
      initial_password_rejected: '初始口令验证失败。',
      not_found: '初始化入口未启用，或操作令牌无效。',
    }
    console.error(messages[result.error] ?? `管理员初始化失败，HTTP ${response.status}。`)
    process.exitCode = 1
  }
} catch {
  console.error('无法完成管理员初始化。请检查部署地址与运行环境后重试。')
  process.exitCode = 1
}
