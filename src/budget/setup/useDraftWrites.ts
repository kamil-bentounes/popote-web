import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { ErreurApi, ErreurReseau } from '../../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../../api/idempotence'
import { reessaie } from '../../api/reprises'
import {
  deleteCharge,
  fetchFreshSetup,
  patchCharge,
  patchDraft,
  postCharge,
  postSeat,
  putIncome,
  setupOptions,
  StaleCharge,
  StaleDraft,
  type Charge,
  type ChargeChange,
  type ChargeSaid,
  type Setup,
  type SetupStep,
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
  // Une charge qui change de mains : l'API ne déplace pas une charge d'une personne à l'autre, elle en pose une neuve puis retire l'ancienne.
  | { kind: 'charge-move'; id: string; charge: ChargeSaid; key: CleIdempotence }

/**
 * Ce qu'une écriture change : un revenu (par place), l'étape, le nom de l'autre, une charge (celle qu'on pose, corrige, déplace ou
 * retire). Chacun a son propre sort à l'écran.
 */
export type WriteTarget = { kind: 'income'; seatId: string } | { kind: 'step' } | { kind: 'seat' } | { kind: 'charge'; id: string }

type ChargeWrite = Extract<DraftWrite, { kind: `charge${string}` }>
const isChargeWrite = (write: DraftWrite): write is ChargeWrite => write.kind.startsWith('charge')

function targetOf(write: DraftWrite | WriteTarget): WriteTarget {
  if (write.kind === 'income') return { kind: 'income', seatId: write.seatId }
  if (write.kind === 'step' || write.kind === 'seat') return { kind: write.kind }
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
/** Ce qu'une écriture notée change dans le brouillon lu, et la charge qu'elle a posée ou corrigée (l'écran y rend le focus). */
type Written = { patch: DraftPatch; charge?: string }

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
  }
}

const sameTarget = (first: DraftWrite | WriteTarget, second: DraftWrite | WriteTarget) => JSON.stringify(targetOf(first)) === JSON.stringify(targetOf(second))

// Le contenu d'une écriture de charge, clé mise à part (les champs viennent toujours du même code, dans le même ordre).
const contentOf = (write: ChargeWrite) => JSON.stringify({ ...write, key: undefined })

// Le même contenu vers la même cible, clé mise à part : un « Entrée » puis la sortie du champ n'envoient qu'une écriture.
export const sameWrite = (first: DraftWrite, second: DraftWrite) =>
  sameTarget(first, second) &&
  ((first.kind === 'income' && second.kind === 'income' && first.cents === second.cents) ||
    (first.kind === 'step' && second.kind === 'step' && first.step === second.step && first.theme === second.theme) ||
    (first.kind === 'seat' && second.kind === 'seat' && first.name === second.name) ||
    (isChargeWrite(first) && isChargeWrite(second) && contentOf(first) === contentOf(second)))

const SCOPE = 'budget-draft'
export const STEP: WriteTarget = { kind: 'step' }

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
const chargeOf = ({ id, scope, owner_seat_id, label, code, theme, amount, period, due_month, nature, version }: Charge): Charge => ({
  id,
  scope,
  owner_seat_id,
  label,
  code,
  theme,
  amount,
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
      const { step, theme, plan_version } = await patchDraft({ step: write.step, theme: write.theme }, setup.plan_version, write.key)
      return { patch: newer(plan_version, (draft) => ({ ...draft, plan_version, step, theme })) }
    }
    case 'seat': {
      // L'API peut rendre une place vide déjà là (après un départ) plutôt que d'en créer une : c'est son identifiant qui compte.
      const { id, slot, display_name, linked } = await postSeat(write.id, write.name, write.key)
      return {
        patch: (draft) =>
          draft.places.some((place) => place.id === id)
            ? { ...draft, places: draft.places.map((place) => (place.id === id ? { ...place, display_name, linked } : place)) }
            : { ...draft, places: [...draft.places, { id, slot, display_name, linked, is_me: false, income: null, income_confirmed: false, share_accepted: false }] },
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
      // La neuve d'abord : une panne entre les deux laisse deux charges à reprendre, jamais aucune. Rejouée, sa clé ne la double pas.
      const posted = chargeOf(await postCharge(write.charge, write.key))
      const known = setup.charges.find((charge) => charge.id === write.id)
      if (known) await remove(write.id, known.version)
      return { patch: (draft) => upsert(posted)(without(write.id)(draft)), charge: posted.id }
    }
  }
}

