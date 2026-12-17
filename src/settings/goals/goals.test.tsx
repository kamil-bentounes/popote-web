import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { creeRouteur } from '../../router'
import { composants } from '../../textes/composants'
import { erreurs } from '../../textes/erreurs'
import { navigation } from '../../textes/navigation'
import { settings } from '../../textes/settings'
import { verifieAxe } from '../../test/axe'
import { plain } from '../../test/home'
import { MotionProvider } from '../../ui/MotionProvider'

const textes = settings.goals

// Le routeur réel, l'arbre de routes réel et le client réel : seul le réseau est simulé.
const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  serveur.resetHandlers()
  onlineManager.setOnline(true)
})
afterAll(() => serveur.close())

const API = 'http://localhost:3000/api/v1'
const PROBLEME = { 'Content-Type': 'application/problem+json' }
const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Sam et Léa' } }
const MOI = { id: 'p1', first_name: 'Sam', role: 'owner', is_me: true }
const LEA = { id: '00000000-0000-4000-8000-00000000000b', first_name: 'Léa', role: 'member', is_me: false }
const FOYER = { id: 'f1', name: 'Sam et Léa', seats: 2, members: [MOI, LEA] }
const SEUL = { ...FOYER, members: [MOI] }

// Des bornes qui ne sont pas celles de la spec : l'écran ne doit écrire que celles de l'API.
const BORNES = { energy_kcal: { min: 1000, max: 4000, step: 50 }, protein_g: { min: 40, max: 250, step: 5 } }
const OBJECTIFS = {
  bounds: BORNES,
  current: { energy_kcal: 2000, protein_g: 120, effective_from: '2026-11-01' },
  pending: { energy_kcal: 2200, protein_g: 160, effective_from: '2026-11-21' },
  latest: { energy_kcal: 2200, protein_g: 160, effective_from: '2026-11-21' },
  per_meal: { energy_kcal: 770, protein_g: 56 },
  first_time: false,
  effective_from_next: '2026-11-21',
  version: 'v7',
}
const APRES_LES_REPRISES = { timeout: 6000 }
const SANS_OBJECTIF = { ...OBJECTIFS, current: null, pending: null, latest: null, per_meal: null, first_time: true, effective_from_next: '2026-11-20' }
const ENREGISTRE = { outcome: 'done', effective_from: '2026-11-21', patch: { cards: {}, server_now: '2026-11-20T18:00:00Z' } }

const probleme = (status: number, code: string, extra: object = {}) =>
  HttpResponse.json({ type: `https://notre-popote.fr/problemes/${code}`, title: 'Refus', status, detail: '', instance: 'r1', code, ...extra }, { status, headers: PROBLEME })

interface Envoi {
  body: { id: string; energy_kcal: number; protein_g: number; effective_from: string }
  key: string | null
}

/** L'API des objectifs ; `envois` garde chaque écriture, `apercus` chaque paire dont l'écran a demandé la part d'un repas. */
function api({ objectifs = OBJECTIFS as object, foyer = FOYER as object } = {}) {
  const envois: Envoi[] = []
  const apercus: string[] = []
  const lectures = { objectifs: 0 }
  let lus = objectifs
  serveur.use(
    http.get(`${API}/me`, () => HttpResponse.json(SAM)),
    http.get(`${API}/household`, () => HttpResponse.json(foyer)),
    http.get(`${API}/me/goals`, () => {
      lectures.objectifs += 1
      return HttpResponse.json(lus)
    }),
    http.get(`${API}/me/goals/preview`, ({ request }) => {
      const query = new URL(request.url).searchParams
      const energy = Number(query.get('energy_kcal'))
      const protein = Number(query.get('protein_g'))
      apercus.push(`${energy}/${protein}`)
      return HttpResponse.json({ per_meal: { energy_kcal: Math.round((energy * 0.35) / 10) * 10, protein_g: Math.round(protein * 0.35) } })
    }),
  )
  const note = async (request: Request) => {
    envois.push({ body: (await request.json()) as Envoi['body'], key: request.headers.get('Idempotency-Key') })
  }
  return {
    envois,
    apercus,
    lectures,
    note,
    /** Ce que l'API rendra aux lectures suivantes. */
    relira: (suivants: object) => {
      lus = suivants
    },
  }
}

