import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { Fact } from '../../api/ressources/assistant-facts'
import type { Habit } from '../../api/ressources/all-habits'
import { creeRouteur } from '../../router'
import { composants } from '../../textes/composants'
import { settings } from '../../textes/settings'
import { verifieAxe } from '../../test/axe'
import { plain } from '../../test/plain'
import { MotionProvider } from '../../ui/MotionProvider'

const textes = settings.remembered
const toi = textes.aboutYou

// Le routeur réel, l'arbre de routes réel et le client réel : seul le réseau est simulé.
const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
afterEach(() => serveur.resetHandlers())
afterAll(() => serveur.close())

const API = 'http://localhost:3000/api/v1'
const PROBLEME = { 'Content-Type': 'application/problem+json' }
const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Sam et Léa' } }
const PASSE = '2020-01-01T00:00:00Z'
const PLUS_TARD = '2099-01-01T00:00:00Z'

const CHAMPIGNONS: Fact = { id: 'f-1', version: 3, scope: 'moi', category: 'n_aime_pas', food_id: 'a-1', value: null, label: 'N’aime pas : <b>champignons</b>', review_at: PLUS_TARD }
const FOUR: Fact = { id: 'f-2', version: 1, scope: 'moi', category: 'materiel', food_id: null, value: 'four', label: 'Matériel : four', review_at: PASSE }
const SOIRS: Fact = { id: 'f-3', version: 1, scope: 'foyer', category: 'rythme', food_id: null, value: 'cuisine_chaque_soir', label: 'Cuisine chaque soir', review_at: PLUS_TARD }
const DESSERT: Habit = {
  id: 'h-1',
  version: 2,
  name: 'Mon <b>dessert</b>',
  last_used_at: null,
  items: [
    { food_id: 'a-2', name: 'Skyr', unit: 'g', step: 5, usual_quantity: 150, available: true },
    { food_id: 'a-3', name: 'Compote', unit: 'pot', step: 1, usual_quantity: 1, available: true },
  ],
}
const GOUTER: Habit = { id: 'h-2', version: 1, name: 'Goûter', last_used_at: null, items: [{ food_id: null, name: 'Biscuit', unit: 'g', step: 5, usual_quantity: 30, available: false }] }

const probleme = (status: number, code: string, extra: object = {}) =>
  HttpResponse.json({ type: `https://notre-popote.fr/problemes/${code}`, title: 'Refus', status, detail: '', instance: 'r1', code, ...extra }, { status, headers: PROBLEME })

interface Envoi {
  methode: string
  url: string
  body: unknown
  ifMatch: string | null
  key: string | null
}

/**
 * L'API de « Ce que j'ai retenu », rien de retenu du foyer, et ce que Popote sait de la personne, tenu à jour : une correction change la
 * chose et sa version, un oubli la retire. `lectureDesFaits` et `lectureDesHabitudes` peuvent répondre à la place de l'API à une lecture ;
 * `refuse`, à une écriture (méthode, identifiant).
 */
