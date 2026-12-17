import { http, HttpResponse } from 'msw'
import type { SetupServer } from 'msw/node'
import type { SessionCost } from '../api/ressources/cooking-cost'
import type { PantryCard } from '../api/ressources/cooking-end'
import type { DurationProposal, StoragePlacement, StoragePreview } from '../api/ressources/cooking-storing'
import { offsetFrom, shiftDay } from '../week/days'
import { API, problem, type fakeCooking, type Write } from './cooking'
import type { fakeDressing } from './dressing'
import { kitchen } from './kitchen'

// Le rangement simulé comme l'API le tient : la proposition lit le dressage du moment (sa version, les barquettes de chacun) ; au frigo,
// `fridgeEach` barquettes par personne et par recette, le reste au congélateur, sauf ce qui ne se congèle pas, que l'avertissement compte
// au frigo. Les places posées (`PUT …/storage-placements`, `If-Match` vérifié) avancent la version du dressage et remplacent la
// proposition tant que le nombre de barquettes de chacun ne change pas. « Tout ranger » range tout ou rien, une fois, et le dressage le
// dit : rejoué sous la même clé de rangement, il rend les mêmes barquettes ; un autre (l'autre téléphone, sous sa clé) est refusé,
// `409 session_deja_rangee` avec ce qui est rangé ; sur un dressage changé, `409 dressage_change`. Cuit il y a plus de deux jours, le
// congélateur n'est plus offert : tout est au frigo, sans avertissement, et un jeton au congélateur est refusé (`422 congeler_trop_tard`).
// La fin : la cuisine lue porte son bilan (`REAL_MIN` en cuisine) et ses propositions d'allonger une cuisson, dont la première
// réponse est gardée ; la session porte son coût (`cost`, inconnu sans opération rattachée) ; un pouce levé dit « On aime », baissé
// « Plus jamais ».

/** Le jour de l'API : un dimanche. */
export const TODAY = '2026-11-15'
const DAYS_BACK = 3
const FREEZE_DAYS = 2
/** Le temps passé en cuisine : « 1 h 52 ». */
const REAL_MIN = 112

const daysBack = (day: string) => -offsetFrom(TODAY, day)

const NOTHING_TAKEN: PantryCard = { items: [], uncountable: 0 }
const UNKNOWN_COST: SessionCost = { cents_per_part: null, approximate: false, speakable: false }

interface FakeStoringOptions {
  dressing: ReturnType<typeof fakeDressing>
  cooking: ReturnType<typeof fakeCooking>
  fridgeEach?: number
  notFreezable?: readonly string[]
  /** Les recettes dont on ne sait pas si elles se congèlent : elles restent au frigo, comme celles qui ne se congèlent pas. */
  unknownFreezable?: readonly string[]
  pantry?: PantryCard
  proposals?: readonly DurationProposal[]
  cost?: Omit<SessionCost, 'speakable'>
}

