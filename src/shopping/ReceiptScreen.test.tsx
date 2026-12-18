import { onlineManager } from '@tanstack/react-query'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { assistantLimitOptions } from '../api/ressources/assistant'
import { verifieAxe } from '../test/axe'
import { expectBackCloses } from '../test/back'
import { API, mount, problem, SAM } from '../test/cooking'
import { bubbleText, plain } from '../test/home'
import { DRAFT_ID, fakeReceipt, receiptDraft, receiptLine } from '../test/receipt'
import { fakeShopping, line, quantity, shoppingList } from '../test/shopping'
import { receipt as texts } from '../textes/receipt'
import { PhotoTooHeavy, PhotoUnreadable, shrinkPhoto } from '../ui/photo'

vi.mock('../ui/photo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../ui/photo')>()),
  shrinkPhoto: vi.fn<typeof import('../ui/photo').shrinkPhoto>(),
}))

// « Scanner le ticket » sur le VRAI arbre de routes et le vrai client : seule l'API est simulée, et la réduction de la photo.
const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  onlineManager.setOnline(true)
  server.use(http.get(`${API}/me`, () => HttpResponse.json(SAM)))
  vi.mocked(shrinkPhoto).mockReset().mockResolvedValue(new Blob([SHRUNK], { type: 'image/jpeg' }))
})
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const SHRUNK = 'photo réduite'
const AVAILABLE = {
  available: true,
  mode: 'normal',
  cause: null,
  back_at: null,
  remaining_day_pct: null,
  remaining_month_pct: null,
  day_back_at: null,
  month_back_at: null,
  warn_below_pct: null,
}
const RESTING = { ...AVAILABLE, available: false, mode: 'rest', cause: 'day', back_at: '2026-11-14T05:30:00Z' }
const RESTING_SAID = 'Je me repose. Le ticket se lira à mon retour.'
const TAKEN = new File(['octets de l’appareil, avec leur GPS'], 'IMG_0001.jpg', { type: 'image/jpeg' })

const CAULIFLOWER = line('Chou-fleur', { line_key: 'food:chou-fleur', state: 'checked', to_buy: [], taken: [quantity(1, 'piece')] })
const CHICKEN = line('Cuisses de poulet', { line_key: 'food:poulet' })
const SHEETS = line('Feuilles de lasagne', { line_key: 'food:lasagne' })

const known = (food: string, listLine: string | null = null) => ({ food_id: food, line_key: listLine })
const RECOGNIZED = {
  'CHOU-FLEUR 1KG': known('a1', 'food:chou-fleur'),
  'CUISSE POULET 800G': known('a2', 'food:poulet'),
  'EMMENTAL 200G': known('a3'),
  'LASAGNES 500G': known('a4', 'food:lasagne'),
  'ÉPINARDS SURGELÉS 600G': known('a5'),
}
const READ = receiptDraft([
  receiptLine('CHOU-FLEUR 1KG', 249, known('a1', 'food:chou-fleur')),
  receiptLine('CUISSE POULET 800G', 690, known('a2', 'food:poulet')),
  receiptLine('EMMENTAL 200G', 135, known('a3')),
  receiptLine('LASAGNES 500G', 189, known('a4', 'food:lasagne')),
  receiptLine('EPIN.SURG 600G', 295, { needs_check: true }),
  receiptLine('BEURRE DEMI-SEL', null),
])
const PRICED = READ.lines.filter((each) => each.price_cents !== null)
/** Les lignes telles qu'elles repartent : l'API recalcule le reste. */
const SENT = READ.lines.map(({ label, quantity, unit, price_cents }) => ({ label, quantity, unit, price_cents }))

function setUp(readings: Parameters<typeof fakeReceipt>[1]['readings'] = [READ]) {
  fakeShopping(server, shoppingList({ produce: [CAULIFLOWER], butcher_fish: [CHICKEN], dry_savory: [SHEETS] }))
  return fakeReceipt(server, { readings, recognized: RECOGNIZED })
}

