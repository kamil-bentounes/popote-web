import { createFileRoute } from '@tanstack/react-router'
import { NewSessionScreen } from '../cooking/NewSessionScreen'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/cuisiner/nouvelle')({
  // `another` : la personne a déjà répondu « J'en ouvre un autre » au menu ouvert, à l'entrée du monde.
  validateSearch: (search: Record<string, unknown>): { another?: true } => (search.another === true ? { another: true } : {}),
  component: NewSessionScreen,
  head: () => ({ meta: [{ title: navigation.titreNouvelleSession }] }),
  errorComponent: ErreurRoute,
})
