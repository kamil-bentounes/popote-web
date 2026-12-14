import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { ErreurApi, ErreurReseau, TropDeDemandes } from '../erreurs'
import { evenements, type Evenements } from '../evenements'
import { nouvelleCle } from '../idempotence'
import { BlockRefused, modifyBlock, sendTurn, transcribe, TurnInterrupted, validateBlock, type Block, type TurnProgress, type TurnRequest } from './assistant'

// Un tour de Popote, en flux : les événements de l'API (`popote-api`, `ia/sse.py`), tels qu'elle les écrit.

const MESSAGES = 'http://localhost:3000/api/v1/threads/:id/messages'
const TURN: TurnRequest = { turn_id: '00000000-0000-4000-8000-000000000001', text: 'Reste quoi au congélateur ?', screen: '/', target: null }
const REPLY = { turn_id: TURN.turn_id, segments: [{ t: 'gras', v: '12 parts de chili' }, { t: 'txt', v: ', rien d’autre.' }], action: null, mode: 'normal', back_at: null, reduced_reason: null, remaining_today: null, served_by: null }

const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
afterEach(() => serveur.resetHandlers())
afterAll(() => serveur.close())

const event = (name: string, data: unknown) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`
/*
 * Le flux reste ouvert après ses événements : le tour doit finir sur `fin` ou `erreur` sans attendre la fermeture (et happy-dom lève
 * une erreur hors du test quand un corps qu'on a annulé se ferme ensuite). `closed` le ferme.
 */
const stream = (chunks: string[], { closed = false } = {}) =>
  new HttpResponse(
    new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk))
        if (closed) controller.close()
      },
    }),
    { headers: { 'Content-Type': 'text/event-stream' } },
  )

async function play() {
  const progress: TurnProgress[] = []
  const reply = await sendTurn('f1', TURN, (step) => progress.push(step))
  return { reply, progress }
}

describe('sendTurn', () => {
  it('envoie le tour au fil, passe le texte dès qu’il est écrit, et rend la réponse de `fin`', async () => {
    let received: unknown
    serveur.use(
      http.post(MESSAGES, async ({ request, params }) => {
        received = { thread: params.id, body: await request.json() }
        return stream([event('fil', { turn_id: TURN.turn_id }), ': battement\n\n', event('etat', { etat: 'pense' }), event('texte', { segments: REPLY.segments }), event('fin', REPLY)])
      }),
    )
    const { reply, progress } = await play()
    expect(received).toEqual({ thread: 'f1', body: TURN })
    expect(progress).toEqual([{ kind: 'text', segments: REPLY.segments }])
    expect(reply).toEqual(REPLY)
  })

  it('rend la réponse gardée d’un tour déjà fini, en JSON', async () => {
    serveur.use(http.post(MESSAGES, () => HttpResponse.json(REPLY)))
    expect(await play()).toEqual({ reply: REPLY, progress: [] })
  })

  it('dit le repos de Popote, et sa réponse en mode `rest`', async () => {
    const resting = { ...REPLY, segments: [], mode: 'rest', back_at: '2026-11-14T05:00:00Z' }
    serveur.use(http.post(MESSAGES, () => stream([event('limite', { back_at: resting.back_at }), event('fin', resting)])))
    expect(await play()).toEqual({ reply: resting, progress: [{ kind: 'rest', backAt: resting.back_at }] })
  })

  it('garde, en mode réduit, la raison, le reste du jour et le modèle servi ; une valeur mal formée devient nulle', async () => {
    const reduced = { ...REPLY, mode: 'reduced', reduced_reason: 'day', remaining_today: 3, served_by: 'Mistral · mistral-small' }
    serveur.use(http.post(MESSAGES, () => HttpResponse.json(reduced)))
    expect((await play()).reply).toEqual(reduced)

    serveur.use(http.post(MESSAGES, () => HttpResponse.json({ ...reduced, reduced_reason: 'lune', remaining_today: -1, served_by: 42 })))
    expect((await play()).reply).toEqual({ ...reduced, reduced_reason: null, remaining_today: null, served_by: null })
  })

  it('écarte un segment mal formé et garde le texte tel quel, balises comprises', async () => {
    const segments = [{ t: 'gras', v: '<img src=x onerror=alert(1)>' }, { t: 'lien', v: 'https://ailleurs.example' }, { t: 'txt', v: 42 }, { t: 'txt', v: 'fin' }]
    serveur.use(http.post(MESSAGES, () => stream([event('fin', { ...REPLY, segments })])))
    const { reply } = await play()
    expect(reply.segments).toEqual([{ t: 'gras', v: '<img src=x onerror=alert(1)>' }, { t: 'txt', v: 'fin' }])
  })

  it('rend l’action de la réponse : un bouton vers un écran, ou une question dont les choix mal formés sont écartés', async () => {
    const go = { type: 'go', screen: '/foyer/retirer/$id', title: 'M’y emmener', params: { id: 'm2', page: 2 } }
    const ask = { type: 'ask', question: 'Lequel ?', choices: [go, { type: 'go', screen: '/frigo', title: 42, params: {} }, { ...go, params: { id: { nested: true } } }] }
    serveur.use(
      http.post(MESSAGES, async ({ request }) => {
        const { text } = (await request.json()) as TurnRequest
        return HttpResponse.json({ ...REPLY, action: text === 'go' ? go : ask })
      }),
    )
    expect((await sendTurn('f1', { ...TURN, text: 'go' }, () => undefined)).action).toEqual(go)
    expect((await sendTurn('f1', { ...TURN, text: 'ask' }, () => undefined)).action).toEqual({ type: 'ask', question: 'Lequel ?', choices: [go] })
  })

  it.each([
    ['un genre inconnu', { type: 'run', screen: '/frigo', title: 'Lancer', params: {} }],
    ['un titre vide', { type: 'go', screen: '/frigo', title: '', params: {} }],
    ['des paramètres absents', { type: 'go', screen: '/frigo', title: 'Ouvrir' }],
    ['une question sans texte', { type: 'ask', question: null, choices: [] }],
  ])('écarte une action mal formée : %s', async (_case, action) => {
    serveur.use(http.post(MESSAGES, () => HttpResponse.json({ ...REPLY, action })))
    expect((await play()).reply.action).toBeNull()
  })

  it.each(['panne', 'delai', 'fil_perdu'])('lève TurnInterrupted quand le flux se clôt par `erreur` (%s)', async (issue) => {
    serveur.use(http.post(MESSAGES, () => stream([event('fil', { turn_id: TURN.turn_id }), event('erreur', { issue })])))
    await expect(play()).rejects.toEqual(new TurnInterrupted(issue))
  })

  it('lève une coupure quand le flux se clôt sans réponse', async () => {
    serveur.use(http.post(MESSAGES, () => stream([event('texte', { segments: REPLY.segments }), 'event: fin\ndata: {"tur'], { closed: true })))
    await expect(play()).rejects.toSatisfy((error) => error instanceof ErreurReseau && error.nature === 'coupure')
  })

  it('traduit un refus de l’API : `429 limite_assistant` est un TropDeDemandes avec son attente', async () => {
    serveur.use(
      http.post(MESSAGES, () =>
        HttpResponse.json(
          { type: 'https://notre-popote.fr/problemes/limite_assistant', title: 'Popote se repose', status: 429, code: 'limite_assistant' },
          { status: 429, headers: { 'Content-Type': 'application/problem+json', 'Retry-After': '3600' } },
        ),
      ),
    )
    await expect(play()).rejects.toSatisfy((error) => error instanceof TropDeDemandes && error.code === 'limite_assistant' && error.retryApresS === 3600)
  })
})

const BLOCK: Block = {
  id: '00000000-0000-4000-8000-0000000000b1',
  version: 2,
  kind: 'recapitulatif',
  day: '2026-11-13',
  expires_at: '2026-11-13T23:00:00Z',
  state: 'pending',
  can_validate: true,
  recompose_reason: null,
  content: {
    target: { day: '2026-11-13', meal: 'dinner', portion_id: null },
    lines: [],
    total: { kcal: 0, protein_g: 0, estimated: false },
    missing: 0,
    can_validate: true,
    question: null,
  },
}
const VALIDATIONS = 'http://localhost:3000/api/v1/threads/:id/blocks/:block/validations'
const MODIFICATIONS = 'http://localhost:3000/api/v1/threads/:id/blocks/:block/modifications'
const PROBLEM = { 'Content-Type': 'application/problem+json' }
const problemOf = (status: number, code: string) => ({ type: `https://notre-popote.fr/problemes/${code}`, title: code, status, code })
const refusal = (status: number, code: string, block?: Block) => HttpResponse.json({ ...problemOf(status, code), ...(block && { block }) }, { status, headers: PROBLEM })

