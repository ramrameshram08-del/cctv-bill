import { Camera, Lock, Wifi, WifiOff } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { AlertBanner } from '@/components/common/StateFeedback'
import { Button } from '@/components/ui/button'
import { Input, Label } from '@/components/ui/form-controls'
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/primitives'
import { useAuth } from '@/lib/auth'
import { useOnlineStatus } from '@/lib/network'

export function LoginPage() {
  const { isConfigured, signIn, authError } = useAuth()
  const online = useOnlineStatus()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!email.trim() || !password) {
      setError('Enter both email and password.')
      return
    }
    setSubmitting(true)
    const res = await signIn(email, password)
    setSubmitting(false)
    if (res.error) setError(res.error)
  }

  return (
    <div className="flex min-h-screen flex-col bg-[rgb(var(--bg))] px-4 py-6">
      <div className="mx-auto flex w-full max-w-md items-center justify-end">
        <Badge variant={online ? 'success' : 'warning'}>
          {online ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
          {online ? 'Online' : 'Offline'}
        </Badge>
      </div>

      <div className="mx-auto my-auto w-full max-w-md py-8">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-[rgb(var(--accent))] text-[rgb(var(--accent-fg))] shadow-sm">
            <Camera className="h-7 w-7" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">CCTV Billing &amp; GST</h1>
          <p className="mt-1 text-sm text-[rgb(var(--fg-muted))]">
            Sign in with your business account
          </p>
        </div>

        {!isConfigured ? (
          <Card>
            <CardHeader>
              <CardTitle>Connect Supabase to sign in</CardTitle>
              <CardDescription>
                No Supabase URL or anon key is set in this environment yet. There is no mock login in this app.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <AlertBanner variant="info" title="One-time setup steps">
                <ol className="mt-1 list-decimal space-y-1 pl-4 text-xs leading-relaxed">
                  <li>Create a free Supabase project (test first, then live).</li>
                  <li>Run the SQL files in <code className="font-mono">supabase/migrations/</code> in order.</li>
                  <li>Copy <code className="font-mono">.env.example</code> to <code className="font-mono">.env</code> and fill <code className="font-mono">VITE_SUPABASE_URL</code> and <code className="font-mono">VITE_SUPABASE_ANON_KEY</code>.</li>
                  <li>Create the first owner account in Supabase Auth and insert its row in <code className="font-mono">user_profiles</code> with <code className="font-mono">role = 'owner'</code>.</li>
                </ol>
              </AlertBanner>
              <div className="rounded-lg border border-[rgb(var(--border))] bg-[rgb(var(--surface-muted))] p-3 font-mono text-xs text-[rgb(var(--fg-muted))] break-all">
                VITE_SUPABASE_URL=https://YOUR_REF.supabase.co
                <br />
                VITE_SUPABASE_ANON_KEY=eyJ...
              </div>
              <p className="text-xs text-[rgb(var(--fg-muted))]">
                Never put <code className="font-mono">service_role</code> keys in <code className="font-mono">.env</code> or browser code.
              </p>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-[rgb(var(--accent))]" />
                Account Sign In
              </CardTitle>
              <CardDescription>
                Staff accounts are created and reset by the owner in Settings. No OTP required.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4" noValidate>
                {error || authError ? (
                  <AlertBanner variant="danger">{error || authError}</AlertBanner>
                ) : null}
                <div className="space-y-1.5">
                  <Label htmlFor="login-email">Email address</Label>
                  <Input
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    inputMode="email"
                    placeholder="name@yourbusiness.in"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={submitting}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="login-password">Password</Label>
                  <Input
                    id="login-password"
                    type="password"
                    autoComplete="current-password"
                    placeholder="Enter password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={submitting}
                    required
                  />
                </div>
                <Button type="submit" size="lg" className="w-full" disabled={submitting || !online}>
                  {submitting ? 'Signing in…' : 'Sign in'}
                </Button>
                {!online ? (
                  <p className="text-center text-xs text-[rgb(var(--warning))]">
                    Internet is required for the first sign-in.
                  </p>
                ) : null}
              </form>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  )
}
