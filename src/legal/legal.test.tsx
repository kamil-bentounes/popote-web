import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { creeRouteur } from '../router'
import { legal } from '../textes/legal'
import { legalLinks } from '../textes/legal-links'
import { navigation } from '../textes/navigation'
import { verifieAxe } from '../test/axe'
import { DESKTOP, PHONE, setViewport } from '../test/viewport'
import { MotionProvider } from '../ui/MotionProvider'

// Aucun gestionnaire : une page publique se lit sans l'API. Toute requête est relevée, et chaque test veut n'en voir aucune.
const serveur = setupServer()
const requetes: string[] = []
beforeAll(() => {
  serveur.listen({ onUnhandledFrame: 'error' })
  serveur.events.on('request:start', ({ request }) => requetes.push(request.url))
})
beforeEach(() => {
  requetes.length = 0
})
afterEach(() => {
  serveur.resetHandlers()
  setViewport(PHONE)
})
afterAll(() => serveur.close())

/*
 * Ceux qui reçoivent des données des personnes, d'après le code et les docs de popote-api (docs/securite.md § 7.7, docs/ia.md,
 * docs/security/*.md, ia/llm-config.yaml) : en ajouter un à l'appli, c'est l'ajouter ici, et la page doit le nommer.
 */
const SOUS_TRAITANTS = ['Supabase', 'Scaleway', 'Cloudflare', 'Google', 'Groq', 'Enable Banking', 'Apple', 'Mozilla', 'Microsoft', 'Sentry']

function monte(adresse: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: [adresse] }) })
  const rendu = render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <MotionProvider>
          <RouterProvider router={routeur} />
        </MotionProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
  return { ...rendu, routeur }
}

const PAGES = [
  { adresse: '/confidentialite', titre: legal.privacy.title, onglet: navigation.titreConfidentialite, autre: legalLinks.terms, versLAutre: '/conditions' },
  { adresse: '/conditions', titre: legal.terms.title, onglet: navigation.titreConditions, autre: legalLinks.privacy, versLAutre: '/confidentialite' },
] as const

describe.each(PAGES)('$adresse, une page publique', ({ adresse, titre, onglet, autre, versLAutre }) => {
  it.each([
    ['un téléphone', PHONE],
    ['un PC', DESKTOP],
  ])('se lit sans session sur %s : son titre, son onglet, sans aucune requête ni violation axe', async (_appareil, taille) => {
    setViewport(taille)
    const { container, routeur } = monte(adresse)
    expect(await screen.findByRole('heading', { name: titre, level: 1 })).toBeInTheDocument()
    await waitFor(() => expect(document.title).toBe(onglet))
    expect(routeur.state.location.pathname).toBe(adresse)
    expect(screen.getByText(legal.updated)).toBeInTheDocument()
    expect(await verifieAxe(container)).toEqual([])
    expect(requetes).toEqual([])
  })

  it('mène à l’autre page et ramène à Popote', async () => {
    const user = userEvent.setup()
    const { routeur } = monte(adresse)
    expect(await screen.findByRole('link', { name: legal.back })).toHaveAttribute('href', '/')
    await user.click(screen.getByRole('link', { name: autre }))
    await waitFor(() => expect(routeur.state.location.pathname).toBe(versLAutre))
    expect(requetes).toEqual([])
  })

  it('donne l’éditeur et une adresse pour écrire', async () => {
    monte(adresse)
    expect(await screen.findByRole('link', { name: legal.contact })).toHaveAttribute('href', `mailto:${legal.contact}`)
    expect(screen.getAllByText(legal.publisher, { exact: false }).length).toBeGreaterThan(0)
  })
})

describe('/confidentialite', () => {
  it('nomme chacun de ceux qui reçoivent des données', async () => {
    monte('/confidentialite')
    const destinataires = await screen.findByRole('region', { name: legal.privacy.recipients.title })
    const nommes = within(destinataires)
      .getAllByRole('heading', { level: 3 })
      .map((titre) => titre.textContent ?? '')
    const absents = SOUS_TRAITANTS.filter((nom) => !nommes.some((nomme) => nomme.includes(nom)))
    expect(absents).toEqual([])
  })

  it('dit pour chaque donnée à quoi elle sert, sa base légale, qui la reçoit et combien de temps', async () => {
    monte('/confidentialite')
    const donnees = await screen.findByRole('region', { name: legal.privacy.data.title })
    const fiches = within(donnees).getAllByRole('article')
    expect(fiches).toHaveLength(legal.privacy.data.items.length)
    for (const fiche of fiches) {
      const termes = within(fiche)
        .getAllByRole('term')
        .map((terme) => terme.textContent)
      expect(termes).toEqual(Object.values(legal.privacy.data.labels))
    }
  })

  it('dit les droits et où les exercer, la banque, et la plainte à la CNIL', async () => {
    monte('/confidentialite')
    expect(await screen.findByRole('region', { name: legal.privacy.rights.title })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: legal.privacy.bank.title })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: legal.privacy.rights.complaint.link })).toHaveAttribute(
      'href',
      'https://www.cnil.fr/fr/adresser-une-plainte',
    )
  })
})

describe('/conditions', () => {
  // Les mentions de la LCEN (art. 1-1) pour un éditeur non professionnel : le nom, l'adresse et le téléphone de chaque hébergeur.
  it.each([
    ['Cloudflare, Inc.', '101 Townsend St, San Francisco, CA 94107, États-Unis', '+1 650 319 8930', 'tel:+16503198930'],
    ['Scaleway SAS', '8 rue de la Ville-l’Évêque, 75008 Paris, France', '+33 1 84 13 00 00', 'tel:+33184130000'],
  ])('nomme l’hébergeur %s, son adresse et un téléphone qu’on peut appeler', async (nom, adresse, telephone, lien) => {
    monte('/conditions')
    const mentions = await screen.findByRole('region', { name: legal.terms.legalNotice.title })
    const hebergeur = within(mentions).getByText(nom, { exact: false }).closest('li')!
    expect(hebergeur).toHaveTextContent(adresse)
    expect(within(hebergeur).getByRole('link', { name: telephone })).toHaveAttribute('href', lien)
  })
})