function monte(adresse = '/reglages/objectifs') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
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
  return { routeur, ...rendu }
}

const titre = () => screen.findByRole('heading', { name: settings.cards.goals, level: 1 })
const curseur = (nom: string) => screen.getByRole('slider', { name: nom })
const champ = (nom: string, unite: string) => screen.getByRole('textbox', { name: `${nom} ${unite}` })
const bouton = (nom: string) => screen.getByRole('button', { name: nom })
const bulle = () => plain(screen.getByTestId('bulle-objectifs').textContent)
const ligneRepas = () => plain(screen.getByTestId('repas-objectifs').textContent)
const annonce = (phrase: string) => waitFor(() => expect(screen.getAllByRole('status').map((region) => plain(region.textContent))).toContain(plain(phrase)))
const tape = async (user: ReturnType<typeof userEvent.setup>, nom: string, unite: string, valeur: string) => {
  const leChamp = champ(nom, unite)
  await user.clear(leChamp)
  await user.type(leChamp, `${valeur}{Enter}`)
}

describe('/reglages/objectifs : les deux jauges et leur enregistrement (Q2a)', () => {
  it('montre les dernières valeurs enregistrées, la bulle, la part d’un repas rendue par l’API et les trois pastilles', async () => {
    const { apercus } = api()
    const { container } = monte()
    await titre()
    await waitFor(() => expect(document.title).toBe(navigation.titreObjectifs))

    expect(bulle()).toBe('Tes objectifs. Rien d’autre à suivre : l’énergie et les protéines.')
    expect(curseur('Énergie')).toHaveValue('2200')
    expect(curseur('Énergie')).toHaveAttribute('aria-valuetext', '2\u202f200 kilocalories par jour')
    expect(curseur('Énergie')).toHaveAttribute('min', '1000')
    expect(curseur('Protéines')).toHaveValue('160')
    expect(curseur('Protéines')).toHaveAttribute('step', '5')
    expect(ligneRepas()).toBe('Un repas : environ 770 kcal et 56 g.')
    // La part des valeurs enregistrées vient de la lecture des objectifs : aucun aperçu n'est demandé pour elles.
    expect(apercus).toEqual([])
    expect(bouton(textes.asBefore)).toBeInTheDocument()
    expect(bouton(textes.helpMe)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Voir ceux de Léa' })).toHaveAttribute('href', `/reglages/objectifs/${LEA.id}`)
    expect(screen.queryByText(textes.notSet)).not.toBeInTheDocument()
    await verifieAxe(container)
  })

  it('la pastille « Voir ceux de… » est absente quand la personne est seule dans le foyer', async () => {
    api({ foyer: SEUL })
    monte()
    await titre()
    expect(screen.queryByRole('link', { name: /Voir ceux de/ })).not.toBeInTheDocument()
  })

  it('sans objectifs : 2 000 kcal et 100 g, grisées, « Pas encore réglés », rien d’écrit ; la question dit « dès aujourd’hui »', async () => {
    const { envois, note } = api({ objectifs: SANS_OBJECTIF })
    serveur.use(
      http.post(`${API}/me/goal-changes`, async ({ request }) => {
        await note(request)
        return HttpResponse.json(ENREGISTRE, { status: 201 })
      }),
    )
    const user = userEvent.setup()
    monte()
    await titre()

    expect(curseur('Énergie')).toHaveValue('2000')
    expect(curseur('Protéines')).toHaveValue('100')
    expect(curseur('Énergie').closest('.curseur')).toHaveClass('curseur--gris')
    expect(ligneRepas()).toBe(textes.notSet)
    expect(envois).toEqual([])

    await user.click(bouton(textes.save))
    // Le tout premier objectif n'a pas d'ancien à garder : la bulle ne le dit pas.
    expect(bulle()).toBe('2 000 kcal et 100 g, dès aujourd’hui ?')
    await user.click(bouton(textes.confirm.yes))
    await waitFor(() => expect(envois).toHaveLength(1))
    expect(envois[0]!.body).toMatchObject({ energy_kcal: 2000, protein_g: 100, effective_from: '2026-11-20' })
  })

  it('une poignée déplacée sort du gris et demande à l’API la part d’un repas ; « Comme avant » rend les valeurs enregistrées', async () => {
    const { apercus } = api()
    const user = userEvent.setup()
    monte()
    await titre()

    fireEvent.change(curseur('Énergie'), { target: { value: '2450' } })
    expect(curseur('Énergie')).toHaveAttribute('aria-valuetext', '2\u202f450 kilocalories par jour')
    await waitFor(() => expect(ligneRepas()).toBe('Un repas : environ 860 kcal et 56 g.'))
    expect(apercus).toEqual(['2450/160'])

    await tape(user, 'Protéines', 'g', '180')
    await waitFor(() => expect(ligneRepas()).toBe('Un repas : environ 860 kcal et 63 g.'))

    await user.click(bouton(textes.asBefore))
    expect(curseur('Énergie')).toHaveValue('2200')
    expect(curseur('Protéines')).toHaveValue('160')
    expect(ligneRepas()).toBe('Un repas : environ 770 kcal et 56 g.')
  })

  it('une valeur tapée hors bornes dit les bornes de l’API, et la poignée ne bouge pas', async () => {
    const { apercus } = api()
    const user = userEvent.setup()
    monte()
    await titre()

    await tape(user, 'Énergie', 'kcal', '950')
    expect(plain((await screen.findByRole('alert')).textContent)).toBe('Entre 1 000 et 4 000 kcal.')
    expect(curseur('Énergie')).toHaveValue('2200')
    await tape(user, 'Protéines', 'g', '255')
    expect(screen.getAllByRole('alert').map((alerte) => plain(alerte.textContent))).toContain('Entre 40 et 250 g.')
    expect(curseur('Protéines')).toHaveValue('160')
    expect(apercus).toEqual([])
  })

  it('« Enregistrer » avec un champ refusé ne demande rien : le focus va au premier champ en erreur', async () => {
    const { envois } = api()
    const user = userEvent.setup()
    monte()
    await titre()

    await tape(user, 'Énergie', 'kcal', 'abc')
    await tape(user, 'Protéines', 'g', '1e3')
    await user.click(bouton(textes.save))
    expect(bulle()).toBe('Tes objectifs. Rien d’autre à suivre : l’énergie et les protéines.')
    expect(screen.queryByRole('button', { name: textes.confirm.yes })).not.toBeInTheDocument()
    expect(document.activeElement).toBe(champ('Énergie', 'kcal'))
    await user.type(champ('Énergie', 'kcal'), '{Escape}')
    await user.click(bouton(textes.save))
    expect(document.activeElement).toBe(champ('Protéines', 'g'))
    expect(envois).toEqual([])
  })

  it('« Enregistrer » touché sans quitter les champs (souris d’un PC, doigt) lit ce qui est tapé : un refus garde le focus au champ, 3 000 et 180 sont demandés', async () => {
    const { envois } = api()
    const user = userEvent.setup()
    monte()
    await titre()

    await user.clear(champ('Énergie', 'kcal'))
    await user.type(champ('Énergie', 'kcal'), '99')
    fireEvent.click(bouton(textes.save))
    expect(plain(screen.getByRole('alert').textContent)).toBe('Entre 1 000 et 4 000 kcal.')
    expect(screen.queryByRole('button', { name: textes.confirm.yes })).not.toBeInTheDocument()
    expect(document.activeElement).toBe(champ('Énergie', 'kcal'))

    await user.clear(champ('Énergie', 'kcal'))
    await user.type(champ('Énergie', 'kcal'), '3000')
    await user.clear(champ('Protéines', 'g'))
    await user.type(champ('Protéines', 'g'), '180')
    fireEvent.click(bouton(textes.save))
    expect(bulle()).toBe('3 000 kcal et 180 g, à partir de demain ? Les jours passés gardent l’ancien objectif.')
    expect(envois).toEqual([])
  })

  it('« Enregistrer » demande d’abord, et le focus va à « Oui » ; « Non » n’écrit rien, rend la bulle et le focus à « Enregistrer »', async () => {
    const { envois } = api()
    const user = userEvent.setup()
    monte()
    await titre()

    await user.click(bouton(textes.save))
    expect(bulle()).toBe('2 200 kcal et 160 g, à partir de demain ? Les jours passés gardent l’ancien objectif.')
    expect(document.activeElement).toBe(bouton(textes.confirm.yes))
    await user.click(bouton(textes.confirm.no))
    expect(bulle()).toBe('Tes objectifs. Rien d’autre à suivre : l’énergie et les protéines.')
    expect(screen.queryByRole('button', { name: textes.confirm.yes })).not.toBeInTheDocument()
    expect(document.activeElement).toBe(bouton(textes.save))
    expect(envois).toEqual([])
  })

  it('« Oui » écrit une fois, avec sa clé, le jour que l’API a dit ; puis « Réglé ! », le tampon, le titre au focus et les objectifs relus', async () => {
    const { envois, note, lectures, relira } = api()
    let repond: () => void = () => undefined
    serveur.use(
      http.post(`${API}/me/goal-changes`, async ({ request }) => {
        await note(request)
        await new Promise<void>((resolve) => (repond = resolve))
        return HttpResponse.json(ENREGISTRE, { status: 201 })
      }),
    )
    const user = userEvent.setup()
    const { container } = monte()
    await titre()

    fireEvent.change(curseur('Énergie'), { target: { value: '1900' } })
    fireEvent.change(curseur('Protéines'), { target: { value: '120' } })
    await user.click(bouton(textes.save))
    expect(bulle()).toBe('1 900 kcal et 120 g, à partir de demain ? Les jours passés gardent l’ancien objectif.')
    await user.dblClick(bouton(textes.confirm.yes))
    await waitFor(() => expect(envois).toHaveLength(1))
    expect(envois[0]!.body).toEqual({ id: expect.stringMatching(/^[0-9a-f-]{36}$/), energy_kcal: 1900, protein_g: 120, effective_from: '2026-11-21' })
    expect(envois[0]!.key).toMatch(/^"[ -~]+"$/)

    const lues = lectures.objectifs
    relira({
      ...OBJECTIFS,
      pending: { energy_kcal: 1900, protein_g: 120, effective_from: '2026-11-21' },
      latest: { energy_kcal: 1900, protein_g: 120, effective_from: '2026-11-21' },
      per_meal: { energy_kcal: 670, protein_g: 42 },
    })
    repond()
    await waitFor(() => expect(bulle()).toBe(plain(textes.done.bubble)))
    expect(screen.getByText(textes.done.stamp)).toHaveClass('tampon')
    await annonce(textes.done.bubble)
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: settings.cards.goals, level: 1 }))
    await waitFor(() => expect(lectures.objectifs).toBeGreaterThan(lues))
    expect(envois).toHaveLength(1)
    await verifieAxe(container)
  })

  it('le serveur refuse une valeur hors bornes : sa jauge dit les bornes et prend le focus, rien n’est réglé', async () => {
    const { note } = api()
    serveur.use(
      http.post(`${API}/me/goal-changes`, async ({ request }) => {
        await note(request)
        return probleme(422, 'objectif_hors_bornes', { min: 40, max: 250, step: 5, errors: [{ pointer: '/protein_g', message: 'Entre 40 et 250 g.' }] })
      }),
    )
    const user = userEvent.setup()
    monte()
    await titre()

    await user.click(bouton(textes.save))
    await user.click(bouton(textes.confirm.yes))
    expect(await screen.findByRole('alert')).toHaveTextContent('Entre 40 et 250 g.')
    expect(within(curseur('Protéines').closest('.curseur') as HTMLElement).getByRole('alert')).toBeInTheDocument()
    expect(document.activeElement).toBe(curseur('Protéines'))
    expect(bulle()).toBe('Tes objectifs. Rien d’autre à suivre : l’énergie et les protéines.')
    expect(screen.queryByText(textes.done.stamp)).not.toBeInTheDocument()
  })

  it('minuit est passé entre la question et « Oui » : rien n’est écrit, les objectifs sont relus et la question revient, pour le nouveau jour', async () => {
    const { envois, note, relira } = api()
    serveur.use(
      http.post(`${API}/me/goal-changes`, async ({ request }) => {
        await note(request)
        return envois.length === 1
          ? probleme(409, 'date_d_effet_changee', { effective_from: '2026-11-22' })
          : HttpResponse.json({ ...ENREGISTRE, effective_from: '2026-11-22' }, { status: 201 })
      }),
    )
    const user = userEvent.setup()
    monte()
    await titre()

    await user.click(bouton(textes.save))
    relira({ ...OBJECTIFS, effective_from_next: '2026-11-22' })
    await user.click(bouton(textes.confirm.yes))
    await waitFor(() => expect(envois).toHaveLength(1))
    await waitFor(() => expect(screen.getByRole('button', { name: textes.confirm.yes })).not.toHaveAttribute('aria-disabled'))
    expect(bulle()).toBe('2 200 kcal et 160 g, à partir de demain ? Les jours passés gardent l’ancien objectif.')
    expect(screen.queryByText(textes.done.stamp)).not.toBeInTheDocument()

    await user.click(bouton(textes.confirm.yes))
    await waitFor(() => expect(bulle()).toBe(plain(textes.done.bubble)))
    expect(envois.map((envoi) => envoi.body.effective_from)).toEqual(['2026-11-21', '2026-11-22'])
    // Un nouvel appui : un nouvel identifiant et une nouvelle clé.
    expect(envois[1]!.body.id).not.toBe(envois[0]!.body.id)
    expect(envois[1]!.key).not.toBe(envois[0]!.key)
  })

  it('sans réseau, après ses reprises, l’erreur est dite et « Oui » rejoue le même appui : même identifiant, même clé', async () => {
    const { envois, note } = api()
    let coupe = true
    serveur.use(
      http.post(`${API}/me/goal-changes`, async ({ request }) => {
        await note(request)
        return coupe ? HttpResponse.error() : HttpResponse.json({ ...ENREGISTRE, outcome: 'already_done' })
      }),
    )
    const user = userEvent.setup()
    monte()
    await titre()

    await user.click(bouton(textes.save))
    await user.click(bouton(textes.confirm.yes))
    // Le premier envoi et ses deux reprises (1 s, puis 2 s).
    expect(await screen.findByRole('alert', {}, APRES_LES_REPRISES)).toHaveTextContent(erreurs.reseau)
    expect(envois).toHaveLength(3)
    coupe = false
    await user.click(bouton(textes.confirm.yes))
    await waitFor(() => expect(bulle()).toBe(plain(textes.done.bubble)))
    expect(envois).toHaveLength(4)
    expect(new Set(envois.map((envoi) => JSON.stringify(envoi))).size).toBe(1)
  })

  it('hors ligne, « Oui » attend : « En attente. » et « Annuler », qui le retire ; rien ne part au retour du réseau', async () => {
    const { envois, note } = api()
    serveur.use(
      http.post(`${API}/me/goal-changes`, async ({ request }) => {
        await note(request)
        return HttpResponse.json(ENREGISTRE, { status: 201 })
      }),
    )
    const user = userEvent.setup()
    monte()
    await titre()

    await user.click(bouton(textes.save))
    onlineManager.setOnline(false)
    await user.click(bouton(textes.confirm.yes))
    await annonce(composants.enAttente)
    expect(bouton(textes.confirm.yes)).toHaveAttribute('aria-disabled', 'true')
    await user.click(bouton(composants.annuler))
    expect(screen.queryByText(composants.enAttente)).not.toBeInTheDocument()
    act(() => onlineManager.setOnline(true))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(envois).toEqual([])
    expect(bouton(textes.confirm.yes)).not.toHaveAttribute('aria-disabled')
  })
})

