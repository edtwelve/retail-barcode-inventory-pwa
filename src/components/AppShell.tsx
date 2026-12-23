import { lazy, Suspense, useCallback, useState } from 'react'
import {
  Download,
  History,
  Loader2,
  LogOut,
  Moon,
  Package,
  PlusCircle,
  Receipt,
  ScanBarcode,
  Store,
  Sun,
  Truck,
  type LucideIcon,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useTheme } from '../context/ThemeContext'
import { usePwaInstall } from '../hooks/usePwaInstall'
import type { UserProfile } from '../types/database'

const SellView = lazy(() =>
  import('./SellView').then((module) => ({ default: module.SellView }))
)

const CatalogView = lazy(() =>
  import('./CatalogView').then((module) => ({ default: module.CatalogView }))
)

const AddInventoryView = lazy(() =>
  import('./AddInventoryView').then((module) => ({
    default: module.AddInventoryView,
  }))
)

const WebOrdersView = lazy(() =>
  import('./WebOrdersView').then((module) => ({
    default: module.WebOrdersView,
  }))
)

const HistoryView = lazy(() =>
  import('./HistoryView').then((module) => ({ default: module.HistoryView }))
)

function ViewLoaderFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-col items-center justify-center gap-2.5 rounded-2xl bg-white py-12 text-center shadow-sm ring-1 ring-[#E4E4E7] dark:bg-[#161619] dark:ring-[#27272A]"
    >
      <Loader2
        className="h-6 w-6 animate-spin text-[#B91C1C] dark:text-[#DC2626]"
        aria-hidden="true"
      />
      <p className="text-sm font-medium text-zinc-500 dark:text-zinc-400">
        Cargando vista...
      </p>
    </div>
  )
}

type TabId =
  | 'vender'
  | 'catalogo'
  | 'agregar'
  | 'pedidos'
  | 'historial'
  | 'mis-ventas'

interface NavTab {
  id: TabId
  label: string
  icon: LucideIcon
}

const ADMIN_TABS: readonly NavTab[] = [
  { id: 'vender', label: 'Vender', icon: ScanBarcode },
  { id: 'catalogo', label: 'Catálogo', icon: Package },
  { id: 'agregar', label: 'Agregar', icon: PlusCircle },
  { id: 'pedidos', label: 'Pedidos', icon: Truck },
  { id: 'historial', label: 'Historial', icon: History },
]

const STAFF_TABS: readonly NavTab[] = [
  { id: 'vender', label: 'Vender', icon: ScanBarcode },
  { id: 'catalogo', label: 'Catálogo', icon: Package },
  { id: 'pedidos', label: 'Pedidos', icon: Truck },
  { id: 'mis-ventas', label: 'Mis Ventas', icon: Receipt },
]

interface AppShellProps {
  profile: UserProfile
}

