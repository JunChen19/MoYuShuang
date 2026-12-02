import { useState, type FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { newPasswordMinimum, passwordLength, passwordMaximumBytes } from '../../../supabase/functions/_shared/password-policy'
import { db } from '../../lib/api'
import './identity.css'

const messages: Record<string, string> = {
  invalid_username: '用户名需为 3–32 位英文字母、数字或下划线',
  invalid_password: `密码至少 ${newPasswordMinimum} 个字符，最多 ${passwordMaximumBytes} 个 UTF-8 字节`,
  invalid_credentials: '用户名或密码错误',
  username_unavailable: '用户名暂不可用',
  rate_limited: '尝试次数过多，请稍后再试',
  account_created: '帐号已创建，请用刚设置的密码登录',
  temporarily_unavailable: '暂时无法登录，请稍后再试',
}

type SessionResponse = {
  access_token: string
  refresh_token: string
}

export default function LoginPage() {
  const [registering, setRegistering] = useState(false)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const location = useLocation()
  const navigate = useNavigate()

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (registering && !passwordLength(password, newPasswordMinimum)) {
      setMessage(messages.invalid_password)
      return
    }
    setMessage('')
    setBusy(true)
    try {
      const { data, error } = await db.functions.invoke<SessionResponse>('account', {
        body: { action: registering ? 'register' : 'login', username, password },
      })
      if (error) {
        const response = error.context
        const detail = response instanceof Response
          ? await response.json().catch(() => null)
          : null
        const code = detail?.error as string | undefined
        if (code === 'account_created') {
          setRegistering(false)
          setVisible(false)
        }
        setMessage((code && messages[code]) || messages.temporarily_unavailable)
        return
      }
      if (!data) throw new Error('Missing session')
      const { error: sessionError } = await db.auth.setSession({
        access_token: data.access_token,
        refresh_token: data.refresh_token,
      })
      if (sessionError) {
        if (registering) {
          setRegistering(false)
          setVisible(false)
          setMessage(messages.account_created)
          return
        }
        throw sessionError
      }
      const from = location.state?.from
      const validReturn = typeof from === 'string' && /^\/(?![\\/])/.test(from)
        && from.split(/[?#]/, 1)[0] !== location.pathname
      const destination = validReturn ? from : '/'
      navigate(destination, { replace: true })
    } catch {
      setMessage(messages.temporarily_unavailable)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="identity-page">
      {registering && (
        <div className="identity-banner">
          <strong>加入摸鱼大厅</strong>
          <p>用用户名和密码创建你的社区帐号。</p>
        </div>
      )}
      <section className="panel identity-panel" aria-labelledby="identity-title">
        <h1 className="page-title" id="identity-title">{registering ? '注册帐号' : '登录'}</h1>
        <form className="identity-form" onSubmit={submit}>
          <div className="identity-group">
            <label htmlFor="identity-username">用户名</label>
            <input
              className="field" id="identity-username" name="username" autoComplete="username"
              autoCapitalize="none" spellCheck={false} value={username}
              onChange={(event) => setUsername(event.target.value)} maxLength={128} required
              aria-describedby={registering ? 'identity-username-help' : undefined} disabled={busy}
            />
            {registering && <small className="muted" id="identity-username-help">用于下次登录，社区里显示昵称。</small>}
          </div>
          <div className="identity-group">
            <label htmlFor="identity-password">密码</label>
            <div className="identity-password">
              <input
                className="field" id="identity-password" name="password" type={visible ? 'text' : 'password'}
                autoComplete={registering ? 'new-password' : 'current-password'}
                value={password} onChange={(event) => setPassword(event.target.value)} required
                maxLength={passwordMaximumBytes} disabled={busy}
                aria-describedby={registering ? 'identity-password-help' : undefined}
              />
              <button type="button" className="identity-link" onClick={() => setVisible(!visible)} aria-controls="identity-password">
                {visible ? '隐藏' : '显示'}
              </button>
            </div>
            {registering && <small className="muted" id="identity-password-help">{messages.invalid_password}。注册后会收到随机昵称，可在个人专区修改。</small>}
          </div>
          {message && <p className="notice" role="alert">{message}</p>}
          <button type="submit" className="primary" disabled={busy}>
            {busy ? '正在处理…' : registering ? '注册并登录' : '登录'}
          </button>
        </form>
        <button
          type="button" className="identity-link identity-switch" disabled={busy}
          onClick={() => {
            setRegistering(!registering)
            setVisible(false)
            setPassword('')
            setMessage('')
          }}
        >
          {registering ? '已有帐号？去登录' : '没有帐号？去注册'}
        </button>
      </section>
    </div>
  )
}
