import { useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { ApiError } from '../api/http'
import { useAuthOptions } from '../api/queries'
import { useAuth } from '../auth/useAuth'
import { SystemStatus } from '../components/SystemStatus'

export function LoginPage() {
  const { token, login, demoLogin } = useAuth()
  const options = useAuthOptions()
  const navigate = useNavigate()
  const location = useLocation()
  const from = (location.state as { from?: string } | null)?.from ?? '/'

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (token) return <Navigate to={from} replace />

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await login(email.trim(), password)
      void navigate(from, { replace: true })
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not log in. Please try again.')
      setBusy(false)
    }
  }

  async function openDemo() {
    setBusy(true)
    setError(null)
    try {
      await demoLogin() // having a token sends this page on to the accounts
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not open the demo. Please try again.')
      setBusy(false)
    }
  }

  return (
    <div className="login">
      <h1>Trading Analytics</h1>
      <p className="muted">Trade history in, performance insight out.</p>

      <form onSubmit={submit} className="card form" aria-label="Log in">
        <label>
          Email
          <input
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label>
          Password
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <button type="submit" className="button" disabled={busy}>
          {busy ? 'Logging in…' : 'Log in'}
        </button>
      </form>

      {options.data?.demo_available && (
        <div className="card demo-offer">
          <h2>Just looking?</h2>
          <p className="muted">
            Open a read-only demo with invented sample trades. No account or password needed.
          </p>
          <button type="button" className="button secondary" onClick={() => void openDemo()} disabled={busy}>
            Try the demo
          </button>
        </div>
      )}

      <SystemStatus />
    </div>
  )
}
