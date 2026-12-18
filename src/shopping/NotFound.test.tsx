import { onlineManager } from '@tanstack/react-query'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { sessionOptions } from '../api/ressources/cooking'
import type { Proposal } from '../api/ressources/shopping'
import { verifieAxe } from '../test/axe'
import { expectBackCloses } from '../test/back'
import { API, fakeCooking, problem, recipeId, SAM, session, sessionId } from '../test/cooking'
import { bubbleText, plain } from '../test/home'
import { fakeShopping, line, more, opens, quantity, shoppingList, swipe } from '../test/shopping'

// « Pas trouvé », « Non, j'en ai » et « J'ai fini » sur le VRAI arbre de routes et le vrai client : seule l'API est simulée.
const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  onlineManager.setOnline(true)
  server.use(http.get(`${API}/me`, () => HttpResponse.json(SAM)))
})
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const need = (rank: number) => ({ session_id: sessionId(rank), amount: 300, unit: 'g' as const })
const recipe = (rank: number, title: string) => ({ recipe_id: recipeId(rank), title })
const retained = (rank: number, title: string) => ({ ...recipe(rank, title), image_id: null, servings: 4, recipe_servings: 4 })

const SPINACH = line('Épinards', { line_key: 'food:epinards', for: { manual: false, recipes: [recipe(1, 'Lasagnes')] }, needs: [need(1)], version: 6 })
const MILK = line('Lait', { line_key: 'food:lait', to_buy: [quantity(100, 'cl')], needs: [need(1)] })
const PASTA = line('Pâtes', { line_key: 'food:pates', state: 'checked', to_buy: [], taken: [quantity(500)], checked_by: SAM.id, needs: [need(1)] })
const PAPER = line('Essuie-tout', { line_key: 'label:essuie-tout', to_buy: [], for: { manual: true, recipes: [] } })
const FROZEN: Proposal = { food_id: '00000000-0000-4000-a000-000000000001', name: 'Épinards surgelés', aisle: 'frozen', quantities: [quantity(800)] }

const checkbox = (name: string) => screen.getByRole('checkbox', { name })
const lineText = (name: string) => plain(checkbox(name).closest('li')!.textContent)
const sheetText = (sheet: HTMLElement) => plain(sheet.textContent)
const KEY = expect.stringMatching(/^"[\w-]+"$/)

/** Le « … » de la ligne, puis « Pas trouvé » : la question, quand elle est là. */
async function notFound(user: UserEvent, name: string, title: string) {
  await user.click(more(name))
  await user.click(within(await screen.findByRole('dialog', { name })).getByRole('button', { name: 'Pas trouvé' }))
  return screen.findByRole('dialog', { name: title })
}

