import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { creeRouteur } from '../../router'
import { legalLinks } from '../../textes/legal-links'
import { settings } from '../../textes/settings'
import { verifieAxe } from '../../test/axe'
import { MotionProvider } from '../../ui/MotionProvider'

// À l'ouest d'UTC, avant tout import : un jour de l'API lu dans le fuseau de l'appareil y reculerait d'un jour.
const { deviceTimeZone } = vi.hoisted(() => {
  const deviceTimeZone = process.env.TZ
  process.env.TZ = 'Pacific/Honolulu'
  return { deviceTimeZone }
})
afterAll(() => {
  if (deviceTimeZone === undefined) delete process.env.TZ
  else process.env.TZ = deviceTimeZone
})

const textes = settings.about

// Le routeur réel, l'arbre de routes réel et le client réel : seul le réseau est simulé.
const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
afterEach(() => serveur.resetHandlers())
afterAll(() => serveur.close())

const API = 'http://localhost:3000/api/v1'
const PROBLEME = { 'Content-Type': 'application/problem+json' }
const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: null }

const NOUVEAUTES = [
  { id: 'telecharger', date: '2026-12-12', text: 'Tu peux télécharger toutes tes données, depuis Réglages.' },
  { id: 'retirer', date: '2026-11-30', text: '<b>Tu peux</b> retirer l’autre personne du foyer.' },
  { id: 'quitter', date: '2026-01-01', text: 'Tu peux quitter ton foyer.' },
]

const VERSION = { version: '2026.12.13-7e19ef3' }

function api(
  aPropos: () => Response = () => HttpResponse.json({ api_version: 'abc123', news: NOUVEAUTES }),
  version: () => Response = () => HttpResponse.json(VERSION),
) {
  const lectures = { aPropos: 0 }
  serveur.use(
    http.get('http://localhost:3000/version.json', version),
    http.get(`${API}/me`, () => HttpResponse.json(SAM)),
    // La carte « Aide et bugs » lit « Mes signalements » : son point vert.
    http.get(`${API}/me/bug-reports`, () => HttpResponse.json({ items: [], next_cursor: null })),
    http.get(`${API}/about`, () => {
      lectures.aPropos += 1
      return aPropos()
    }),
  )
  return lectures
}

function monte() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: ['/reglages/a-propos'] }) })
  return render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <MotionProvider>
          <RouterProvider router={routeur} />
        </MotionProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
}

const quoiDeNeuf = () => screen.findByRole('region', { name: textes.news })
const nouveautes = async () =>
  within(await within(await quoiDeNeuf()).findByRole('list'))
    .getAllByRole('listitem')
    .map((nouveaute) => [nouveaute.querySelector('time')?.getAttribute('dateTime'), nouveaute.textContent])

describe('« À propos » (§ 11)', () => {
  it('« Quoi de neuf » : les nouveautés de l’API, dans son ordre, datées, en texte', async () => {
    api()
    const { container } = monte()
    expect(await screen.findByRole('heading', { name: settings.lines.about, level: 1 })).toBeVisible()
    expect(await nouveautes()).toEqual([
      ['2026-12-12', '12 décembre 2026Tu peux télécharger toutes tes données, depuis Réglages.'],
      ['2026-11-30', '30 novembre 2026<b>Tu peux</b> retirer l’autre personne du foyer.'],
      ['2026-01-01', '1 janvier 2026Tu peux quitter ton foyer.'],
    ])
    expect(container.querySelector('b')).toBeNull()
    await verifieAxe(container)
  })

  it('la version : celle du front, que le build a écrite, jamais celle de l’API', async () => {
    api()
    monte()
    expect(await screen.findByText(textes.version('2026.12.13-7e19ef3'))).toBeVisible()
    expect(screen.queryByText(/abc123/)).toBeNull()
  })

  it('une version illisible est dite inconnue, et le reste de l’écran est là', async () => {
    api(undefined, () => new HttpResponse(null, { status: 404 }))
    monte()
    expect(await screen.findByText(textes.version(null))).toBeVisible()
    expect(await nouveautes()).toHaveLength(3)
  })

  it('moins de trois nouveautés : celles qu’il y a', async () => {
    api(() => HttpResponse.json({ api_version: 'abc123', news: NOUVEAUTES.slice(0, 1) }))
    monte()
    expect(await nouveautes()).toHaveLength(1)
  })

  it('aucune nouveauté : le dit, sans liste vide', async () => {
    api(() => HttpResponse.json({ api_version: 'abc123', news: [] }))
    monte()
    const bloc = await quoiDeNeuf()
    expect(await within(bloc).findByText(textes.nothingNew)).toBeVisible()
    expect(within(bloc).queryByRole('list')).toBeNull()
  })

  it('une lecture en échec n’est pas « rien de neuf » : elle le dit, les licences restent, et « Réessayer » relit', async () => {
    let enPanne = true
    const lectures = api(() =>
      enPanne
        ? HttpResponse.json({ type: 'x', title: 'Panne', status: 500, detail: '', instance: 'r1', code: 'erreur_interne' }, { status: 500, headers: PROBLEME })
        : HttpResponse.json({ api_version: 'abc123', news: NOUVEAUTES }),
    )
    monte()
    const bloc = await quoiDeNeuf()
    expect(await within(bloc).findByText(textes.readFailed)).toBeVisible()
    expect(within(bloc).queryByText(textes.nothingNew)).toBeNull()
    expect(screen.getByRole('region', { name: textes.licences })).toBeVisible()
    enPanne = false
    const avant = lectures.aPropos
    await userEvent.click(within(bloc).getByRole('button', { name: textes.retry }))
    expect(await nouveautes()).toHaveLength(3)
    expect(lectures.aPropos).toBe(avant + 1)
  })

  it('les licences des polices mènent à leurs textes, servis par l’appli', async () => {
    api()
    monte()
    const licences = await screen.findByRole('region', { name: textes.licences })
    expect(within(licences).getByText(textes.fonts)).toBeVisible()
    expect(within(licences).getByText(textes.drawings)).toBeVisible()
    expect(within(licences).getByRole('link', { name: textes.fontLicence('Fredoka') })).toHaveAttribute('href', '/licences/LICENCE-fredoka-OFL.txt')
    expect(within(licences).getByRole('link', { name: textes.fontLicence('Nunito') })).toHaveAttribute('href', '/licences/LICENCE-nunito-OFL.txt')
  })

  it('mène à la confidentialité et aux conditions, les pages publiques', async () => {
    api()
    monte()
    const regles = await screen.findByRole('region', { name: legalLinks.heading })
    expect(within(regles).getByRole('link', { name: legalLinks.privacy })).toHaveAttribute('href', '/confidentialite')
    expect(within(regles).getByRole('link', { name: legalLinks.terms })).toHaveAttribute('href', '/conditions')
  })
})
