import { createTransport } from '@sentry/browser'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ErreurApi } from '../api/erreurs'
import { createTracker, type TrackerSettings } from './tracker'

// A made-up key and made-up numbers: never the real project's.
const DSN = 'https://0123456789abcdef0123456789abcdef@o1.ingest.de.sentry.io/2'
const ORIGIN = 'https://essai.notre-popote.fr'
const REFERENCE = '0123456789abcdef0123456789abcdef'
const PERSON = '9b2f6c1e-3d4a-4b5c-8d9e-0f1a2b3c4d5e'
const HOUSEHOLD = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'

interface Envelope {
  headers: Record<string, unknown>
  event: Record<string, unknown>
  raw: string
}

/** A transport that keeps what would have left, instead of sending it. */
function recording() {
  const envelopes: Envelope[] = []
  const transport = () =>
    createTransport({ recordDroppedEvent: () => undefined }, async (request) => {
      const raw = typeof request.body === 'string' ? request.body : new TextDecoder().decode(request.body)
      const [headers, , event] = raw.split('\n').map((line) => JSON.parse(line) as Record<string, unknown>)
      envelopes.push({ headers: headers!, event: event!, raw })
      return { statusCode: 200 }
    })
  return { envelopes, transport }
}

function tracker(transport: ReturnType<typeof recording>['transport'], settings: Partial<TrackerSettings> = {}) {
  return createTracker({ dsn: DSN, environment: 'essai', release: '2026.12.14-b24b2d1', origin: ORIGIN, ...settings }, transport)
}

async function sent(envelopes: Envelope[]): Promise<Envelope> {
  await vi.waitFor(() => expect(envelopes).toHaveLength(1))
  return envelopes[0]!
}

/** An error of the API that carries every kind of personal data the front could hold. */
function errorFullOfPersonalData() {
  const cause = new Error('Popote, ajoute du lait demi-écrémé à la liste de Léa')
  const error = new ErreurApi(
    {
      status: 500,
      title: 'Internal Server Error',
      code: 'erreur_interne',
      detail: 'Prélèvement PRLV SEPA EDF FACTURE 42 de 1 234,56 € refusé',
      instance: REFERENCE,
      hostFirstName: 'Sam',
      existingId: HOUSEHOLD,
      why: 'Faire fondre le beurre, ajouter la farine, puis le lait de Léa',
      food: 'noix de cajou',
    },
    { cause },
  )
  error.stack = [
    `ErreurApi: Sam a payé 1 234,56 € à ${PERSON}`,
    `    at loadRecipe (${ORIGIN}/assets/index-B2x9kQ1a.js:1:2345)`,
    `    at ${ORIGIN}/foyer/${HOUSEHOLD}/membres/42?prenom=Sam&jeton=abc#montant-1234:3:4`,
    '    at inject (chrome-extension://abcdefghijklmnop/content.js:5:6)',
    '    at track (https://autre.exemple/sam@exemple.fr/x.js:7:8)',
  ].join('\n')
  return error
}

const PERSONAL_DATA = [
  'Sam',
  'Léa',
  '1 234,56',
  'montant',
  'PRLV',
  'EDF',
  'beurre',
  'cajou',
  'lait',
  'Popote,',
  PERSON,
  HOUSEHOLD,
  '/42',
  'prenom',
  'jeton',
  'abcdefghijklmnop',
  'autre.exemple',
  'Internal Server Error',
  'secret-du-cookie',
  'HTTP 500',
]

afterEach(() => {
  document.cookie = 'popote_session=; max-age=0'
  history.replaceState(null, '', '/')
  vi.unstubAllGlobals()
})

