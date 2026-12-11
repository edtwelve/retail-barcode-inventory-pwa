import { useState } from 'react'
import {
  History,
  LogOut,
  Package,
  PlusCircle,
  Receipt,
  ScanBarcode,
  type LucideIcon,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import type { UserProfile } from '../types/database'
import { AddInventoryView } from './AddInventoryView'

type TabId = 'vender' | 'catalogo' | 'agregar' | 'historial' | 'mis-ventas'

interface NavTab {
  id: TabId
  label: string
  icon: LucideIcon
}

const ADMIN_TABS: readonly NavTab[] = [
  { id: 'vender', label: 'Vender', icon: ScanBarcode },
  { id: 'catalogo', label: 'Catálogo', icon: Package },
  { id: 'agregar', label: 'Agregar', icon: PlusCircle },
  { id: 'historial', label: 'Historial', icon: History },
]

const STAFF_TABS: readonly NavTab[] = [
  { id: 'vender', label: 'Vender', icon: ScanBarcode },
  { id: 'catalogo', label: 'Catálogo', icon: Package },
  { id: 'mis-ventas', label: 'Mis Ventas', icon: Receipt },
]

interface AppShellProps {
  profile: UserProfile
}

export function AppShell({ profile }: AppShellProps) {
  const { signOut } = useAuth()
  const storeName = import.meta.env.VITE_STORE_NAME || 'Inventario'
  const tabs = profile.role === 'admin' ? ADMIN_TABS : STAFF_TABS

  const [activeTabId, setActiveTabId] = useState<TabId>('vender')
  const [signingOut, setSigningOut] = useState(false)

  const currentTab = tabs.find((tab) => tab.id === activeTabId) ?? tabs[0]
  const CurrentIcon = currentTab.icon
  const isAdmin = profile.role === 'admin'

  async function handleSignOut() {
    setSigningOut(true)
    await signOut()
  }

  return (
    <div className="min-h-dvh bg-slate-50 flex flex-col print:min-h-0 print:bg-white">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur print:hidden">
        <div className="mx-auto flex h-14 max-w-lg items-center justify-between gap-3 px-4">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold leading-tight text-slate-900">
              {storeName}
            </p>
            <div className="mt-0.5 flex items-center gap-1.5 min-w-0">
              <span className="truncate text-xs text-slate-600">
                {profile.full_name}
              </span>
              <span
                className={
                  isAdmin
                    ? 'shrink-0 rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-indigo-800'
                    : 'shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-800'
                }
              >
                {isAdmin ? 'Admin' : 'Staff'}
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={signingOut}
            onClick={() => void handleSignOut()}
            aria-label="Cerrar sesión"
            title="Cerrar sesión"
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 active:bg-slate-100 disabled:opacity-60"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>Salir</span>
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-lg flex-1 px-4 pt-6 pb-24 print:max-w-none print:p-0">
        {isAdmin && currentTab.id === 'agregar' ? (
          <AddInventoryView />
        ) : (
          <section
            aria-label={currentTab.label}
            className="rounded-2xl bg-white p-6 text-center shadow-sm ring-1 ring-slate-200/80"
          >
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-800">
              <CurrentIcon className="h-6 w-6" aria-hidden="true" />
            </div>
            <h1 className="text-lg font-semibold text-slate-900">
              {currentTab.label}
            </h1>
            <p className="mt-1.5 text-sm text-slate-500">
              Esta sección está lista para el siguiente módulo.
            </p>
          </section>
        )}
      </main>

      <nav
        aria-label="Navegación principal"
        className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white/95 backdrop-blur pb-[env(safe-area-inset-bottom)] print:hidden"
      >
        <div
          className={`mx-auto grid max-w-lg ${
            tabs.length === 4 ? 'grid-cols-4' : 'grid-cols-3'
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
                className={`flex min-h-16 flex-col items-center justify-center gap-1 px-2 py-2 text-xs font-medium transition-colors ${
                  isActive
                    ? 'text-slate-900'
                    : 'text-slate-500 hover:text-slate-700 active:bg-slate-50'
                }`}
              >
                <span
                  className={`flex h-7 w-12 items-center justify-center rounded-full transition-colors ${
                    isActive ? 'bg-slate-900 text-white' : 'bg-transparent'
                  }`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="truncate">{tab.label}</span>
              </button>
            )
          })}
        </div>
      </nav>
    </div>
  )
}
