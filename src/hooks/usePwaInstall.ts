import { useCallback, useEffect, useState } from 'react'

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[]
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed'
    platform: string
  }>
  prompt(): Promise<void>
}

interface NavigatorWithStandalone extends Navigator {
  standalone?: boolean
}

function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') {
    return false
  }

  const standaloneMedia =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches
  const iosStandalone =
    (window.navigator as NavigatorWithStandalone).standalone === true

  return standaloneMedia || iosStandalone
}

export function usePwaInstall() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null)
  const [isStandalone, setIsStandalone] = useState<boolean>(() =>
    isStandaloneMode()
  )

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }

    const mediaQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(display-mode: standalone)')
        : null

    const handleDisplayModeChange = () => {
      const standalone = isStandaloneMode()
      setIsStandalone(standalone)
      if (standalone) {
        setDeferredPrompt(null)
      }
    }

    const handleBeforeInstallPrompt = (event: Event) => {
      if (isStandaloneMode()) {
        return
      }
      event.preventDefault()
      setDeferredPrompt(event as BeforeInstallPromptEvent)
    }

    const handleAppInstalled = () => {
      setDeferredPrompt(null)
      setIsStandalone(true)
    }

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
    window.addEventListener('appinstalled', handleAppInstalled)
    mediaQuery?.addEventListener('change', handleDisplayModeChange)

    return () => {
      window.removeEventListener(
        'beforeinstallprompt',
        handleBeforeInstallPrompt
      )
      window.removeEventListener('appinstalled', handleAppInstalled)
      mediaQuery?.removeEventListener('change', handleDisplayModeChange)
    }
  }, [])

  const promptInstall = useCallback(async () => {
    if (!deferredPrompt) {
      return
    }

    const promptEvent = deferredPrompt
    setDeferredPrompt(null)

    try {
      await promptEvent.prompt()
      const { outcome } = await promptEvent.userChoice
      if (outcome === 'accepted') {
        setIsStandalone(true)
      }
    } catch {
      // Ignore interrupted or unsupported browser install prompts
    }
  }, [deferredPrompt])

  return {
    canInstall: !isStandalone && deferredPrompt !== null,
    promptInstall,
  }
}