const photoInput = () => document.querySelector<HTMLInputElement>('input[type="file"]')!
const ticket = () => screen.getByRole('list', { name: texts.label })
/** Le texte d'une ligne, mot à mot : ses morceaux sont posés côte à côte, sans espace entre eux. */
function words(element: Element) {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  const parts: string[] = []
  while (walker.nextNode()) parts.push(walker.currentNode.textContent ?? '')
  return plain(parts.join(' '))
}
const ticketLines = () => within(ticket()).getAllByRole('listitem').map(words)
/** La ligne du ticket à corriger, par son texte ; son nom dit ensuite ce qu'elle montre d'autre. */
const lineButton = (label: string) => within(ticket()).getByRole('button', { name: (name) => name.startsWith(`Corriger ${label}, `) })

async function opens() {
  const mounted = mount('/courses/ticket')
  await screen.findByRole('button', { name: texts.takeButton })
  return mounted
}

async function reads(user: Awaited<ReturnType<typeof opens>>['user']) {
  await user.upload(photoInput(), TAKEN)
  await screen.findByRole('list', { name: texts.label })
}

describe('« Scanner le ticket » depuis la liste', () => {
  it('quelque chose est coché : la liste mène au ticket, qui demande la photo', async () => {
    setUp()
    const { user, routeur } = mount('/courses')
    await user.click(await screen.findByRole('link', { name: texts.open }))

    await waitFor(() => expect(routeur.state.location.pathname).toBe('/courses/ticket'))
    expect(await screen.findByRole('button', { name: texts.takeButton })).toBeVisible()
    expect(bubbleText()).toBe('Prends le ticket en photo, bien à plat, tout entier.')
  })

  it('rien de coché : pas encore de ticket à scanner', async () => {
    fakeShopping(server, shoppingList({ butcher_fish: [CHICKEN] }))
    mount('/courses')
    await screen.findByRole('checkbox', { name: /Cuisses de poulet/ })
    expect(screen.queryByRole('link', { name: texts.open })).toBeNull()
  })
})