function api({ faits = [CHAMPIGNONS, FOUR, SOIRS], habitudes = [DESSERT, GOUTER], lectureDesFaits = (): Response | Promise<Response | undefined> | undefined => undefined, lectureDesHabitudes = (): Response | Promise<Response | undefined> | undefined => undefined, refuse = (_methode: string, _id: string): Response | undefined => undefined } = {}) {
  let facts = [...faits]
  let habits = [...habitudes]
  const envois: Envoi[] = []
  const lectures = { resume: 0, faits: 0, habitudes: 0 }
  const note = async (request: Request) => {
    const body = request.method === 'PATCH' || request.method === 'POST' ? await request.json() : null
    envois.push({ methode: request.method, url: new URL(request.url).pathname, body, ifMatch: request.headers.get('If-Match'), key: request.headers.get('Idempotency-Key') })
    return body as Record<string, unknown>
  }
  serveur.use(
    http.get(`${API}/me`, () => HttpResponse.json(SAM)),
    http.get(`${API}/me/remembered`, () => {
      lectures.resume += 1
      return HttpResponse.json({ total: 0, genres: [] })
    }),
    http.get(`${API}/assistant/faits`, async () => {
      lectures.faits += 1
      return (await lectureDesFaits()) ?? HttpResponse.json({ facts })
    }),
    http.get(`${API}/me/habits`, async () => {
      lectures.habitudes += 1
      return (await lectureDesHabitudes()) ?? HttpResponse.json({ items: habits, next_cursor: null })
    }),
    http.patch(`${API}/assistant/faits/:id`, async ({ request, params }) => {
      const change = await note(request)
      const refus = refuse('PATCH', String(params.id))
      if (refus) return refus
      const fact = facts.find((one) => one.id === params.id)
      if (fact === undefined) return probleme(404, 'fait_introuvable')
      const corrected = { ...fact, ...change, version: fact.version + 1, review_at: PLUS_TARD }
      facts = facts.map((one) => (one.id === fact.id ? corrected : one))
      return HttpResponse.json(corrected)
    }),
    http.delete(`${API}/assistant/faits/:id`, async ({ request, params }) => {
      await note(request)
      const refus = refuse('DELETE', String(params.id))
      if (refus) return refus
      if (!facts.some((one) => one.id === params.id)) return probleme(404, 'fait_introuvable')
      facts = facts.filter((one) => one.id !== params.id)
      return new HttpResponse(null, { status: 204 })
    }),
    http.patch(`${API}/me/habits/:id`, async ({ request, params }) => {
      const change = await note(request)
      const refus = refuse('PATCH', String(params.id))
      if (refus) return refus
      const habit = habits.find((one) => one.id === params.id)
      if (habit === undefined) return probleme(404, 'habitude_introuvable')
      const items = (change.items as { food_id: string; usual_quantity: number }[] | undefined)?.map((line, index) => ({ ...habit.items[index]!, usual_quantity: line.usual_quantity }))
      const corrected = { ...habit, name: (change.name as string | undefined) ?? habit.name, items: items ?? habit.items, version: habit.version + 1 }
      habits = habits.map((one) => (one.id === habit.id ? corrected : one))
      return HttpResponse.json(corrected)
    }),
    http.delete(`${API}/me/habits/:id`, async ({ request, params }) => {
      await note(request)
      const refus = refuse('DELETE', String(params.id))
      if (refus) return refus
      if (!habits.some((one) => one.id === params.id)) return probleme(404, 'habitude_introuvable')
      habits = habits.filter((one) => one.id !== params.id)
      return new HttpResponse(null, { status: 204 })
    }),
    http.post(`${API}/me/forgettings/about-me`, async ({ request }) => {
      const { id } = await note(request)
      const refus = refuse('POST', 'about-me')
      if (refus) return refus
      const count = facts.filter((one) => one.scope === 'moi').length + habits.length
      facts = facts.filter((one) => one.scope !== 'moi')
      habits = []
      return HttpResponse.json({ id, count, undo_until: PLUS_TARD }, { status: 201 })
    }),
  )
  return {
    envois,
    lectures,
    changeFait: (fait: Fact) => (facts = facts.map((one) => (one.id === fait.id ? fait : one))),
    retireFait: (id: string) => (facts = facts.filter((one) => one.id !== id)),
    changeHabitude: (habitude: Habit) => (habits = habits.map((one) => (one.id === habitude.id ? habitude : one))),
    retireHabitude: (id: string) => (habits = habits.filter((one) => one.id !== id)),
  }
}

function monte() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: ['/reglages/cuisine/retenu'] }) })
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

const deToi = () => screen.findByRole('region', { name: toi.title })
const ligne = (nom: string | RegExp) => screen.getByRole('button', { name: nom })
const feuille = (nom: string) => screen.findByRole('dialog', { name: nom })
const annonce = (phrase: string) => waitFor(() => expect(screen.getAllByRole('status').map((region) => region.textContent)).toContain(phrase))
const lignesDe = (titre: string) =>
  within(screen.getByRole('list', { name: titre }))
    .getAllByRole('button')
    .map((bouton) => bouton.textContent)

const ouvre = async (habitude: Habit) => {
  await deToi()
  await userEvent.click(await screen.findByRole('button', { name: new RegExp(`^${habitude.name}`) }))
  return feuille(habitude.name)
}

