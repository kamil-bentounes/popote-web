import { onlineManager } from '@tanstack/react-query'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { sessionOptions } from '../api/ressources/cooking'
import type { ShoppingList } from '../api/ressources/shopping'
import { verifieAxe } from '../test/axe'
import { expectBackCloses } from '../test/back'
import { focusLikeBrowsers } from '../test/focus'
import { budgetState } from '../test/budget'
import { API, fakeCooking, problem, recipeId, SAM, session, sessionId } from '../test/cooking'
import { fakeCost, purchase } from '../test/cost'
import { bubbleText, mountHome, plain } from '../test/home'
import { fakeShopping, LEA, line, more, opens, quantity, shoppingList, swipe } from '../test/shopping'

// La liste de courses sur le VRAI arbre de routes et le vrai client : seule l'API est simulée.
const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  onlineManager.setOnline(true)
  server.use(http.get(`${API}/me`, () => HttpResponse.json(SAM)))
})
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const RICE = line('Riz', { line_key: 'food:riz', version: 2 })
const ONIONS = line('Oignons', { line_key: 'food:oignons', to_buy: [quantity(3, 'piece')], for: { manual: false, recipes: [{ recipe_id: 'r2', title: 'curry' }] } })
const MILK = line('Lait', { line_key: 'food:lait', to_buy: [quantity(100, 'cl')] })
const PASTA = line('Pâtes', { state: 'checked', to_buy: [], taken: [quantity(500)], checked_by: SAM.id, version: 4 })
/** Du riz déjà pris, dont le besoin a monté depuis : il en manque 200 g. */
const MORE_RICE = line('Riz', { line_key: 'food:riz', state: 'partly', to_buy: [quantity(200)], taken: [quantity(300)], at_home: [quantity(300)], version: 3 })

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

  it('le besoin qui monte après l’achat : la ligne est à acheter pour la différence et dit ce qu’on a ; elle se coche de ce reste', async () => {
    const jar = line('Moutarde', { to_buy: [quantity(1, 'piece')], at_home_unknown: true })
    const shop = fakeShopping(server, shoppingList({ dry_savory: [MORE_RICE, jar] }))
    const { user } = await opens()
    expect(lineText('Riz')).toBe('Riz 200 g lasagnes · tu en as 300 g')
    expect(lineText('Moutarde')).toBe('Moutarde 1 lasagnes · tu en as, quantité inconnue')
    expect(checkbox('Riz')).toHaveAttribute('aria-checked', 'false')
    await user.click(checkbox('Riz'))
    await waitFor(() => expect(checkbox('Riz')).toHaveAttribute('aria-checked', 'true'))
    expect(shop.writes).toEqual([{ method: 'PUT', path: 'food:riz/taken', ifMatch: '"v3"', key: expect.stringMatching(/^"[\w-]+"$/), body: { taken: [quantity(200)] } }])
    expect(lineText('Riz')).toMatch(/^Riz 500 g pris lasagnes/)
  })

  it('un article ajouté sans quantité se coche d’une prise vide, et ne dit rien de ce qui est pris', async () => {
    const paper = line('Essuie-tout', { line_key: 'label:essuie-tout', to_buy: [], for: { manual: true, recipes: [] } })
    const shop = fakeShopping(server, shoppingList({ cleaning: [paper] }))
    const { user } = await opens()
    expect(lineText('Essuie-tout')).toBe('Essuie-tout ajouté à la main')
    await user.click(checkbox('Essuie-tout'))
    await waitFor(() => expect(checkbox('Essuie-tout')).toHaveAttribute('aria-checked', 'true'))
    expect(shop.writes).toEqual([{ method: 'PUT', path: 'label:essuie-tout/taken', ifMatch: '"v0"', key: expect.stringMatching(/^"[\w-]+"$/), body: { taken: [] } }])
    expect(lineText('Essuie-tout')).toBe('Essuie-tout ajouté à la main')
    expect(counter()).toEqual(['1 / 1', '1 article pris sur 1'])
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
    expect(aisle('Épicerie salée').getAllByRole('listitem').map((item) => plain(item.textContent))).toEqual(['Lait 1 l lasagnes', 'Riz 300 g pris lasagnes'])
    expect(counter()).toEqual(['1 / 2', '1 article pris sur 2'])
  })

  it('la dernière case à cocher du rayon garde le focus : la case cochée qui la suit se décocherait au prochain Espace', async () => {
    fakeShopping(server, shoppingList({ dry_savory: [RICE, PASTA] }))
    const { user } = await opens()
    checkbox('Riz').focus()
    await user.keyboard(' ')
    expect(checkbox('Riz')).toHaveFocus()
    await waitFor(() => expect(checkbox('Riz')).toHaveAttribute('aria-checked', 'true'))
    expect(checkbox('Riz')).toHaveFocus()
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

  it('un double toucher sur une case ne coche qu’elle : la case venue à sa place ne se coche qu’à un toucher plus tard', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['Date'] })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const shop = fakeShopping(server, shoppingList({ dry_savory: [RICE, MILK, ONIONS] }))
    await opens()
    const tap = (name: string, x: number, y: number) => fireEvent.click(checkbox(name), { detail: 1, clientX: x, clientY: y })
    tap('Riz', 30, 400)
    await waitFor(() => expect(aisle('Épicerie salée').getAllByRole('checkbox')[0]).toBe(checkbox('Lait')))
    tap('Lait', 34, 404)
    tap('Oignons', 30, 460)
    await waitFor(() => expect(checkbox('Oignons')).toHaveAttribute('aria-checked', 'true'))
    expect(checkbox('Lait')).toHaveAttribute('aria-checked', 'false')
    vi.advanceTimersByTime(1_000)
    tap('Lait', 30, 400)
    await waitFor(() => expect(checkbox('Lait')).toHaveAttribute('aria-checked', 'true'))
    expect(shop.writes.map((write) => write.path)).toEqual(['food:riz/taken', 'food:oignons/taken', 'food:lait/taken'])
  })

  it('un double toucher sur la dernière case du rayon ne la décoche pas aussitôt', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['Date'] })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const shop = fakeShopping(server, shoppingList({ dry_savory: [RICE] }))
    await opens()
    fireEvent.click(checkbox('Riz'), { detail: 1, clientX: 30, clientY: 400 })
    await waitFor(() => expect(checkbox('Riz')).toHaveAttribute('aria-checked', 'true'))
    fireEvent.click(checkbox('Riz'), { detail: 2, clientX: 30, clientY: 400 })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(checkbox('Riz')).toHaveAttribute('aria-checked', 'true')
    expect(shop.writes).toHaveLength(1)
  })

  it('l’autre a coché la même ligne, de la même quantité : elle reste cochée, une fois, sans message', async () => {
    const shop = fakeShopping(server, shoppingList({ dry_savory: [RICE] }, { estimate_cents: 300 }))
    const { user } = await opens()
    shop.change('food:riz', { state: 'checked', taken: [quantity(300)], to_buy: [], checked_by: LEA.id })
    await user.click(checkbox('Riz'))
    await waitFor(() => expect(checkbox('Riz')).toHaveAttribute('aria-checked', 'true'))
    // Aucun message du geste : la bulle dit la liste, toute prise.
    expect(bubbleText()).toBe('Tout est là ! On cuisine quand tu veux.')
  })

  it('une ligne que Léa vient de changer n’est pas écrasée : « Léa vient de la changer. », et la liste se met à jour', async () => {
    const shop = fakeShopping(server, shoppingList({ dry_savory: [RICE] }))
    const { user } = await opens()
    shop.change('food:riz', { state: 'checked', taken: [quantity(500)], to_buy: [], checked_by: LEA.id })
    await user.click(checkbox('Riz'))
    await waitFor(() => expect(bubbleText()).toBe('Léa vient de la changer.'))
    expect(checkbox('Riz')).toHaveAttribute('aria-checked', 'true')
    expect(lineText('Riz')).toBe('LRiz 500 g pris lasagnes · coché par Léa')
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
    // Aucun message du geste : la bulle dit la liste, toute prise.
    expect(bubbleText()).toBe('Tout est là ! On cuisine quand tu veux.')
  }, 15_000)

  it.each([
    ['à acheter', RICE],
    ['prise en partie, qui a déjà une prise', MORE_RICE],
  ])('sans réponse, et la liste relue ne montre pas la ligne %s cochée : « Pas sûr que ce soit fait. »', async (_case, rice) => {
    fakeShopping(server, shoppingList({ dry_savory: [rice] }))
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
  const covered = line('Oignons', { line_key: 'food:oignons', state: 'at_home', to_buy: [], at_home: [quantity(5, 'piece')], needed: [quantity(3, 'piece')], version: 1 })
  const jar = line('Moutarde', { state: 'at_home', to_buy: [], at_home_unknown: true, needed: [quantity(20)] })
  const butter = line('Beurre', {
    line_key: 'food:beurre',
    state: 'at_home',
    to_buy: [],
    at_home: [quantity(125)],
    needed: [quantity(60)],
    for: { manual: false, recipes: [{ recipe_id: recipeId(1), title: 'Hachis' }, { recipe_id: recipeId(2), title: 'Gratin' }] },
    version: 3,
  })
  const milk = line('Lait entier', { state: 'at_home', to_buy: [], at_home: [quantity(100, 'cl')], needed: [quantity(150, 'cl')] })

  it('repliée, elle compte ; « Voir » la déplie, et chaque ligne dit ce qu’il en faut, ce qu’on a, et pour quelles recettes', async () => {
    fakeShopping(server, shoppingList({ dry_savory: [RICE] }, { at_home: [covered, jar, butter, milk] }))
    const { user, container } = await opens()
    expect(screen.getByText('4 ingrédients déjà chez toi')).toBeInTheDocument()
    const see = screen.getByRole('button', { name: 'Voir' })
    expect(see).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('Oignons')).toBeNull()
    await user.click(see)
    expect(see).toHaveAttribute('aria-expanded', 'true')
    const home = within(screen.getByRole('list', { name: '4 ingrédients déjà chez toi' }))
    expect(home.getAllByRole('listitem').map((item) => plain(item.textContent))).toEqual([
      'Oignons : il t’en faut 3, tu en as 5 lasagnes Je n’en ai plus : Oignons',
      'Moutarde : il t’en faut 20 g, tu en as, quantité inconnue lasagnes Je n’en ai plus : Moutarde',
      'Beurre : il t’en faut 60 g, tu en as 125 g Hachis + Gratin Je n’en ai plus : Beurre',
      'Lait entier : il t’en faut 1,5 l, tu en as 1 l lasagnes Je n’en ai plus : Lait entier',
    ])
    expect(await verifieAxe(container)).toEqual([])
  })

  it.each([
    ['Oignons', 'Plus d’oignons\u202f?', 'Je les retire de ton placard et je les mets sur la liste.'],
    ['Beurre', 'Plus de beurre\u202f?', 'Je l’enlève de ton placard et je l’ajoute à la liste.'],
    ['Pommes de terre', 'Plus de pommes de terre\u202f?', 'Je les retire de ton placard et je les mets sur la liste.'],
  ])('« Je n’en ai plus : %s » dit « le » ou « les » selon le nom', async (name, title, explain) => {
    fakeShopping(server, shoppingList({ dry_savory: [RICE] }, { at_home: [line(name, { state: 'at_home', to_buy: [], at_home: [quantity(500)] })] }))
    const { user } = await opens()
    await user.click(screen.getByRole('button', { name: 'Voir' }))
    await user.click(screen.getByRole('button', { name: `Je n’en ai plus : ${name}` }))
    expect(plain((await screen.findByRole('dialog', { name: title })).textContent)).toContain(explain)
  })

  it.each([
    ['avant que la feuille ait fini de descendre', false],
    ['après sa fermeture', true],
  ])('la réponse de « D’accord » arrive %s : la case revenue au rayon prend le focus', async (_case, late) => {
    focusLikeBrowsers()
    const shop = fakeShopping(server, shoppingList({ dry_savory: [RICE] }, { at_home: [butter] }), { outTo: 'chilled' })
    const { user } = await opens()
    await user.click(screen.getByRole('button', { name: 'Voir' }))
    await user.click(screen.getByRole('button', { name: 'Je n’en ai plus : Beurre' }))
    const release = late ? shop.hold() : () => undefined
    await user.click(within(await screen.findByRole('dialog', { name: 'Plus de beurre\u202f?' })).getByRole('button', { name: 'D’accord' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    release()
    await waitFor(() => expect(checkbox('Beurre')).toHaveFocus())
    expect(shop.writes.map((write) => write.path)).toEqual(['food:beurre/at-home-outs'])
  })

  it('« Je n’en ai plus » demande ; « D’accord » met la ligne sur la liste, la relit et donne le focus à sa case', async () => {
    const shop = fakeShopping(server, shoppingList({ dry_savory: [RICE] }, { at_home: [covered] }))
    const { user } = await opens()
    await user.click(screen.getByRole('button', { name: 'Voir' }))
    await user.click(screen.getByRole('button', { name: 'Je n’en ai plus : Oignons' }))
    const sheet = await screen.findByRole('dialog', { name: 'Plus d’oignons\u202f?' })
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
    fireEvent(await screen.findByRole('dialog', { name: 'Plus d’oignons\u202f?' }), new Event('cancel', { cancelable: true }))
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

describe('ajouter, retirer, ranger (§ 9.3)', () => {
  const PAPER = line('Essuie-tout', { line_key: 'label:essuie-tout', to_buy: [], for: { manual: true, recipes: [] }, version: 1 })
  const SPINACH = line('Épinards', { line_key: 'food:epinards', for: { manual: false, recipes: [{ recipe_id: recipeId(1), title: 'Lasagnes' }] }, version: 6 })

  const addButton = () => screen.getByRole('button', { name: 'Ajouter un article' })

  it('« Ajouter un article » : le nom seul ; l’API range la ligne, la liste relue la montre, Popote le dit', async () => {
    const shop = fakeShopping(server, shoppingList({ dry_savory: [RICE] }))
    const { user, container } = await opens()
    await user.click(addButton())
    const sheet = within(await screen.findByRole('dialog', { name: 'Ajouter un article' }))
    expect(sheet.getByRole('textbox', { name: 'L’article' })).toHaveAttribute('maxLength', '80')
    expect(await verifieAxe(container)).toEqual([])
    await user.type(sheet.getByRole('textbox', { name: 'L’article' }), '  Sopalin ')
    await user.click(sheet.getByRole('button', { name: 'Ajouter' }))
    await waitFor(() => expect(lineText('Sopalin')).toBe('Sopalin ajouté par toi'))
    expect(aisle('Autre').getByRole('checkbox', { name: 'Sopalin' })).toBeInTheDocument()
    expect(bubbleText()).toBe('Sopalin est sur la liste.')
    expect(shop.writes).toEqual([
      { method: 'POST', path: 'shopping-lines', ifMatch: null, key: expect.stringMatching(/^"[\w-]+"$/), body: { id: expect.stringMatching(/^[\da-f-]{36}$/), name: 'Sopalin', quantity: null } },
    ])
  })

  it('avec une quantité, virgule comprise, dans l’unité choisie', async () => {
    const shop = fakeShopping(server, shoppingList({}), { addTo: 'chilled' })
    const { user } = await opens()
    await user.click(addButton())
    const sheet = within(await screen.findByRole('dialog', { name: 'Ajouter un article' }))
    await user.type(sheet.getByRole('textbox', { name: 'L’article' }), 'Crème')
    await user.type(sheet.getByRole('textbox', { name: 'Combien\u202f? (facultatif)' }), '20,5')
    await user.click(sheet.getByRole('radio', { name: 'cl' }))
    await user.click(sheet.getByRole('button', { name: 'Ajouter' }))
    await waitFor(() => expect(lineText('Crème')).toBe('Crème 20,5 cl ajouté par toi'))
    expect(shop.writes[0]?.body).toEqual({ id: expect.any(String), name: 'Crème', quantity: { amount: 20.5, unit: 'cl' } })
  })

  it.each([
    ['un nom vide', '   ', '', 'Dis-moi quoi acheter.'],
    ['une quantité qui n’est pas un nombre', 'Riz', 'beaucoup', 'Une quantité en chiffres, plus grande que zéro, ou rien.'],
    ['une quantité nulle', 'Riz', '0', 'Une quantité en chiffres, plus grande que zéro, ou rien.'],
    ['des pièces à virgule', 'Yaourts nature', '4,5', 'Un nombre entier de pièces.'],
    ['des milliers mal groupés', 'Riz', '10 00', 'Une quantité en chiffres, plus grande que zéro, ou rien.'],
    ['un nombre en exposant', 'Riz', '1e3', 'Une quantité en chiffres, plus grande que zéro, ou rien.'],
  ])('%s : le champ dit quoi faire, rien ne part', async (_case, name, amount, error) => {
    const shop = fakeShopping(server, shoppingList({}))
    const { user } = await opens()
    await user.click(addButton())
    const sheet = within(await screen.findByRole('dialog', { name: 'Ajouter un article' }))
    if (name !== '') await user.type(sheet.getByRole('textbox', { name: 'L’article' }), name)
    if (amount !== '') await user.type(sheet.getByRole('textbox', { name: 'Combien\u202f? (facultatif)' }), amount)
    await user.click(sheet.getByRole('button', { name: 'Ajouter' }))
    expect(await sheet.findByRole('alert')).toHaveTextContent(error)
    expect(shop.writes).toEqual([])
  })

  it.each([
    ['1 000', 'pièces', { amount: 1000, unit: 'piece' }],
    ['100\u202f000', 'g', { amount: 100_000, unit: 'g' }],
    ['2\u00a0500,5', 'cl', { amount: 2500.5, unit: 'cl' }],
  ])('« %s » %s : les milliers se séparent d’une espace, comme la feuille écrit son plafond', async (amount, unit, quantity) => {
    const shop = fakeShopping(server, shoppingList({}))
    const { user } = await opens()
    await user.click(addButton())
    const sheet = within(await screen.findByRole('dialog', { name: 'Ajouter un article' }))
    await user.type(sheet.getByRole('textbox', { name: 'L’article' }), 'Sel')
    await user.type(sheet.getByRole('textbox', { name: 'Combien\u202f? (facultatif)' }), amount)
    await user.click(sheet.getByRole('radio', { name: unit }))
    await user.click(sheet.getByRole('button', { name: 'Ajouter' }))
    await waitFor(() => expect(shop.writes[0]?.body).toEqual({ id: expect.any(String), name: 'Sel', quantity }))
  })

  it.each([
    ['100001', 'g', 'Au plus 100\u202f000 g.'],
    ['10001', 'cl', 'Au plus 10\u202f000 cl.'],
    ['1001', 'pièces', 'Au plus 1\u202f000 pièces.'],
  ])('plus que l’API n’en prend (%s %s) : la feuille reste ouverte, le champ gardé, et dit le plafond', async (amount, unit, error) => {
    const shop = fakeShopping(server, shoppingList({}))
    const { user } = await opens()
    await user.click(addButton())
    const sheet = within(await screen.findByRole('dialog', { name: 'Ajouter un article' }))
    await user.type(sheet.getByRole('textbox', { name: 'L’article' }), 'Farine')
    const field = sheet.getByRole('textbox', { name: 'Combien\u202f? (facultatif)' })
    await user.type(field, amount)
    await user.click(sheet.getByRole('radio', { name: unit }))
    await user.click(sheet.getByRole('button', { name: 'Ajouter' }))
    expect(await sheet.findByRole('alert')).toHaveTextContent(plain(error))
    expect(field).toHaveValue(amount)
    expect(shop.writes).toEqual([])
    await user.clear(field)
    await user.type(field, amount.slice(0, -1))
    await user.click(sheet.getByRole('button', { name: 'Ajouter' }))
    await waitFor(() => expect(shop.writes).toHaveLength(1))
  })

  it.each([
    ['0,0001', 'g', '0,1', { amount: 0.1, unit: 'g' }, 'Au dixième près, à partir de 0,1 g.'],
    ['0,05', 'cl', '0,5', { amount: 0.5, unit: 'cl' }, 'Au dixième près, à partir de 0,1 cl.'],
    ['12,34', 'g', '12,3', { amount: 12.3, unit: 'g' }, 'Au dixième près, à partir de 0,1 g.'],
  ])('plus fin que la liste ne l’écrit (%s %s) : la feuille reste ouverte, le champ gardé, et dit le dixième', async (amount, unit, fixed, quantity, error) => {
    // Banc (l.947) : « Sel », 0,0001 g entrait dans la liste, qui l'écrivait « Sel 0 g ».
    const shop = fakeShopping(server, shoppingList({}))
    const { user } = await opens()
    await user.click(addButton())
    const sheet = within(await screen.findByRole('dialog', { name: 'Ajouter un article' }))
    await user.type(sheet.getByRole('textbox', { name: 'L’article' }), 'Sel')
    const field = sheet.getByRole('textbox', { name: 'Combien\u202f? (facultatif)' })
    await user.type(field, amount)
    await user.click(sheet.getByRole('radio', { name: unit }))
    await user.click(sheet.getByRole('button', { name: 'Ajouter' }))
    expect(await sheet.findByRole('alert')).toHaveTextContent(plain(error))
    expect(field).toHaveValue(amount)
    expect(shop.writes).toEqual([])
    await user.clear(field)
    await user.type(field, fixed)
    await user.click(sheet.getByRole('button', { name: 'Ajouter' }))
    await waitFor(() => expect(shop.writes[0]?.body).toEqual({ id: expect.any(String), name: 'Sel', quantity }))
  })

  it('un article déjà à acheter : « C’est déjà sur la liste. », sans ligne de plus', async () => {
    fakeShopping(server, shoppingList({ cleaning: [PAPER] }))
    const { user } = await opens()
    await user.click(addButton())
    const sheet = within(await screen.findByRole('dialog', { name: 'Ajouter un article' }))
    await user.type(sheet.getByRole('textbox', { name: 'L’article' }), 'essuie-tout')
    await user.click(sheet.getByRole('button', { name: 'Ajouter' }))
    await waitFor(() => expect(bubbleText()).toBe('C’est déjà sur la liste.'))
    expect(screen.getAllByRole('checkbox')).toHaveLength(1)
  })

  it('ajouter sans réseau : la page le garde, dit qu’il attend, et l’envoie au retour du réseau', async () => {
    const shop = fakeShopping(server, shoppingList({}))
    const { user } = await opens()
    onlineManager.setOnline(false)
    await user.click(addButton())
    const sheet = within(await screen.findByRole('dialog', { name: 'Ajouter un article' }))
    await user.type(sheet.getByRole('textbox', { name: 'L’article' }), 'Sopalin')
    await user.click(sheet.getByRole('button', { name: 'Ajouter' }))
    expect(await screen.findByText('Reste sur cette page jusqu’au retour du réseau.')).toBeInTheDocument()
    expect(screen.getByText('Sopalin ira sur la liste au retour du réseau.')).toBeInTheDocument()
    expect(shop.writes).toEqual([])
    onlineManager.setOnline(true)
    await waitFor(() => expect(lineText('Sopalin')).toBe('Sopalin ajouté par toi'))
    expect(shop.writes).toHaveLength(1)
    expect(screen.queryByText('Sopalin ira sur la liste au retour du réseau.')).toBeNull()
  })

  it('le « … » d’une ligne : « Pas trouvé », retirer, changer de rayon ; « Le remettre à chaque fois » pour un article ajouté à la main seulement', async () => {
    fakeShopping(server, shoppingList({ dry_savory: [RICE, PASTA], cleaning: [PAPER] }))
    const { user, container } = await opens()
    await user.click(more('Riz'))
    let sheet = within(await screen.findByRole('dialog', { name: 'Riz' }))
    expect(sheet.getAllByRole('button').map((button) => plain(button.textContent))).toEqual(['Pas trouvé', 'Retirer', 'Changer de rayon', 'Fermer'])
    expect(await verifieAxe(container)).toEqual([])
    await user.click(sheet.getByRole('button', { name: 'Fermer' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    await user.click(more('Essuie-tout'))
    sheet = within(await screen.findByRole('dialog', { name: 'Essuie-tout' }))
    expect(sheet.getByRole('button', { name: 'Le remettre à chaque fois' })).toBeInTheDocument()
    await user.click(sheet.getByRole('button', { name: 'Fermer' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    // Une ligne prise n'est plus à trouver.
    await user.click(more('Pâtes'))
    sheet = within(await screen.findByRole('dialog', { name: 'Pâtes' }))
    expect(sheet.queryByRole('button', { name: 'Pas trouvé' })).toBeNull()
  })

  it('« Retirer » à la version vue : la ligne s’en va, et le focus va à « Ajouter un article », la feuille redescendue', async () => {
    const shop = fakeShopping(server, shoppingList({ dry_savory: [RICE], cleaning: [PAPER] }))
    const { user } = await opens()
    focusLikeBrowsers()
    await user.click(more('Essuie-tout'))
    await user.click(within(await screen.findByRole('dialog', { name: 'Essuie-tout' })).getByRole('button', { name: 'Retirer' }))
    await waitFor(() => expect(screen.queryByRole('checkbox', { name: 'Essuie-tout' })).toBeNull())
    expect(screen.queryByRole('region', { name: 'Entretien' })).toBeNull()
    expect(shop.writes).toEqual([{ method: 'DELETE', path: 'label:essuie-tout', ifMatch: '"v1"', key: null, body: undefined }])
    await waitFor(() => expect(addButton()).toHaveFocus())
  })

  it('retirer une ligne que l’autre vient de changer : rien n’est retiré, la phrase et la liste à jour', async () => {
    const shop = fakeShopping(server, shoppingList({ cleaning: [PAPER] }))
    const { user } = await opens()
    shop.change('label:essuie-tout', { to_buy: [quantity(2, 'piece')] })
    await user.click(more('Essuie-tout'))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Retirer' }))
    await waitFor(() => expect(bubbleText()).toBe('Cette ligne vient de changer. Regarde, et réessaie.'))
    expect(lineText('Essuie-tout')).toBe('Essuie-tout 2 ajouté à la main')
  })

  it('un ingrédient qui compte : « Sans épinards, pas de lasagnes. » ; « Oui » enlève la recette du menu, à la version de la session, et relit la liste', async () => {
    const shop = fakeShopping(server, shoppingList({ produce: [SPINACH] }), { menu: sessionId(1) })
    const cooking = fakeCooking(server, [session(1, { recipes: [{ recipe_id: recipeId(1), title: 'Lasagnes', image_id: null, servings: 4, recipe_servings: 4 }] })])
    const { user, container } = await opens()
    await user.click(more('Épinards'))
    await user.click(within(await screen.findByRole('dialog', { name: 'Épinards' })).getByRole('button', { name: 'Retirer' }))
    const question = within(await screen.findByRole('dialog', { name: 'Sans épinards, pas de lasagnes.' }))
    expect(question.getByText('Je l’enlève du menu ?')).toBeInTheDocument()
    expect(await verifieAxe(container)).toEqual([])
    const reads = shop.reads()
    await user.click(question.getByRole('button', { name: 'Oui' }))
    await waitFor(() => expect(cooking.writes).toEqual([{ method: 'DELETE', path: `recipes/${recipeId(1)}`, key: null, ifMatch: '"v3"' }]))
    await waitFor(() => expect(shop.reads()).toBeGreaterThan(reads))
    expect(shop.writes).toEqual([{ method: 'DELETE', path: 'food:epinards', ifMatch: '"v6"', key: null, body: undefined }])
  })

  it('une recette prévue dans trois sessions : la question la nomme une fois ; « Oui » la retire de chacune', async () => {
    const start = shoppingList({ produce: [SPINACH] })
    fakeShopping(server, start)
    const cooking = fakeCooking(server, [1, 2, 3].map((rank) => session(rank)))
    const sessions = [1, 2, 3].map((rank) => ({ session_id: sessionId(rank), recipe_id: recipeId(1), title: 'Lasagnes' }))
    server.use(http.delete(`${API}/shopping-lines/:key`, () => HttpResponse.json({ outcome: 'remove_recipe', recipes: sessions, shopping_list: start })))
    const { user } = await opens()
    await user.click(more('Épinards'))
    await user.click(within(await screen.findByRole('dialog', { name: 'Épinards' })).getByRole('button', { name: 'Retirer' }))
    const question = within(await screen.findByRole('dialog', { name: 'Sans épinards, pas de lasagnes.' }))
    expect(question.getByText('Je l’enlève du menu ?')).toBeInTheDocument()
    await user.click(question.getByRole('button', { name: 'Oui' }))
    await waitFor(() => expect(cooking.writes.map(({ method, path }) => `${method} ${path}`)).toEqual(Array(3).fill(`DELETE recipes/${recipeId(1)}`)))
  })

  it('deux recettes, dont une sans titre : la question les nomme ; « Non, j’en ai » passe la ligne dans « Déjà chez toi », sans toucher au menu', async () => {
    const both = line('Oignons', {
      line_key: 'food:oignons',
      for: { manual: false, recipes: [{ recipe_id: recipeId(1), title: 'Omelette' }, { recipe_id: recipeId(2), title: null }] },
      version: 3,
    })
    const shop = fakeShopping(server, shoppingList({ produce: [both, MILK] }))
    const cooking = fakeCooking(server, [session(1)])
    const { user } = await opens()
    focusLikeBrowsers()
    await user.click(more('Oignons'))
    await user.click(within(await screen.findByRole('dialog', { name: 'Oignons' })).getByRole('button', { name: 'Retirer' }))
    const question = within(await screen.findByRole('dialog', { name: 'Sans oignons, pas d’omelette ni de cette recette.' }))
    expect(question.getByText('Je les enlève du menu ?')).toBeInTheDocument()
    await user.click(question.getByRole('button', { name: 'Non, j’en ai' }))
    await waitFor(() => expect(screen.queryByRole('checkbox', { name: 'Oignons' })).toBeNull())
    expect(screen.getByText('1 ingrédient déjà chez toi')).toBeInTheDocument()
    expect(cooking.writes).toEqual([])
    expect(shop.writes.at(-1)).toEqual({ method: 'PUT', path: 'food:oignons/at-home', ifMatch: '"v3"', key: expect.stringMatching(/^"[\w-]+"$/), body: undefined })
    await waitFor(() => expect(addButton()).toHaveFocus())
  })

  it('la cuisine a commencé entre-temps : le menu ne change pas, « Oups, ça n’a pas marché. »', async () => {
    fakeShopping(server, shoppingList({ produce: [SPINACH] }))
    fakeCooking(server, [session(1, { state: 'cooking' })])
    server.use(http.delete(`${API}/cooking-sessions/:id/recipes/:recipe`, () => problem(409, 'session_etat_incompatible', { state: 'cooking' })))
    const { user } = await opens()
    await user.click(more('Épinards'))
    await user.click(within(await screen.findByRole('dialog', { name: 'Épinards' })).getByRole('button', { name: 'Retirer' }))
    await user.click(within(await screen.findByRole('dialog', { name: 'Sans épinards, pas de lasagnes.' })).getByRole('button', { name: 'Oui' }))
    await waitFor(() => expect(bubbleText()).toBe('Oups, ça n’a pas marché. Réessaie.'))
  })

  it('« Changer de rayon » : les autres rayons ; la ligne y passe, à la version vue', async () => {
    const shop = fakeShopping(server, shoppingList({ dry_savory: [RICE, MILK] }))
    const { user } = await opens()
    await user.click(more('Lait'))
    await user.click(within(await screen.findByRole('dialog', { name: 'Lait' })).getByRole('button', { name: 'Changer de rayon' }))
    const aisles = within(await screen.findByRole('dialog', { name: 'Dans quel rayon\u202f?' }))
    expect(aisles.getAllByRole('button').map((button) => button.textContent)).not.toContain('Épicerie salée')
    expect(aisles.getAllByRole('button')[0]).toHaveFocus()
    await user.click(aisles.getByRole('button', { name: 'Frais' }))
    await waitFor(() => expect(aisle('Frais').getByRole('checkbox', { name: 'Lait' })).toBeInTheDocument())
    expect(aisle('Épicerie salée').queryByRole('checkbox', { name: 'Lait' })).toBeNull()
    expect(shop.writes).toEqual([{ method: 'PUT', path: 'food:lait/aisle', ifMatch: '"v0"', key: expect.stringMatching(/^"[\w-]+"$/), body: { aisle: 'chilled' } }])
  })

  it('« Le remettre à chaque fois », puis « Ne plus le remettre »', async () => {
    const shop = fakeShopping(server, shoppingList({ cleaning: [PAPER] }))
    const { user } = await opens()
    await user.click(more('Essuie-tout'))
    await user.click(within(await screen.findByRole('dialog', { name: 'Essuie-tout' })).getByRole('button', { name: 'Le remettre à chaque fois' }))
    await waitFor(() => expect(lineText('Essuie-tout')).toBe('Essuie-tout ajouté à la main · à chaque fois'))
    await user.click(more('Essuie-tout'))
    await user.click(within(await screen.findByRole('dialog', { name: 'Essuie-tout' })).getByRole('button', { name: 'Ne plus le remettre' }))
    await waitFor(() => expect(lineText('Essuie-tout')).toBe('Essuie-tout ajouté à la main'))
    expect(shop.writes.map((write) => [write.path, write.ifMatch, write.body])).toEqual([
      ['label:essuie-tout/recurring', '"v1"', { recurring: true }],
      ['label:essuie-tout/recurring', '"v2"', { recurring: false }],
    ])
    const [on, off] = shop.writes.map((write) => write.key)
    expect(on).toMatch(/^"[\w-]+"$/)
    expect(off).toMatch(/^"[\w-]+"$/)
    expect(off).not.toBe(on)
  })

  it('glisser une ligne vers la droite la retire ; un petit glissé ou un défilement ne font rien, et ne cochent pas', async () => {
    const shop = fakeShopping(server, shoppingList({ dry_savory: [RICE], cleaning: [PAPER] }))
    const { user } = await opens()
    const row = checkbox('Riz').closest('li')!
    swipe(checkbox('Riz'), 40)
    fireEvent.click(checkbox('Riz'))
    swipe(row, 150, 300)
    await user.click(checkbox('Riz'))
    await waitFor(() => expect(checkbox('Riz')).toHaveAttribute('aria-checked', 'true'))
    expect(shop.writes.map((write) => write.path)).toEqual(['food:riz/taken'])

    swipe(checkbox('Essuie-tout'), 150)
    fireEvent.click(checkbox('Essuie-tout'))
    await waitFor(() => expect(screen.queryByRole('checkbox', { name: 'Essuie-tout' })).toBeNull())
    expect(shop.writes.map((write) => write.path)).toEqual(['food:riz/taken', 'label:essuie-tout'])
  })
})

describe('à deux, et quand tout est là (§ 9.2, § 9.5)', () => {
  const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
  const row = (name: string) => within(checkbox(name).closest('li')!)

  it('une ligne cochée par Léa porte son initiale, et le lecteur d’écran entend qui l’a cochée ; la mienne non', async () => {
    const byLea = line('Riz', { line_key: 'food:riz', state: 'checked', to_buy: [], taken: [quantity(300)], checked_by: LEA.id, version: 3 })
    fakeShopping(server, shoppingList({ dry_savory: [PASTA, byLea] }))
    const { container } = await opens()
    expect(row('Riz').getByText('L')).toHaveAttribute('aria-hidden', 'true')
    expect(checkbox('Riz')).toHaveAccessibleDescription('lasagnes · coché par Léa')
    expect(row('Pâtes').queryByText('S')).toBeNull()
    expect(checkbox('Pâtes')).toHaveAccessibleDescription('lasagnes')
    expect(await verifieAxe(container)).toEqual([])
  })

  it('un article ajouté à la main dit qui l’a ajouté : « ajouté par Léa », « ajouté par toi » ; sans nom connu, « ajouté à la main »', async () => {
    const manual = { manual: true, recipes: [] }
    fakeShopping(
      server,
      shoppingList(
        {
          cleaning: [
            line('Essuie-tout', { to_buy: [], for: manual, added_by: LEA.id }),
            line('Piles', { to_buy: [], for: manual, added_by: 'p9' }),
          ],
          hygiene: [line('Dentifrice', { to_buy: [], for: manual, added_by: SAM.id })],
          other: [line('Muscade', { to_buy: [], for: manual })],
        },
        { added_by: { [SAM.id]: { name: SAM.display_name }, [LEA.id]: { name: LEA.name } } },
      ),
    )
    await opens()
    expect(lineText('Essuie-tout')).toBe('Essuie-tout ajouté par Léa')
    expect(lineText('Dentifrice')).toBe('Dentifrice ajouté par toi')
    expect(lineText('Piles')).toBe('Piles ajouté à la main')
    expect(lineText('Muscade')).toBe('Muscade ajouté à la main')
  })

  it.each([
    ['butcher_fish', 2, 'Léa est à la boucherie'],
    ['other', 14, 'Léa est dans les autres rayons'],
  ] as const)('le bandeau dit où est Léa, au rayon de son dernier cochage (%s, il y a %i min)', async (where, minutes, said) => {
    fakeShopping(server, shoppingList({ dry_savory: [RICE] }, { last_aisle_of_other: { person_id: LEA.id, aisle: where, checked_at: minutesAgo(minutes) } }))
    const { container } = await opens()
    expect(screen.getByText(said)).toBeInTheDocument()
    expect(await verifieAxe(container)).toEqual([])
  })

  it('pas de bandeau pour une personne que la liste ne nomme pas', async () => {
    fakeShopping(server, shoppingList({ dry_savory: [RICE] }, { last_aisle_of_other: { person_id: 'p9', aisle: 'butcher_fish', checked_at: minutesAgo(1) } }))
    await opens()
    expect(screen.queryByText(/ est (à|au|aux|dans) /)).toBeNull()
  })

  it('le téléphone à l’heure du 1er janvier 2027 voit le bandeau : l’API seule juge le quart d’heure, à son heure', async () => {
    const checkedAt = minutesAgo(2)
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['Date'] })
    vi.setSystemTime(new Date('2027-01-01T10:00:00Z'))
    onTestFinished(() => {
      vi.useRealTimers()
    })
    fakeShopping(server, shoppingList({ dry_savory: [RICE] }, { last_aisle_of_other: { person_id: LEA.id, aisle: 'butcher_fish', checked_at: checkedAt } }))
    await opens()
    expect(screen.getByText('Léa est à la boucherie')).toBeInTheDocument()
  })

  it('le cochage qui rend une session prête : « Tout est là ! », Popote en joie, des confettis, et la session relue', async () => {
    fakeShopping(server, shoppingList({ dry_savory: [RICE] }), { ready: [sessionId(1)] })
    const { queryClient } = mountHome({ address: '/courses', reduced: false })
    await waitFor(() => expect(bubbleText()).not.toBe('Je regarde la liste…'))
    queryClient.setQueryData(sessionOptions(sessionId(1)).queryKey, session(1))
    let flew = false
    const watch = new MutationObserver(() => (flew ||= document.querySelector('[data-confettis]') !== null))
    watch.observe(document.body, { childList: true, subtree: true })
    fireEvent.click(checkbox('Riz'))
    await waitFor(() => expect(bubbleText()).toBe('Tout est là ! On cuisine quand tu veux.'))
    await waitFor(() => expect(flew).toBe(true))
    watch.disconnect()
    expect(document.querySelector('[data-etat]')).toHaveAttribute('data-etat', 'joie')
    expect(queryClient.getQueryState(sessionOptions(sessionId(1)).queryKey)?.isInvalidated).toBe(true)
  })

  it('la liste relue toute prise : « Tout est là ! » et Popote en joie, pas le compte des articles', async () => {
    const taken = (name: string) => line(name, { state: 'checked', to_buy: [], taken: [quantity(300)], checked_by: SAM.id })
    fakeShopping(server, shoppingList({ dry_savory: [taken('Riz'), taken('Pâtes')], produce: [taken('Oignons')] }))
    await opens()
    expect(bubbleText()).toBe('Tout est là ! On cuisine quand tu veux.')
    expect(document.querySelector('[data-etat]')).toHaveAttribute('data-etat', 'joie')
  })

  it('des articles à la main tous pris : aucune recette n’attend, Popote ne promet pas de cuisiner', async () => {
    const paper = line('Essuie-tout', { state: 'checked', to_buy: [], taken: [], checked_by: SAM.id, for: { manual: true, recipes: [] } })
    fakeShopping(server, shoppingList({ cleaning: [paper] }))
    await opens()
    expect(bubbleText()).toBe('1 article. Rangés dans l’ordre de ton magasin.')
  })

  it('un cochage qui ne rend rien prêt : ni fête ni confettis', async () => {
    fakeShopping(server, shoppingList({ dry_savory: [RICE, MILK] }))
    mountHome({ address: '/courses', reduced: false })
    await waitFor(() => expect(bubbleText()).not.toBe('Je regarde la liste…'))
    let flew = false
    const watch = new MutationObserver(() => (flew ||= document.querySelector('[data-confettis]') !== null))
    watch.observe(document.body, { childList: true, subtree: true })
    fireEvent.click(checkbox('Riz'))
    await waitFor(() => expect(checkbox('Riz')).toHaveAttribute('aria-checked', 'true'))
    watch.disconnect()
    expect(flew).toBe(false)
    expect(bubbleText()).not.toMatch(/Tout est là/)
    expect(document.querySelector('[data-etat]')).toHaveAttribute('data-etat', 'repos')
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

describe('le retour arrière du navigateur, une feuille ouverte sur la liste', () => {
  const COVERED = line('Oignons', { line_key: 'food:oignons', state: 'at_home', to_buy: [], at_home: [quantity(5, 'piece')], needed: [quantity(3, 'piece')], version: 1 })

  it.each<[string, (user: UserEvent) => Promise<HTMLElement>]>([
    [
      'le « … » d’une ligne',
      async (user) => {
        await user.click(more('Riz'))
        return screen.findByRole('dialog', { name: 'Riz' })
      },
    ],
    [
      '« Ajouter un article »',
      async (user) => {
        await user.click(screen.getByRole('button', { name: 'Ajouter un article' }))
        return screen.findByRole('dialog', { name: 'Ajouter un article' })
      },
    ],
    [
      '« Je n’en ai plus »',
      async (user) => {
        await user.click(screen.getByRole('button', { name: 'Je n’en ai plus : Oignons' }))
        return screen.findByRole('dialog', { name: 'Plus d’oignons\u202f?' })
      },
    ],
  ])('ferme %s et laisse sur la liste', async (_sheet, opensSheet) => {
    fakeShopping(server, shoppingList({ dry_savory: [RICE] }, { at_home: [COVERED] }))
    const { user, routeur } = await opens()
    await user.click(screen.getByRole('button', { name: 'Voir' }))
    await expectBackCloses(routeur, () => opensSheet(user))
    expect(checkbox('Riz')).toBeInTheDocument()
  })
})
