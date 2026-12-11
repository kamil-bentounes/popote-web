import { createFileRoute } from '@tanstack/react-router'
import { ErreurRoute } from '../etats/ErreurRoute'
import { budget } from '../textes/budget'

// Provisoire : la mise en place du budget (G2) remplacera cette page.
export const Route = createFileRoute('/_connecte/budget/poser')({
  component: () => (
    <>
      <h1>{budget.setupHeading}</h1>
      <p>{budget.setupPending}</p>
    </>
  ),
  head: () => ({ meta: [{ title: budget.setupTitle }] }),
  errorComponent: ErreurRoute,
})
