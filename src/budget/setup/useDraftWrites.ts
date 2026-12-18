import { useMutation, useMutationState, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { ErreurApi, ErreurReseau } from '../../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../../api/idempotence'
import { reessaie } from '../../api/reprises'
import { budgetOptions } from '../../api/ressources/budget'
import { proposalOptions } from '../../api/ressources/budget-proposals'
import {
  deleteCharge,
  fetchFreshSetup,
  moveCharge,
  patchCharge,
  patchDraft,
  postCharge,
  postSeat,
  postValidation,
  putIncome,
  putShare,
  setupOptions,
  shareOptionsOf,
  StaleCharge,
  StaleDraft,
  type Charge,
  type ChargeChange,
  type ChargeSaid,
  type Setup,
  type SetupStep,
  type ShareRule,
} from '../../api/ressources/budget-setup'
import { useEnLigne } from '../../etats/reseau'

/** Une écriture dans le brouillon. Celles qui portent une clé la gardent d'un essai à l'autre : « Réessayer » rejoue la même. */
export type DraftWrite =
  | { kind: 'income'; seatId: string; cents: number }
  | { kind: 'step'; step: SetupStep; theme: number | null; key: CleIdempotence }
  | { kind: 'seat'; id: string; name: string; key: CleIdempotence }
  | { kind: 'charge'; charge: ChargeSaid; key: CleIdempotence }
  | { kind: 'charge-change'; id: string; change: ChargeChange; key: CleIdempotence }
  | { kind: 'charge-remove'; id: string }
  // Une charge qui change de mains : l'API pose la neuve et retire l'ancienne d'un bloc.
  | { kind: 'charge-move'; id: string; charge: ChargeSaid; key: CleIdempotence }
  // La règle, à la version des parts affichées (`planVersion`) : les montants validés sont ceux qu'on a lus. `customBps` : « Autre ».
  | { kind: 'share'; rule: ShareRule; customBps: number | null; planVersion: number }
  // La pose, à la version que la règle a laissée.
  | { kind: 'validate'; planVersion: number; key: CleIdempotence }

/**
 * Ce qu'une écriture change : un revenu (par place), l'étape, le nom de l'autre, une charge (celle qu'on pose, corrige, déplace ou
 * retire), le partage (la règle puis la pose, un seul geste). Chacun a son propre sort à l'écran.
 */
export type WriteTarget = { kind: 'income'; seatId: string } | { kind: 'step' } | { kind: 'seat' } | { kind: 'charge'; id: string } | { kind: 'share' }

type ChargeWrite = Extract<DraftWrite, { kind: `charge${string}` }>
const isChargeWrite = (write: DraftWrite): write is ChargeWrite => write.kind.startsWith('charge')

function targetOf(write: DraftWrite | WriteTarget): WriteTarget {
  if (write.kind === 'income') return { kind: 'income', seatId: write.seatId }
  if (write.kind === 'step' || write.kind === 'seat' || write.kind === 'share') return { kind: write.kind }
  if (write.kind === 'validate') return { kind: 'share' }
  return { kind: 'charge', id: 'charge' in write ? write.charge.id : write.id }
}

// Celle que l'API reconnaîtrait pour la même (§ 5, « À deux en même temps ») et du même montant : dite par l'autre, c'est la nôtre.
const saysSame = (charge: Charge, said: ChargeSaid) =>
  charge.scope === said.scope &&
  charge.owner_seat_id === (said.owner_seat_id ?? null) &&
  charge.code === (said.code ?? null) &&
  charge.label === said.label &&
  charge.amount.amount_cents === said.amount.amount_cents &&
  charge.period === said.period &&
  charge.due_month === (said.due_month ?? null)

const carries = (charge: Charge, change: ChargeChange) =>
  Object.entries(change).every(([field, value]) =>
    field === 'amount' ? charge.amount.amount_cents === (value as ChargeChange['amount'])?.amount_cents : charge[field as keyof Charge] === value,
  )

/**
 * Une écriture pas encore notée (spec du monde Budget, § 18 ; spec « Aujourd'hui », § 5), les cas jamais confondus : `checking` relit
 * le brouillon après des reprises sans réponse, `uncertain` ne l'y a pas trouvée, `unverified` n'a pas pu relire, `refused` a reçu
 * une erreur de l'API. `invalid` est un refus du contenu (`422`) : le champ le dit, rejouer n'y changerait rien.
 */
export type Failure = { status: 'checking' | 'uncertain' | 'unverified' | 'refused' | 'invalid'; write: DraftWrite }
type DraftPatch = (setup: Setup) => Setup
/**
 * Ce qu'une écriture notée change dans le brouillon lu, la charge qu'elle a posée ou corrigée (l'écran y rend le focus), et la version
 * qu'elle a laissée, quand l'écran en a besoin pour la suite (la pose suit la règle).
 */
type Written = { patch: DraftPatch; charge?: string; version?: number }
/** Ce que l'écran attend d'une écriture notée : la charge posée ou corrigée, la version laissée. Une écriture trouvée déjà faite n'en dit rien. */
type OnWritten = (charge: string | undefined, version?: number) => void

/** Vrai si le brouillon porte déjà ce que l'écriture voulait y mettre. */
export function holds(setup: Setup, write: DraftWrite): boolean {
  switch (write.kind) {
    case 'income':
      return setup.places.some((place) => place.id === write.seatId && place.income?.amount_cents === write.cents)
    case 'step':
      return setup.step === write.step && setup.theme === write.theme
    case 'seat':
      return setup.places.some((place) => !place.is_me && place.display_name === write.name)
    case 'charge':
      return setup.charges.some((charge) => charge.id === write.charge.id || saysSame(charge, write.charge))
    case 'charge-change': {
      const charge = setup.charges.find((other) => other.id === write.id)
      return charge !== undefined && carries(charge, write.change)
    }
    case 'charge-remove':
      return !setup.charges.some((charge) => charge.id === write.id)
    case 'charge-move':
      return !setup.charges.some((charge) => charge.id === write.id) && setup.charges.some((charge) => saysSame(charge, write.charge))
    // Le brouillon ne dit pas la part d'« Autre » : une règle `custom` n'y est jamais sûrement la nôtre.
    case 'share':
      return write.rule !== 'custom' && setup.share_rule === write.rule
    // La pose ne change pas la version : posé à la nôtre, c'est avec la règle qu'on y a mise, et les parts qu'on a lues.
    case 'validate':
      return setup.state === 'posed' && setup.plan_version === write.planVersion
  }
}

const sameTarget = (first: DraftWrite | WriteTarget, second: DraftWrite | WriteTarget) => JSON.stringify(targetOf(first)) === JSON.stringify(targetOf(second))

const incomeOf = (setup: Setup, seatId: string) => setup.places.find((place) => place.id === seatId)?.income?.amount_cents

/**
 * Un revenu refusé parce que le brouillon a avancé ailleurs, sans que ce revenu-là y change : l'autre a dit le sien, ou autre
 * chose. La saisie ne contredit rien, elle repart. La version doit avoir avancé : rejouer sur la même rendrait le même refus. Un
 * budget posé entre-temps ne la reprend pas : un revenu y changé serait une proposition à l'autre (§ 12.1), pas une saisie.
 */
function changedElsewhereOnly(read: Setup, fresh: Setup, write: DraftWrite): boolean {
  return (
    write.kind === 'income' &&
    fresh.state === 'drafting' &&
    fresh.plan_version > read.plan_version &&
    incomeOf(fresh, write.seatId) === incomeOf(read, write.seatId)
  )
}

/** Les charges qu'une écriture touche : celle qu'elle dit, celle qu'elle remplace, celle que l'API a rendue (la même, dite par l'autre). */
const chargesOf = (write: ChargeWrite, written: string | undefined) =>
  [write.kind === 'charge' ? write.charge.id : write.id, write.kind === 'charge-move' ? write.charge.id : undefined, written].filter((id) => id !== undefined)

/**
 * Le brouillon relu après une charge notée porte aussi un changement de l'autre : une autre charge, un revenu. Une charge part sans la
 * version du brouillon : l'API la note sur une vue périmée, et seule cette relecture le dit.
 */
function changedBesides(read: Setup, fresh: Setup, mine: readonly string[]): boolean {
  const others = (setup: Setup) =>
    JSON.stringify([
      setup.charges
        .filter((charge) => !mine.includes(charge.id))
        .map((charge) => `${charge.id}:${charge.version}`)
        .sort(),
      setup.places.map((place) => [place.id, place.income?.amount_cents ?? null]),
    ])
  return others(read) !== others(fresh)
}

// Le contenu d'une écriture de charge, clé mise à part (les champs viennent toujours du même code, dans le même ordre).
const contentOf = (write: ChargeWrite) => JSON.stringify({ ...write, key: undefined })

// Le même contenu vers la même cible, clé mise à part : un « Entrée » puis la sortie du champ n'envoient qu'une écriture.
export const sameWrite = (first: DraftWrite, second: DraftWrite) =>
  sameTarget(first, second) &&
  ((first.kind === 'income' && second.kind === 'income' && first.cents === second.cents) ||
    (first.kind === 'step' && second.kind === 'step' && first.step === second.step && first.theme === second.theme) ||
    (first.kind === 'seat' && second.kind === 'seat' && first.name === second.name) ||
    (first.kind === 'share' && second.kind === 'share' && first.rule === second.rule && first.customBps === second.customBps && first.planVersion === second.planVersion) ||
    (first.kind === 'validate' && second.kind === 'validate' && first.planVersion === second.planVersion) ||
    (isChargeWrite(first) && isChargeWrite(second) && contentOf(first) === contentOf(second)))

const SCOPE = 'budget-draft'
export const STEP: WriteTarget = { kind: 'step' }
export const SHARE: WriteTarget = { kind: 'share' }

/** Les revenus dits, à tous les deux : le brouillon passe au premier thème des charges (§ 5.1, « Noté ! »). */
function advanceFrom(setup: Setup | undefined): DraftWrite | null {
  if (setup?.state !== 'drafting' || (setup.step !== null && setup.step !== 'incomes')) return null
  if (setup.places.length !== 2 || setup.places.some((place) => place.income === null)) return null
  return { kind: 'step', step: 'charges', theme: 1, key: nouvelleCle() }
}

// Un patch ne remonte jamais le temps : un brouillon relu entre-temps, plus récent, porte déjà l'écriture.
const newer = (version: number, patch: DraftPatch): DraftPatch => (setup) => (setup.plan_version >= version ? setup : patch(setup))

// Les charges ne portent pas la version du brouillon mais chacune la sienne : la même garde, charge par charge.
const upsert = (charge: Charge): DraftPatch => (setup) => {
  const known = setup.charges.find((other) => other.id === charge.id)
  if (known && known.version >= charge.version) return setup
  return { ...setup, charges: known ? setup.charges.map((other) => (other.id === charge.id ? charge : other)) : [...setup.charges, charge] }
}
const without = (id: string): DraftPatch => (setup) => ({ ...setup, charges: setup.charges.filter((charge) => charge.id !== id) })

// Une réponse d'écriture porte aussi l'issue (créée, déjà là, une proposition) : seule la charge entre dans le brouillon.
const chargeOf = ({ id, scope, owner_seat_id, label, code, theme, amount, monthly, period, due_month, nature, version }: Charge): Charge => ({
  id,
  scope,
  owner_seat_id,
  label,
  code,
  theme,
  amount,
  monthly,
  period,
  due_month,
  nature,
  version,
})

/** La charge retirée, y compris par un essai précédent dont la réponse s'est perdue (`404`) : c'est fait. */
async function remove(id: string, version: number) {
  try {
    await deleteCharge(id, version)
  } catch (error) {
    if (!(error instanceof StaleCharge && error.current === null)) throw error
  }
}

async function send(write: DraftWrite, setup: Setup): Promise<Written> {
  switch (write.kind) {
    case 'income': {
      const { seat_id, income, plan_version } = await putIncome(write.seatId, write.cents, setup.plan_version)
      return { patch: newer(plan_version, (draft) => ({ ...draft, plan_version, places: draft.places.map((place) => (place.id === seat_id ? { ...place, income } : place)) })) }
    }
    case 'step': {
      // L'étape ne change pas la version du brouillon (elle ne change aucun virement) : `newer` ne peut pas la dater. Notée par
      // l'API, elle est la plus récente ; une relecture d'avant l'écriture porte encore l'ancienne.
      const { step, theme } = await patchDraft({ step: write.step, theme: write.theme }, setup.plan_version, write.key)
      return { patch: (draft) => ({ ...draft, step, theme }) }
    }
    case 'seat': {
      // L'API peut rendre une place vide déjà là (après un départ) plutôt que d'en créer une : c'est son identifiant qui compte.
      // Qui nomme l'autre est seul au foyer, donc l'auteur du brouillon (l'API le donne à qui reste) : ce revenu, c'est à lui de le dire.
      const { id, slot, display_name, linked } = await postSeat(write.id, write.name, write.key)
      return {
        patch: (draft) =>
          draft.places.some((place) => place.id === id)
            ? { ...draft, places: draft.places.map((place) => (place.id === id ? { ...place, display_name, linked } : place)) }
            : { ...draft, places: [...draft.places, { id, slot, display_name, linked, is_me: false, color_slot: null, income: null, income_confirmed: false, income_editable: true, share_accepted: false }] },
      }
    }
    case 'charge': {
      // Déjà dite par l'autre (`already_exists`) : l'API rend la sienne, avec son identifiant.
      const posted = chargeOf(await postCharge(write.charge, write.key))
      return { patch: upsert(posted), charge: posted.id }
    }
    case 'charge-change': {
      const changed = chargeOf(await patchCharge(write.id, write.change, versionOf(setup, write.id), write.key))
      return { patch: upsert(changed), charge: changed.id }
    }
    case 'charge-remove': {
      const known = setup.charges.find((charge) => charge.id === write.id)
      if (known) await remove(write.id, known.version)
      return { patch: without(write.id) }
    }
    case 'charge-move': {
      const moved = chargeOf(await moveCharge(write.id, write.charge, versionOf(setup, write.id), write.key))
      return { patch: (draft) => upsert(moved)(without(write.id)(draft)), charge: moved.id }
    }
    case 'share': {
      const { share_rule, plan_version } = await putShare(write.rule, write.customBps, write.planVersion)
      return { patch: newer(plan_version, (draft) => ({ ...draft, plan_version, share_rule })), version: plan_version }
    }
    case 'validate': {
      // La pose ne change pas la version : le patch ne peut pas se garder par elle, mais un budget posé le reste.
      await postValidation(write.planVersion, write.key)
      return {
        patch: (draft) => ({
          ...draft,
          state: 'posed',
          places: draft.places.map((place) => (place.is_me ? { ...place, income_confirmed: true, share_accepted: true } : place)),
        }),
      }
    }
  }
}

// Une charge absente du brouillon lu a été retirée ailleurs : la corriger rendrait `404`, l'écran recharge sans l'envoyer.
function versionOf(setup: Setup, id: string): number {
  const charge = setup.charges.find((other) => other.id === id)
  if (charge === undefined) throw new StaleCharge(id, null)
  return charge.version
}

/**
 * Sur un budget posé, une charge à deux changée est une proposition à l'autre (spec du monde Budget, § 12.1), ou refusée parce qu'une
 * autre attend (`409 proposition_en_cours`) ou que l'autre vient de la changer (`412`, `409 plan_perime`) ; et l'état du budget suit
 * le plan. La proposition et l'état se relisent.
 */
async function rereadPosed(queryClient: QueryClient) {
  if (queryClient.getQueryData(setupOptions.queryKey)?.state !== 'posed') return
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: proposalOptions.queryKey }),
    queryClient.invalidateQueries({ queryKey: budgetOptions.queryKey, exact: true }),
  ])
}