describe('validateBlock', () => {
  it('valide le bloc à la version vue, et rend ce que la validation a écrit', async () => {
    let received: unknown
    const validated = { block: { ...BLOCK, state: 'validated' }, meal_entry: null, advance: null }
    serveur.use(
      http.post(VALIDATIONS, async ({ request, params }) => {
        received = { thread: params.id, block: params.block, body: await request.json() }
        return HttpResponse.json(validated)
      }),
    )
    expect(await validateBlock('f1', BLOCK)).toEqual(validated)
    expect(received).toEqual({ thread: 'f1', block: BLOCK.id, body: { action: 'valider', version: 2 } })
  })

  it('« Me rembourser plutôt » part comme l’action `rembourser`, à la version vue', async () => {
    let received: unknown
    serveur.use(
      http.post(VALIDATIONS, async ({ request }) => {
        received = await request.json()
        return HttpResponse.json({ block: { ...BLOCK, state: 'validated' }, meal_entry: null, advance: null })
      }),
    )
    await validateBlock('f1', BLOCK, 'app', 'rembourser')
    expect(received).toEqual({ action: 'rembourser', version: 2 })
  })

  it.each([
    ['charges_refusees', 'charge_existe', 2, 2],
    ['avance_refusee', 'deja_passee', 1, 1],
    ['avance_refusee', 'budget_non_pose', undefined, null],
    ['avance_refusee', 'raison_inconnue', 1, null],
  ])('lit la raison et la ligne d’un refus du Budget (%s, %s)', async (code, reason, line, expectedLine) => {
    serveur.use(http.post(VALIDATIONS, () => HttpResponse.json({ ...problemOf(409, code), block: BLOCK, reason, line }, { status: 409, headers: PROBLEM })))
    const expectedReason = reason === 'raison_inconnue' ? null : reason
    await expect(validateBlock('f1', BLOCK)).rejects.toSatisfy(
      (error) => error instanceof BlockRefused && error.refusal === code && error.reason === expectedReason && error.line === expectedLine,
    )
  })

  it.each([
    [409, 'bloc_version_perimee'],
    [409, 'bloc_deja_traite'],
    [409, 'moment_change'],
    [410, 'bloc_expire'],
    [422, 'bloc_incomplet'],
  ])('lève BlockRefused avec le bloc à jour sur un refus %i %s', async (status, code) => {
    const current = { ...BLOCK, version: 3 }
    serveur.use(http.post(VALIDATIONS, () => refusal(status, code, current)))
    await expect(validateBlock('f1', BLOCK)).rejects.toSatisfy((error) => error instanceof BlockRefused && error.code === code && error.status === status && error.block?.version === 3)
  })

  it('lève BlockRefused sans bloc pour `404 bloc_introuvable`', async () => {
    serveur.use(http.post(VALIDATIONS, () => refusal(404, 'bloc_introuvable')))
    await expect(validateBlock('f1', BLOCK)).rejects.toSatisfy((error) => error instanceof BlockRefused && error.block === null)
  })

  it('ne garde pas le bloc mal formé d’un refus : le refus reste, sans bloc', async () => {
    serveur.use(http.post(VALIDATIONS, () => refusal(409, 'bloc_version_perimee', { ...BLOCK, version: '3' } as unknown as Block)))
    await expect(validateBlock('f1', BLOCK)).rejects.toSatisfy((error) => error instanceof BlockRefused && error.refusal === 'bloc_version_perimee' && error.block === null)
  })

  it('ne prend pas pour un refus du bloc un autre code, ni un corps qui n’est pas un problème', async () => {
    serveur.use(http.post(VALIDATIONS, () => refusal(409, 'autre_chose', BLOCK)))
    await expect(validateBlock('f1', BLOCK)).rejects.toSatisfy((error) => error instanceof ErreurApi && !(error instanceof BlockRefused))
    serveur.use(http.post(VALIDATIONS, () => HttpResponse.json({ code: 'bloc_expire', block: BLOCK }, { status: 410 })))
    await expect(validateBlock('f1', BLOCK)).rejects.toSatisfy((error) => error instanceof ErreurApi && !(error instanceof BlockRefused))
  })
})

