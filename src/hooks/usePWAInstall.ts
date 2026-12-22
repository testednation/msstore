import { useCallback, useEffect, useState } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

declare global {
  interface Window {
    __sideloadDeferredPrompt?: BeforeInstallPromptEvent | null;
  }
}

type Listener = () => void;

const listeners = new Set<Listener>();
let sharedPrompt: BeforeInstallPromptEvent | null = null;
let sharedInstalled = false;
let initialized = false;

function notifyAll() {
  for (const fn of listeners) {
    fn();
  }
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: window-controls-overlay)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

function initGlobalInstallCapture() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  sharedInstalled = detectStandalone();

  if (window.__sideloadDeferredPrompt) {
    sharedPrompt = window.__sideloadDeferredPrompt;
    window.__sideloadDeferredPrompt = null;
  }

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    sharedPrompt = e as BeforeInstallPromptEvent;
    notifyAll();
  });

  window.addEventListener('appinstalled', () => {
    sharedInstalled = true;
    sharedPrompt = null;
    window.__sideloadDeferredPrompt = null;
    notifyAll();
  });

  const mediaQuery = window.matchMedia('(display-mode: standalone)');
  const onModeChange = () => {
    sharedInstalled = detectStandalone();
    notifyAll();
  };
  if (typeof mediaQuery.addEventListener === 'function') {
    mediaQuery.addEventListener('change', onModeChange);
  }
}

// Initialize immediately on module evaluation so beforeinstallprompt is never missed
initGlobalInstallCapture();

export function usePWAInstall() {
  const [, setTick] = useState(0);
  const [swReady, setSwReady] = useState(false);

  const isIOS =
    typeof window !== 'undefined' &&
    /iphone|ipad|ipod/.test(window.navigator.userAgent.toLowerCase());

  const isInIframe =
    typeof window !== 'undefined' &&
    (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

  useEffect(() => {
    initGlobalInstallCapture();
    const forceUpdate = () => setTick((t) => t + 1);
    listeners.add(forceUpdate);

    // Sync any prompt that arrived right before subscription
    if (window.__sideloadDeferredPrompt && !sharedPrompt) {
      sharedPrompt = window.__sideloadDeferredPrompt;
      window.__sideloadDeferredPrompt = null;
      forceUpdate();
    }

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.ready
        .then(() => setSwReady(true))
        .catch(() => {});
    }

    return () => {
      listeners.delete(forceUpdate);
    };
  }, []);

  const install = useCallback(async () => {
    if (!sharedPrompt) return false;
    const promptEvent = sharedPrompt;
    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    if (outcome === 'accepted') {
      sharedInstalled = true;
      sharedPrompt = null;
      notifyAll();
      return true;
    }
    return false;
  }, []);

  return {
    isInstallable: Boolean(sharedPrompt),
    isInstalled: sharedInstalled,
    isIOS,
    isInIframe,
    swReady,
    install,
  };
}