describe('« Pas trouvé » (§ 9.4)', () => {
  it('« Pas d’épinards ? » et trois choix ; « Je repasserai » marque la ligne « à reprendre », à la version vue, et lui rend le focus', async () => {
    const shop = fakeShopping(server, shoppingList({ produce: [SPINACH, MILK] }))
    const { user, container } = await opens()
    const sheet = await notFound(user, 'Épinards', 'Pas d’épinards\u202f?')
    expect(within(sheet).getAllByRole('button').map((button) => button.textContent)).toEqual(['Remplacer', 'Je repasserai', 'On fait sans'])
    expect(await verifieAxe(container)).toEqual([])
    await user.click(within(sheet).getByRole('button', { name: 'Je repasserai' }))
    await waitFor(() => expect(lineText('Épinards')).toBe('Épinards 300 g à reprendre · Lasagnes'))
    expect(shop.writes).toEqual([{ method: 'POST', path: 'food:epinards/not-found', ifMatch: '"v6"', key: KEY, body: { choice: 'later' } }])
    await waitFor(() => expect(checkbox('Épinards')).toHaveFocus())
  })

  it('glisser une ligne vers la gauche, c’est « Pas trouvé » ; une ligne prise ne se glisse pas, et rien ne se coche', async () => {
    const shop = fakeShopping(server, shoppingList({ produce: [SPINACH], dry_savory: [PASTA] }))
    await opens()
    swipe(checkbox('Épinards'), -150)
    fireEvent.click(checkbox('Épinards'))
    // Échap, tel que le navigateur le passe au dialogue.
    fireEvent(await screen.findByRole('dialog', { name: 'Pas d’épinards\u202f?' }), new Event('cancel', { cancelable: true }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    swipe(checkbox('Pâtes'), -150)
    fireEvent.click(checkbox('Pâtes'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(shop.writes).toEqual([])
  })

  it('« Remplacer » propose un remplaçant sûr ; « D’accord » met sa ligne dans son rayon, et lui donne le focus', async () => {
    const shop = fakeShopping(server, shoppingList({ produce: [SPINACH, MILK] }), { proposals: { 'food:epinards': FROZEN } })
    const { user, container } = await opens()
    const sheet = await notFound(user, 'Épinards', 'Pas d’épinards\u202f?')
    await user.click(within(sheet).getByRole('button', { name: 'Remplacer' }))
    await waitFor(() => expect(sheetText(sheet)).toContain('Épinards surgelés, 800 g : ça marche pareil.'))
    expect(sheetText(sheet)).not.toContain('allergies')
    expect(sheetText(sheet)).not.toContain('placard')
    expect(await verifieAxe(container)).toEqual([])
    await user.click(within(sheet).getByRole('button', { name: 'D’accord' }))
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'Surgelés' })).getByRole('checkbox', { name: 'Épinards surgelés' })).toHaveFocus())
    expect(screen.queryByRole('checkbox', { name: 'Épinards' })).toBeNull()
    expect(shop.writes.map(({ path, ifMatch, body }) => [path, ifMatch, body])).toEqual([
      ['food:epinards/replacement-proposals', '"v6"', undefined],
      ['food:epinards/substitutions', '"v6"', { food_id: FROZEN.food_id }],
    ])
    const [asked, accepted] = shop.writes.map((write) => write.key)
    expect(accepted).toMatch(/^"[\w-]+"$/)
    expect(accepted).not.toBe(asked)
  })

  it.each([
    ['en quantité', { at_home: [quantity(3, 'piece')] }, 'C’est pour tout ce qu’il en faut : ce que tu en as déjà (3) reste au placard.'],
    ['sans quantité comparable', { at_home_unknown: true }, 'C’est pour tout ce qu’il en faut : ce que tu en as déjà reste au placard.'],
  ])('une ligne en partie chez soi (%s) : le remplaçant dit pourquoi il en faut plus que la ligne, et ce que devient ce qu’on a', async (_case, atHome, said) => {
    const onion = line('Oignon', { line_key: 'food:oignon', to_buy: [quantity(3, 'piece')], ...atHome, needs: [need(1)], version: 2 })
    const frozen: Proposal = { food_id: '00000000-0000-4000-a000-000000000002', name: 'Oignon surgelé', aisle: 'frozen', quantities: [quantity(6, 'piece')] }
    fakeShopping(server, shoppingList({ produce: [onion] }), { proposals: { 'food:oignon': frozen } })
    const { user, container } = await opens()
    const sheet = await notFound(user, 'Oignon', 'Pas d’oignon\u202f?')
    await user.click(within(sheet).getByRole('button', { name: 'Remplacer' }))
    await waitFor(() => expect(sheetText(sheet)).toContain(`Oignon surgelé, 6 : ça marche pareil. ${said}`))
    expect(await verifieAxe(container)).toEqual([])
  })

  it('le foyer n’a pas dit ses allergies : le remplaçant le dit', async () => {
    fakeShopping(server, shoppingList({ produce: [SPINACH] }), { proposals: { 'food:epinards': FROZEN }, allergiesKnown: false })
    const { user } = await opens()
    const sheet = await notFound(user, 'Épinards', 'Pas d’épinards\u202f?')
    await user.click(within(sheet).getByRole('button', { name: 'Remplacer' }))
    const unknown = await within(sheet).findByText('Je ne connais pas tes allergies :', { selector: 'strong' })
    expect(unknown.parentElement).toHaveTextContent(/^Je ne connais pas tes allergies : vérifie les ingrédients\.$/)
  })

  it('sans voisin sûr : « Je n’ai pas de remplaçant sûr. », et les deux autres choix', async () => {
    const shop = fakeShopping(server, shoppingList({ produce: [SPINACH, MILK] }))
    const { user } = await opens()
    const sheet = await notFound(user, 'Épinards', 'Pas d’épinards\u202f?')
    await user.click(within(sheet).getByRole('button', { name: 'Remplacer' }))
    await waitFor(() => expect(sheetText(sheet)).toContain('Je n’ai pas de remplaçant sûr.'))
    expect(within(sheet).getAllByRole('button').map((button) => button.textContent)).toEqual(['Je repasserai', 'On fait sans'])
    await user.click(within(sheet).getByRole('button', { name: 'On fait sans' }))
    await waitFor(() => expect(screen.queryByRole('checkbox', { name: 'Épinards' })).toBeNull())
    expect(shop.writes.map((write) => write.path)).toEqual(['food:epinards/replacement-proposals', 'food:epinards/not-found'])
  })

  it.each(['pas_encore_possible', 'assistant_indisponible'])(
    'hors de la table des voisins, Popote ne peut pas chercher (%s) : « Je n’ai pas de remplaçant sûr. », sans redemander',
    async (code) => {
      fakeShopping(server, shoppingList({ produce: [SPINACH] }))
      let asked = 0
      server.use(
        http.post(`${API}/shopping-lines/:key/replacement-proposals`, () => {
          asked += 1
          return problem(503, code)
        }),
      )
      const { user } = await opens()
      const sheet = await notFound(user, 'Épinards', 'Pas d’épinards\u202f?')
      await user.click(within(sheet).getByRole('button', { name: 'Remplacer' }))
      await waitFor(() => expect(sheetText(sheet)).toContain('Je n’ai pas de remplaçant sûr.'))
      expect(within(sheet).getAllByRole('button').map((button) => button.textContent)).toEqual(['Je repasserai', 'On fait sans'])
      expect(asked).toBe(1)
    },
  )

  it('la recherche ratée : la feuille reste, le dit, et garde ses trois choix ; la bulle ne laisse pas croire à une ligne changée', async () => {
    fakeShopping(server, shoppingList({ produce: [SPINACH] }), { proposals: { 'food:epinards': FROZEN } })
    let asked = 0
    server.use(
      http.post(`${API}/shopping-lines/:key/replacement-proposals`, () => {
        asked += 1
        return asked === 1 ? problem(400, 'requete_invalide') : undefined
      }),
    )
    const { user } = await opens()
    const sheet = await notFound(user, 'Épinards', 'Pas d’épinards\u202f?')
    await user.click(within(sheet).getByRole('button', { name: 'Remplacer' }))

    await waitFor(() => expect(within(sheet).getByRole('status')).toHaveTextContent('Je n’ai pas réussi à chercher. Réessaie.'))
    expect(screen.getByRole('dialog', { name: 'Pas d’épinards\u202f?' })).toBe(sheet)
    expect(within(sheet).getAllByRole('button').map((button) => button.textContent)).toEqual(['Remplacer', 'Je repasserai', 'On fait sans'])
    expect(within(sheet).getByRole('button', { name: 'Remplacer' })).toHaveFocus()
    expect(bubbleText()).not.toContain('Pas sûr')

    await user.click(within(sheet).getByRole('button', { name: 'Remplacer' }))
    await within(sheet).findByRole('button', { name: 'D’accord' })
    expect(within(sheet).getByRole('status')).toHaveTextContent(/^$/)
  })

  it('la limite du jour de Popote : la feuille se ferme, et la bulle le dit', async () => {
    fakeShopping(server, shoppingList({ produce: [SPINACH] }))
    server.use(http.post(`${API}/shopping-lines/:key/replacement-proposals`, () => problem(429, 'limite_assistant')))
    const { user } = await opens()
    const sheet = await notFound(user, 'Épinards', 'Pas d’épinards\u202f?')
    await user.click(within(sheet).getByRole('button', { name: 'Remplacer' }))
    await waitFor(() => expect(bubbleText()).toBe('Popote a atteint sa limite du jour : elle repart demain.'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('un remplaçant qui n’est plus sûr : rien ne change, Popote le dit', async () => {
    const proposals: Record<string, Proposal | null> = { 'food:epinards': FROZEN }
    fakeShopping(server, shoppingList({ produce: [SPINACH] }), { proposals })
    const { user } = await opens()
    const sheet = await notFound(user, 'Épinards', 'Pas d’épinards\u202f?')
    await user.click(within(sheet).getByRole('button', { name: 'Remplacer' }))
    await within(sheet).findByRole('button', { name: 'D’accord' })
    proposals['food:epinards'] = null
    await user.click(within(sheet).getByRole('button', { name: 'D’accord' }))
    await waitFor(() => expect(bubbleText()).toBe('Ce remplaçant ne va plus. Regarde, et réessaie.'))
    expect(lineText('Épinards')).toBe('Épinards 300 g Lasagnes')
  })

  it('« On fait sans » un ingrédient mineur : la ligne s’en va, le focus va à la suivante du rayon, et la session prête le dit', async () => {
    const shop = fakeShopping(server, shoppingList({ produce: [SPINACH, MILK] }), { ready: [sessionId(1)] })
    const { user } = await opens()
    const sheet = await notFound(user, 'Épinards', 'Pas d’épinards\u202f?')
    await user.click(within(sheet).getByRole('button', { name: 'On fait sans' }))
    await waitFor(() => expect(screen.queryByRole('checkbox', { name: 'Épinards' })).toBeNull())
    await waitFor(() => expect(checkbox('Lait')).toHaveFocus())
    expect(bubbleText()).toBe('Tout est là ! On cuisine quand tu veux.')
    expect(shop.writes).toEqual([{ method: 'POST', path: 'food:epinards/not-found', ifMatch: '"v6"', key: KEY, body: { choice: 'without' } }])
  })

  it('« On fait sans » le dernier article du rayon : le focus va à « Ajouter un article »', async () => {
    fakeShopping(server, shoppingList({ produce: [SPINACH], dry_savory: [PASTA] }))
    const { user } = await opens()
    const sheet = await notFound(user, 'Épinards', 'Pas d’épinards\u202f?')
    await user.click(within(sheet).getByRole('button', { name: 'On fait sans' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Ajouter un article' })).toHaveFocus())
  })

  it('« On fait sans » un ingrédient qui compte : « Sans épinards, pas de lasagnes. » ; « Oui » enlève la recette du menu', async () => {
    const shop = fakeShopping(server, shoppingList({ produce: [SPINACH] }), { matters: ['food:epinards'] })
    const cooking = fakeCooking(server, [session(1, { state: 'shopping', recipes: [retained(1, 'Lasagnes')] })])
    const { user } = await opens()
    const sheet = await notFound(user, 'Épinards', 'Pas d’épinards\u202f?')
    await user.click(within(sheet).getByRole('button', { name: 'On fait sans' }))
    const question = within(await screen.findByRole('dialog', { name: 'Sans épinards, pas de lasagnes.' }))
    expect(question.getAllByRole('button').map((button) => button.textContent)).toEqual(['Oui', 'Non, je le fais sans'])
    await user.click(question.getByRole('button', { name: 'Oui' }))
    await waitFor(() => expect(cooking.writes).toEqual([{ method: 'DELETE', path: `recipes/${recipeId(1)}`, key: null, ifMatch: '"v3"' }]))
    expect(shop.writes.map((write) => write.path)).toEqual(['food:epinards/not-found'])
  })

  it('le retour arrière du navigateur ferme « Sans épinards, pas de lasagnes. » sans rien enlever du menu, et laisse sur la liste', async () => {
    fakeShopping(server, shoppingList({ produce: [SPINACH] }), { matters: ['food:epinards'] })
    const cooking = fakeCooking(server, [session(1, { state: 'shopping', recipes: [retained(1, 'Lasagnes')] })])
    const { user, routeur } = await opens()
    const entry = () => routeur.history.location.state.__TSR_index
    const before = entry()
    const sheet = await notFound(user, 'Épinards', 'Pas d’épinards\u202f?')
    await user.click(within(sheet).getByRole('button', { name: 'On fait sans' }))
    await screen.findByRole('dialog', { name: 'Sans épinards, pas de lasagnes.' })
    await waitFor(() => expect(entry()).toBe(before + 1))

    act(() => routeur.history.back())
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(entry()).toBe(before)
    expect(routeur.state.location.pathname).toBe('/courses')
    expect(cooking.writes).toEqual([])
  })

  it('« Non, je le fais sans » : la recette reste au menu, la ligne s’en va (`without_anyway`) et le focus va à la suivante du rayon', async () => {
    const shop = fakeShopping(server, shoppingList({ produce: [SPINACH, MILK] }), { matters: ['food:epinards'] })
    const cooking = fakeCooking(server, [session(1, { state: 'shopping', recipes: [retained(1, 'Lasagnes')] })])
    const { user } = await opens()
    const sheet = await notFound(user, 'Épinards', 'Pas d’épinards\u202f?')
    await user.click(within(sheet).getByRole('button', { name: 'On fait sans' }))
    const question = within(await screen.findByRole('dialog', { name: 'Sans épinards, pas de lasagnes.' }))
    await user.click(question.getByRole('button', { name: 'Non, je le fais sans' }))
    await waitFor(() => expect(screen.queryByRole('checkbox', { name: 'Épinards' })).toBeNull())
    await waitFor(() => expect(checkbox('Lait')).toHaveFocus())
    expect(screen.queryByText(/déjà chez toi/)).toBeNull()
    expect(cooking.writes).toEqual([])
    expect(shop.writes).toEqual([
      { method: 'POST', path: 'food:epinards/not-found', ifMatch: '"v6"', key: KEY, body: { choice: 'without' } },
      { method: 'POST', path: 'food:epinards/not-found', ifMatch: '"v6"', key: KEY, body: { choice: 'without_anyway' } },
    ])
  })

  it('une ligne que l’autre vient de changer : rien n’est écrit, la phrase et la liste à jour', async () => {
    const shop = fakeShopping(server, shoppingList({ produce: [SPINACH] }))
    const { user } = await opens()
    shop.change('food:epinards', { to_buy: [quantity(500)] })
    const sheet = await notFound(user, 'Épinards', 'Pas d’épinards\u202f?')
    await user.click(within(sheet).getByRole('button', { name: 'Je repasserai' }))
    await waitFor(() => expect(bubbleText()).toBe('Cette ligne vient de changer. Regarde, et réessaie.'))
    expect(lineText('Épinards')).toBe('Épinards 500 g Lasagnes')
  })

  it('le retour arrière du navigateur ferme la question, ouverte une fois le « … » redescendu, et laisse sur la liste', async () => {
    fakeShopping(server, shoppingList({ produce: [SPINACH] }))
    const { user, routeur } = await opens()
    await expectBackCloses(routeur, () => notFound(user, 'Épinards', 'Pas d’épinards\u202f?'))
    expect(checkbox('Épinards')).toBeInTheDocument()
  })
})

describe('« J’ai fini » (§ 9.5)', () => {
  const NUTMEG = line('Muscade', { line_key: 'food:muscade', to_buy: [quantity(5)], for: { manual: false, recipes: [recipe(1, 'Lasagnes')] }, needs: [need(1)] })
  const ONIONS = line('Oignons', {
    line_key: 'food:oignons',
    to_buy: [quantity(3, 'piece')],
    for: { manual: false, recipes: [recipe(2, 'Curry'), recipe(3, 'Gratin')] },
    needs: [need(1), need(2)],
    version: 2,
  })
  const finish = () => screen.getByRole('button', { name: 'J’ai fini' })

  it.each([
    ['plusieurs', [SPINACH, MILK, PAPER], 'Il en reste 2.', ['Je les ai déjà', 'Je repasserai', 'Enlève-les']],
    ['un seul', [NUTMEG, PASTA, PAPER], 'Il en reste 1\u202f: muscade.', ['Je l’ai déjà', 'Je repasserai', 'On l’enlève']],
  ])('toujours actif, même s’il reste des articles (%s) : « On en fait quoi ? » et trois choix ; un article ajouté à la main ne compte pas', async (_case, lines, title, choices) => {
    fakeShopping(server, shoppingList({ produce: lines }))
    const { user, container } = await opens()
    expect(finish()).toBeEnabled()
    await user.click(finish())
    const sheet = within(await screen.findByRole('dialog', { name: title }))
    expect(sheet.getByText('On en fait quoi ?')).toBeInTheDocument()
    expect(sheet.getAllByRole('button').map((button) => button.textContent)).toEqual(choices)
    expect(await verifieAxe(container)).toEqual([])
  })

  it('« On l’enlève » (un seul article) : la session le retire, la liste relue ne le montre plus, la session est relue ; « On peut cuisiner ! »', async () => {
    const shop = fakeShopping(server, shoppingList({ produce: [MILK, PAPER], dry_savory: [PASTA] }))
    const { user, queryClient } = await opens()
    queryClient.setQueryData(sessionOptions(sessionId(1)).queryKey, session(1, { state: 'shopping' }))
    await user.click(finish())
    await user.click(within(await screen.findByRole('dialog', { name: 'Il en reste 1\u202f: lait.' })).getByRole('button', { name: 'On l’enlève' }))
    await waitFor(() => expect(bubbleText()).toBe('On peut cuisiner !'))
    await waitFor(() => expect(screen.queryByRole('checkbox', { name: 'Lait' })).toBeNull())
    expect(checkbox('Essuie-tout')).toBeInTheDocument()
    expect(shop.writes).toEqual([{ method: 'POST', path: `${sessionId(1)}/shopping-completions`, ifMatch: null, key: KEY, body: { mode: 'remove' } }])
    expect(queryClient.getQueryState(sessionOptions(sessionId(1)).queryKey)?.isInvalidated).toBe(true)
  })

  it('« Je repasserai » : les articles restent, « à reprendre », et Popote dit combien', async () => {
    const shop = fakeShopping(server, shoppingList({ produce: [MILK, NUTMEG] }))
    const { user } = await opens()
    await user.click(finish())
    await user.click(within(await screen.findByRole('dialog', { name: 'Il en reste 2.' })).getByRole('button', { name: 'Je repasserai' }))
    await waitFor(() => expect(bubbleText()).toBe('On peut cuisiner ! 2 articles restent sur ta liste.'))
    await waitFor(() => expect(lineText('Muscade')).toBe('Muscade 5 g à reprendre · ajouté à la main'))
    expect(shop.writes.map((write) => write.body)).toEqual([{ mode: 'keep_them' }])
  })

  it('« Je les ai déjà » : ils passent dans « Déjà chez toi »', async () => {
    fakeShopping(server, shoppingList({ produce: [MILK, NUTMEG] }))
    const { user } = await opens()
    await user.click(finish())
    await user.click(within(await screen.findByRole('dialog', { name: 'Il en reste 2.' })).getByRole('button', { name: 'Je les ai déjà' }))
    await waitFor(() => expect(screen.getByText('2 ingrédients déjà chez toi')).toBeInTheDocument())
    expect(bubbleText()).toBe('On peut cuisiner !')
  })

  it('des ingrédients qui comptent retiennent la session : la question de « Pas trouvé » pour chacun, avec les recettes de cette session', async () => {
    const onions = { ...ONIONS, needs: [need(1)] }
    const shop = fakeShopping(server, shoppingList({ produce: [SPINACH, onions, MILK] }), { matters: ['food:epinards', 'food:oignons'] })
    const cooking = fakeCooking(server, [session(1, { state: 'shopping', recipes: [retained(1, 'Lasagnes'), retained(2, 'Curry')] })])
    const { user } = await opens()
    await user.click(finish())
    await user.click(within(await screen.findByRole('dialog', { name: 'Il en reste 3.' })).getByRole('button', { name: 'Enlève-les' }))

    // Le gratin est d'une autre session : « J'ai fini » ne le touche pas.
    const first = within(await screen.findByRole('dialog', { name: 'Sans épinards, pas de lasagnes.' }))
    await user.click(first.getByRole('button', { name: 'Oui' }))
    const second = within(await screen.findByRole('dialog', { name: 'Sans oignons, pas de curry.' }))
    await user.click(second.getByRole('button', { name: 'Non, j’en ai' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    expect(cooking.writes).toEqual([{ method: 'DELETE', path: `recipes/${recipeId(1)}`, key: null, ifMatch: '"v3"' }])
    await waitFor(() => expect(shop.writes.map((write) => write.path)).toEqual([`${sessionId(1)}/shopping-completions`, 'food:oignons/at-home']))
    expect(shop.writes[1]?.ifMatch).toBe('"v2"')
    expect(bubbleText()).not.toBe('On peut cuisiner !')
  })

  it('« Oui » retire une recette : les questions suivantes se reposent sur la liste relue, sans les lignes qu’elle seule demandait', async () => {
    const nutmeg = { ...NUTMEG, needs: [need(1)] }
    const onions = { ...ONIONS, for: { manual: false, recipes: [recipe(1, 'Lasagnes'), recipe(2, 'Curry')] }, needs: [need(1)] }
    const shop = fakeShopping(server, shoppingList({ produce: [SPINACH, nutmeg, onions, MILK] }), { matters: ['food:epinards', 'food:muscade', 'food:oignons'] })
    fakeCooking(server, [session(1, { state: 'shopping', recipes: [retained(1, 'Lasagnes'), retained(2, 'Curry')] })])
    // Le menu changé, l'API ne demande plus ce que les lasagnes seules demandaient.
    server.use(
      http.delete(`${API}/cooking-sessions/:id/recipes/:recipe`, ({ params }) => {
        shop.withoutRecipe(String(params.recipe))
      }),
    )
    const { user } = await opens()
    await user.click(finish())
    await user.click(within(await screen.findByRole('dialog', { name: 'Il en reste 4.' })).getByRole('button', { name: 'Enlève-les' }))

    const first = within(await screen.findByRole('dialog', { name: 'Sans épinards, pas de lasagnes.' }))
    await user.click(first.getByRole('button', { name: 'Oui' }))
    const next = within(await screen.findByRole('dialog', { name: 'Sans oignons, pas de curry.' }))
    await user.click(next.getByRole('button', { name: 'Non, j’en ai' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    await waitFor(() => expect(shop.writes.map((write) => write.path)).toEqual([`${sessionId(1)}/shopping-completions`, 'food:oignons/at-home']))
    expect(shop.writes[1]?.ifMatch).toBe('"v3"')
    expect(bubbleText()).not.toBe('Cette ligne vient de changer. Regarde, et réessaie.')
  })

  it('« Enlève-les », puis « Non, j’en ai » à la dernière question : le focus revient à « J’ai fini », qui les a posées', async () => {
    const onions = { ...ONIONS, needs: [need(1)] }
    fakeShopping(server, shoppingList({ produce: [SPINACH, onions, MILK] }), { matters: ['food:epinards', 'food:oignons'] })
    fakeCooking(server, [session(1, { state: 'shopping', recipes: [retained(1, 'Lasagnes'), retained(2, 'Curry')] })])
    const { user } = await opens()
    await user.click(finish())
    await user.click(within(await screen.findByRole('dialog', { name: 'Il en reste 3.' })).getByRole('button', { name: 'Enlève-les' }))

    await user.click(within(await screen.findByRole('dialog', { name: 'Sans épinards, pas de lasagnes.' })).getByRole('button', { name: 'Non, j’en ai' }))
    await user.click(within(await screen.findByRole('dialog', { name: 'Sans oignons, pas de curry.' })).getByRole('button', { name: 'Non, j’en ai' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    await waitFor(() => expect(finish()).toHaveFocus())
  })

  // § 9.4 : « Je repasserai », la ligne reste à prendre, marquée « à reprendre », et la session ne devient pas prête. Demander d'enlever
  // la recette, avec « Non, j'en ai » pour seul autre choix, mettait dans « Déjà chez toi » ce qu'on comptait aller chercher.
  it('« Je repasserai » avec des ingrédients qui comptent : aucune question, ils restent « à reprendre » et la session attend', async () => {
    const onions = { ...ONIONS, needs: [need(1)] }
    const shop = fakeShopping(server, shoppingList({ produce: [SPINACH, onions, MILK] }), { matters: ['food:epinards', 'food:oignons'] })
    const cooking = fakeCooking(server, [session(1, { state: 'shopping', recipes: [retained(1, 'Lasagnes'), retained(2, 'Curry')] })])
    const { user } = await opens()
    await user.click(finish())
    await user.click(within(await screen.findByRole('dialog', { name: 'Il en reste 3.' })).getByRole('button', { name: 'Je repasserai' }))

    await waitFor(() => expect(bubbleText()).toBe('Noté, tu repasseras. 3 articles restent à reprendre.'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(lineText('Oignons')).toContain('à reprendre')
    expect(shop.writes.map((write) => write.body)).toEqual([{ mode: 'keep_them' }])
    expect(cooking.writes).toEqual([])
  })

  it('deux sessions en courses : « J’ai fini » vaut pour chacune, sous sa clé', async () => {
    const shop = fakeShopping(server, shoppingList({ produce: [MILK, ONIONS] }))
    const { user } = await opens()
    await user.click(finish())
    await user.click(within(await screen.findByRole('dialog', { name: 'Il en reste 2.' })).getByRole('button', { name: 'Je les ai déjà' }))
    await waitFor(() => expect(bubbleText()).toBe('On peut cuisiner !'))
    expect(shop.writes.map((write) => write.path)).toEqual([`${sessionId(1)}/shopping-completions`, `${sessionId(2)}/shopping-completions`])
    const [first, second] = shop.writes.map((write) => write.key)
    expect(second).not.toBe(first)
  })

  it('rien ne reste à prendre : « J’ai fini » ramène au monde Cuisiner, sans rien écrire', async () => {
    const shop = fakeShopping(server, shoppingList({ dry_savory: [PASTA], cleaning: [PAPER] }))
    fakeCooking(server, [session(1, { state: 'ready' })])
    const { user, routeur } = await opens()
    await user.click(finish())
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/cuisiner'))
    expect(shop.writes).toEqual([])
  })

  it('la cuisine a commencé entre-temps : « Oups, ça n’a pas marché. »', async () => {
    fakeShopping(server, shoppingList({ produce: [MILK] }), { cooking: [sessionId(1)] })
    const { user } = await opens()
    await user.click(finish())
    await user.click(within(await screen.findByRole('dialog', { name: 'Il en reste 1\u202f: lait.' })).getByRole('button', { name: 'On l’enlève' }))
    await waitFor(() => expect(bubbleText()).toBe('Oups, ça n’a pas marché. Réessaie.'))
  })

  it('le retour arrière du navigateur ferme « On en fait quoi ? » et laisse sur la liste', async () => {
    fakeShopping(server, shoppingList({ produce: [MILK] }))
    const { user, routeur } = await opens()
    await expectBackCloses(routeur, async () => {
      await user.click(finish())
      return screen.findByRole('dialog', { name: 'Il en reste 1\u202f: lait.' })
    })
    expect(checkbox('Lait')).toBeInTheDocument()
  })
})
