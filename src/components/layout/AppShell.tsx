import {
  BarChart3,
  Camera,
  FileText,
  Home,
  LogOut,
  Menu,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  ScanBarcode,
  Search,
  Settings,
  Truck,
  Users,
  Wallet,
  Wifi,
  WifiOff,
  Wrench,
} from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/form-controls'
import { Dialog, DialogContent } from '@/components/ui/overlays'
import { Badge } from '@/components/ui/primitives'
import { useAuth } from '@/lib/auth'
import { useCustomers, useDocuments, useProducts, useRealtimeSync, useSerialNumbers } from '@/lib/data-hooks'
import { useOnlineStatus } from '@/lib/network'
import { useBusinessSettings } from '@/lib/queries'
import { cn, formatINR } from '@/lib/utils'

interface NavItem {
  to: string
  label: string
  icon: typeof Home
  ownerOnly?: boolean
}

const SIDEBAR_ITEMS: NavItem[] = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/bills', label: 'Bills & Docs', icon: FileText },
  { to: '/bills/new', label: 'New Bill', icon: Plus },
  { to: '/customers', label: 'Customers', icon: Users },
  { to: '/products', label: 'Products & Kits', icon: Package },
  { to: '/purchases', label: 'Purchases', icon: Truck, ownerOnly: true },
  { to: '/serials', label: 'Serials & Warranty', icon: ScanBarcode },
  { to: '/jobs', label: 'Jobs, AMC & Tickets', icon: Wrench },
  { to: '/expenses', label: 'Expenses', icon: Wallet, ownerOnly: true },
  { to: '/reports', label: 'Reports & GST', icon: BarChart3 },
  { to: '/settings', label: 'Settings', icon: Settings, ownerOnly: true },
]