describe('« Aide-moi à choisir » : calculé dans le navigateur, rien n’en part (Q2c)', () => {
  const aide = textes.help
  const poids = () => screen.getByRole('textbox', { name: `${aide.weight.question} ${aide.weight.unit}` })

  /** Les trois réponses, le poids tapé dans le compteur. */
  async function repond(user: ReturnType<typeof userEvent.setup>, but: string, bouge: string, kilos: string) {
    await user.click(bouton(textes.helpMe))
    await user.click(bouton(but))
    await user.click(bouton(bouge))
    await user.clear(poids())
    await user.type(poids(), kilos)
    await user.click(bouton(aide.weight.propose))
  }

  it('82 kg, « Un peu », « Perdre un peu » : 2 200 kcal et 150 g ; « Je prends » règle les jauges, rien n’est écrit avant « Enregistrer »', async () => {
    const { envois, note } = api()
    serveur.use(
      http.post(`${API}/me/goal-changes`, async ({ request }) => {
        await note(request)
        return HttpResponse.json(ENREGISTRE, { status: 201 })
      }),
    )
    const user = userEvent.setup()
    const { container } = monte()
    await titre()

    await user.click(bouton(textes.helpMe))
    expect(bulle()).toBe('Trois questions, et je propose. Je ne garde pas tes réponses. Ce calcul est fait pour les adultes.')
    expect(screen.getByRole('group', { name: aide.aim.question })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: textes.save })).not.toBeInTheDocument()
    await verifieAxe(container)
    await user.click(bouton(aide.aim.lose))
    expect(screen.getByRole('group', { name: aide.activity.question })).toBeInTheDocument()
    await user.click(bouton(aide.activity.some))
    expect(poids()).toHaveValue('70')
    await user.clear(poids())
    await user.type(poids(), '82')
    await user.click(bouton(aide.weight.propose))

    expect(bulle()).toBe('Je propose 2 200 kcal et 150 g. C’est un repère pour un adulte, pas un avis médical.')
    expect(document.activeElement).toBe(bouton(aide.proposal.take))
    await user.click(bouton(aide.proposal.take))
    expect(curseur('Énergie')).toHaveValue('2200')
    expect(curseur('Protéines')).toHaveValue('150')
    expect(bulle()).toBe('Tes objectifs. Rien d’autre à suivre : l’énergie et les protéines.')
    expect(document.activeElement).toBe(bouton(textes.save))
    expect(envois).toEqual([])
  })

  it('« Je prends » efface les saisies refusées : les champs disent la proposition, sans erreur', async () => {
    api()
    const user = userEvent.setup()
    monte()
    await titre()

    await tape(user, 'Énergie', 'kcal', 'abc')
    await tape(user, 'Protéines', 'g', '1e3')
    await repond(user, aide.aim.lose, aide.activity.some, '82')
    await user.click(bouton(aide.proposal.take))
    expect(champ('Énergie', 'kcal')).toHaveValue('2\u202f200')
    expect(champ('Protéines', 'g')).toHaveValue('150')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(champ('Énergie', 'kcal')).not.toHaveAttribute('aria-invalid')
  })

  it('40 kg, « Peu », « Tenir mon poids » : 1 200 kcal, et le minimum est dit', async () => {
    api({ objectifs: { ...OBJECTIFS, bounds: { ...BORNES, energy_kcal: { min: 1200, max: 4000, step: 50 } } } })
    const user = userEvent.setup()
    monte()
    await titre()
    await repond(user, aide.aim.keep, aide.activity.low, '40')
    expect(bulle()).toBe('Je propose 1 200 kcal et 65 g. C’est un repère pour un adulte, pas un avis médical. C’est le minimum que je propose.')
  })

  it('150 kg, « Beaucoup », « Prendre du muscle » : ramené aux bornes de l’API, et le maximum est dit', async () => {
    api()
    const user = userEvent.setup()
    monte()
    await titre()
    await repond(user, aide.aim.muscle, aide.activity.high, '150')
    expect(bulle()).toBe('Je propose 4 000 kcal et 250 g. C’est un repère pour un adulte, pas un avis médical. C’est le maximum que je propose.')
    // Une espace insécable avant l'unité : « g. » ne passe pas seul à la ligne.
    expect(screen.getByTestId('bulle-objectifs').textContent).toContain('4\u202f000\u00a0kcal et 250\u00a0g.')
  })

  it.each([
    ['70,5', 'Je propose 2 500 kcal et 115 g.'],
    ['70.4', 'Je propose 2 500 kcal et 110 g.'],
  ])('un poids à virgule (%s) est arrondi au kilo, pas refusé', async (kilos, proposition) => {
    api()
    const user = userEvent.setup()
    monte()
    await titre()
    await repond(user, aide.aim.keep, aide.activity.high, kilos)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(bulle()).toContain(proposition)
  })

  it('le compteur refuse 34 et 201, le focus au poids ; ses boutons s’arrêtent à 35 et à 200', async () => {
    api()
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(bouton(textes.helpMe))
    await user.click(bouton(aide.aim.keep))
    await user.click(bouton(aide.activity.low))

    for (const refuse of ['34', '201']) {
      await user.clear(poids())
      await user.type(poids(), refuse)
      await user.click(bouton(aide.weight.propose))
      expect(plain(screen.getByRole('alert').textContent)).toBe('Entre 35 et 200 kg.')
      expect(poids()).toHaveAttribute('aria-invalid', 'true')
      expect(document.activeElement).toBe(poids())
      expect(screen.queryByRole('button', { name: aide.proposal.take })).not.toBeInTheDocument()
    }
    await user.clear(poids())
    await user.type(poids(), '36')
    await user.click(bouton(aide.weight.less))
    expect(poids()).toHaveValue('35')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(bouton(aide.weight.less)).toHaveAttribute('aria-disabled', 'true')
    await user.click(bouton(aide.weight.less))
    expect(poids()).toHaveValue('35')
    await user.clear(poids())
    await user.type(poids(), '200')
    expect(bouton(aide.weight.more)).toHaveAttribute('aria-disabled', 'true')
  })

  it('« Je règle moi-même » laisse les jauges telles quelles et rend les pastilles', async () => {
    api()
    const user = userEvent.setup()
    monte()
    await titre()
    await repond(user, aide.aim.keep, aide.activity.some, '82')
    await user.click(bouton(aide.proposal.myself))
    expect(curseur('Énergie')).toHaveValue('2200')
    expect(curseur('Protéines')).toHaveValue('160')
    expect(bulle()).toBe('Tes objectifs. Rien d’autre à suivre : l’énergie et les protéines.')
    expect(document.activeElement).toBe(bouton(textes.helpMe))
  })

  it('avec le poids sentinelle de 137 kg, aucune requête ne porte le poids ni les réponses, et le navigateur n’en garde rien', async () => {
    api()
    const vues: string[] = []
    serveur.events.on('request:start', async ({ request }) => {
      const copie = request.clone()
      vues.push([request.method, request.url, JSON.stringify([...copie.headers]), await copie.text()].join(' '))
    })
    const user = userEvent.setup()
    monte()
    await titre()
    const avant = vues.length

    await repond(user, aide.aim.lose, aide.activity.high, '137')
    await user.click(bouton(aide.proposal.take))
    // La part d'un repas des valeurs prises est demandée : ce sont des objectifs, pas le poids.
    await waitFor(() => expect(vues.length).toBeGreaterThan(avant))
    serveur.events.removeAllListeners()

    const parcours = vues.slice(avant).join('\n')
    expect(parcours).not.toMatch(/137/)
    expect(parcours).not.toMatch(/lose|high|perdre|beaucoup/i)
    const stockage = JSON.stringify([{ ...localStorage }, { ...sessionStorage }])
    expect(stockage).not.toMatch(/137/)
  })
})