// Une charge absente du brouillon lu a été retirée ailleurs : la corriger rendrait `404`, l'écran recharge sans l'envoyer.
function versionOf(setup: Setup, id: string): number {
  const charge = setup.charges.find((other) => other.id === id)
  if (charge === undefined) throw new StaleCharge(id, null)
  return charge.version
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
 * remplace l'écran, et Popote le dit, sauf s'il porte déjà la saisie (c'était un envoi qu'on croyait perdu).
 */
export function useDraftWrites() {
  const queryClient = useQueryClient()
  const online = useEnLigne()
  // Une par cible : réussir le revenu de Léa ne dit rien de celui de Sam, resté à reprendre.
  const [failures, setFailures] = useState<readonly Failure[]>([])
  const [changed, setChanged] = useState(false)
  // Chaque rechargement après une écriture périmée : les champs y reprennent la valeur du brouillon, même inchangée.
  const [reloads, setReloads] = useState(0)
  // Le moment où une charge a changé dans le brouillon lu : les compteurs, que seule l'API calcule, datent d'avant jusqu'à sa relecture.
  const [chargesChangedAt, setChargesChangedAt] = useState(0)
  // Ce que l'écran attend d'une écriture notée (fermer la ligne d'une charge), gardé avec elle d'un essai à l'autre.
  const listeners = useRef(new Map<DraftWrite, (charge: string | undefined) => void>())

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
      await fetchFreshSetup(queryClient)
    } catch {
      void queryClient.invalidateQueries({ queryKey: setupOptions.queryKey, refetchType: 'none' })
    }
  }

  const fail = (failure: Failure) => setFailures((current) => [...current.filter((other) => !sameTarget(other.write, failure.write)), failure])
  const clear = (write: DraftWrite) => setFailures((current) => current.filter((other) => !sameTarget(other.write, write)))
  const failureOf = (target: DraftWrite | WriteTarget) => failures.find((failure) => sameTarget(failure.write, target))

  const written = (write: DraftWrite, charge?: string) => {
    clear(write)
    listeners.current.get(write)?.(charge)
    listeners.current.delete(write)
    const next = advanceFrom(queryClient.getQueryData(setupOptions.queryKey))
    if (next) start(next)
  }

  const check = async (write: DraftWrite) => {
    fail({ status: 'checking', write })
    try {
      const setup = await fetchFreshSetup(queryClient)
      if (holds(setup, write)) written(write)
      else fail({ status: 'uncertain', write })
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
    onSuccess: async ({ patch, charge }, write) => {
      const changesCharges = isChargeWrite(write)
      await store(patch, changesCharges)
      written(write, charge)
      if (changesCharges) await recount()
    },
    // Attendue avant l'écriture suivante (`scope`) : elle partira avec la version que la relecture a rapportée.
    onError: async (error, write) => {
      if (error instanceof StaleDraft) {
        await store(() => error.draft)
        if (holds(error.draft, write)) return written(write)
        reload()
      } else if (error instanceof StaleCharge) {
        // L'autre l'a changée, retirée, ou dite avec un autre montant : l'écran la montre telle qu'elle est, puis relit tout.
        const { current } = error
        await store(current ? upsert(current) : without(error.id), true)
        await recount()
        const setup = queryClient.getQueryData(setupOptions.queryKey)
        if (setup && holds(setup, write)) return written(write, current?.id)
        reload()
      } else if (error instanceof ErreurReseau) {
        await check(write)
      } else {
        fail({ status: error instanceof ErreurApi && error.status === 422 ? 'invalid' : 'refused', write })
      }
    },
  })

  const onItsWay = (write: DraftWrite) =>
    queryClient
      .getMutationCache()
      .findAll({ status: 'pending', predicate: (other) => other.options.scope?.id === SCOPE })
      .some((other) => other.state.variables !== undefined && sameWrite(other.state.variables as DraftWrite, write))

  function start(write: DraftWrite, onWritten?: (charge: string | undefined) => void) {
    if (onWritten) listeners.current.set(write, onWritten)
    if (onItsWay(write)) return
    clear(write)
    setChanged(false)
    mutation.mutate(write)
  }

  return {
    /** `onWritten` : une fois notée, avec la charge que l'API a posée ou corrigée (celle de l'autre, quand elle était déjà dite). */
    write: start,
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
    reloads,
    chargesChangedAt,
  }
}
