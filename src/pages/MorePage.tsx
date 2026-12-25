import {
  BarChart3,
  CheckCircle2,
  ChevronRight,
  Download,
  LogOut,
  Package,
  ScanBarcode,
  Settings,
  Smartphone,
  Truck,
  Wallet,
  Wrench,
} from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertBanner } from '@/components/common/StateFeedback'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/overlays'
import { Badge, Card, CardContent } from '@/components/ui/primitives'
import { useAuth } from '@/lib/auth'
import { usePwaInstall } from '@/lib/network'

export function MorePage() {
  const { profile, isOwner, signOut } = useAuth()
  const { canInstall, showIosGuide, installed, triggerInstall } = usePwaInstall()
  const [iosOpen, setIosOpen] = useState(false)

  const links = [
    { to: '/products', label: 'Products, Services & Kits', icon: Package, show: true },
    { to: '/purchases', label: 'Purchases & Suppliers', icon: Truck, show: isOwner },
    { to: '/serials', label: 'Serial Numbers & Warranty', icon: ScanBarcode, show: true },
    { to: '/jobs', label: 'Jobs, AMC & Tickets', icon: Wrench, show: true },
    { to: '/expenses', label: 'Expenses', icon: Wallet, show: isOwner },
    { to: '/reports', label: 'Reports & GST Helpers', icon: BarChart3, show: true },
    { to: '/settings', label: 'Business Settings & Staff', icon: Settings, show: isOwner },
  ].filter((l) => l.show)

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold tracking-tight">More</h1>
        <p className="text-sm text-[rgb(var(--fg-muted))]">All modules, mobile app, and account</p>
      </div>

      <Card>
        <CardContent className="flex items-center justify-between gap-3 pt-5">
          <div className="min-w-0">
            <p className="truncate font-semibold">{profile?.full_name || 'Account'}</p>
            <p className="truncate text-sm text-[rgb(var(--fg-muted))]">{profile?.email}</p>
          </div>
          <Badge variant={isOwner ? 'accent' : 'neutral'}>{isOwner ? 'Owner' : 'Staff'}</Badge>
        </CardContent>
      </Card>

      {canInstall ? (
        <Button size="lg" className="w-full" onClick={() => void triggerInstall()}>
          <Download className="h-4 w-4" />
          Install mobile app (small download)
        </Button>
      ) : showIosGuide ? (
        <Button size="lg" variant="outline" className="w-full" onClick={() => setIosOpen(true)}>
          <Smartphone className="h-4 w-4" />
          Add to iPhone Home Screen
        </Button>
      ) : installed ? (
        <AlertBanner variant="success">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="h-4 w-4" />
            Running as an installed app.
          </span>
        </AlertBanner>
      ) : null}

      <Card>
        <CardContent className="divide-y divide-[rgb(var(--border))] p-0">
          {links.map((item) => {
            const Icon = item.icon
            return (
              <Link
                key={item.to}
                to={item.to}
                className="flex min-h-[52px] items-center justify-between px-4 py-3 text-sm font-medium hover:bg-[rgb(var(--surface-muted))]"
              >
                <span className="flex items-center gap-3">
                  <Icon className="h-5 w-5 text-[rgb(var(--accent))]" />
                  {item.label}
                </span>
                <ChevronRight className="h-4 w-4 text-[rgb(var(--fg-muted))]" />
              </Link>
            )
          })}
        </CardContent>
      </Card>

      <Button variant="outline" className="w-full text-[rgb(var(--danger))]" onClick={() => void signOut()}>
        <LogOut className="h-4 w-4" />
        Sign out
      </Button>

      <Dialog open={iosOpen} onOpenChange={setIosOpen}>
        <DialogContent title="Install on iPhone / iPad" description="Takes 5 seconds — no App Store required.">
          <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed">
            <li>Open this website in <strong>Safari</strong>.</li>
            <li>Tap the <strong>Share</strong> icon (square with arrow pointing up).</li>
            <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
            <li>Tap <strong>Add</strong>. It will open full-screen like a real app.</li>
          </ol>
        </DialogContent>
      </Dialog>
    </div>
  )
}