describe('/reglages/objectifs/$memberId : ceux de l’autre, en lecture seule (Q2b)', () => {
  const DE_LEA = {
    current: { energy_kcal: 1900, protein_g: 110, effective_from: '2026-11-01' },
    pending: { energy_kcal: 1800, protein_g: 110, effective_from: '2026-11-21' },
    today: { day: '2026-11-20', energy: { value: 1450, goal: 1900 }, protein: { value: 68, goal: 110 } },
  }
  const lesSiens = (objectifs: object) => serveur.use(http.get(`${API}/household/members/${LEA.id}/goals`, () => HttpResponse.json(objectifs)))

  it('« Voir ceux de Léa » ouvre ses objectifs, son changement à venir et ses jauges du jour, sans poignée ni « Enregistrer »', async () => {
    api()
    lesSiens(DE_LEA)
    const user = userEvent.setup()
    const { container } = monte()
    await titre()

    await user.click(screen.getByRole('link', { name: 'Voir ceux de Léa' }))
    expect(await screen.findByRole('heading', { name: 'Les objectifs de Léa', level: 1 })).toBeInTheDocument()
    expect(plain(screen.getByTestId('bulle-objectifs').textContent)).toBe('Les objectifs de Léa. 1 900 kcal · 110 g')
    expect(screen.getByText('1 800 kcal · 110 g dès demain', { normalizer: plain })).toBeInTheDocument()
    expect(screen.getByText('Aujourd’hui : 1 450 / 1 900 kcal', { normalizer: plain })).toBeInTheDocument()
    expect(screen.getByText('Aujourd’hui : 68 / 110 g', { normalizer: plain })).toBeInTheDocument()
    expect(screen.getAllByRole('progressbar')).toHaveLength(2)
    expect(screen.queryByRole('slider')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: textes.save })).not.toBeInTheDocument()
    await waitFor(() => expect(document.title).toBe(navigation.titreObjectifsDuMembre))
    await verifieAxe(container)
  })

  it('Léa n’a rien réglé : « Léa n’a pas encore réglé les siens. », sans jauge', async () => {
    api()
    lesSiens({ current: null, pending: null, today: { day: '2026-11-20', energy: { value: 300, goal: null }, protein: { value: 12, goal: null } } })
    monte(`/reglages/objectifs/${LEA.id}`)
    expect(await screen.findByText('Léa n’a pas encore réglé les siens.')).toBeInTheDocument()
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
  })

  it('Léa partie : l’adresse ne montre rien d’elle', async () => {
    api({ foyer: SEUL })
    serveur.use(http.get(`${API}/household/members/${LEA.id}/goals`, () => probleme(404, 'membre_introuvable')))
    monte(`/reglages/objectifs/${LEA.id}`)
    await waitFor(() => expect(screen.queryByRole('heading', { level: 1 })).toBeInTheDocument())
    expect(screen.queryByText(/Léa/)).not.toBeInTheDocument()
  })
})
