import { useState, type FormEvent } from 'react'
import {
  AlertCircle,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  Moon,
  Store,
  Sun,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useTheme } from '../context/ThemeContext'

export function LoginForm() {
  const { signIn } = useAuth()
  const { theme, toggleTheme } = useTheme()
  const storeName = import.meta.env.VITE_STORE_NAME || 'Inventario'
  const storeLogoUrl =
    (import.meta.env.VITE_STORE_LOGO_URL as string | undefined)?.trim() || ''

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    const trimmedEmail = email.trim()
    if (!trimmedEmail || !password) {
      setErrorMessage('Ingresa tu correo electrónico y contraseña.')
      return
    }

    setSubmitting(true)
    setErrorMessage(null)

    const { error } = await signIn(trimmedEmail, password)
    if (error) {
      setErrorMessage(error)
    }

    setSubmitting(false)
  }

  return (
    <div className="relative min-h-dvh bg-[#F5F5F6] px-4 py-8 flex flex-col justify-center transition-colors dark:bg-[#0B0B0D]">
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={
          theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'
        }
        title={
          theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'
        }
        className="absolute right-4 top-4 inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#E4E4E7] bg-white text-[#111113] shadow-xs transition-colors hover:bg-zinc-100 active:bg-zinc-200 dark:border-[#27272A] dark:bg-[#161619] dark:text-[#F4F4F5] dark:hover:bg-zinc-800"
      >
        {theme === 'dark' ? (
          <Sun className="h-4 w-4" aria-hidden="true" />
        ) : (
          <Moon className="h-4 w-4" aria-hidden="true" />
        )}
      </button>

      <div className="w-full max-w-sm mx-auto">
        <div className="text-center mb-8">
          {storeLogoUrl ? (
            <div className="inline-flex h-16 w-16 items-center justify-center overflow-hidden rounded-2xl bg-white p-2 shadow-sm ring-1 ring-[#E4E4E7] mb-4 dark:bg-[#161619] dark:ring-[#27272A]">
              <img
                src={storeLogoUrl}
                alt={storeName}
                className="h-full w-full object-contain"
              />
            </div>
          ) : (
            <div className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-[#B91C1C] text-white shadow-sm mb-4 dark:bg-[#DC2626]">
              <Store className="h-7 w-7" aria-hidden="true" />
            </div>
          )}
          <h1 className="text-2xl font-bold tracking-tight text-[#111113] dark:text-[#F4F4F5]">
            {storeName}
          </h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Inicia sesión para gestionar ventas e inventario
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          noValidate
          className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-[#E4E4E7] space-y-5 dark:bg-[#161619] dark:ring-[#27272A]"
        >
          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl bg-rose-50 px-3.5 py-3 text-sm text-rose-800 ring-1 ring-rose-200 dark:bg-rose-950/50 dark:text-rose-200 dark:ring-rose-900/70"
            >
              <AlertCircle
                className="h-5 w-5 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400"
                aria-hidden="true"
              />
              <span>{errorMessage}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="login-email"
              className="block text-sm font-medium text-zinc-700 dark:text-zinc-300"
            >
              Correo electrónico
            </label>
            <div className="relative">
              <Mail
                className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-zinc-400 dark:text-zinc-500"
                aria-hidden="true"
              />
              <input
                id="login-email"
                name="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                required
                disabled={submitting}
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value)
                  if (errorMessage) setErrorMessage(null)
                }}
                placeholder="usuario@tienda.com"
                className="h-12 w-full rounded-xl border border-[#E4E4E7] bg-white pl-11 pr-3.5 text-base text-[#111113] placeholder:text-zinc-400 focus:border-[#B91C1C] focus:outline-none focus:ring-2 focus:ring-[#B91C1C]/20 disabled:bg-zinc-100 disabled:text-zinc-500 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:placeholder:text-zinc-500 dark:focus:border-[#DC2626] dark:focus:ring-[#DC2626]/25 dark:disabled:bg-zinc-900 dark:disabled:text-zinc-500"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="login-password"
              className="block text-sm font-medium text-zinc-700 dark:text-zinc-300"
            >
              Contraseña
            </label>
            <div className="relative">
              <Lock
                className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-zinc-400 dark:text-zinc-500"
                aria-hidden="true"
              />
              <input
                id="login-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                disabled={submitting}
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value)
                  if (errorMessage) setErrorMessage(null)
                }}
                placeholder="••••••••"
                className="h-12 w-full rounded-xl border border-[#E4E4E7] bg-white pl-11 pr-12 text-base text-[#111113] placeholder:text-zinc-400 focus:border-[#B91C1C] focus:outline-none focus:ring-2 focus:ring-[#B91C1C]/20 disabled:bg-zinc-100 disabled:text-zinc-500 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:placeholder:text-zinc-500 dark:focus:border-[#DC2626] dark:focus:ring-[#DC2626]/25 dark:disabled:bg-zinc-900 dark:disabled:text-zinc-500"
              />
              <button
                type="button"
                disabled={submitting}
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={
                  showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'
                }
                className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-700 active:bg-zinc-100 disabled:opacity-50 dark:text-zinc-400 dark:hover:text-zinc-200 dark:active:bg-zinc-800"
              >
                {showPassword ? (
                  <EyeOff className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <Eye className="h-5 w-5" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#B91C1C] px-4 text-base font-semibold text-white shadow-sm transition-colors hover:bg-[#991B1B] active:bg-[#7F1D1D] focus:outline-none focus:ring-2 focus:ring-[#B91C1C] focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70 dark:bg-[#DC2626] dark:hover:bg-[#EF4444] dark:focus:ring-[#DC2626] dark:focus:ring-offset-[#161619]"
          >
            {submitting ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                <span>Ingresando...</span>
              </>
            ) : (
              <span>Iniciar sesión</span>
            )}
          </button>
        </form>
      </div>
    </div>
  )
}