export function AppShell({ profile }: AppShellProps) {
  const { signOut } = useAuth()
  const { theme, toggleTheme } = useTheme()
  const { canInstall, promptInstall } = usePwaInstall()
  const storeName = import.meta.env.VITE_STORE_NAME || 'Inventario'
  const storeLogoUrl =
    (import.meta.env.VITE_STORE_LOGO_URL as string | undefined)?.trim() || ''
  const tabs = profile.role === 'admin' ? ADMIN_TABS : STAFF_TABS

  const [activeTabId, setActiveTabId] = useState<TabId>('catalogo')
  const [prefilledBarcode, setPrefilledBarcode] = useState<string | null>(null)
  const [signingOut, setSigningOut] = useState(false)

  const currentTab = tabs.find((tab) => tab.id === activeTabId) ?? tabs[0]
  const isAdmin = profile.role === 'admin'

  const handleOpenScanner = useCallback(() => {
    setActiveTabId('vender')
  }, [])

  const handleCreateWithBarcode = useCallback((barcode: string) => {
    setPrefilledBarcode(barcode)
    setActiveTabId('agregar')
  }, [])

  const handleClearPrefilledBarcode = useCallback(() => {
    setPrefilledBarcode(null)
  }, [])

  async function handleSignOut() {
    setSigningOut(true)
    await signOut()
  }

  return (
    <div className="min-h-dvh bg-[#F5F5F6] text-[#111113] flex flex-col transition-colors dark:bg-[#0B0B0D] dark:text-[#F4F4F5] print:min-h-0 print:bg-white! print:text-black!">
      {/* Desktop fixed left sidebar (lg+) */}
      <aside
        aria-label="Menú lateral"
        className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 border-r border-[#E4E4E7] bg-white dark:border-[#27272A] dark:bg-[#161619] print:hidden"
      >
        {/* Brand & User Profile */}
        <div className="border-b border-[#E4E4E7] p-4 space-y-3.5 dark:border-[#27272A]">
          <div className="flex min-w-0 items-center gap-3">
            {storeLogoUrl ? (
              <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#F5F5F6] p-1 ring-1 ring-[#E4E4E7] dark:bg-[#0B0B0D] dark:ring-[#27272A]">
                <img
                  src={storeLogoUrl}
                  alt={storeName}
                  className="h-full w-full object-contain"
                />
              </div>
            ) : (
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#B91C1C] text-white shadow-xs dark:bg-[#DC2626]">
                <Store className="h-5 w-5" aria-hidden="true" />
              </div>
            )}

            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold leading-tight text-[#111113] dark:text-[#F4F4F5]">
                {storeName}
              </p>
              <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                Inventario y POS
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-xl bg-[#F5F5F6] px-3 py-2 ring-1 ring-[#E4E4E7] dark:bg-[#0B0B0D] dark:ring-[#27272A]">
            <span className="min-w-0 truncate text-xs font-medium text-zinc-700 dark:text-zinc-300">
              {profile.full_name}
            </span>
            <span
              className={
                isAdmin
                  ? 'shrink-0 rounded-full bg-[#B91C1C]/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#B91C1C] dark:bg-[#DC2626]/20 dark:text-red-400'
                  : 'shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
              }
            >
              {isAdmin ? 'Admin' : 'Staff'}
            </span>
          </div>
        </div>

        {/* Navigation links */}
        <nav
          aria-label="Navegación principal de escritorio"
          className="flex-1 space-y-1 overflow-y-auto px-3 py-4"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon
            const isActive = tab.id === currentTab.id

            return (
              <button
                key={tab.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => setActiveTabId(tab.id)}
                className={`flex h-11 w-full items-center gap-3 rounded-xl px-3.5 text-sm font-semibold transition-colors ${
                  isActive
                    ? 'bg-[#B91C1C] text-white shadow-xs dark:bg-[#DC2626]'
                    : 'text-zinc-600 hover:bg-zinc-100 hover:text-[#111113] dark:text-zinc-400 dark:hover:bg-zinc-800/70 dark:hover:text-[#F4F4F5]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 truncate">{tab.label}</span>
              </button>
            )
          })}
        </nav>

        {/* Sidebar footer actions */}
        <div className="border-t border-[#E4E4E7] p-3 space-y-2 dark:border-[#27272A]">
          {canInstall && (
            <button
              type="button"
              onClick={() => void promptInstall()}
              aria-label="Instalar aplicación"
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-[#E4E4E7] bg-[#F5F5F6] px-3 text-xs font-semibold text-[#111113] transition-colors hover:bg-zinc-200 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:hover:bg-zinc-800"
            >
              <Download
                className="h-4 w-4 shrink-0 text-[#B91C1C] dark:text-[#DC2626]"
                aria-hidden="true"
              />
              <span>Instalar app</span>
            </button>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={
                theme === 'dark'
                  ? 'Cambiar a modo claro'
                  : 'Cambiar a modo oscuro'
              }
              title={
                theme === 'dark'
                  ? 'Cambiar a modo claro'
                  : 'Cambiar a modo oscuro'
              }
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-white px-2.5 text-xs font-medium text-[#111113] transition-colors hover:bg-zinc-100 active:bg-zinc-200 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:hover:bg-zinc-800"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span className="truncate">
                {theme === 'dark' ? 'Claro' : 'Oscuro'}
              </span>
            </button>

            <button
              type="button"
              disabled={signingOut}
              onClick={() => void handleSignOut()}
              aria-label="Cerrar sesión"
              title="Cerrar sesión"
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-white px-2.5 text-xs font-medium text-[#111113] transition-colors hover:bg-zinc-100 active:bg-zinc-200 disabled:opacity-60 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:hover:bg-zinc-800"
            >
              <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">Salir</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile & tablet compact top header (< lg) */}
      <header className="sticky top-0 z-20 border-b border-[#E4E4E7] bg-white/95 backdrop-blur dark:border-[#27272A] dark:bg-[#161619]/95 lg:hidden print:hidden">
        <div className="mx-auto flex h-14 w-full max-w-7xl items-center justify-between gap-2.5 px-4 md:px-6">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            {storeLogoUrl ? (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#F5F5F6] p-1 ring-1 ring-[#E4E4E7] dark:bg-[#0B0B0D] dark:ring-[#27272A]">
                <img
                  src={storeLogoUrl}
                  alt={storeName}
                  className="h-full w-full object-contain"
                />
              </div>
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#B91C1C] text-white dark:bg-[#DC2626]">
                <Store className="h-4 w-4" aria-hidden="true" />
              </div>
            )}

            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold leading-tight text-[#111113] dark:text-[#F4F4F5]">
                {storeName}
              </p>
              <div className="mt-0.5 flex items-center gap-1.5 min-w-0">
                <span className="truncate text-xs text-zinc-600 dark:text-zinc-400">
                  {profile.full_name}
                </span>
                <span
                  className={
                    isAdmin
                      ? 'shrink-0 rounded-full bg-[#B91C1C]/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#B91C1C] dark:bg-[#DC2626]/20 dark:text-red-400'
                      : 'shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                  }
                >
                  {isAdmin ? 'Admin' : 'Staff'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {canInstall && (
              <button
                type="button"
                onClick={() => void promptInstall()}
                aria-label="Instalar aplicación"
                title="Instalar aplicación"
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-white px-2.5 text-xs font-medium text-[#111113] transition-colors hover:bg-zinc-100 active:bg-zinc-200 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:hover:bg-zinc-800"
              >
                <Download
                  className="h-4 w-4 text-[#B91C1C] dark:text-[#DC2626]"
                  aria-hidden="true"
                />
                <span>Instalar</span>
              </button>
            )}

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={
                theme === 'dark'
                  ? 'Cambiar a modo claro'
                  : 'Cambiar a modo oscuro'
              }
              title={
                theme === 'dark'
                  ? 'Cambiar a modo claro'
                  : 'Cambiar a modo oscuro'
              }
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#E4E4E7] bg-white text-[#111113] transition-colors hover:bg-zinc-100 active:bg-zinc-200 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:hover:bg-zinc-800"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              disabled={signingOut}
              onClick={() => void handleSignOut()}
              aria-label="Cerrar sesión"
              title="Cerrar sesión"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-white px-3 text-xs font-medium text-[#111113] transition-colors hover:bg-zinc-100 active:bg-zinc-200 disabled:opacity-60 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:hover:bg-zinc-800"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Salir</span>
            </button>
          </div>
        </div>
      </header>

      <div className="flex flex-1 flex-col lg:pl-64 print:pl-0">
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-6 pb-24 md:px-6 lg:px-8 lg:pt-8 lg:pb-8 print:max-w-none print:p-0">
          {currentTab.id === 'vender' ? (
            <Suspense fallback={<ViewLoaderFallback />}>
              <SellView
                onCreateWithBarcode={
                  isAdmin ? handleCreateWithBarcode : undefined
                }
              />
            </Suspense>
          ) : currentTab.id === 'catalogo' ? (
            <Suspense fallback={<ViewLoaderFallback />}>
              <CatalogView
                profile={profile}
                onOpenScanner={handleOpenScanner}
              />
            </Suspense>
          ) : isAdmin && currentTab.id === 'agregar' ? (
            <Suspense fallback={<ViewLoaderFallback />}>
              <AddInventoryView
                prefilledBarcode={prefilledBarcode}
                onClearPrefilledBarcode={handleClearPrefilledBarcode}
              />
            </Suspense>
          ) : currentTab.id === 'pedidos' ? (
            <Suspense fallback={<ViewLoaderFallback />}>
              <WebOrdersView profile={profile} />
            </Suspense>
          ) : (
            <Suspense fallback={<ViewLoaderFallback />}>
              <HistoryView profile={profile} />
            </Suspense>
          )}
        </main>
      </div>

      {/* Mobile & tablet bottom tab bar (< lg) */}
      <nav
        aria-label="Navegación principal"
        className="fixed inset-x-0 bottom-0 z-20 border-t border-[#E4E4E7] bg-white/95 backdrop-blur pb-[env(safe-area-inset-bottom)] dark:border-[#27272A] dark:bg-[#161619]/95 lg:hidden print:hidden"
      >
        <div
          className={`mx-auto grid max-w-lg ${
            tabs.length === 5 ? 'grid-cols-5' : 'grid-cols-4'
          }`}
        >
          {tabs.map((tab) => {
            const Icon = tab.icon
            const isActive = tab.id === currentTab.id

            return (
              <button
                key={tab.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => setActiveTabId(tab.id)}
                className={`flex min-h-16 min-w-0 flex-col items-center justify-center gap-1 px-1 py-2 text-[11px] font-medium leading-tight transition-colors ${
                  isActive
                    ? 'text-[#B91C1C] dark:text-[#F4F4F5]'
                    : 'text-zinc-500 hover:text-zinc-800 active:bg-zinc-100 dark:text-zinc-400 dark:hover:text-zinc-200 dark:active:bg-zinc-800/60'
                }`}
              >
                <span
                  className={`flex h-7 ${
                    tabs.length === 5 ? 'w-10' : 'w-11'
                  } items-center justify-center rounded-full transition-colors ${
                    isActive
                      ? 'bg-[#B91C1C] text-white dark:bg-[#DC2626]'
                      : 'bg-transparent'
                  }`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="max-w-full truncate">{tab.label}</span>
              </button>
            )
          })}
        </div>
      </nav>
    </div>
  )
}
