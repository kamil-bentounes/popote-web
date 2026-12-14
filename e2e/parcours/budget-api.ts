import type { BrowserContext, Request } from '@playwright/test'
import type { components, paths } from '../../src/api/schema.d.ts'
import { QUIET_POPOTE } from '../aides/popote.ts'

// Ce que les deux mondes du Budget partagent : la forme des réponses (`src/api/schema.d.ts`), les requêtes gardées, et l'aiguillage
// de `/api` vers le monde qui répond, Popote au repos compris.

export type Schemas = components['schemas']
type Method = 'get' | 'put' | 'post' | 'patch'
/** Le corps d'une réponse réussie, tel que le contrat le décrit. */
export type Answer<Path extends keyof paths, Verb extends Method, Status extends 200 | 201 = 200> = paths[Path][Verb] extends {
  responses: { [code in Status]: { content: { 'application/json': infer Json } } }
}
  ? Json
  : never

export interface SeenRequest {
  method: string
  path: string
  body: Record<string, unknown>
}

export interface Reply {
  status: number
  json?: unknown
}

export interface Person {
  id: string
  firstName: string
  email: string
  seatId: string
}

const PROBLEM = 'application/problem+json'
export const euros = (cents: number): Schemas['Montant'] => ({ amount_cents: cents, currency: 'EUR' })
/** Ce qu'une charge pèse par mois, comme `budget_mensualise` dans l'API : au centime supérieur. */
export const monthlyOf = ({ amount, period }: Pick<Schemas['Charge'], 'amount' | 'period'>) => euros(Math.ceil(amount.amount_cents / { month: 1, quarter: 3, year: 12 }[period]))
export const problem = (status: number, code: string, more: object = {}): Reply => ({ status, json: { title: code, status, code, ...more } })

/** Chaque requête vers `/api` est gardée dans `requests`, puis reçoit la réponse du monde (`answer`), chemin sans `/api/v1`. */
export async function serveApi(
  context: BrowserContext,
  requests: SeenRequest[],
  answer: (request: Request, path: string, body: Record<string, unknown>) => Reply,
  quiet: Readonly<Record<string, object>> = QUIET_POPOTE,
) {
  await context.route('**/api/**', async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname.replace('/api/v1', '')
    const body = (request.headers()['content-type']?.startsWith('application/json') ? request.postDataJSON() : {}) as Record<string, unknown>
    requests.push({ method: request.method(), path, body })
    const resting = request.method() === 'GET' ? quiet[`/api/v1${path}`] : undefined
    const { status, json } = resting === undefined ? answer(request, path, body) : { status: 200, json: resting }
    await route.fulfill({ status, contentType: status >= 400 ? PROBLEM : 'application/json', body: json === undefined ? '' : JSON.stringify(json) })
  })
}

/** `GET /me` : Sam, la première personne, est le responsable du foyer. */
export function describe(me: Person, people: readonly [Person, Person]): Answer<'/api/v1/me', 'get'> {
  const other = me === people[0] ? people[1] : people[0]
  return {
    id: me.id,
    email: me.email,
    display_name: me.firstName,
    role: me === people[0] ? 'owner' : 'member',
    household: { id: 'f1', name: 'Foyer de Sam et Léa' },
    other_member_first_name: other.firstName,
    left_household_at: null,
    left_reason: null,
    scheduled_deletion_at: null,
  }
}
