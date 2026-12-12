import { createFileRoute } from '@tanstack/react-router'
import { StepSoon } from '../cooking/SessionScreen'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/cuisiner/session/$id/plan')({
  component: StepSoon,
  head: () => ({ meta: [{ title: navigation.titrePlan }] }),
  errorComponent: ErreurRoute,
})