export function fakeStoring(
  server: SetupServer,
  session: string,
  { dressing, cooking, fridgeEach = 1, notFreezable = [], unknownFreezable = [], pantry = NOTHING_TAKEN, proposals = [], cost = UNKNOWN_COST }: FakeStoringOptions,
) {
  const writes: Write[] = []
  /** La réponse gardée pour chaque proposition, sous `recette/rang`. */
  const decisions = new Map<string, boolean>()
  const decisionKey = (recipeId: string, stepRank: number) => `${recipeId}/${stepRank}`
  const previews: (string | null)[] = []
  let stored: { key: string; portionIds: string[] } | null = null
  let loseNextAnswer = false
  let costReads = 0

  let chosen: StoragePlacement[] | null = null
  const fridgeOnly = [...notFreezable, ...unknownFreezable]

  const proposed = (): StoragePlacement[] =>
    dressing.current().recipes.flatMap(({ recipe_id, shares }) =>
      shares.map(({ person_id, grams }) => {
        const fridge = fridgeOnly.includes(recipe_id) ? grams.length : Math.min(grams.length, fridgeEach)
        return { recipe_id, person_id, fridge, freezer: grams.length - fridge }
      }),
    )
  // Chaque barquette une fois : les mêmes recettes et personnes, dans le même ordre, et autant de barquettes pour chacun.
  const rangesEach = (placements: readonly StoragePlacement[], expected: readonly StoragePlacement[]) =>
    placements.length === expected.length &&
    expected.every(
      (each, rank) =>
        placements[rank]?.recipe_id === each.recipe_id &&
        placements[rank].person_id === each.person_id &&
        placements[rank].fridge + placements[rank].freezer === each.fridge + each.freezer,
    )
  const placementsOf = () => {
    const proposal = proposed()
    return chosen !== null && rangesEach(chosen, proposal) ? chosen : proposal
  }
  const etag = () => `"v${dressing.current().version}"`
  const outOfBounds = (day: string) => daysBack(day) < 0 || daysBack(day) > DAYS_BACK

  server.use(
    http.get(`${API}/cooking-sessions/${session}/storage-preview`, ({ request }) => {
      const asked = new URL(request.url).searchParams.get('cooked_on')
      previews.push(asked)
      const cookedOn = asked ?? TODAY
      if (outOfBounds(cookedOn)) return problem(422, 'cuit_le_invalide')
      const unweighed = dressing.current().recipes.filter((recipe) => recipe.shares.length === 0)
      if (unweighed.length > 0) return problem(409, 'pesee_requise', { recipe_ids: unweighed.map((recipe) => recipe.recipe_id) })
      const freezerOffered = daysBack(cookedOn) <= FREEZE_DAYS
      const placements = freezerOffered
        ? placementsOf()
        : proposed().map((each) => ({ ...each, fridge: each.fridge + each.freezer, freezer: 0 }))
      const until = shiftDay(cookedOn, 3)
      const preview: StoragePreview = {
        version: dressing.current().version,
        cooked_on: cookedOn,
        to_eat_before: { fridge: until, freezer: shiftDay(cookedOn, 89) },
        freezer_offered: freezerOffered,
        placements,
        warnings: (freezerOffered ? fridgeOnly : [])
          .map((recipe_id) => ({
            kind: 'not_freezable' as const,
            recipe_id,
            known: notFreezable.includes(recipe_id),
            count: placements.filter((each) => each.recipe_id === recipe_id).reduce((sum, each) => sum + each.fridge, 0),
            until,
          }))
          .filter(({ count }) => count > 0),
        pantry,
      }
      return HttpResponse.json(preview)
    }),
    http.put(`${API}/cooking-sessions/${session}/storage-placements`, async ({ request }) => {
      const body = (await request.json()) as { placements: StoragePlacement[] }
      const ifMatch = request.headers.get('If-Match')
      writes.push({ method: 'PUT', path: 'storage-placements', key: request.headers.get('Idempotency-Key'), ifMatch, body })
      if (ifMatch !== etag()) return problem(412, 'precondition_echouee')
      if (!rangesEach(body.placements, proposed())) return problem(422, 'rangement_invalide')
      if (JSON.stringify(body.placements) !== JSON.stringify(placementsOf())) {
        chosen = body.placements
        dressing.advance()
      }
      return HttpResponse.json({ version: dressing.current().version }, { headers: { ETag: etag() } })
    }),
    http.post(`${API}/cooking-sessions/${session}/storages`, async ({ request }) => {
      const body = (await request.json()) as { key: string; dressing_version: number; cooked_on: string; placements: StoragePlacement[] }
      writes.push({ method: 'POST', path: 'storages', key: request.headers.get('Idempotency-Key'), body })
      if (stored?.key === body.key) return HttpResponse.json({ portion_ids: stored.portionIds })
      if (stored !== null) return problem(409, 'session_deja_rangee', { stored: dressing.current().stored })
      if (body.dressing_version !== dressing.current().version)
        return problem(409, 'dressage_change', { dressing: dressing.current(), changed_by: dressing.changedBy() })
      if (outOfBounds(body.cooked_on)) return problem(422, 'cuit_le_invalide')
      if (daysBack(body.cooked_on) > FREEZE_DAYS && body.placements.some(({ freezer }) => freezer > 0))
        return problem(422, 'congeler_trop_tard')
      const expected = placementsOf()
      const once = expected.every(({ recipe_id, person_id, fridge, freezer }) => {
        const sent = body.placements.find((each) => each.recipe_id === recipe_id && each.person_id === person_id)
        return sent !== undefined && sent.fridge + sent.freezer === fridge + freezer
      })
      if (!once || body.placements.length !== expected.length) return problem(422, 'rangement_invalide')
      const count = expected.reduce((sum, each) => sum + each.fridge + each.freezer, 0)
      const portionIds = Array.from({ length: count }, (_, rank) => `00000000-0000-4000-9000-${String(rank).padStart(12, '0')}`)
      stored = { key: body.key, portionIds }
      dressing.store({ portions: count, cooked_on: body.cooked_on, stored_by: null })
      cooking.change(session, { state: 'stored' })
      if (loseNextAnswer) {
        loseNextAnswer = false
        return HttpResponse.error()
      }
      return HttpResponse.json({ portion_ids: stored.portionIds })
    }),
    http.get(`${API}/cooking-sessions/${session}/kitchen`, () =>
      HttpResponse.json({
        ...kitchen({
          session_state: 'stored',
          finished: { real_min: REAL_MIN, planned_min: 105, delta_min: REAL_MIN - 105, proposals: [...proposals] },
        }),
        server_now: new Date().toISOString(),
      }),
    ),
    http.get(`${API}/cooking-sessions/${session}/cost`, () => {
      costReads += 1
      return HttpResponse.json({ ...cost, speakable: false } satisfies SessionCost)
    }),
    http.post(`${API}/cooking-sessions/${session}/thumbs`, async ({ request }) => {
      const body = (await request.json()) as { recipe_id: string; kind: 'up' | 'down'; reason: 'never' | 'not_now' | null }
      writes.push({ method: 'POST', path: 'thumbs', key: request.headers.get('Idempotency-Key'), body })
      const preference = body.kind === 'up' ? 'like' : body.reason === 'never' ? 'never' : null
      return HttpResponse.json({ recipe_id: body.recipe_id, preference })
    }),
    http.post(`${API}/cooking-sessions/${session}/duration-proposals`, async ({ request }) => {
      const body = (await request.json()) as { recipe_id: string; step_rank: number; accept: boolean }
      writes.push({ method: 'POST', path: 'duration-proposals', key: request.headers.get('Idempotency-Key'), body })
      const proposal = proposals.find((each) => each.recipe_id === body.recipe_id && each.step_rank === body.step_rank)
      if (proposal === undefined) return problem(404, 'proposition_introuvable')
      const key = decisionKey(body.recipe_id, body.step_rank)
      const earlier = decisions.get(key)
      if (earlier === undefined) decisions.set(key, body.accept)
      const accepted = earlier ?? body.accept
      return HttpResponse.json({
        recipe_id: body.recipe_id,
        step_rank: body.step_rank,
        accepted,
        // « Non » laisse la durée que le plan lisait : celle d'avant les « + 5 min ».
        minutes: accepted ? proposal.new_minutes : proposal.new_minutes - 5,
        outcome: earlier === undefined ? 'applied' : 'already_done',
      })
    }),
  )

  return {
    writes,
    /** Le « Cuit le » de chaque proposition demandée, nul pour aujourd'hui. */
    previews,
    /** Les lectures du coût de la session. */
    costReads: () => costReads,
    /** Les barquettes rangées, une seule fois, ou `null`. */
    stored: () => stored?.portionIds ?? null,
    /** Le prochain rangement se fait, mais sa réponse se perd en route. */
    loseNextAnswer: () => {
      loseNextAnswer = true
    },
    /** L'autre téléphone a déjà répondu à la proposition. */
    answerElsewhere: ({ recipe_id, step_rank }: DurationProposal, accept: boolean) => {
      decisions.set(decisionKey(recipe_id, step_rank), accept)
    },
    /** L'autre téléphone a déjà tout rangé, cuit le jour dit, sous la main de `by` (nul : soi, d'un autre appareil). */
    storeElsewhere: ({ by = 'Léa', cookedOn = TODAY }: { by?: string | null; cookedOn?: string } = {}) => {
      const count = placementsOf().reduce((sum, { fridge, freezer }) => sum + fridge + freezer, 0)
      const portionIds = Array.from({ length: count }, () => crypto.randomUUID())
      stored = { key: crypto.randomUUID(), portionIds }
      dressing.store({ portions: portionIds.length, cooked_on: cookedOn, stored_by: by })
      cooking.change(session, { state: 'stored' })
    },
  }
}
