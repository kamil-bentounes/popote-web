import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { ErreurApi, ErreurReseau } from '../../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../../api/idempotence'
import { reessaie } from '../../api/reprises'
import { fetchFreshSetup, patchDraft, postSeat, putIncome, setupOptions, StaleDraft, type Setup, type SetupStep } from '../../api/ressources/budget-setup'
import { useEnLigne } from '../../etats/reseau'

/** Une écriture dans le brouillon. Celles qui portent une clé la gardent d'un essai à l'autre : « Réessayer » rejoue la même. */
export type DraftWrite =
  | { kind: 'income'; seatId: string; cents: number }
  | { kind: 'step'; step: SetupStep; theme: number | null; key: CleIdempotence }
  | { kind: 'seat'; id: string; name: string; key: CleIdempotence }

/** Ce qu'une écriture change : un revenu (par place), l'étape, le nom de l'autre. Chacun a son propre sort à l'écran. */
export type WriteTarget = { kind: 'income'; seatId: string } | { kind: 'step' } | { kind: 'seat' }

/**
 * Une écriture pas encore notée (spec du monde Budget, § 18 ; spec « Aujourd'hui », § 5), les cas jamais confondus : `checking` relit
 * le brouillon après des reprises sans réponse, `uncertain` ne l'y a pas trouvée, `unverified` n'a pas pu relire, `refused` a reçu
 * une erreur de l'API. `invalid` est un refus du contenu (`422`) : le champ le dit, rejouer n'y changerait rien.
 */
export type Failure = { status: 'checking' | 'uncertain' | 'unverified' | 'refused' | 'invalid'; write: DraftWrite }
type DraftPatch = (setup: Setup) => Setup

/** Vrai si le brouillon porte déjà ce que l'écriture voulait y mettre. */
export function holds(setup: Setup, write: DraftWrite): boolean {
  switch (write.kind) {
    case 'income':
      return setup.places.some((place) => place.id === write.seatId && place.income?.amount_cents === write.cents)
    case 'step':
      return setup.step === write.step && setup.theme === write.theme
    case 'seat':
      return setup.places.some((place) => !place.is_me && place.display_name === write.name)
  }
}

const sameTarget = (first: WriteTarget, second: WriteTarget) =>
  first.kind === second.kind && (first.kind !== 'income' || (second.kind === 'income' && first.seatId === second.seatId))

// Le même contenu vers la même cible, clé mise à part : un « Entrée » puis la sortie du champ n'envoient qu'une écriture.
export const sameWrite = (first: DraftWrite, second: DraftWrite) =>
  sameTarget(first, second) &&
  ((first.kind === 'income' && second.kind === 'income' && first.cents === second.cents) ||
    (first.kind === 'step' && second.kind === 'step' && first.step === second.step && first.theme === second.theme) ||
    (first.kind === 'seat' && second.kind === 'seat' && first.name === second.name))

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

async function send(write: DraftWrite, planVersion: number): Promise<DraftPatch> {
  switch (write.kind) {
    case 'income': {
      const { seat_id, income, plan_version } = await putIncome(write.seatId, write.cents, planVersion)
      return newer(plan_version, (setup) => ({ ...setup, plan_version, places: setup.places.map((place) => (place.id === seat_id ? { ...place, income } : place)) }))
    }
    case 'step': {
      const { step, theme, plan_version } = await patchDraft({ step: write.step, theme: write.theme }, planVersion, write.key)
      return newer(plan_version, (setup) => ({ ...setup, plan_version, step, theme }))
    }
    case 'seat': {
      // L'API peut rendre une place vide déjà là (après un départ) plutôt que d'en créer une : c'est son identifiant qui compte.
      const { id, slot, display_name, linked } = await postSeat(write.id, write.name, write.key)
      return (setup) =>
        setup.places.some((place) => place.id === id)
          ? { ...setup, places: setup.places.map((place) => (place.id === id ? { ...place, display_name, linked } : place)) }
          : { ...setup, places: [...setup.places, { id, slot, display_name, linked, is_me: false, income: null, income_confirmed: false, share_accepted: false }] }
    }
  }
}

function currentVersion(queryClient: QueryClient): number {
  const setup = queryClient.getQueryData(setupOptions.queryKey)
  if (setup === undefined) throw new Error('une écriture dans le brouillon suit sa lecture')
  return setup.plan_version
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

  // Une lecture en cours, annulée, remettrait son état d'avant APRÈS l'écriture dans le cache : l'annulation s'attend d'abord.
  const store = async (update: (setup: Setup) => Setup) => {
    await queryClient.cancelQueries({ queryKey: setupOptions.queryKey })
    queryClient.setQueryData(setupOptions.queryKey, (setup) => setup && update(setup))
  }

  const fail = (failure: Failure) => setFailures((current) => [...current.filter((other) => !sameTarget(other.write, failure.write)), failure])
  const clear = (write: DraftWrite) => setFailures((current) => current.filter((other) => !sameTarget(other.write, write)))
  const failureOf = (target: WriteTarget) => failures.find((failure) => sameTarget(failure.write, target))

  const written = (write: DraftWrite) => {
    clear(write)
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

  const mutation = useMutation<DraftPatch, Error, DraftWrite>({
    scope: { id: SCOPE },
    retry: reessaie,
    mutationFn: (write) => send(write, currentVersion(queryClient)),
    onSuccess: async (patch, write) => {
      await store(patch)
      written(write)
    },
    // Attendue avant l'écriture suivante (`scope`) : elle partira avec la version que la relecture a rapportée.
    onError: async (error, write) => {
      if (error instanceof StaleDraft) {
        await store(() => error.draft)
        if (holds(error.draft, write)) return written(write)
        setChanged(true)
        setReloads((count) => count + 1)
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

  function start(write: DraftWrite) {
    if (onItsWay(write)) return
    clear(write)
    setChanged(false)
    mutation.mutate(write)
  }

  return {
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
  }
}
