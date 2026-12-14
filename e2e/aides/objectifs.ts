import type { components } from '../../src/api/schema.d.ts'

/** `GET /me/goals` d'une personne qui n'a encore rien réglé : la bienvenue lui propose ses objectifs (spec « Entrer », § 4.8). */
export const NO_GOALS: components['schemas']['MyGoals'] = {
  bounds: { energy_kcal: { min: 1200, max: 4000, step: 50 }, protein_g: { min: 40, max: 250, step: 5 } },
  current: null,
  pending: null,
  latest: null,
  per_meal: null,
  first_time: true,
  effective_from_next: '2026-11-13',
  version: 'v0',
}