export function AppShell({ children }: { children: ReactNode }) {
  const { profile, isOwner, signOut } = useAuth()
  const { data: business } = useBusinessSettings(Boolean(profile))
  const online = useOnlineStatus()
  const [collapsed, setCollapsed] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const location = useLocation()

  // Live multi-device Realtime sync across laptop and phones
  useRealtimeSync(Boolean(profile))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setSearchOpen((v) => !v)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const brandName = business?.trade_name || business?.legal_name || 'CCTV Billing'
  const visibleSidebar = SIDEBAR_ITEMS.filter((item) => !item.ownerOnly || isOwner)

  return (
    <div className="flex min-h-screen w-full bg-[rgb(var(--bg))] text-[rgb(var(--fg))]">
      {/* Desktop sidebar */}
      <aside
        className={cn(
          'hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:shrink-0 lg:flex-col lg:border-r lg:border-[rgb(var(--border))] lg:bg-[rgb(var(--surface))] transition-[width] duration-200',
          collapsed ? 'lg:w-[76px]' : 'lg:w-64',
        )}
      >
        <div className="flex h-16 items-center border-b border-[rgb(var(--border))] px-4">
          <Link to="/" className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[rgb(var(--accent))] text-[rgb(var(--accent-fg))]">
              <Camera className="h-5 w-5" />
            </span>
            {!collapsed ? (
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold leading-tight">{brandName}</p>
                <p className="truncate text-[11px] text-[rgb(var(--fg-muted))]">GST Billing App</p>
              </div>
            ) : null}
          </Link>
        </div>

        <nav aria-label="Main navigation" className="flex-1 space-y-0.5 overflow-y-auto p-3">
          {visibleSidebar.map((item) => {
            const Icon = item.icon
            const isNewBill = item.to === '/bills/new'
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/' || item.to === '/bills'}
                className={({ isActive }) =>
                  cn(
                    'flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors',
                    isNewBill && !isActive
                      ? 'my-1 bg-[rgb(var(--accent))] text-[rgb(var(--accent-fg))] hover:bg-[rgb(var(--accent-hover))]'
                      : isActive
                        ? 'bg-[rgb(var(--accent-soft))] text-[rgb(var(--accent-soft-fg))]'
                        : 'text-[rgb(var(--fg-muted))] hover:bg-[rgb(var(--surface-muted))] hover:text-[rgb(var(--fg))]',
                    collapsed && 'justify-center px-0',
                  )
                }
                title={collapsed ? item.label : undefined}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!collapsed ? <span className="truncate">{item.label}</span> : null}
              </NavLink>
            )
          })}
        </nav>

        <div className="border-t border-[rgb(var(--border))] p-3 space-y-2">
          <Button
            variant="ghost"
            size={collapsed ? 'icon' : 'default'}
            className={cn('w-full h-9', !collapsed && 'justify-start')}
            onClick={() => setCollapsed((v) => !v)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            {!collapsed ? <span>Collapse</span> : null}
          </Button>
          {!collapsed && profile ? (
            <div className="rounded-lg bg-[rgb(var(--surface-muted))] p-2.5">
              <p className="truncate text-sm font-medium">{profile.full_name || profile.email}</p>
              <div className="mt-1 flex items-center justify-between gap-2">
                <Badge variant={isOwner ? 'accent' : 'neutral'}>{isOwner ? 'Owner' : 'Staff'}</Badge>
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[rgb(var(--fg-muted))] hover:text-[rgb(var(--danger))]"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign out
                </button>
              </div>
            </div>
          ) : collapsed ? (
            <Button variant="ghost" size="icon" className="w-full" onClick={() => void signOut()} aria-label="Sign out">
              <LogOut className="h-4 w-4" />
            </Button>
          ) : null}
        </div>
      </aside>

      {/* Main content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-[rgb(var(--border))] bg-[rgb(var(--surface))]/95 px-4 backdrop-blur lg:h-16 lg:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[rgb(var(--accent))] text-[rgb(var(--accent-fg))] lg:hidden">
              <Camera className="h-4 w-4" />
            </span>
            <p className="truncate text-sm font-semibold lg:text-base">{brandName}</p>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              className="hidden sm:inline-flex text-[rgb(var(--fg-muted))]"
              onClick={() => setSearchOpen(true)}
            >
              <Search className="h-4 w-4" />
              <span>Search…</span>
              <kbd className="rounded bg-[rgb(var(--surface-muted))] px-1.5 text-[10px]">Ctrl+K</kbd>
            </Button>
            <Button variant="ghost" size="icon" className="sm:hidden" onClick={() => setSearchOpen(true)} aria-label="Global search">
              <Search className="h-4 w-4" />
            </Button>
            <Badge variant={online ? 'success' : 'warning'} aria-live="polite" data-testid="network-badge">
              {online ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
              <span>{online ? 'Online' : 'Offline'}</span>
            </Badge>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-5 mb-mobile-nav lg:px-6 lg:pt-6">
          {!online ? (
            <div className="mb-4 rounded-lg border border-[rgb(var(--warning))]/40 bg-[rgb(var(--warning-soft))] px-3.5 py-2.5 text-sm text-[rgb(var(--warning))]">
              You are offline. Cached customers/items stay visible and drafts save on this device. Finalising invoices requires internet.
            </div>
          ) : null}
          {children}
        </main>
      </div>

      {/* Mobile bottom bar */}
      <nav aria-label="Mobile navigation" className="fixed inset-x-0 bottom-0 z-40 border-t border-[rgb(var(--border))] bg-[rgb(var(--surface))] pb-safe lg:hidden">
        <div className="grid h-16 grid-cols-5 items-center px-1">
          <MobileTab to="/" label="Home" icon={Home} active={location.pathname === '/'} />
          <MobileTab to="/bills" label="Bills" icon={FileText} active={location.pathname.startsWith('/bills') && location.pathname !== '/bills/new'} />
          <div className="flex justify-center">
            <Link
              to="/bills/new"
              aria-label="New Bill"
              className="-mt-6 flex h-14 w-14 flex-col items-center justify-center rounded-full bg-[rgb(var(--accent))] text-[rgb(var(--accent-fg))] shadow-lg ring-4 ring-[rgb(var(--surface))] active:scale-95 transition-transform"
            >
              <Plus className="h-6 w-6 stroke-[2.5]" />
            </Link>
          </div>
          <MobileTab to="/customers" label="Customers" icon={Users} active={location.pathname.startsWith('/customers')} />
          <MobileTab to="/more" label="More" icon={Menu} active={['/more', '/products', '/purchases', '/serials', '/jobs', '/expenses', '/reports', '/settings'].some((p) => location.pathname.startsWith(p))} />
        </div>
      </nav>

      <GlobalSearchDialog open={searchOpen} onOpenChange={setSearchOpen} />
    </div>
  )
}

