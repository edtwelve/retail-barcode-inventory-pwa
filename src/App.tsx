import { AlertCircle, Loader2, LogOut, RefreshCw } from 'lucide-react'
import { AppShell } from './components/AppShell'
import { LoginForm } from './components/LoginForm'
import { AuthProvider, useAuth } from './context/AuthContext'

function AppContent() {
  const { session, profile, loading, profileError, signOut, retryProfile } =
    useAuth()
  const storeName = import.meta.env.VITE_STORE_NAME || 'Inventario'

  if (loading) {
    return (
      <div className="min-h-dvh bg-slate-50 px-4 flex flex-col items-center justify-center text-center">
        <Loader2
          className="h-9 w-9 animate-spin text-slate-900"
          aria-hidden="true"
        />
        <p className="mt-4 text-base font-semibold text-slate-900">
          {storeName}
        </p>
        <p className="mt-1 text-sm text-slate-500">Verificando sesión...</p>
      </div>
    )
  }

  if (!session) {
    return <LoginForm />
  }

  if (!profile) {
    return (
      <div className="min-h-dvh bg-slate-50 px-4 py-8 flex flex-col items-center justify-center">
        <div
          role="alert"
          className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-sm ring-1 ring-slate-200/80"
        >
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-600">
            <AlertCircle className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-lg font-semibold text-slate-900">
            Error al cargar el perfil
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            {profileError ||
              'No se pudo obtener la información de tu perfil en este momento.'}
          </p>

          <div className="mt-6 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={retryProfile}
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white transition-colors hover:bg-slate-800 active:bg-slate-950"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>Reintentar</span>
            </button>
            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 active:bg-slate-100"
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
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  )
}
