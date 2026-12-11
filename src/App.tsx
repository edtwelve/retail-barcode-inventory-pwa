import { AlertCircle, Loader2, LogOut, RefreshCw } from 'lucide-react'
import { AppShell } from './components/AppShell'
import { LoginForm } from './components/LoginForm'
import { AuthProvider, useAuth } from './context/AuthContext'
import { ThemeProvider } from './context/ThemeContext'

function AppContent() {
  const { session, profile, loading, profileError, signOut, retryProfile } =
    useAuth()
  const storeName = import.meta.env.VITE_STORE_NAME || 'Inventario'

  if (loading) {
    return (
      <div className="min-h-dvh bg-[#F5F5F6] px-4 flex flex-col items-center justify-center text-center dark:bg-[#0B0B0D]">
        <Loader2
          className="h-9 w-9 animate-spin text-[#B91C1C] dark:text-[#DC2626]"
          aria-hidden="true"
        />
        <p className="mt-4 text-base font-semibold text-[#111113] dark:text-[#F4F4F5]">
          {storeName}
        </p>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          Verificando sesión...
        </p>
      </div>
    )
  }

  if (!session) {
    return <LoginForm />
  }

  if (!profile) {
    return (
      <div className="min-h-dvh bg-[#F5F5F6] px-4 py-8 flex flex-col items-center justify-center dark:bg-[#0B0B0D]">
        <div
          role="alert"
          className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-sm ring-1 ring-[#E4E4E7] dark:bg-[#161619] dark:ring-[#27272A]"
        >
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
            <AlertCircle className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-lg font-semibold text-[#111113] dark:text-[#F4F4F5]">
            Error al cargar el perfil
          </h1>
          <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
            {profileError ||
              'No se pudo obtener la información de tu perfil en este momento.'}
          </p>

          <div className="mt-6 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={retryProfile}
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#B91C1C] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#991B1B] active:bg-[#7F1D1D] dark:bg-[#DC2626] dark:hover:bg-[#EF4444]"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>Reintentar</span>
            </button>
            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-[#E4E4E7] bg-white px-4 text-sm font-semibold text-[#111113] transition-colors hover:bg-zinc-50 active:bg-zinc-100 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:hover:bg-zinc-900"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Cerrar sesión</span>
            </button>
          </div>
        </div>
      </div>
    )
  }

  return <AppShell profile={profile} />
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <AppContent />
      </AuthProvider>
    </ThemeProvider>
  )
}
