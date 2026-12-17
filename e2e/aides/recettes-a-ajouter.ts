import { http, type RequestHandler } from 'msw'
import type { components } from '../../src/api/schema.d.ts'
import { API, fresh } from './cuisiner.ts'

type Schemas = components['schemas']
export type ReadyDraft = Schemas['ReadyDraft']
type Draft = ReadyDraft | Schemas['FailedDraft']
type ServingValues = Schemas['ServingValues']

// L'ajout d'une recette (spec du monde Cuisiner, § 8) : la lecture, l'invention et le brouillon qu'elles ouvrent. La fausse API rejoue
// ce que le serveur décide (ce qu'il a lu, ses questions, ses valeurs) et note tout ce que l'écran lui envoie.

export const DRAFT_ID = '00000000-0000-4000-b000-000000000001'
const KEPT_ID = '00000000-0000-4000-9000-000000000099'

export const draftOf = (id: string) => `/recettes/brouillon/${id}`

const amount = (value: number) => ({ value, low: value, high: value })

/** Les valeurs d'une part, telles que le serveur les calcule. */
export const valuesOf = (kcal: number): ServingValues => ({
  grams: amount(380),
  kcal: amount(kcal),
  protein_g: amount(24),
  carb_g: amount(41),
  fat_g: amount(19),
  fiber_g: amount(6),
  salt_g: amount(1.4),
})

/** Un gratin lu en entier : rien ne manque, Popote n'a pas de question, ses valeurs sont calculées. */
export const ready = (overrides: Partial<ReadyDraft> = {}): ReadyDraft => ({
  id: DRAFT_ID,
  version: 1,
  source: 'text',
  state: 'ready',
  title: 'Gratin de courgettes',
  servings: 4,
  servings_origin: 'written',
  ingredients: [
    {
      id: 'i1',
      text: '800 g de courgettes',
      quantity: 800,
      unit: 'g',
      counted: true,
      state: 'recognized',
      food: { id: 'a1', name: 'courgette, crue' },
    },
  ],
  steps: [
    {
      id: 's1',
      text: 'Coupe les courgettes en rondelles.',
      nature: 'hands',
      minutes: 10,
      hands_minutes: null,
      time_origin: 'written',
      appliance_type: null,
      temperature_c: null,
      checks: [],
    },
  ],
  values: valuesOf(460),
  values_unknown: null,
  questions: [],
  missing: [],
  parts: [],
  without_steps: false,
  ...overrides,
})

/** Ce qu'un envoi à l'API portait : le corps JSON, ou les champs d'un formulaire (les photos y sont comptées). */
export interface Sent {
  path: string
  body: unknown
}

async function bodyOf(request: Request): Promise<unknown> {
  if (!request.headers.get('Content-Type')?.startsWith('multipart/form-data')) return request.json()
  const form = await request.formData()
  return { id: form.get('id'), photos: form.getAll('photo').length }
}

/**
 * La fausse API de l'ajout : `read` répond à la lecture (le brouillon `DRAFT_ID` par défaut), `invent` à l'invention ; le brouillon
 * montre `shown`, puis, à chaque réponse à une question, le suivant de `afterAnswers`. Garder le range. `sent` garde tout ce qui est
 * parti, dans l'ordre.
 */
export function recipeAdding({
  shown,
  afterAnswers = [],
  read = () => fresh({ draft_id: DRAFT_ID }, { status: 201 }),
  invent = () => fresh({ draft_id: DRAFT_ID, to_buy: [], allergy_notice: null }, { status: 201 }),
}: {
  shown: Draft
  afterAnswers?: Draft[]
  read?: (count: number) => Response
  invent?: (count: number) => Response
}) {
  const sent: Sent[] = []
  let draft = shown
  const note = async (request: Request) => {
    const body = await bodyOf(request)
    sent.push({ path: new URL(request.url).pathname, body })
    return body
  }
  const count = (path: string) => sent.filter((each) => each.path.endsWith(path)).length

  const handlers: RequestHandler[] = [
    http.post(`${API}/recipe-readings`, async ({ request }) => {
      await note(request)
      return read(count('/recipe-readings'))
    }),
    http.post(`${API}/recipe-inventions`, async ({ request }) => {
      await note(request)
      return invent(count('/recipe-inventions'))
    }),
    http.get(`${API}/recipe-drafts/${DRAFT_ID}`, () => fresh(draft)),
    http.post(`${API}/recipe-drafts/${DRAFT_ID}/answers`, async ({ request }) => {
      await note(request)
      draft = afterAnswers.shift() ?? draft
      return fresh({ id: DRAFT_ID, version: draft.state === 'ready' ? draft.version : 1 })
    }),
    http.post(`${API}/recipe-drafts/${DRAFT_ID}/keeps`, async ({ request }) => {
      await note(request)
      return fresh({ recipe_id: KEPT_ID }, { status: 201 })
    }),
  ]
  return { handlers, sent }
}
