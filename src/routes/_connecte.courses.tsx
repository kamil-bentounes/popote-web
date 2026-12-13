import { createFileRoute } from '@tanstack/react-router'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'
import { SoonScreen } from '../today/SoonScreen'

// La liste de courses du foyer (§ 9) arrive avec ses routes : d'ici là, la bulle et l'étape Courses ne mènent jamais à une erreur.
export const Route = createFileRoute('/_connecte/courses')({
  component: SoonScreen,
  head: () => ({ meta: [{ title: navigation.titreCourses }] }),
  errorComponent: ErreurRoute,
})
