import { createFileRoute } from '@tanstack/react-router'
import { ErreurRoute } from '../etats/ErreurRoute'
import { KnowledgeScreen } from '../settings/popote/KnowledgeScreen'
import { navigation } from '../textes/navigation'

// `popote_` : la page n'est pas dessinée dans « Popote et moi », elle la remplace.
export const Route = createFileRoute('/_connecte/reglages/popote_/savoir')({
  component: KnowledgeScreen,
  head: () => ({ meta: [{ title: navigation.titreSavoir }] }),
  errorComponent: ErreurRoute,
})
