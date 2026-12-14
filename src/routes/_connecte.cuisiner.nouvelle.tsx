import { createFileRoute } from '@tanstack/react-router'
import { isTarget } from '../api/ressources/cooking'
import { NewSessionScreen } from '../cooking/NewSessionScreen'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'
import { isDay } from '../week/days'

interface NewSessionSearch {
  another?: true
  jour?: string
  parts?: number
}

export const Route = createFileRoute('/_connecte/cuisiner/nouvelle')({
  // `another` : la personne a déjà répondu « J'en ouvre un autre » au menu ouvert, à l'entrée du monde. `jour` et `parts` : ce qu'elle
  // a dit à Popote avant « C'est parti ». Mal formés, ils valent `undefined`, et non rien : la recherche brute passerait.
  validateSearch: (search: Record<string, unknown>): NewSessionSearch => ({
    another: search.another === true ? true : undefined,
    jour: typeof search.jour === 'string' && isDay(search.jour) ? search.jour : undefined,
    parts: isTarget(search.parts) ? search.parts : undefined,
  }),
  component: NewSessionScreen,
  head: () => ({ meta: [{ title: navigation.titreNouvelleSession }] }),
  errorComponent: ErreurRoute,
})