function currentSetup(queryClient: QueryClient): Setup {
  const setup = queryClient.getQueryData(setupOptions.queryKey)
  if (setup === undefined) throw new Error('une écriture dans le brouillon suit sa lecture')
  return setup
}

/**
 * Les écritures dans le brouillon, une à la fois (`scope`) : chacune part avec la version que la précédente a laissée, lue au moment
 * de partir, jamais celle d'avant une relecture. Le résultat d'une écriture se pose dans le brouillon lu, sans relecture qui
 * pourrait rendre une version d'avant l'écriture suivante. Une version périmée (`409 plan_perime`) rend le brouillon à jour : il
 * remplace l'écran, et Popote le dit, sauf s'il porte déjà la saisie (c'était un envoi qu'on croyait perdu) ; un récapitulatif
 * validé ailleurs après un changement n'est pas celui qu'on a lu : il se relit.
 */
export function useDraftWrites() {
  const queryClient = useQueryClient()
  const online = useEnLigne()
  // Une par cible : réussir le revenu de Léa ne dit rien de celui de Sam, resté à reprendre.
  const [failures, setFailures] = useState<readonly Failure[]>([])
  const [changed, setChanged] = useState(false)
  // Le récapitulatif validé ici ne l'était plus : l'autre l'a changé puis validé. Il se relit, à jour, avant le partage (§ 5).
  const [summaryOutdated, setSummaryOutdated] = useState(false)
  // Chaque rechargement après une écriture périmée : les champs y reprennent la valeur du brouillon, même inchangée.
  const [reloads, setReloads] = useState(0)
  // Le moment où une charge a changé dans le brouillon lu : les compteurs, que seule l'API calcule, datent d'avant jusqu'à sa relecture.
  const [chargesChangedAt, setChargesChangedAt] = useState(0)
  // Ce que l'écran attend d'une écriture notée (fermer la ligne d'une charge), gardé avec elle d'un essai à l'autre.
  const listeners = useRef(new Map<DraftWrite, OnWritten>())
  // Les écritures en route quand l'écran a tout oublié (`forget`) : leur échec, arrivé après, ne revient pas sur l'écran rouvert.
  const forgotten = useRef(new WeakSet<DraftWrite>())

  // Une lecture en cours, annulée, remettrait son état d'avant APRÈS l'écriture dans le cache : l'annulation s'attend d'abord.
  // Une charge posée ne change pas les compteurs du brouillon lu : il garde l'heure de sa lecture, que seule une relecture avance.
  const store = async (update: (setup: Setup) => Setup, charges = false) => {
    await queryClient.cancelQueries({ queryKey: setupOptions.queryKey })
    const updatedAt = charges ? queryClient.getQueryState(setupOptions.queryKey)?.dataUpdatedAt : undefined
    queryClient.setQueryData(setupOptions.queryKey, (setup) => setup && update(setup), { updatedAt })
    if (charges) setChargesChangedAt(Date.now())
  }

  // Les compteurs « À deux » et « À toi » sont ceux de l'API : après une charge, le brouillon se relit. Ratée, la relecture se refera
  // au retour sur l'écran ; d'ici là, les compteurs disent qu'ils ne sont pas à jour.
  const recount = async () => {
    try {
      return await fetchFreshSetup(queryClient)
    } catch {
      void queryClient.invalidateQueries({ queryKey: setupOptions.queryKey, refetchType: 'none' })
      return undefined
    }
  }

  const fail = (failure: Failure) => {
    if (forgotten.current.has(failure.write)) return
    setFailures((current) => [...current.filter((other) => !sameTarget(other.write, failure.write)), failure])
  }
  const clear = (write: DraftWrite) => setFailures((current) => current.filter((other) => !sameTarget(other.write, write)))
  const failureOf = (target: DraftWrite | WriteTarget) => failures.find((failure) => sameTarget(failure.write, target))

  const written = (write: DraftWrite, charge?: string, version?: number) => {
    clear(write)
    if (write.kind === 'step') setSummaryOutdated(false)
    listeners.current.get(write)?.(charge, version)
    listeners.current.delete(write)
    const next = advanceFrom(queryClient.getQueryData(setupOptions.queryKey))
    if (next) start(next)
  }

  const check = async (write: DraftWrite) => {
    fail({ status: 'checking', write })
    try {
      const setup = await fetchFreshSetup(queryClient)
      if (!holds(setup, write)) return fail({ status: 'uncertain', write })
      written(write)
      if (isChargeWrite(write)) await rereadPosed(queryClient)
    } catch {
      fail({ status: 'unverified', write })
    }
  }

  const reload = () => {
    setChanged(true)
    setReloads((count) => count + 1)
  }

  const mutation = useMutation<Written, Error, DraftWrite>({
    scope: { id: SCOPE },
    retry: reessaie,
    mutationFn: (write) => send(write, currentSetup(queryClient)),
    onSuccess: async ({ patch, charge, version }, write) => {
      const changesCharges = isChargeWrite(write)
      const read = queryClient.getQueryData(setupOptions.queryKey)
      await store(patch, changesCharges)
      // La règle seule ne change aucune part : celles affichées valent pour la version suivante, si rien d'autre n'a changé entre-temps.
      if (write.kind === 'share' && version === write.planVersion + 1) {
        const shown = queryClient.getQueryData(shareOptionsOf(write.planVersion, write.customBps).queryKey)
        if (shown) queryClient.setQueryData(shareOptionsOf(version, write.customBps).queryKey, shown)
      }
      written(write, charge, version)
      if (changesCharges) {
        const fresh = await recount()
        if (read && fresh && changedBesides(read, fresh, chargesOf(write, charge))) reload()
        await rereadPosed(queryClient)
      }
      // Posé, le budget change d'état partout (l'écran Budget, son état) : tout ce qui est lu sous `['budget']` se relit.
      if (write.kind === 'validate') void queryClient.invalidateQueries({ queryKey: ['budget'] })
    },
    // Attendue avant l'écriture suivante (`scope`) : elle partira avec la version que la relecture a rapportée.
    onError: async (error, write) => {
      if (error instanceof StaleDraft) {
        const read = queryClient.getQueryData(setupOptions.queryKey)
        // Levé avant que le brouillon rendu se pose : l'écran qui le voit passer au partage sait déjà qu'il n'y a rien à fêter.
        const outdated = write.kind === 'step' && write.step === 'share' && error.draft.step === 'share' && error.draft.plan_version !== read?.plan_version
        if (outdated) setSummaryOutdated(true)
        await store(() => error.draft)
        await rereadPosed(queryClient)
        if (!outdated && holds(error.draft, write)) return written(write)
        // Elle part derrière celle-ci (`scope`), sur la version rendue : `start` la croirait déjà en route.
        if (read && changedElsewhereOnly(read, error.draft, write)) return void mutation.mutate(write)
        reload()
      } else if (error instanceof StaleCharge) {
        // L'autre l'a changée, retirée, ou dite avec un autre montant : l'écran la montre telle qu'elle est, puis relit tout, et sur un
        // budget posé la proposition que son changement a ouverte.
        const { current } = error
        await store(current ? upsert(current) : without(error.id), true)
        await recount()
        await rereadPosed(queryClient)
        const setup = queryClient.getQueryData(setupOptions.queryKey)
        if (setup && holds(setup, write)) return written(write, current?.id)
        reload()
      } else if (error instanceof ErreurReseau) {
        await check(write)
      } else if (write.kind === 'validate' && error instanceof ErreurApi && error.code === 'budget_deja_pose') {
        // Posé ailleurs, à une autre version : ce ne sont pas les parts qu'on a lues. Relu posé, le budget se montre sur l'écran Budget.
        await queryClient.invalidateQueries({ queryKey: ['budget'] })
      } else {
        if (error instanceof ErreurApi && error.code === 'proposition_en_cours') {
          // L'autre, ou soi depuis un autre onglet, vient de proposer : le plan porte déjà son changement (0166), la liste le relit.
          await recount()
          await rereadPosed(queryClient)
        }
        fail({ status: error instanceof ErreurApi && error.status === 422 ? 'invalid' : 'refused', write })
      }
    },
  })

  const onItsWay = (write: DraftWrite) =>
    queryClient
      .getMutationCache()
      .findAll({ status: 'pending', predicate: (other) => other.options.scope?.id === SCOPE })
      .some((other) => other.state.variables !== undefined && sameWrite(other.state.variables as DraftWrite, write))

  // Les écritures en route, pour dire qu'un geste est en cours tant que sa suite (la pose après la règle) n'est pas partie.
  const onTheirWay = useMutationState({
    filters: { status: 'pending', predicate: (other) => other.options.scope?.id === SCOPE },
    select: (other) => other.state.variables as DraftWrite,
  })

  function start(write: DraftWrite, onWritten?: OnWritten) {
    if (onWritten) listeners.current.set(write, onWritten)
    if (onItsWay(write)) return
    clear(write)
    setChanged(false)
    mutation.mutate(write)
  }

  return {
    /** `onWritten` : une fois notée, avec la charge que l'API a posée ou corrigée (celle de l'autre, quand elle était déjà dite). */
    write: start,
    /** Une écriture vers cette cible est en route (ou attend son tour). */
    busy: (target: WriteTarget) => onTheirWay.some((write) => sameTarget(write, target)),
    /** Sans rien changer, fait avancer un brouillon complet resté à son étape (une avancée perdue, un autre appareil). */
    advance: () => {
      const next = advanceFrom(queryClient.getQueryData(setupOptions.queryKey))
      const failed = failureOf(STEP)
      // Une avancée qui a échoué se rejoue avec sa clé : une seconde, neuve, la doublerait si la première était passée.
      if (next) start(failed && sameWrite(failed.write, next) ? failed.write : next)
    },
    // Une écriture en file derrière une autre est aussi « en pause » : seule l'absence de réseau fait dire « En attente. ».
    pending: mutation.isPaused && !online,
    failureOf,
    retry: (failure: Failure) => start(failure.write),
    verify: (failure: Failure) => void check(failure.write),
    changed,
    /** Le brouillon est au partage, mais le récapitulatif qu'on a validé ici n'était plus le sien : il se revalide d'abord. */
    summaryOutdated,
    reloads,
    chargesChangedAt,
    /**
     * Une liste rouverte repart de ce qui est posé : ni l'échec d'avant, dont « Réessayer » renverrait une saisie que l'autre a pu
     * changer depuis, ni ce que l'autre avait changé alors.
     */
    forget: () => {
      for (const write of onTheirWay) forgotten.current.add(write)
      listeners.current.clear()
      setFailures([])
      setChanged(false)
      setSummaryOutdated(false)
    },
  }
}