describe('la lecture (§ 13)', () => {
  it('la photo réduite part seule ; les lignes, leur prix, l’article de la liste et ce qui est à vérifier', async () => {
    let release = () => {}
    const received = setUp()
    // Retient la lecture, puis la laisse au faux serveur (un gestionnaire qui ne rend rien passe la main au suivant).
    server.use(http.post(`${API}/receipt-readings`, () => new Promise<undefined>((resolve) => (release = () => resolve(undefined)))))
    const { user, container } = await opens()
    await user.upload(photoInput(), TAKEN)

    await waitFor(() => expect(bubbleText()).toBe(texts.reading))
    expect(shrinkPhoto).toHaveBeenCalledWith(TAKEN)
    release()

    await screen.findByRole('list', { name: texts.label })
    expect(received.photos).toEqual([{ type: 'image/jpeg', content: SHRUNK }])
    expect(bubbleText()).toBe('4 lignes reconnues. Une à vérifier.')
    expect(ticketLines()).toEqual([
      'CHOU-FLEUR 1KG 2,49 € reconnue, sur la liste : Chou-fleur',
      'CUISSE POULET 800G 6,90 € reconnue, sur la liste : Cuisses de poulet',
      'EMMENTAL 200G 1,35 € reconnue',
      'LASAGNES 500G 1,89 € reconnue, sur la liste : Feuilles de lasagne',
      'EPIN.SURG 600G à vérifier 2,95 €',
      'BEURRE DEMI-SEL sans prix',
    ])
    expect(lineButton('CHOU-FLEUR 1KG')).toHaveAccessibleName(/^Corriger CHOU-FLEUR 1KG, 2,49\s€$/)
    expect(lineButton('CHOU-FLEUR 1KG')).toHaveAccessibleDescription(`reconnue, ${texts.onTheList('Chou-fleur')}`)
    expect(lineButton('EPIN.SURG 600G')).toHaveAccessibleName(/^Corriger EPIN.SURG 600G, à vérifier, 2,95\s€$/)
    expect(lineButton('BEURRE DEMI-SEL')).toHaveAccessibleName('Corriger BEURRE DEMI-SEL, sans prix')
    expect(lineButton('BEURRE DEMI-SEL')).not.toHaveAttribute('aria-describedby')
    expect(words(screen.getByText(plain(texts.total)).parentElement!)).toBe('Total 61,80 €')
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Supermarché du Centre')
    expect(screen.queryByText(plain(texts.totalOff))).toBeNull()
    expect(await verifieAxe(container)).toEqual([])
  })

  it('la somme des lignes s’écarte du total : le total est à vérifier', async () => {
    setUp([receiptDraft(PRICED, { needs_check: true })])
    const { user } = await opens()
    await reads(user)
    expect(screen.getByText(plain(texts.totalOff))).toBeVisible()
  })

  it('une ligne sans prix rend le ticket à vérifier : la mention dit la ligne, pas le total', async () => {
    setUp([receiptDraft(READ.lines, { needs_check: true })])
    const { user } = await opens()
    await reads(user)
    expect(screen.getByText(plain(texts.unpriced(1)))).toBeVisible()
    expect(screen.queryByText(plain(texts.totalOff))).toBeNull()
  })

  it('aucun total lu : la mention dit le total qui manque', async () => {
    setUp([receiptDraft(PRICED, { needs_check: true, total_cents: null })])
    const { user } = await opens()
    await reads(user)
    expect(screen.getByText(plain(texts.noTotal))).toBeVisible()
    expect(screen.queryByText(plain(texts.totalOff))).toBeNull()
  })

  it('un ticket déjà enregistré, relu de la même photo : il le dit, et ne se corrige plus', async () => {
    setUp([receiptDraft(READ.lines, { receipt_id: '00000000-0000-4000-a000-000000000009' })])
    const { user } = await opens()
    await reads(user)
    expect(bubbleText()).toBe('C’est noté. Les prix des articles reconnus serviront aux prochaines listes.')
    expect(screen.getByRole('button', { name: texts.saved })).toHaveAttribute('aria-disabled', 'true')
    expect(within(ticket()).queryAllByRole('button')).toEqual([])
  })

  // Vérification finale (banc, tour 4) : l'estimation d'une liste ne lit que le prix d'un aliment reconnu ; un ticket qui n'en
  // reconnaît aucun ne promet rien aux listes. Une remise n'a pas d'aliment, et n'apprend rien à personne.
  it.each([
    ['tout est reconnu', [receiptLine('CHOU-FLEUR 1KG', 249, known('a1')), receiptLine('REMISE', -50)], 'C’est noté. Ces prix serviront aux prochaines listes.'],
    [
      'une partie est reconnue',
      [receiptLine('CHOU-FLEUR 1KG', 249, known('a1')), receiptLine('STEAK HACHE 5% X2', 589, { line_key: 'label:steak-hache' })],
      'C’est noté. Les prix des articles reconnus serviront aux prochaines listes.',
    ],
    ['rien n’est reconnu', [receiptLine('STEAK HACHE 5% X2', 589, { line_key: 'label:steak-hache' }), receiptLine('FARINE T55 1KG', 95)], 'C’est noté.'],
  ])('enregistré quand %s : la bulle ne promet aux listes que ce qu’elles apprennent', async (_, lines, said) => {
    setUp([receiptDraft(lines, { receipt_id: '00000000-0000-4000-a000-000000000009' })])
    const { user } = await opens()
    await reads(user)
    expect(bubbleText()).toBe(said)
  })

  it.each([
    ['un ticket illisible', () => problem(422, 'ticket_illisible'), 'Je n’arrive pas à lire ce ticket. Reprends la photo, bien à plat.'],
    ['une photo illisible', () => problem(422, 'lecture_illisible'), 'Je n’arrive pas à lire ce ticket. Reprends la photo, bien à plat.'],
    ['le quota du mois', () => problem(429, 'quota_cuisiner_epuise'), 'Plus de ticket ce mois-ci : ça repart le 1er.'],
    ['la limite du jour', () => problem(429, 'limite_assistant'), 'Popote a atteint sa limite du jour : elle repart demain.'],
    ['Popote qui se repose', () => problem(409, 'popote_au_repos', { back_at: null }), RESTING_SAID],
  ])('%s : Popote le dit, et la photo se reprend', async (_, refusal, said) => {
    setUp([refusal])
    const { user } = await opens()
    await user.upload(photoInput(), TAKEN)

    await waitFor(() => expect(bubbleText()).toBe(said))
    expect(screen.getByRole('button', { name: texts.takeButton })).toBeVisible()
    expect(screen.queryByRole('button', { name: texts.retry })).toBeNull()
  })

  it('la lecture ne répond pas : « Réessayer » redonne la même photo, qui rend le brouillon sans relire', async () => {
    const received = setUp([() => problem(503, 'lecture_indisponible'), READ])
    const { user } = await opens()
    await user.upload(photoInput(), TAKEN)

    await waitFor(() => expect(bubbleText()).toBe('Je n’ai pas réussi à lire. Réessaie dans un instant.'))
    await user.click(screen.getByRole('button', { name: texts.retry }))
    await screen.findByRole('list', { name: texts.label })
    expect(shrinkPhoto).toHaveBeenCalledTimes(1)
    expect(received.photos).toEqual([
      { type: 'image/jpeg', content: SHRUNK },
      { type: 'image/jpeg', content: SHRUNK },
    ])
  })

  it.each([
    ['illisible', new PhotoUnreadable(), texts.photo.unreadable],
    ['trop lourde même réduite', new PhotoTooHeavy(), texts.photo.tooHeavy],
  ])('une photo %s ne part pas', async (_, refusal, said) => {
    const received = setUp()
    vi.mocked(shrinkPhoto).mockRejectedValue(refusal)
    const { user } = await opens()
    await user.upload(photoInput(), TAKEN)

    expect(await screen.findByRole('alert')).toHaveTextContent(said)
    expect(received.photos).toEqual([])
  })
})