describe('le suivi des erreurs du navigateur (Sentry, D4)', () => {
  it('une erreur qui porte chaque donnée personnelle n’en laisse sortir aucune', async () => {
    document.cookie = 'popote_session=secret-du-cookie'
    history.replaceState(null, '', '/recettes/gratin-de-la-voisine?note=sans-gluten#etape-3')
    const { envelopes, transport } = recording()

    tracker(transport).send(errorFullOfPersonalData(), { route: '/foyer/$householdId', reference: REFERENCE, mechanism: 'error-screen' })

    const { raw } = await sent(envelopes)
    for (const data of [...PERSONAL_DATA, 'voisine', 'gluten', 'etape-3', navigator.userAgent]) expect(raw).not.toContain(data)
  })

  it('l’événement ne garde que le type, la pile, la route, la référence, la version et l’environnement', async () => {
    const { envelopes, transport } = recording()

    tracker(transport).send(errorFullOfPersonalData(), { route: '/foyer/$householdId', reference: REFERENCE, mechanism: 'error-screen' })

    const { event } = await sent(envelopes)
    expect(Object.keys(event).sort()).toEqual(
      ['environment', 'event_id', 'exception', 'level', 'platform', 'release', 'sdk', 'tags', 'timestamp', 'transaction'].sort(),
    )
    expect(event).toMatchObject({
      environment: 'essai',
      release: '2026.12.14-b24b2d1',
      level: 'error',
      platform: 'javascript',
      transaction: '/foyer/$householdId',
      tags: { route: '/foyer/$householdId', reference: REFERENCE },
    })
    const [exception] = (event.exception as { values: Record<string, unknown>[] }).values
    expect(Object.keys(exception!).sort()).toEqual(['mechanism', 'stacktrace', 'type'])
    expect(exception).toMatchObject({ type: 'ErreurApi', mechanism: { type: 'error-screen', handled: true } })
  })

  it('la pile garde ses fonctions et ses lignes ; une adresse perd sa requête, son fragment et ses identifiants ; une autre origine perd son adresse', async () => {
    const { envelopes, transport } = recording()

    tracker(transport).send(errorFullOfPersonalData(), { mechanism: 'onerror' })

    const { event } = await sent(envelopes)
    const [exception] = (event.exception as { values: { stacktrace: { frames: Record<string, unknown>[] } }[] }).values
    // Sentry lists the frames from the outermost call to the innermost one.
    expect(exception!.stacktrace.frames).toEqual([
      { function: 'track', lineno: 7, colno: 8, in_app: true },
      { function: 'inject', lineno: 5, colno: 6, in_app: true },
      { function: '?', filename: `${ORIGIN}/foyer/:id/membres/:id`, lineno: 3, colno: 4, in_app: true },
      { function: 'loadRecipe', filename: `${ORIGIN}/assets/index-B2x9kQ1a.js`, lineno: 1, colno: 2345, in_app: true },
    ])
    expect(exception).toMatchObject({ mechanism: { type: 'onerror', handled: false } })
  })

  it('l’enveloppe ne dit que l’identifiant de l’événement, son heure et le SDK : ni trace, ni DSN', async () => {
    const { envelopes, transport } = recording()

    tracker(transport).send(errorFullOfPersonalData(), { mechanism: 'onerror' })

    const { headers, event } = await sent(envelopes)
    expect(Object.keys(headers).sort()).toEqual(['event_id', 'sdk', 'sent_at'])
    // Sentry would otherwise guess the address of the sender from the connection.
    expect(event.sdk).toMatchObject({ settings: { infer_ip: 'never' }, integrations: [] })
  })

  it.each([
    ['une route qui n’est pas un gabarit', { route: '/recettes/gratin de Sam?x=1', reference: REFERENCE }],
    ['une référence qui n’est pas un identifiant de requête', { route: '/', reference: 'Sam' }],
  ])('%s n’est pas envoyée', async (_cas, details) => {
    const { envelopes, transport } = recording()

    tracker(transport).send(new TypeError('x'), { ...details, mechanism: 'onerror' })

    const { event, raw } = await sent(envelopes)
    expect(raw).not.toContain('Sam')
    expect(Object.keys(event.tags as object)).toHaveLength(1)
  })

  it('un nom d’erreur forgé ne sort pas : le type devient Error', async () => {
    const { envelopes, transport } = recording()
    const error = new Error('x')
    error.name = 'Sam a 1 234,56 €'

    tracker(transport).send(error, { mechanism: 'onerror' })

    const { event, raw } = await sent(envelopes)
    expect(raw).not.toContain('Sam')
    expect((event.exception as { values: { type: string }[] }).values[0]!.type).toBe('Error')
  })

  it('sans version lisible, aucune version ne part, pas même celle qu’une page aurait posée', async () => {
    vi.stubGlobal('SENTRY_RELEASE', { id: 'Sam' })
    const { envelopes, transport } = recording()

    tracker(transport, { release: null }).send(new TypeError('x'), { mechanism: 'onerror' })

    const { event } = await sent(envelopes)
    expect(event).not.toHaveProperty('release')
  })
})