describe('« De toi » (§ 7, critère 47)', () => {
  it('montre les faits de la personne et ses habitudes ; ceux du foyer vont dans « De vous » ; le HTML reste du texte ; axe passe', async () => {
    api()
    const { container } = monte()
    const partie = await deToi()
    await waitFor(() => expect(lignesDe(toi.facts)).toEqual([CHAMPIGNONS.label, FOUR.label]))
    expect(lignesDe(toi.habits)).toEqual(['Mon <b>dessert</b>Skyr 150 g · Compote 1 pot', 'GoûterBiscuit 30 g'])
    expect(within(partie).queryByText(SOIRS.label)).toBeNull()
    expect(within(screen.getByRole('region', { name: textes.household })).getByText(SOIRS.label)).toBeVisible()
    expect(screen.getByText(textes.intro.strong)).toBeVisible()
    expect(within(partie).getByText(toi.intro.strong)).toBeVisible()
    expect(container.querySelector('main b')).toBeNull()
    expect(await verifieAxe(container)).toEqual([])
  })

  it('rien d’appris de la personne : « Rien d’appris pour l’instant. », sans « Tout oublier de moi »', async () => {
    api({ faits: [], habitudes: [] })
    monte()
    const partie = await deToi()
    expect(await within(partie).findByText(toi.empty)).toBeVisible()
    expect(screen.getByText(textes.nothing)).toBeVisible()
    expect(screen.queryByRole('button', { name: toi.forgetMe })).toBeNull()
  })

  it('une lecture des faits en échec le dit, sans « Rien d’appris » ; les habitudes restent ; « Réessayer » relit', async () => {
    let enPanne = true
    const { lectures } = api({ lectureDesFaits: () => (enPanne ? probleme(500, 'erreur_interne') : undefined) })
    monte()
    const partie = await deToi()
    expect(await within(partie).findByRole('alert')).toHaveTextContent(toi.readFailed)
    expect(within(partie).queryByText(toi.empty)).toBeNull()
    expect(lignesDe(toi.habits)).toHaveLength(2)
    expect(screen.queryByRole('button', { name: toi.forgetMe })).toBeNull()
    enPanne = false
    const avant = lectures.faits
    await userEvent.click(within(partie).getByRole('button', { name: textes.retry }))
    await waitFor(() => expect(lignesDe(toi.facts)).toEqual([CHAMPIGNONS.label, FOUR.label]))
    expect(lectures.faits).toBe(avant + 1)
  })

  it('corrige la valeur d’un fait : la version lue, une clé, seule la valeur ; « C’est corrigé. » et le focus revient à la ligne', async () => {
    const { envois } = api()
    monte()
    await deToi()
    await waitFor(() => ligne('Matériel : four'))
    await userEvent.click(ligne('Matériel : four'))
    const dialogue = await feuille(FOUR.label)
    await userEvent.click(within(dialogue).getByRole('radio', { name: toi.values.micro_ondes }))
    await userEvent.click(within(dialogue).getByRole('button', { name: toi.save }))
    await annonce(toi.corrected)
    expect(envois).toEqual([{ methode: 'PATCH', url: '/api/v1/assistant/faits/f-2', body: { value: 'micro_ondes' }, ifMatch: '"v1"', key: expect.stringMatching(/^".+"$/) }])
    await waitFor(() => expect(ligne(FOUR.label)).toHaveFocus())
  })

  it('« Toujours vrai ? » passé la date de revue : « Oui, toujours » confirme d’un corps vide ; pas de question avant', async () => {
    const { envois } = api()
    monte()
    await deToi()
    await waitFor(() => ligne(CHAMPIGNONS.label))
    await userEvent.click(ligne(CHAMPIGNONS.label))
    const pasEncore = await feuille(CHAMPIGNONS.label)
    expect(within(pasEncore).queryByText(plain(toi.review.question))).toBeNull()
    await userEvent.click(within(pasEncore).getByRole('button', { name: composants.annuler }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await userEvent.click(ligne(FOUR.label))
    const aRevoir = await feuille(FOUR.label)
    await userEvent.click(within(aRevoir).getByRole('button', { name: toi.review.yes }))
    await annonce(toi.corrected)
    expect(envois).toEqual([expect.objectContaining({ methode: 'PATCH', url: '/api/v1/assistant/faits/f-2', body: {} })])
  })

  it('oublier un fait demande d’abord ; « Garder » n’envoie rien ; « Oublier » l’efface et le focus passe à la ligne suivante', async () => {
    const { envois } = api()
    monte()
    await deToi()
    await waitFor(() => ligne(CHAMPIGNONS.label))
    await userEvent.click(ligne(CHAMPIGNONS.label))
    const dialogue = await feuille(CHAMPIGNONS.label)
    await userEvent.click(within(dialogue).getByRole('button', { name: toi.forgetFact }))
    expect(within(dialogue).getByText(toi.confirm.fact)).toBeVisible()
    expect(within(dialogue).getByRole('button', { name: toi.confirm.keep })).toHaveFocus()
    await userEvent.click(within(dialogue).getByRole('button', { name: toi.confirm.keep }))
    expect(within(dialogue).getByRole('button', { name: toi.forgetFact })).toHaveFocus()
    await userEvent.click(within(dialogue).getByRole('button', { name: toi.forgetFact }))
    await userEvent.click(within(dialogue).getByRole('button', { name: toi.confirm.yes }))
    await annonce(toi.forgotten)
    expect(envois).toEqual([{ methode: 'DELETE', url: '/api/v1/assistant/faits/f-1', body: null, ifMatch: null, key: null }])
    await waitFor(() => expect(lignesDe(toi.facts)).toEqual([FOUR.label]))
    await waitFor(() => expect(ligne(FOUR.label)).toHaveFocus())
  })

  it('un second appui pendant la relecture qui suit l’oubli d’un fait ne renvoie rien', async () => {
    let relache = () => {}
    const relecture = new Promise<void>((resolve) => (relache = resolve))
    let retenue = false
    const { envois, lectures } = api({ lectureDesFaits: () => (retenue ? relecture.then(() => undefined) : undefined) })
    monte()
    await deToi()
    await waitFor(() => ligne(CHAMPIGNONS.label))
    await userEvent.click(ligne(CHAMPIGNONS.label))
    const dialogue = await feuille(CHAMPIGNONS.label)
    await userEvent.click(within(dialogue).getByRole('button', { name: toi.forgetFact }))
    const oublier = within(dialogue).getByRole('button', { name: toi.confirm.yes })
    const lues = lectures.faits
    retenue = true
    await userEvent.click(oublier)
    await waitFor(() => expect(lectures.faits).toBe(lues + 1))
    await userEvent.click(oublier)
    retenue = false
    relache()
    await annonce(toi.forgotten)
    expect(envois).toHaveLength(1)
  })

  it('un fait déjà oublié ailleurs : « C’était déjà oublié. », la ligne s’en va ; le dernier parti, le focus va au titre de la partie', async () => {
    const { retireFait } = api({
      faits: [FOUR],
      habitudes: [],
      refuse: (methode, id) => {
        if (methode !== 'PATCH') return undefined
        retireFait(id)
        return probleme(404, 'fait_introuvable')
      },
    })
    monte()
    await deToi()
    await waitFor(() => ligne(FOUR.label))
    await userEvent.click(ligne(FOUR.label))
    await userEvent.click(within(await feuille(FOUR.label)).getByRole('button', { name: toi.review.yes }))
    await annonce(toi.alreadyGone)
    await waitFor(() => expect(screen.getByRole('heading', { name: toi.title })).toHaveFocus())
  })

  it('un fait changé entre-temps (412) : la feuille le dit et montre le fait relu', async () => {
    const relu: Fact = { ...FOUR, version: 2, value: 'plaques', label: 'Matériel : plaques' }
    let premier = true
    const { changeFait } = api({
      refuse: (methode) => {
        if (methode !== 'PATCH' || !premier) return undefined
        premier = false
        changeFait(relu)
        return probleme(412, 'version_perimee', { current: relu })
      },
    })
    monte()
    await deToi()
    await waitFor(() => ligne(FOUR.label))
    await userEvent.click(ligne(FOUR.label))
    const dialogue = await feuille(FOUR.label)
    await userEvent.click(within(dialogue).getByRole('radio', { name: toi.values.mixeur }))
    await userEvent.click(within(dialogue).getByRole('button', { name: toi.save }))
    expect(await within(dialogue).findByRole('alert')).toHaveTextContent(toi.stale.strong)
    await waitFor(() => expect(within(dialogue).getByRole('radio', { name: toi.values.plaques })).toBeChecked())
  })

  it.each([
    ['fait_deja_retenu', toi.factTaken],
    ['faits_au_plafond', toi.factsFull],
  ])('changer la portée refusée (%s) : la feuille dit pourquoi', async (code, phrase) => {
    api({ refuse: (methode) => (methode === 'PATCH' ? probleme(409, code) : undefined) })
    monte()
    await deToi()
    await waitFor(() => ligne(CHAMPIGNONS.label))
    await userEvent.click(ligne(CHAMPIGNONS.label))
    const dialogue = await feuille(CHAMPIGNONS.label)
    await userEvent.click(within(dialogue).getByRole('radio', { name: toi.scope.foyer }))
    await userEvent.click(within(dialogue).getByRole('button', { name: toi.save }))
    expect(await within(dialogue).findByRole('alert')).toHaveTextContent(plain(phrase))
  })

  it('une lecture des habitudes en échec le dit, sans « Rien d’appris » ; les faits restent ; « Réessayer » relit', async () => {
    let enPanne = true
    const { lectures } = api({ lectureDesHabitudes: () => (enPanne ? probleme(500, 'erreur_interne') : undefined) })
    monte()
    const partie = await deToi()
    expect(await within(partie).findByRole('alert')).toHaveTextContent(toi.readFailed)
    expect(within(partie).queryByText(toi.empty)).toBeNull()
    expect(lignesDe(toi.facts)).toHaveLength(2)
    enPanne = false
    const avant = lectures.habitudes
    await userEvent.click(within(partie).getByRole('button', { name: textes.retry }))
    await waitFor(() => expect(lignesDe(toi.habits)).toHaveLength(2))
    expect(lectures.habitudes).toBe(avant + 1)
    expect(within(partie).queryByRole('alert')).toBeNull()
  })
})

describe('corriger une habitude', () => {
  it('une quantité hors des bornes n’envoie rien ; corrigée, le nom et les lignes partent avec la version lue, et le focus revient à la ligne', async () => {
    const { envois } = api()
    monte()
    const dialogue = await ouvre(DESSERT)
    const skyr = within(dialogue).getByRole('textbox', { name: toi.quantity('Skyr', 'g') })
    await userEvent.clear(skyr)
    await userEvent.type(skyr, '152')
    await userEvent.click(within(dialogue).getByRole('button', { name: toi.save }))
    expect(skyr).toHaveAccessibleDescription(toi.quantityRange(5))
    expect(skyr).toBeInvalid()
    expect(envois).toEqual([])
    await userEvent.clear(skyr)
    await userEvent.type(skyr, '125')
    const nom = within(dialogue).getByRole('textbox', { name: toi.name })
    await userEvent.clear(nom)
    await userEvent.type(nom, '  Le dessert  ')
    await userEvent.click(within(dialogue).getByRole('button', { name: toi.save }))
    await annonce(toi.corrected)
    expect(envois).toEqual([
      {
        methode: 'PATCH',
        url: '/api/v1/me/habits/h-1',
        body: { name: 'Le dessert', items: [{ food_id: 'a-2', usual_quantity: 125 }, { food_id: 'a-3', usual_quantity: 1 }] },
        ifMatch: '"v2"',
        key: expect.stringMatching(/^".+"$/),
      },
    ])
    await waitFor(() => expect(ligne(/^Le dessert/)).toHaveFocus())
  })

  it.each([['0'], ['21'], ['1,5'], ['']])('une pièce refuse « %s »', async (saisie) => {
    const { envois } = api()
    monte()
    const dialogue = await ouvre(DESSERT)
    const compote = within(dialogue).getByRole('textbox', { name: toi.quantity('Compote', 'pot') })
    await userEvent.clear(compote)
    if (saisie !== '') await userEvent.type(compote, saisie)
    await userEvent.click(within(dialogue).getByRole('button', { name: toi.save }))
    expect(compote).toBeInvalid()
    expect(envois).toEqual([])
  })

  it('rien de changé : la feuille se ferme sans rien envoyer', async () => {
    const { envois } = api()
    monte()
    const dialogue = await ouvre(DESSERT)
    await userEvent.click(within(dialogue).getByRole('button', { name: toi.save }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(envois).toEqual([])
  })

  it('un aliment changé depuis : les quantités ne se corrigent plus, seul le nom part', async () => {
    const { envois } = api()
    monte()
    const dialogue = await ouvre(GOUTER)
    expect(within(dialogue).getByText(plain(toi.outdated))).toBeVisible()
    expect(within(dialogue).getByRole('textbox', { name: toi.quantity('Biscuit', 'g') })).toHaveAttribute('readonly')
    await userEvent.type(within(dialogue).getByRole('textbox', { name: toi.name }), ' du soir')
    await userEvent.click(within(dialogue).getByRole('button', { name: toi.save }))
    await annonce(toi.corrected)
    expect(envois).toEqual([expect.objectContaining({ body: { name: 'Goûter du soir' } })])
  })

  it('un nom vide n’envoie rien ; un nom déjà pris (409) le dit sous le champ, jusqu’à ce qu’on le corrige', async () => {
    const { envois } = api({ refuse: (methode) => (methode === 'PATCH' ? probleme(409, 'habitude_existe') : undefined) })
    monte()
    const dialogue = await ouvre(DESSERT)
    const nom = within(dialogue).getByRole('textbox', { name: toi.name })
    await userEvent.clear(nom)
    await userEvent.click(within(dialogue).getByRole('button', { name: toi.save }))
    expect(nom).toHaveAccessibleDescription(toi.nameInvalid)
    expect(envois).toEqual([])
    await userEvent.type(nom, 'Goûter')
    await userEvent.click(within(dialogue).getByRole('button', { name: toi.save }))
    await waitFor(() => expect(nom).toHaveAccessibleDescription(toi.nameTaken))

    await userEvent.type(nom, ' du soir')
    expect(nom).not.toHaveAccessibleDescription(toi.nameTaken)
    expect(nom).toBeValid()
  })

  it('une ligne refusée par l’API (422) est marquée à sa place', async () => {
    api({ refuse: (methode) => (methode === 'PATCH' ? probleme(422, 'validation', { errors: [{ pointer: '/items/1/usual_quantity', message: 'Hors des bornes.' }] }) : undefined) })
    monte()
    const dialogue = await ouvre(DESSERT)
    const compote = within(dialogue).getByRole('textbox', { name: toi.quantity('Compote', 'pot') })
    await userEvent.clear(compote)
    await userEvent.type(compote, '2')
    await userEvent.click(within(dialogue).getByRole('button', { name: toi.save }))
    await waitFor(() => expect(compote).toBeInvalid())
    expect(within(dialogue).getByRole('textbox', { name: toi.quantity('Skyr', 'g') })).toBeValid()
  })

  it('changée entre-temps (412) : la feuille le dit et montre l’habitude relue', async () => {
    const relue: Habit = { ...DESSERT, version: 3, name: 'Le dessert du soir' }
    let premier = true
    const { changeHabitude } = api({
      refuse: (methode) => {
        if (methode !== 'PATCH' || !premier) return undefined
        premier = false
        changeHabitude(relue)
        return probleme(412, 'version_perimee')
      },
    })
    monte()
    const dialogue = await ouvre(DESSERT)
    await userEvent.type(within(dialogue).getByRole('textbox', { name: toi.name }), ' !')
    await userEvent.click(within(dialogue).getByRole('button', { name: toi.save }))
    expect(await within(dialogue).findByRole('alert')).toHaveTextContent(toi.stale.strong)
    await waitFor(() => expect(within(dialogue).getByRole('textbox', { name: toi.name })).toHaveValue(relue.name))
  })

  it('oubliée ailleurs (404) : « C’était déjà oublié. », la ligne s’en va et le focus passe à la suivante', async () => {
    const { retireHabitude } = api({
      refuse: (methode, id) => {
        if (methode !== 'PATCH') return undefined
        retireHabitude(id)
        return probleme(404, 'habitude_introuvable')
      },
    })
    monte()
    const dialogue = await ouvre(DESSERT)
    await userEvent.type(within(dialogue).getByRole('textbox', { name: toi.name }), ' !')
    await userEvent.click(within(dialogue).getByRole('button', { name: toi.save }))
    await annonce(toi.alreadyGone)
    await waitFor(() => expect(lignesDe(toi.habits)).toEqual(['GoûterBiscuit 30 g']))
    await waitFor(() => expect(ligne(/^Goûter/)).toHaveFocus())
  })

  it('une réponse incertaine rejoue la même clé ; une autre correction en prend une neuve', async () => {
    let pannes = 1
    const { envois } = api({ refuse: (methode) => (methode === 'PATCH' && pannes-- > 0 ? probleme(409, 'requete_en_cours') : undefined) })
    monte()
    const dialogue = await ouvre(DESSERT)
    const nom = within(dialogue).getByRole('textbox', { name: toi.name })
    await userEvent.type(nom, ' !')
    await userEvent.click(within(dialogue).getByRole('button', { name: toi.save }))
    await within(dialogue).findByRole('alert')
    await userEvent.click(within(dialogue).getByRole('button', { name: toi.save }))
    await annonce(toi.corrected)
    await userEvent.click(ligne(/^Mon <b>dessert<\/b> !/))
    const encore = await feuille('Mon <b>dessert</b> !')
    await userEvent.type(within(encore).getByRole('textbox', { name: toi.name }), '!')
    await userEvent.click(within(encore).getByRole('button', { name: toi.save }))
    await waitFor(() => expect(envois).toHaveLength(3))
    expect(envois[1]?.key).toBe(envois[0]?.key)
    expect(envois[2]?.key).not.toBe(envois[1]?.key)
  })
})

describe('oublier une habitude', () => {
  it('demande d’abord ; « Garder » n’envoie rien ; « Oublier » envoie sa version, et le focus passe à la ligne suivante', async () => {
    const { envois } = api()
    monte()
    const dialogue = await ouvre(DESSERT)
    await userEvent.click(within(dialogue).getByRole('button', { name: toi.forgetHabit }))
    expect(within(dialogue).getByText(toi.confirm.habit)).toBeVisible()
    expect(within(dialogue).getByRole('button', { name: toi.confirm.keep })).toHaveFocus()
    await userEvent.click(within(dialogue).getByRole('button', { name: toi.confirm.keep }))
    expect(within(dialogue).getByRole('button', { name: toi.forgetHabit })).toHaveFocus()
    expect(envois).toEqual([])
    await userEvent.click(within(dialogue).getByRole('button', { name: toi.forgetHabit }))
    await userEvent.click(within(dialogue).getByRole('button', { name: toi.confirm.yes }))
    await annonce(toi.forgotten)
    expect(envois).toEqual([{ methode: 'DELETE', url: '/api/v1/me/habits/h-1', body: null, ifMatch: '"v2"', key: null }])
    await waitFor(() => expect(lignesDe(toi.habits)).toEqual(['GoûterBiscuit 30 g']))
    await waitFor(() => expect(ligne(/^Goûter/)).toHaveFocus())
  })

  it('la dernière oubliée, « Rien d’appris » et le focus au titre de la partie', async () => {
    api({ faits: [], habitudes: [GOUTER] })
    monte()
    const dialogue = await ouvre(GOUTER)
    await userEvent.click(within(dialogue).getByRole('button', { name: toi.forgetHabit }))
    await userEvent.click(within(dialogue).getByRole('button', { name: toi.confirm.yes }))
    await annonce(toi.forgotten)
    expect(await screen.findByText(toi.empty)).toBeVisible()
    await waitFor(() => expect(screen.getByRole('heading', { name: toi.title })).toHaveFocus())
  })

  it('un second appui pendant la relecture qui suit l’oubli ne renvoie rien', async () => {
    let relache = () => {}
    const relecture = new Promise<void>((resolve) => (relache = resolve))
    let retenue = false
    const { envois, lectures } = api({ lectureDesHabitudes: () => (retenue ? relecture.then(() => undefined) : undefined) })
    monte()
    const dialogue = await ouvre(DESSERT)
    await userEvent.click(within(dialogue).getByRole('button', { name: toi.forgetHabit }))
    const oublier = within(dialogue).getByRole('button', { name: toi.confirm.yes })
    const lues = lectures.habitudes
    retenue = true
    await userEvent.click(oublier)
    await waitFor(() => expect(lectures.habitudes).toBe(lues + 1))
    await userEvent.click(oublier)
    retenue = false
    relache()
    await annonce(toi.forgotten)
    expect(envois).toHaveLength(1)
  })
})

describe('« Tout oublier de moi »', () => {
  const oubliDeMoi = (envoi: Envoi | undefined) => {
    expect(envoi).toMatchObject({ methode: 'POST', url: '/api/v1/me/forgettings/about-me', body: { id: expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown } })
    if (!envoi) throw new Error('aucun envoi')
    expect(envoi.key).toBeTruthy()
    return { id: (envoi.body as { id: string }).id, key: envoi.key }
  }

  it('demande d’abord, puis oublie d’un seul envoi ce qui est à la personne, jamais le foyer ; tout se relit, le focus au titre', async () => {
    const { envois, lectures } = api()
    monte()
    const partie = await deToi()
    await userEvent.click(await within(partie).findByRole('button', { name: toi.forgetMe }))
    expect(within(partie).getByText(plain(toi.forgetMeConfirm.question))).toBeVisible()
    expect(envois).toEqual([])
    const resumesLus = lectures.resume
    await userEvent.click(within(partie).getByRole('button', { name: toi.forgetMeConfirm.yes }))
    await annonce(toi.forgotMe)
    expect(envois).toHaveLength(1)
    oubliDeMoi(envois[0])
    expect(await within(partie).findByText(toi.empty)).toBeVisible()
    expect(screen.getByRole('heading', { name: toi.title })).toHaveFocus()
    expect(within(screen.getByRole('region', { name: textes.household })).getByText(SOIRS.label)).toBeVisible()
    // Le nombre de choses retenues compte aussi ce qui est à la personne.
    expect(lectures.resume).toBeGreaterThan(resumesLus)
  })

  it('refusé : rien n’est oublié, l’écran le dit et garde tout ; le reprendre oublie tout, d’une clé neuve', async () => {
    let panne = true
    const { envois } = api({ refuse: (methode) => (methode === 'POST' && panne ? probleme(403, 'aucun_foyer') : undefined) })
    monte()
    const partie = await deToi()
    await userEvent.click(await within(partie).findByRole('button', { name: toi.forgetMe }))
    await userEvent.click(within(partie).getByRole('button', { name: toi.forgetMeConfirm.yes }))
    expect(await within(partie).findByText(toi.forgetMeStopped)).toBeVisible()
    expect(lignesDe(toi.facts)).toEqual([CHAMPIGNONS.label, FOUR.label])
    expect(lignesDe(toi.habits)).toHaveLength(2)
    panne = false
    await userEvent.click(within(partie).getByRole('button', { name: toi.forgetMeConfirm.yes }))
    await annonce(toi.forgotMe)
    expect(oubliDeMoi(envois[1]).key).not.toBe(oubliDeMoi(envois[0]).key)
  })

  it('après une réponse incertaine, le reprendre rejoue le même oubli : même identifiant, même clé', async () => {
    let pannes = 1
    const { envois } = api({ refuse: (methode) => (methode === 'POST' && pannes-- > 0 ? probleme(409, 'requete_en_cours') : undefined) })
    monte()
    const partie = await deToi()
    await userEvent.click(await within(partie).findByRole('button', { name: toi.forgetMe }))
    await userEvent.click(within(partie).getByRole('button', { name: toi.forgetMeConfirm.yes }))
    await within(partie).findByText(toi.forgetMeStopped)
    await userEvent.click(within(partie).getByRole('button', { name: toi.forgetMeConfirm.yes }))
    await annonce(toi.forgotMe)
    expect(oubliDeMoi(envois[1])).toEqual(oubliDeMoi(envois[0]))
  })

  it('un double appui ne lance qu’un oubli', async () => {
    const { envois } = api()
    monte()
    const partie = await deToi()
    await userEvent.click(await within(partie).findByRole('button', { name: toi.forgetMe }))
    await userEvent.dblClick(within(partie).getByRole('button', { name: toi.forgetMeConfirm.yes }))
    await annonce(toi.forgotMe)
    expect(envois).toHaveLength(1)
  })
})
