import { onlineManager } from '@tanstack/react-query'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { ShoppingList } from '../api/ressources/shopping'
import { verifieAxe } from '../test/axe'
import { budgetState } from '../test/budget'
import { API, fakeCooking, mount, problem, SAM, session, sessionId } from '../test/cooking'
import { fakeCost, purchase } from '../test/cost'
import { bubbleText, plain } from '../test/home'
import { fakeShopping, LEA, line, quantity, shoppingList } from '../test/shopping'

// La liste de courses sur le VRAI arbre de routes et le vrai client : seule l'API est simulée.
const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  onlineManager.setOnline(true)
  server.use(http.get(`${API}/me`, () => HttpResponse.json(SAM)))
})
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

async function opens() {
  const mounted = mount('/courses')
  await waitFor(() => expect(bubbleText()).not.toBe('Je regarde la liste…'))
  return mounted
}

const RICE = line('Riz', { line_key: 'food:riz', version: 2 })
const ONIONS = line('Oignons', { line_key: 'food:oignons', to_buy: [quantity(3, 'piece')], for: { manual: false, recipes: [{ recipe_id: 'r2', title: 'curry' }] } })
const MILK = line('Lait', { line_key: 'food:lait', to_buy: [quantity(100, 'cl')] })
const PASTA = line('Pâtes', { state: 'checked', to_buy: [], taken: [quantity(500)], checked_by: SAM.id, version: 4 })

const checkbox = (name: string) => screen.getByRole('checkbox', { name })
const aisle = (name: string) => within(screen.getByRole('region', { name }))
const lineText = (name: string) => plain(checkbox(name).closest('li')!.textContent)
/** Le compteur tel qu'on le voit, puis tel qu'un lecteur d'écran le lit. */
const counter = () => [plain(screen.getByText(/^\d+ \/ \d+$/).textContent), plain(screen.getByText(/pris sur/).textContent)]

