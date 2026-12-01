// Le module `virtual:pwa-register/react` n'existe que dans le build de Vite : les tests le remplacent par ce module inerte
// (alias de la configuration de test), que `vi.mock` surcharge quand un test veut une nouvelle version prête.
export function useRegisterSW(_options?: { onNeedReload?: () => void }) {
  return {
    needRefresh: [false, () => undefined] as const,
    offlineReady: [false, () => undefined] as const,
    updateServiceWorker: () => Promise.resolve(),
  }
}