describe('Popote au repos (P9)', () => {
  const takeButton = () => screen.getByRole('button', { name: texts.takeButton })
  const resting = () => server.use(http.get(`${API}/assistant/limite`, () => HttpResponse.json(RESTING)))
  /** Popote se repose dès que la lecture a été refusée : la limite relue l'est aussi. */
  function restsAfter(refusal: () => Response) {
    let rests = false
    server.use(http.get(`${API}/assistant/limite`, () => HttpResponse.json(rests ? RESTING : AVAILABLE)))
    return () => {
      rests = true
      return refusal()
    }
  }

  it('elle le dit dès l’ouverture, et « Prendre le ticket en photo » reste focalisable sans rien ouvrir', async () => {
    const received = setUp()
    resting()
    const { user, container } = await opens()

    await waitFor(() => expect(bubbleText()).toBe(RESTING_SAID))
    expect(takeButton()).toHaveAttribute('aria-disabled', 'true')
    expect(photoInput()).toBeDisabled()
    const picked = vi.spyOn(photoInput(), 'click')
    await user.click(takeButton())
    expect(picked).not.toHaveBeenCalled()
    expect(takeButton()).toHaveFocus()
    expect(received.photos).toEqual([])
    expect(await verifieAxe(container)).toEqual([])
  })

  it('elle se repose pendant la lecture : « Je me repose », sans « Réessayer », et la photo s’éteint', async () => {
    const received = setUp([restsAfter(() => problem(409, 'popote_au_repos', { back_at: null }))])
    const { user } = await opens()
    await user.upload(photoInput(), TAKEN)

    await waitFor(() => expect(takeButton()).toHaveAttribute('aria-disabled', 'true'))
    expect(bubbleText()).toBe(RESTING_SAID)
    expect(screen.queryByRole('button', { name: texts.retry })).toBeNull()
    expect(received.photos).toHaveLength(1)
  })

  it('après une lecture qui n’a pas répondu, le repos retire « Réessayer » : il rejouerait le refus', async () => {
    setUp([restsAfter(() => problem(503, 'lecture_indisponible'))])
    const { user, queryClient } = await opens()
    await user.upload(photoInput(), TAKEN)
    await screen.findByRole('button', { name: texts.retry })

    await queryClient.invalidateQueries({ queryKey: assistantLimitOptions.queryKey })
    await waitFor(() => expect(bubbleText()).toBe(RESTING_SAID))
    expect(screen.queryByRole('button', { name: texts.retry })).toBeNull()
    expect(takeButton()).toHaveAttribute('aria-disabled', 'true')
  })
})