describe('la liste de courses (/courses)', () => {
  it('une liste vide : Popote le dit, sans compteur ni rayon', async () => {
    fakeShopping(server, shoppingList({}))
    const { container } = await opens()
    expect(screen.getByRole('heading', { level: 1, name: 'Les courses' })).toBeInTheDocument()
    expect(bubbleText()).toBe('Rien à acheter pour l’instant.')
    expect(screen.queryByText(/pris sur/)).toBeNull()
    expect(screen.queryAllByRole('checkbox')).toEqual([])
    await waitFor(() => expect(document.title).toBe('Les courses · Popote'))
    expect(await verifieAxe(container)).toEqual([])
  })

  it.each<[string, ShoppingList, string]>([
    ['avec l’estimation, arrondie à l’euro', shoppingList({ produce: [ONIONS], dry_savory: [RICE] }, { estimate_cents: 6_620 }), '2 articles, environ 66 €.'],
    ['sans estimation (un article sans prix connu)', shoppingList({ dry_savory: [RICE] }), '1 article.'],
  ])('la bulle compte les articles, %s', async (_case, list, count) => {
    fakeShopping(server, list)
    await opens()
    expect(bubbleText()).toBe(`${count} Rangés dans l’ordre de ton magasin.`)
  })

  it('le compteur, les rayons dans l’ordre rendu par l’API, et chaque ligne : sa quantité, sa recette', async () => {
    const zucchini = line('Courgettes', {
      to_buy: [quantity(300), quantity(2, 'piece')],
      for: { manual: false, recipes: [{ recipe_id: 'r2', title: 'curry' }, { recipe_id: 'r3', title: 'gratin' }] },
    })
    const paper = line('Essuie-tout', { to_buy: [quantity(1, 'piece')], for: { manual: true, recipes: [] } })
    fakeShopping(server, shoppingList({ dry_savory: [RICE, PASTA], produce: [zucchini, ONIONS], cleaning: [paper] }))
    const { container } = await opens()

    expect(counter()).toEqual(['1 / 5', '1 article pris sur 5'])
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual(['Épicerie salée', 'Fruits et légumes', 'Entretien'])
    expect(aisle('Épicerie salée').getAllByRole('checkbox').map((box) => box.getAttribute('aria-checked'))).toEqual(['false', 'true'])
    expect(lineText('Courgettes')).toBe('Courgettes 300 g + 2 curry + gratin')
    expect(lineText('Oignons')).toBe('Oignons 3 curry')
    expect(lineText('Pâtes')).toBe('Pâtes 500 g pris lasagnes')
    expect(lineText('Essuie-tout')).toBe('Essuie-tout 1 ajouté à la main')
    expect(await verifieAxe(container)).toEqual([])
  })

  it('le besoin qui monte après l’achat : la ligne est à acheter pour la différence et dit ce qu’on a ; sa case ne se coche pas', async () => {
    const more = line('Riz', { state: 'partly', to_buy: [quantity(200)], taken: [quantity(300)], at_home: [quantity(300)], version: 3 })
    const jar = line('Moutarde', { to_buy: [quantity(1, 'piece')], at_home_unknown: true })
    fakeShopping(server, shoppingList({ dry_savory: [more, jar] }))
    await opens()
    expect(lineText('Riz')).toBe('Riz 200 g lasagnes · tu en as 300 g')
    expect(checkbox('Riz')).toHaveAttribute('aria-checked', 'false')
    expect(checkbox('Riz')).toBeDisabled()
    expect(lineText('Moutarde')).toBe('Moutarde 1 lasagnes · tu en as, quantité inconnue')
  })

  it('un article sans quantité ne se coche pas : il n’a rien à dire de ce qui est pris', async () => {
    fakeShopping(server, shoppingList({ cleaning: [line('Essuie-tout', { to_buy: [], for: { manual: true, recipes: [] } })] }))
    await opens()
    expect(lineText('Essuie-tout')).toBe('Essuie-tout ajouté à la main')
    expect(checkbox('Essuie-tout')).toBeDisabled()
  })

  it('une ligne « à reprendre » le dit en mots, pas seulement en couleur', async () => {
    fakeShopping(server, shoppingList({ produce: [line('Épinards', { state: 'to_resume', for: { manual: true, recipes: [] } })] }))
    await opens()
    expect(lineText('Épinards')).toBe('Épinards 300 g à reprendre · ajouté à la main')
  })

  it('cocher envoie la quantité vue à la version vue, donne le focus à la case suivante du rayon, et ne coche qu’à la réponse', async () => {
    const shop = fakeShopping(server, shoppingList({ dry_savory: [RICE, MILK] }))
    const { user } = await opens()
    await user.click(checkbox('Riz'))
    expect(checkbox('Lait')).toHaveFocus()
    await waitFor(() => expect(checkbox('Riz')).toHaveAttribute('aria-checked', 'true'))
    expect(shop.writes).toEqual([{ method: 'PUT', path: 'food:riz/taken', ifMatch: '"v2"', key: expect.stringMatching(/^"[\w-]+"$/), body: { taken: [quantity(300)] } }])
    expect(lineText('Riz')).toBe('Riz 300 g pris lasagnes')
    expect(aisle('Épicerie salée').getAllByRole('listitem').map((item) => plain(item.textContent))).toEqual(['Lait 100 cl lasagnes', 'Riz 300 g pris lasagnes'])
    expect(counter()).toEqual(['1 / 2', '1 article pris sur 2'])
  })

  it('deux appuis aussitôt ne cochent qu’une fois ; au clavier, Espace coche aussi', async () => {
    const shop = fakeShopping(server, shoppingList({ dry_savory: [RICE, MILK] }))
    const { user } = await opens()
    const release = shop.hold()
    await user.dblClick(checkbox('Riz'))
    await waitFor(() => expect(shop.writes).toHaveLength(1))
    release()
    await waitFor(() => expect(checkbox('Riz')).toHaveAttribute('aria-checked', 'true'))
    expect(shop.writes).toHaveLength(1)

    checkbox('Lait').focus()
    await user.keyboard(' ')
    await waitFor(() => expect(checkbox('Lait')).toHaveAttribute('aria-checked', 'true'))
    expect(shop.writes).toHaveLength(2)
  })

  it('l’autre a coché la même ligne, de la même quantité : elle reste cochée, une fois, sans message', async () => {
    const shop = fakeShopping(server, shoppingList({ dry_savory: [RICE] }, { estimate_cents: 300 }))
    const { user } = await opens()
    shop.change('food:riz', { state: 'checked', taken: [quantity(300)], to_buy: [], checked_by: LEA.id })
    await user.click(checkbox('Riz'))
    await waitFor(() => expect(checkbox('Riz')).toHaveAttribute('aria-checked', 'true'))
    expect(bubbleText()).toBe('1 article, environ 3 €. Rangés dans l’ordre de ton magasin.')
  })

  it('une ligne que Léa vient de changer n’est pas écrasée : « Léa vient de la changer. », et la liste se met à jour', async () => {
    const shop = fakeShopping(server, shoppingList({ dry_savory: [RICE] }))
    const { user } = await opens()
    shop.change('food:riz', { state: 'checked', taken: [quantity(500)], to_buy: [], checked_by: LEA.id })
    await user.click(checkbox('Riz'))
    await waitFor(() => expect(bubbleText()).toBe('Léa vient de la changer.'))
    expect(checkbox('Riz')).toHaveAttribute('aria-checked', 'true')
    expect(lineText('Riz')).toBe('Riz 500 g pris lasagnes')
  })

  it('une ligne périmée par un menu, sans personne derrière : la phrase ne nomme personne', async () => {
    const shop = fakeShopping(server, shoppingList({ dry_savory: [RICE] }))
    const { user } = await opens()
    shop.change('food:riz', { to_buy: [quantity(450)] })
    await user.click(checkbox('Riz'))
    await waitFor(() => expect(bubbleText()).toBe('Cette ligne vient de changer. Regarde, et réessaie.'))
    expect(lineText('Riz')).toBe('Riz 450 g lasagnes')
  })

  it('décocher rend au placard à la version vue ; après le débit du placard, l’écran dit ce qui ne peut plus en sortir', async () => {
    const taken = line('Riz', { line_key: 'food:riz', state: 'checked', to_buy: [], taken: [quantity(300)], checked_by: SAM.id, version: 5 })
    const shop = fakeShopping(server, shoppingList({ dry_savory: [taken] }), { used: [quantity(300)] })
    const { user } = await opens()
    await user.click(checkbox('Riz'))
    await waitFor(() => expect(checkbox('Riz')).toHaveAttribute('aria-checked', 'false'))
    expect(shop.writes).toEqual([{ method: 'DELETE', path: 'food:riz/taken', ifMatch: '"v5"', key: null, body: undefined }])
    expect(bubbleText()).toBe('Déjà utilisé. Je ne retire que 0 g de riz.')
    expect(checkbox('Riz')).toHaveFocus()
  })

  it('cocher sans réseau : « En attente. » sur la ligne, le bandeau le dit, puis l’envoi au retour du réseau', async () => {
    const shop = fakeShopping(server, shoppingList({ dry_savory: [RICE] }))
    const { user } = await opens()
    onlineManager.setOnline(false)
    expect(await screen.findByText('La liste affichée est celle de la dernière lecture.')).toBeInTheDocument()
    await user.click(checkbox('Riz'))
    await waitFor(() => expect(lineText('Riz')).toContain('En attente.'))
    expect(checkbox('Riz')).toHaveAttribute('aria-checked', 'false')
    expect(screen.getByText('Reste sur cette page jusqu’au retour du réseau.')).toBeInTheDocument()
    expect(shop.writes).toEqual([])

    onlineManager.setOnline(true)
    await waitFor(() => expect(checkbox('Riz')).toHaveAttribute('aria-checked', 'true'))
    expect(shop.writes).toHaveLength(1)
    expect(lineText('Riz')).not.toContain('En attente.')
    expect(screen.queryByText('Reste sur cette page jusqu’au retour du réseau.')).toBeNull()
    expect(screen.queryByText('La liste affichée est celle de la dernière lecture.')).toBeNull()
  })

  it('cocher, repris après une panne de l’amont, repart avec la même clé : l’API ne prend l’article qu’une fois', async () => {
    const shop = fakeShopping(server, shoppingList({ dry_savory: [RICE] }))
    const { user } = await opens()
    const failedKeys: (string | null)[] = []
    server.use(
      http.put(
        `${API}/shopping-lines/:key/taken`,
        ({ request }) => {
          failedKeys.push(request.headers.get('Idempotency-Key'))
          return problem(503, 'base_indisponible')
        },
        { once: true },
      ),
    )
    await user.click(checkbox('Riz'))
    await waitFor(() => expect(checkbox('Riz')).toHaveAttribute('aria-checked', 'true'), { timeout: 10_000 })
    expect(failedKeys).toEqual([expect.stringMatching(/^"[\w-]+"$/)])
    expect(shop.writes.map((write) => write.key)).toEqual(failedKeys)
  }, 15_000)

  it('sans réponse, mais la liste relue montre la ligne cochée : rien à dire', async () => {
    const shop = fakeShopping(server, shoppingList({ dry_savory: [RICE] }))
    const { user } = await opens()
    server.use(
      http.put(`${API}/shopping-lines/:key/taken`, () => {
        shop.change('food:riz', { state: 'checked', taken: [quantity(300)], to_buy: [], checked_by: SAM.id })
        return problem(504, 'delai_depasse')
      }),
    )
    await user.click(checkbox('Riz'))
    await waitFor(() => expect(checkbox('Riz')).toHaveAttribute('aria-checked', 'true'), { timeout: 10_000 })
    expect(bubbleText()).toBe('1 article. Rangés dans l’ordre de ton magasin.')
  }, 15_000)

  it('sans réponse, et la liste relue ne la montre pas cochée : « Pas sûr que ce soit fait. »', async () => {
    fakeShopping(server, shoppingList({ dry_savory: [RICE] }))
    const { user } = await opens()
    server.use(http.put(`${API}/shopping-lines/:key/taken`, () => problem(503, 'base_indisponible')))
    await user.click(checkbox('Riz'))
    await waitFor(() => expect(bubbleText()).toBe('Pas sûr que ce soit fait. Réessaie.'), { timeout: 10_000 })
    expect(checkbox('Riz')).toHaveAttribute('aria-checked', 'false')
    expect(checkbox('Riz')).toBeEnabled()
  }, 15_000)

  it('un refus du serveur : « Oups, ça n’a pas marché. », la case reste comme elle était et se recoche', async () => {
    const shop = fakeShopping(server, shoppingList({ dry_savory: [RICE] }))
    const { user } = await opens()
    server.use(http.put(`${API}/shopping-lines/:key/taken`, () => problem(422, 'parametre_invalide'), { once: true }))
    await user.click(checkbox('Riz'))
    await waitFor(() => expect(bubbleText()).toBe('Oups, ça n’a pas marché. Réessaie.'))
    expect(checkbox('Riz')).toHaveAttribute('aria-checked', 'false')
    await user.click(checkbox('Riz'))
    await waitFor(() => expect(checkbox('Riz')).toHaveAttribute('aria-checked', 'true'))
    expect(shop.writes).toHaveLength(1)
  })

  it('une relecture partie pendant le geste et revenue après lui ne remet pas l’ancienne liste', async () => {
    const before = shoppingList({ dry_savory: [RICE] })
    const shop = fakeShopping(server, before)
    const { user, queryClient } = await opens()
    const releaseWrite = shop.hold()
    await user.click(checkbox('Riz'))
    await waitFor(() => expect(shop.writes).toHaveLength(1))
    let releaseRead: () => void = () => undefined
    const read = new Promise<void>((resolve) => (releaseRead = resolve))
    server.use(
      http.get(`${API}/shopping-list`, async () => {
        await read
        return HttpResponse.json(before, { headers: { 'Cache-Control': 'no-store' } })
      }, { once: true }),
    )
    void queryClient.refetchQueries({ queryKey: ['courses', 'liste'] })
    releaseWrite()
    await waitFor(() => expect(checkbox('Riz')).toHaveAttribute('aria-checked', 'true'))
    releaseRead()
    await waitFor(() => expect(queryClient.isFetching({ queryKey: ['courses', 'liste'] })).toBe(0))
    expect(queryClient.getQueryData<ShoppingList>(['courses', 'liste'])?.counts.done).toBe(1)
    expect(checkbox('Riz')).toHaveAttribute('aria-checked', 'true')
  })

  it('la liste suit le menu qui change pendant qu’elle est ouverte, sans toucher ce qui est coché', async () => {
    const shop = fakeShopping(server, shoppingList({ dry_savory: [RICE, PASTA] }))
    const { queryClient } = await opens()
    shop.change('food:riz', { to_buy: [quantity(600)] })
    await queryClient.refetchQueries({ queryKey: ['courses', 'liste'] })
    await waitFor(() => expect(lineText('Riz')).toBe('Riz 600 g lasagnes'))
    expect(lineText('Pâtes')).toBe('Pâtes 500 g pris lasagnes')
  })
})