describe('modifyBlock', () => {
  it('envoie les corrections à la version vue, et rend le bloc recomposé', async () => {
    let received: unknown
    const recomposed = { ...BLOCK, version: 3 }
    serveur.use(
      http.post(MODIFICATIONS, async ({ request, params }) => {
        received = { block: params.block, body: await request.json() }
        return HttpResponse.json(recomposed)
      }),
    )
    const lines = [{ id: '00000000-0000-4000-8000-0000000000c1', remove: false, quantity: { value: 30, unit: 'g' as const } }]
    expect(await modifyBlock('f1', BLOCK, { lines, meal: null })).toEqual(recomposed)
    expect(received).toEqual({ block: BLOCK.id, body: { version: 2, lines, meal: null } })
  })

  it('lève BlockRefused avec le bloc à jour quand sa version est dépassée', async () => {
    serveur.use(http.post(MODIFICATIONS, () => refusal(409, 'bloc_version_perimee', { ...BLOCK, version: 4 })))
    await expect(modifyBlock('f1', BLOCK, { lines: [], meal: 'dinner' })).rejects.toSatisfy((error) => error instanceof BlockRefused && error.block?.version === 4)
  })
})

describe('transcribe', () => {
  const TRANSCRIPTIONS = 'http://localhost:3000/api/v1/assistant/transcriptions'
  const PROBLEM = { 'Content-Type': 'application/problem+json' }
  const audio = new Blob([new Uint8Array([82, 73, 70, 70])], { type: 'audio/wav' })

  it('envoie le son tel quel, en audio/wav, avec sa clé, et rend le texte compris', async () => {
    const key = nouvelleCle()
    let received: { type: string | null; key: string | null; bytes: number[] } | null = null
    serveur.use(
      http.post(TRANSCRIPTIONS, async ({ request }) => {
        received = { type: request.headers.get('Content-Type'), key: request.headers.get('Idempotency-Key'), bytes: [...new Uint8Array(await request.arrayBuffer())] }
        return HttpResponse.json({ text: 'Des lasagnes et un yaourt', usage: { audio_seconds: 2 } })
      }),
    )
    expect(await transcribe(audio, key)).toBe('Des lasagnes et un yaourt')
    expect(received).toEqual({ type: 'audio/wav', key, bytes: [82, 73, 70, 70] })
  })

  it('dit au réveil de l’API que le mode vocal en parle lui-même', async () => {
    const started: Evenements['requete:debut'][] = []
    const stop = evenements.sur('requete:debut', (request) => started.push(request))
    serveur.use(http.post(TRANSCRIPTIONS, () => HttpResponse.json({ text: 'oui', usage: { audio_seconds: 1 } })))
    try {
      await transcribe(audio, nouvelleCle())
    } finally {
      stop()
    }
    expect(started).toEqual([expect.objectContaining({ chemin: '/api/v1/assistant/transcriptions', reveilGere: true })])
  })

  it.each([
    [503, 'dictee_indisponible'],
    [409, 'popote_au_repos'],
    [422, 'audio_illisible'],
  ])('traduit un refus %i `%s` en ErreurApi', async (status, code) => {
    serveur.use(http.post(TRANSCRIPTIONS, () => HttpResponse.json({ title: 'Refus', status, code }, { status, headers: PROBLEM })))
    await expect(transcribe(audio, nouvelleCle())).rejects.toMatchObject({ name: 'ErreurApi', status, code })
  })
})

