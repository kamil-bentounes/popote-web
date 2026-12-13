import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { Habit } from '../../api/ressources/all-habits'
import { creeRouteur } from '../../router'
import { settings } from '../../textes/settings'
import { verifieAxe } from '../../test/axe'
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
 * L'API de « Ce que j'ai retenu », rien de retenu du foyer, et les habitudes de la personne, tenues à jour : une correction change
 * l'habitude et sa version, un oubli la retire. `lecture` peut répondre à la place de l'API à une lecture des habitudes ; `refuse`, à une
 * écriture (méthode, identifiant).
 */
function api({
  habitudes = [DESSERT, GOUTER],
  lecture = (): Response | Promise<Response | undefined> | undefined => undefined,
  refuse = (_methode: string, _id: string): Response | undefined => undefined,
} = {}) {
  let habits = [...habitudes]
  const envois: Envoi[] = []
  const lectures = { habitudes: 0 }
  const note = async (request: Request) => {
    const body = request.method === 'PATCH' ? await request.json() : null
    envois.push({ methode: request.method, url: new URL(request.url).pathname, body, ifMatch: request.headers.get('If-Match'), key: request.headers.get('Idempotency-Key') })
    return body as Record<string, unknown>
  }
  serveur.use(
    http.get(`${API}/me`, () => HttpResponse.json(SAM)),
    http.get(`${API}/me/remembered`, () => HttpResponse.json({ total: 0, genres: [] })),
    http.get(`${API}/me/habits`, async () => {
      lectures.habitudes += 1
      return (await lecture()) ?? HttpResponse.json({ items: habits, next_cursor: null })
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
  )
  return {
    envois,
    lectures,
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
  it('montre les habitudes de la personne, avec leurs lignes ; le HTML d’un nom reste du texte ; axe passe', async () => {
    api()
    const { container } = monte()
    await deToi()
    await waitFor(() => expect(lignesDe(toi.habits)).toEqual(['Mon <b>dessert</b>Skyr 150 g · Compote 1 pot', 'GoûterBiscuit 30 g']))
    expect(screen.getByText(toi.intro.strong)).toBeVisible()
    expect(container.querySelector('main b')).toBeNull()
    expect(await verifieAxe(container)).toEqual([])
  })

  it('rien d’appris : Popote le dit, et la partie aussi', async () => {
    api({ habitudes: [] })
    monte()
    const partie = await deToi()
    expect(await within(partie).findByText(toi.empty)).toBeVisible()
    expect(screen.getByText(textes.nothing)).toBeVisible()
    expect(screen.queryByRole('list', { name: toi.habits })).toBeNull()
  })

  it('une lecture en échec le dit, sans « Rien d’appris » ; « Réessayer » relit', async () => {
    let enPanne = true
    const { lectures } = api({ lecture: () => (enPanne ? probleme(500, 'erreur_interne') : undefined) })
    monte()
    const partie = await deToi()
    expect(await within(partie).findByRole('alert')).toHaveTextContent(toi.readFailed)
    expect(within(partie).queryByText(toi.empty)).toBeNull()
    expect(screen.queryByText(textes.nothing)).toBeNull()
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
    expect(within(dialogue).getByText(toi.outdated)).toBeVisible()
    expect(within(dialogue).getByRole('textbox', { name: toi.quantity('Biscuit', 'g') })).toHaveAttribute('readonly')
    await userEvent.type(within(dialogue).getByRole('textbox', { name: toi.name }), ' du soir')
    await userEvent.click(within(dialogue).getByRole('button', { name: toi.save }))
    await annonce(toi.corrected)
    expect(envois).toEqual([expect.objectContaining({ body: { name: 'Goûter du soir' } })])
  })

  it('un nom vide n’envoie rien ; un nom déjà pris (409) le dit sous le champ', async () => {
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
    api({ habitudes: [GOUTER] })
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
    const { envois, lectures } = api({ lecture: () => (retenue ? relecture.then(() => undefined) : undefined) })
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
