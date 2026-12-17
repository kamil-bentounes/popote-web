import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { shareOptionsOf, type Seat, type Setup, type ShareOption, type ShareRule } from '../../api/ressources/budget-setup'
import { budget, type Phrase } from '../../textes/budget'
import { budgetSetup as texts } from '../../textes/budget-setup'

// Les parts d'« Autre » se demandent à l'arrêt des curseurs, pas à chaque pas : un glissé ferait un appel par pour cent.
const SETTLE_MS = 300
const EVEN = 50

export type ShareChoice = ReturnType<typeof useShareChoice>

/**
 * Le choix du partage (spec du monde Budget, § 5.4), gardé par l'écran : Popote en parle dans sa bulle. La règle est celle qu'on
 * touche, sinon celle du brouillon, sinon « Selon les revenus » proposée (aucune quand les deux revenus valent 0, comme B4). Les
 * parts sont celles de l'API pour la règle et les pourcentages affichés ; tant qu'elles n'y sont pas, le calcul est en cours.
 * `savedBps` : la part de la première place déjà posée pour « Autre », où les curseurs s'ouvrent ; sans elle, moitié-moitié.
 */
export function useShareChoice(setup: Setup | undefined, enabled: boolean, savedBps: number | null = null) {
  const saved = savedBps === null ? EVEN : Math.round(savedBps / 100)
  const [picked, setPicked] = useState<ShareRule | null>(null)
  // La part de la première place sur les curseurs, et celle dont les parts sont demandées : la demande attend l'arrêt.
  const [first, setFirst] = useState(saved)
  const [asked, setAsked] = useState(saved)
  useEffect(() => {
    if (first === asked) return
    const timer = setTimeout(() => setAsked(first), SETTLE_MS)
    return () => clearTimeout(timer)
  }, [first, asked])

  const chosen = picked ?? setup?.share_rule ?? null
  // Les curseurs vont de pour cent en pour cent : tant qu'ils sont sur la part posée, elle repart telle quelle, sans arrondi.
  const customBps = chosen === 'custom' ? (savedBps !== null && asked === saved ? savedBps : asked * 100) : null
  const query = useQuery({ ...shareOptionsOf(setup?.plan_version ?? 0, customBps), enabled: enabled && setup !== undefined })
  const incomeAvailable = setup?.places.some((place) => (place.income?.amount_cents ?? 0) > 0) ?? false
  const rule = chosen ?? (incomeAvailable ? 'income' : null)
  return {
    rule,
    /** Personne n'a encore choisi : la règle est celle que Popote propose. */
    proposed: chosen === null,
    incomeAvailable,
    pick: setPicked,
    first,
    setFirst,
    customBps,
    shown: query.data?.rules.find((option) => option.rule === rule && option.available),
    calculating: query.isPending || first !== asked,
    failed: query.isError,
    retry: () => void query.refetch(),
  }
}

export const partOf = (option: ShareOption, place: Seat | undefined) => option.parts.find((part) => part.seat_id === place?.id)

const FULL_SALARY = 100

/**
 * Ce que Popote dit d'« Autre » quand une part dépasse le salaire de quelqu'un (§ 5.4, « Popote le dit sans l'interdire »), à la pose
 * comme dans les réglages ; rien tant que les parts ne sont pas rendues ou qu'aucune ne dépasse. Une part sans revenu ne dépasse aucun
 * salaire : elle est déjà dite « sans revenu ».
 */
export function overSalary(setup: Setup, shown: ShareOption | undefined): Phrase | undefined {
  if (shown === undefined) return undefined
  const effortOf = (isMe: boolean) => partOf(shown, setup.places.find((place) => place.is_me === isMe))?.effort_percent ?? null
  const mine = effortOf(true)
  const theirs = effortOf(false)
  const other = setup.places.find((place) => !place.is_me)?.display_name ?? budget.partnerWithoutName
  const mineOver = mine !== null && mine > FULL_SALARY
  const theirsOver = theirs !== null && theirs > FULL_SALARY
  if (mineOver && theirsOver) return texts.bubble.overSalary.both(mine, other, theirs)
  if (mineOver) return texts.bubble.overSalary.mine(mine)
  if (theirsOver) return texts.bubble.overSalary.theirs(other, theirs)
  return undefined
}