describe('le tour du mode vocal', () => {
  it('passe par un client au réveil géré : l’écran de réveil ne recouvre pas le mode vocal', async () => {
    const started: Evenements['requete:debut'][] = []
    const stop = evenements.sur('requete:debut', (request) => started.push(request))
    serveur.use(http.post(MESSAGES, () => stream([event('fin', REPLY)])))
    try {
      await sendTurn('f1', TURN, () => undefined, { asker: 'voice' })
      await sendTurn('f1', TURN, () => undefined)
    } finally {
      stop()
    }
    expect(started.map((request) => request.reveilGere ?? false)).toEqual([true, false])
  })

  it('valide et corrige un bloc par le même client : le bouton « Valider » du mode vocal ne réveille pas l’écran de réveil', async () => {
    const started: Evenements['requete:debut'][] = []
    const stop = evenements.sur('requete:debut', (request) => started.push(request))
    serveur.use(
      http.post(VALIDATIONS, () => HttpResponse.json({ block: { ...BLOCK, state: 'validated' }, meal_entry: null, advance: null })),
      http.post(MODIFICATIONS, () => HttpResponse.json({ ...BLOCK, version: 3 })),
    )
    try {
      await validateBlock('f1', BLOCK, 'voice')
      await modifyBlock('f1', BLOCK, { lines: [], meal: 'dinner' }, 'voice')
      await validateBlock('f1', BLOCK)
    } finally {
      stop()
    }
    expect(started.map((request) => request.reveilGere ?? false)).toEqual([true, true, false])
  })
})
