import { MutationObserver, onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { verifieAxe } from '../test/axe'
import { pwa } from '../textes/pwa'
import { MiseAJour } from './MiseAJour'
import { useSaisieEnCours } from './saisie-en-cours'

const inscription = vi.hoisted(() => ({ needRefresh: false, update: vi.fn<(recharge?: boolean) => Promise<void>>(), options: {} as { onNeedReload?: () => void } }))
vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: (options: { onNeedReload?: () => void }) => {
    inscription.options = options
    return {
      needRefresh: [inscription.needRefresh, () => undefined],
      offlineReady: [false, () => undefined],
      updateServiceWorker: inscription.update,
    }
  },
}))

beforeEach(() => {
  inscription.needRefresh = false
  inscription.update.mockReset().mockResolvedValue(undefined)
  recharge.mockReset()
  onlineManager.setOnline(true)
})
afterEach(() => onlineManager.setOnline(true))

function Formulaire({ modifie }: { modifie: boolean }) {
  useSaisieEnCours(modifie)
  return null
}

const recharge = vi.fn<() => void>()

function monte(client = new QueryClient(), modifie = false) {
  const arbre = (m: boolean) => (
    <StrictMode>
      <QueryClientProvider client={client}>
        <Formulaire modifie={m} />
        <MiseAJour recharge={recharge} />
      </QueryClientProvider>
    </StrictMode>
  )
  const rendu = render(arbre(modifie))
  return { client, ...rendu, modifie: (m: boolean) => rendu.rerender(arbre(m)), relit: () => rendu.rerender(arbre(modifie)) }
}

const bouton = () => screen.getByRole('button', { name: pwa.recharger })

describe('MiseAJour', () => {
  it('sans nouvelle version : la région `status` existe, vide, et rien d’autre', () => {
    const { container } = monte()
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    expect(screen.queryByRole('button')).toBeNull()
    expect(container).not.toHaveTextContent(pwa.prete)
  })

  it('une nouvelle version prête : la phrase est dite dans la région (la même, qui existait déjà), et « Recharger » apparaît', () => {
    const { relit } = monte()
    const region = screen.getByRole('status')
    inscription.needRefresh = true
    relit()
    expect(screen.getByRole('status')).toBe(region)
    expect(region).toHaveTextContent(pwa.prete)
    expect(bouton()).not.toHaveAttribute('aria-disabled')
  })

  it('un clic recharge UNE fois, par le service worker : jamais de rechargement forcé sans clic', async () => {
    inscription.needRefresh = true
    const user = userEvent.setup()
    monte()
    expect(inscription.update).not.toHaveBeenCalled()
    await user.click(bouton())
    expect(inscription.update).toHaveBeenCalledOnce()
  })

  it('un formulaire modifié retient le bouton (clic et clavier) et le dit ; terminé, il se libère tout seul', async () => {
    inscription.needRefresh = true
    const user = userEvent.setup()
    const { modifie } = monte(new QueryClient(), true)
    expect(bouton()).toHaveAttribute('aria-disabled', 'true')
    expect(bouton()).toHaveAccessibleDescription(pwa.saisieEnCours)
    await user.click(bouton())
    await user.tab()
    await user.keyboard('{Enter}')
    expect(inscription.update).not.toHaveBeenCalled()
    modifie(false)
    expect(bouton()).not.toHaveAttribute('aria-disabled')
    await user.click(bouton())
    expect(inscription.update).toHaveBeenCalledOnce()
  })

  it('une écriture en cours, ou suspendue faute de réseau, retient le bouton ; elle partie, il se libère', async () => {
    inscription.needRefresh = true
    const client = new QueryClient()
    monte(client)
    expect(bouton()).not.toHaveAttribute('aria-disabled')
    onlineManager.setOnline(false)
    const ecriture = new MutationObserver(client, { mutationFn: () => Promise.resolve('fait') })
    let envoi: Promise<unknown> = Promise.resolve()
    act(() => {
      envoi = ecriture.mutate()
    })
    await vi.waitFor(() => expect(bouton()).toHaveAttribute('aria-disabled', 'true'))
    expect(bouton()).toHaveAccessibleDescription(pwa.ecritureEnAttente)
    act(() => onlineManager.setOnline(true))
    await act(async () => void (await envoi))
    await vi.waitFor(() => expect(bouton()).not.toHaveAttribute('aria-disabled'))
  })

  it('le nouveau service worker qui prend la main recharge cet onglet tout de suite quand rien n’est en cours', () => {
    inscription.needRefresh = true
    monte()
    act(() => inscription.options.onNeedReload?.())
    expect(recharge).toHaveBeenCalledOnce()
  })

  it('un onglet qui a une saisie en cours NE se recharge PAS quand un autre onglet a cliqué : il attend la fin de la saisie', () => {
    inscription.needRefresh = true
    const { modifie } = monte(new QueryClient(), true)
    act(() => inscription.options.onNeedReload?.())
    expect(recharge).not.toHaveBeenCalled()
    modifie(false)
    expect(recharge).toHaveBeenCalledOnce()
    modifie(true)
    modifie(false)
    expect(recharge).toHaveBeenCalledOnce()
  })

  it('une écriture qui n’est pas partie retient aussi le rechargement des autres onglets', async () => {
    inscription.needRefresh = true
    const client = new QueryClient()
    monte(client)
    onlineManager.setOnline(false)
    const ecriture = new MutationObserver(client, { mutationFn: () => Promise.resolve('fait') })
    let envoi: Promise<unknown> = Promise.resolve()
    act(() => {
      envoi = ecriture.mutate()
    })
    await vi.waitFor(() => expect(bouton()).toHaveAttribute('aria-disabled', 'true'))
    act(() => inscription.options.onNeedReload?.())
    expect(recharge).not.toHaveBeenCalled()
    act(() => onlineManager.setOnline(true))
    await act(async () => void (await envoi))
    await vi.waitFor(() => expect(recharge).toHaveBeenCalledOnce())
  })

  it('passe axe, libre et retenu', async () => {
    inscription.needRefresh = true
    const { container, modifie } = monte()
    expect(await verifieAxe(container)).toEqual([])
    modifie(true)
    expect(await verifieAxe(container)).toEqual([])
  })
})