function MobileTab({ to, label, icon: Icon, active }: { to: string; label: string; icon: typeof Home; active: boolean }) {
  return (
    <Link
      to={to}
      className={cn(
        'flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-[11px] font-medium transition-colors',
        active ? 'text-[rgb(var(--accent))]' : 'text-[rgb(var(--fg-muted))]',
      )}
    >
      <Icon className="h-5 w-5" />
      <span className="truncate">{label}</span>
    </Link>
  )
}

function GlobalSearchDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [query, setQuery] = useState('')
  const navigate = useNavigate()
  const docsQ = useDocuments(undefined, open)
  const customersQ = useCustomers(open)
  const productsQ = useProducts(open)
  const serialsQ = useSerialNumbers(open)

  const q = query.trim().toLowerCase()
  const docHits = (docsQ.data ?? []).filter((d) => q && ((d.doc_no ?? '').toLowerCase().includes(q) || String((d.customer_snapshot as Record<string, unknown>)?.name ?? '').toLowerCase().includes(q))).slice(0, 6)
  const custHits = (customersQ.data ?? []).filter((c) => q && (c.name.toLowerCase().includes(q) || c.mobile.toLowerCase().includes(q))).slice(0, 5)
  const prodHits = (productsQ.data ?? []).filter((p) => q && (p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || p.brand.toLowerCase().includes(q) || p.model.toLowerCase().includes(q))).slice(0, 5)
  const snHits = (serialsQ.data ?? []).filter((s) => q && s.serial_no.toLowerCase().includes(q)).slice(0, 5)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Global Search" description="Find invoices, customers, mobile, products, barcodes/SKU, or serial numbers.">
        <div className="space-y-3">
          <Input autoFocus placeholder="Type invoice no, name, mobile, barcode, or serial…" value={query} onChange={(e) => setQuery(e.target.value)} />
          {!q ? (
            <p className="py-4 text-center text-xs text-[rgb(var(--fg-muted))]">Start typing to search across all records.</p>
          ) : docHits.length === 0 && custHits.length === 0 && prodHits.length === 0 && snHits.length === 0 ? (
            <p className="py-4 text-center text-xs text-[rgb(var(--fg-muted))]">No matches for “{query}”.</p>
          ) : (
            <div className="max-h-72 space-y-2 overflow-y-auto text-sm">
              {docHits.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => { onOpenChange(false); navigate(d.status === 'draft' ? `/bills/new?draft=${d.id}` : `/bills/${d.id}`) }}
                  className="flex w-full items-center justify-between rounded-lg border border-[rgb(var(--border))] px-3 py-2 text-left hover:bg-[rgb(var(--surface-muted))]"
                >
                  <span className="font-mono text-xs font-semibold">{d.doc_no || 'DRAFT'}</span>
                  <span className="tabular-nums text-xs">{formatINR(d.grand_total)}</span>
                </button>
              ))}
              {custHits.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => { onOpenChange(false); navigate('/customers') }}
                  className="flex w-full items-center justify-between rounded-lg border border-[rgb(var(--border))] px-3 py-2 text-left hover:bg-[rgb(var(--surface-muted))]"
                >
                  <span>{c.name}</span>
                  <span className="text-xs text-[rgb(var(--fg-muted))]">{c.mobile || 'Customer'}</span>
                </button>
              ))}
              {prodHits.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => { onOpenChange(false); navigate('/products') }}
                  className="flex w-full items-center justify-between rounded-lg border border-[rgb(var(--border))] px-3 py-2 text-left hover:bg-[rgb(var(--surface-muted))]"
                >
                  <span>
                    {p.name}
                    {p.sku ? <span className="ml-2 font-mono text-xs text-[rgb(var(--fg-muted))]">{p.sku}</span> : null}
                  </span>
                  <span className="tabular-nums text-xs">{formatINR(p.selling_price)}</span>
                </button>
              ))}
              {snHits.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => { onOpenChange(false); navigate('/serials') }}
                  className="flex w-full items-center justify-between rounded-lg border border-[rgb(var(--border))] px-3 py-2 text-left hover:bg-[rgb(var(--surface-muted))]"
                >
                  <span className="font-mono text-xs">{s.serial_no}</span>
                  <Badge variant="neutral">{s.status}</Badge>
                </button>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