describe('« Déjà chez toi »', () => {
  const covered = line('Oignons', { line_key: 'food:oignons', state: 'at_home', to_buy: [], at_home: [quantity(5, 'piece')], version: 1 })
  const jar = line('Moutarde', { state: 'at_home', to_buy: [], at_home_unknown: true })

  it('repliée, elle compte ; « Voir » la déplie, et chaque ligne dit ce qu’on a', async () => {
    fakeShopping(server, shoppingList({ dry_savory: [RICE] }, { at_home: [covered, jar] }))
    const { user, container } = await opens()
    expect(screen.getByText('2 ingrédients déjà chez toi')).toBeInTheDocument()
    const see = screen.getByRole('button', { name: 'Voir' })
    expect(see).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('Oignons')).toBeNull()
    await user.click(see)
    expect(see).toHaveAttribute('aria-expanded', 'true')
    const home = within(screen.getByRole('list', { name: '2 ingrédients déjà chez toi' }))
    expect(home.getAllByRole('listitem').map((item) => plain(item.textContent))).toEqual([
      'Oignons tu en as 5 Je n’en ai plus : Oignons',
      'Moutarde tu en as, quantité inconnue Je n’en ai plus : Moutarde',
    ])
    expect(await verifieAxe(container)).toEqual([])
  })

  it('« Je n’en ai plus » demande ; « D’accord » met la ligne sur la liste, la relit et donne le focus à sa case', async () => {
    const shop = fakeShopping(server, shoppingList({ dry_savory: [RICE] }, { at_home: [covered] }))
    const { user } = await opens()
    await user.click(screen.getByRole('button', { name: 'Voir' }))
    await user.click(screen.getByRole('button', { name: 'Je n’en ai plus : Oignons' }))
    const sheet = await screen.findByRole('dialog', { name: 'Plus d’oignons ?' })
    expect(within(sheet).getByText('Je les retire de ton placard et je les mets sur la liste.')).toBeInTheDocument()
    await user.click(within(sheet).getByRole('button', { name: 'D’accord' }))
    await waitFor(() => expect(checkbox('Oignons')).toHaveFocus())
    expect(lineText('Oignons')).toBe('Oignons 5 lasagnes')
    expect(screen.queryByText(/déjà chez toi/)).toBeNull()
    expect(shop.writes).toEqual([{ method: 'POST', path: 'food:oignons/at-home-outs', ifMatch: '"v1"', key: expect.stringMatching(/^"[\w-]+"$/), body: undefined }])
  })

  it('Échap referme sans rien écrire et rend le focus au bouton qui l’avait ouverte', async () => {
    const shop = fakeShopping(server, shoppingList({ dry_savory: [RICE] }, { at_home: [covered] }))
    const { user } = await opens()
    await user.click(screen.getByRole('button', { name: 'Voir' }))
    const opener = screen.getByRole('button', { name: 'Je n’en ai plus : Oignons' })
    await user.click(opener)
    // Échap, tel que le navigateur le donne au dialogue (happy-dom ne le traduit pas).
    fireEvent(await screen.findByRole('dialog', { name: 'Plus d’oignons ?' }), new Event('cancel', { cancelable: true }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(opener).toHaveFocus()
    expect(shop.writes).toEqual([])
  })

  it('« Je n’en ai plus » sur une ligne que l’autre vient de changer : la phrase, et la liste à jour', async () => {
    const shop = fakeShopping(server, shoppingList({ dry_savory: [RICE] }, { at_home: [covered] }))
    const { user } = await opens()
    server.use(http.post(`${API}/shopping-lines/:key/at-home-outs`, () => problem(409, 'ligne_changee', { shopping_list: shoppingList({ dry_savory: [RICE] }) }), { once: true }))
    await user.click(screen.getByRole('button', { name: 'Voir' }))
    await user.click(screen.getByRole('button', { name: 'Je n’en ai plus : Oignons' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'D’accord' }))
    await waitFor(() => expect(bubbleText()).toBe('Cette ligne vient de changer. Regarde, et réessaie.'))
    expect(screen.queryByText(/déjà chez toi/)).toBeNull()
    expect(shop.writes).toEqual([])
  })
})

describe('« C’était ces courses ? » sur la liste', () => {
  it('un achat que la banque propose pour une session aux courses : la question, au-dessus des rayons', async () => {
    fakeShopping(server, shoppingList({ dry_savory: [RICE] }))
    fakeCooking(server, [session(1, { state: 'shopping' })])
    fakeCost(server, { candidates: { [sessionId(1)]: [purchase(1, 6_180, '2026-11-12')] } })
    server.use(http.get(`${API}/me/budget`, () => HttpResponse.json(budgetState())))
    const { container } = await opens()

    const questions = await screen.findByRole('list', { name: 'Les achats de la banque' })
    expect(plain(within(questions).getByRole('listitem').querySelector('p')!.textContent)).toBe('61,80 € hier : c’était ces courses ?')
    expect(questions.compareDocumentPosition(screen.getByRole('region', { name: 'Épicerie salée' }))).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(await verifieAxe(container)).toEqual([])
  })
})