describe('corriger, puis « Enregistrer » (§ 13)', () => {
  const sheet = () => screen.getByRole('dialog', { name: texts.sheet.title })
  const field = (name: string) => within(sheet()).getByRole('textbox', { name })

  it('une ligne corrigée : toutes repartent à la version vue, et l’API les rapproche à nouveau', async () => {
    const received = setUp()
    const { user } = await opens()
    await reads(user)
    await user.click(lineButton('EPIN.SURG 600G'))
    expect(field(texts.sheet.label)).toHaveValue('EPIN.SURG 600G')
    expect(field(texts.sheet.price)).toHaveValue('2,95')

    await user.clear(field(texts.sheet.label))
    await user.clear(field(texts.sheet.price))
    await user.type(field(texts.sheet.price), '2,599')
    await user.click(within(sheet()).getByRole('button', { name: texts.sheet.submit }))
    expect(within(sheet()).getByText(plain(texts.sheet.noLabel))).toBeVisible()
    expect(within(sheet()).getByText(plain(texts.sheet.badPrice))).toBeVisible()
    expect(received.writes).toEqual([])

    await user.type(field(texts.sheet.label), 'ÉPINARDS SURGELÉS 600G')
    await user.clear(field(texts.sheet.price))
    await user.type(field(texts.sheet.price), '2.59')
    await user.click(within(sheet()).getByRole('button', { name: texts.sheet.submit }))

    await waitFor(() => expect(bubbleText()).toBe('5 lignes reconnues.'))
    expect(ticketLines()[4]).toBe('ÉPINARDS SURGELÉS 600G 2,59 € reconnue')
    expect(received.writes).toEqual([
      {
        method: 'PATCH',
        path: `receipt-drafts/${DRAFT_ID}`,
        key: expect.stringMatching(/^".+"$/),
        ifMatch: '"v1"',
        body: { lines: SENT.map((sent, index) => (index === 4 ? { ...sent, label: 'ÉPINARDS SURGELÉS 600G', price_cents: 259 } : sent)) },
      },
    ])
  })

  it('une remise et une ligne sans prix s’écrivent aussi ; « Retirer la ligne » la retire', async () => {
    const received = setUp()
    const { user } = await opens()
    await reads(user)

    await user.click(lineButton('EMMENTAL 200G'))
    await user.clear(field(texts.sheet.price))
    await user.type(field(texts.sheet.price), '-0,50')
    await user.click(within(sheet()).getByRole('button', { name: texts.sheet.submit }))
    await waitFor(() => expect(ticketLines()[2]).toBe('EMMENTAL 200G \u22120,50 € reconnue'))

    await user.click(lineButton('CHOU-FLEUR 1KG'))
    await user.clear(field(texts.sheet.price))
    await user.click(within(sheet()).getByRole('button', { name: texts.sheet.submit }))
    await waitFor(() => expect(ticketLines()[0]).toBe('CHOU-FLEUR 1KG sans prix reconnue, sur la liste : Chou-fleur'))

    await user.click(lineButton('BEURRE DEMI-SEL'))
    await user.click(within(sheet()).getByRole('button', { name: texts.sheet.remove }))
    await waitFor(() => expect(ticketLines()).toHaveLength(5))

    expect(received.writes.map((write) => [write.ifMatch, (write.body as { lines: unknown[] }).lines.length])).toEqual([
      ['"v1"', 6],
      ['"v2"', 6],
      ['"v3"', 5],
    ])
    expect((received.writes[2]!.body as { lines: { label: string }[] }).lines.map(({ label }) => label)).not.toContain('BEURRE DEMI-SEL')
    expect(new Set(received.writes.map((write) => write.key)).size).toBe(3)
  })

  it('« Enregistrer » : le ticket relu part une fois, à sa version ; « Enregistré », et rien ne se corrige plus', async () => {
    const received = setUp()
    const { user } = await opens()
    await reads(user)
    await user.click(screen.getByRole('button', { name: texts.save }))

    await waitFor(() => expect(bubbleText()).toBe('C’est noté. Les prix des articles reconnus serviront aux prochaines listes.'))
    expect(screen.getByRole('button', { name: texts.saved })).toHaveAttribute('aria-disabled', 'true')
    expect(within(ticket()).queryAllByRole('button')).toEqual([])
    expect(received.writes).toEqual([
      { method: 'POST', path: 'receipts', key: expect.stringMatching(/^".+"$/), body: { draft_id: DRAFT_ID, version: 1 } },
    ])
  })

  it('« Enregistrer » touché deux fois avant le rendu suivant : un seul envoi, et seule la réussite se dit', async () => {
    const received = setUp()
    const { user } = await opens()
    await reads(user)
    const save = screen.getByRole('button', { name: texts.save })
    fireEvent.click(save)
    fireEvent.click(save)

    await waitFor(() => expect(bubbleText()).toBe('C’est noté. Les prix des articles reconnus serviront aux prochaines listes.'))
    expect(received.writes).toHaveLength(1)
    expect(screen.queryByText(plain(texts.failed))).toBeNull()
  })

  it('corrigé ailleurs entre-temps : la correction n’écrase rien, le ticket est relu et le dit', async () => {
    const received = setUp()
    const { user } = await opens()
    await reads(user)
    received.changeElsewhere({ lines: [receiptLine('CHOU-FLEUR 1KG', 259, known('a1', 'food:chou-fleur'))] })

    await user.click(lineButton('EMMENTAL 200G'))
    await user.click(within(sheet()).getByRole('button', { name: texts.sheet.remove }))

    expect(await screen.findByText(plain(texts.changed))).toBeVisible()
    await waitFor(() => expect(ticketLines()).toEqual(['CHOU-FLEUR 1KG 2,59 € reconnue, sur la liste : Chou-fleur']))
  })

  it('enregistré ailleurs entre-temps : la correction est refusée, et le ticket relu ne se corrige plus', async () => {
    const received = setUp()
    const { user } = await opens()
    await reads(user)
    received.changeElsewhere({ receipt_id: '00000000-0000-4000-a000-000000000009' })

    await user.click(lineButton('EMMENTAL 200G'))
    await user.click(within(sheet()).getByRole('button', { name: texts.sheet.remove }))

    expect(await screen.findByRole('button', { name: texts.saved })).toHaveAttribute('aria-disabled', 'true')
    expect(within(ticket()).queryAllByRole('button')).toEqual([])
    expect(ticketLines()).toHaveLength(6)
  })

  it('échu pendant qu’il se relit : Popote le dit, et la photo se reprend', async () => {
    const received = setUp()
    const { user } = await opens()
    await reads(user)
    received.failNextWrite(() => problem(412, 'precondition_echouee'))
    received.expire()
    await user.click(screen.getByRole('button', { name: texts.save }))

    expect(await screen.findByText(plain(texts.gone))).toBeVisible()
    expect(screen.getByRole('button', { name: texts.takeButton })).toBeVisible()
  })

  it('« Enregistrer » sur un brouillon échu : Popote le dit, et la photo se reprend', async () => {
    const received = setUp()
    const { user } = await opens()
    await reads(user)
    received.failNextWrite(() => problem(404, 'brouillon_introuvable'))
    await user.click(screen.getByRole('button', { name: texts.save }))

    expect(await screen.findByText(plain(texts.gone))).toBeVisible()
    expect(screen.getByRole('button', { name: texts.takeButton })).toBeVisible()
    expect(screen.queryByRole('list', { name: texts.label })).toBeNull()
  })

  it('« Enregistrer » refusé : la question reste, et le même envoi repart avec la même clé', async () => {
    const received = setUp()
    const { user } = await opens()
    await reads(user)
    received.failNextWrite(() => problem(422, 'requete_invalide'))
    await user.click(screen.getByRole('button', { name: texts.save }))

    expect(await screen.findByText(plain(texts.failed))).toBeVisible()
    await user.click(screen.getByRole('button', { name: texts.save }))
    await waitFor(() => expect(screen.getByRole('button', { name: texts.saved })).toBeVisible())
    expect(received.writes).toHaveLength(2)
    expect(received.writes[1]!.key).toBe(received.writes[0]!.key)
  })

  it('le retour arrière du navigateur ferme « Corriger la ligne » et laisse sur le ticket lu', async () => {
    setUp()
    const { user, routeur } = await opens()
    await reads(user)
    await expectBackCloses(routeur, async () => {
      await user.click(lineButton('EPIN.SURG 600G'))
      return sheet()
    })
    expect(lineButton('EPIN.SURG 600G')).toBeInTheDocument()
  })
})
