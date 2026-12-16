import type { BrowserContext } from '@playwright/test'
import { QUIET_POPOTE } from './popote.ts'

// L'API simulée du parcours « Poser le budget » : la personne connectée, le brouillon de la capture 04 et le catalogue.

export const PROBLEME = 'application/problem+json'
const MOI = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
export const SAM = '00000000-0000-4000-8000-0000000000b1'
export const LEA = '00000000-0000-4000-8000-0000000000b2'
export const euros = (cents: number) => ({ amount_cents: cents, currency: 'EUR' })
const place = (id: string, slot: number, display_name: string, is_me: boolean, cents: number) => ({
  id,
  slot,
  display_name,
  is_me,
  linked: is_me,
  income: euros(cents),
  income_confirmed: false,
  income_editable: true,
  share_accepted: false,
})
const pastille = (code: string, label: string, period = 'month', credit_code: string | null = null) => ({ code, label, period, nature: 'fixed', also_in: [], credit_code })

// Le catalogue tel que le rend l'API (les libellés de `catalogue.py`) ; le premier thème au complet, les autres pour la rangée.
const CATALOGUE = {
  themes: [
    {
      number: 1,
      label: 'Logement',
      pastilles: [
        pastille('rent', 'Loyer ou crédit', 'month', 'home_loan'),
        pastille('electricity', 'Électricité'),
        pastille('gas', 'Gaz'),
        pastille('water', 'Eau', 'quarter'),
        pastille('internet', 'Internet'),
        pastille('home_insurance', 'Assurance habitation'),
        pastille('condo', 'Copropriété', 'quarter'),
        pastille('property_tax', 'Taxe foncière', 'year'),
      ],
    },
    { number: 2, label: 'Crédits', pastilles: [pastille('home_loan', 'Crédit du logement'), pastille('car_loan', 'Crédit auto')] },
    { number: 3, label: 'Voiture et transports', pastilles: [pastille('car_insurance', 'Assurance auto')] },
    { number: 4, label: 'Manger', pastilles: [pastille('groceries', 'Courses')] },
    { number: 5, label: 'Abonnements', pastilles: [pastille('mobile_plan', 'Forfait mobile')] },
    { number: 6, label: 'Santé et loisirs', pastilles: [pastille('health_insurance', 'Mutuelle')] },
    { number: 7, label: 'Enfants et animaux', pastilles: [pastille('pet_food', 'Croquettes')] },
  ],
}

export const charge = (id: string, code: string, label: string, scope: 'shared' | 'seat', owner: string | null, cents: number, theme = 1) => ({
  id,
  scope,
  owner_seat_id: owner,
  label,
  code,
  theme,
  amount: euros(cents),
  monthly: euros(cents),
  period: 'month',
  due_month: null,
  nature: 'fixed',
  version: 1,
})

// Le brouillon de la capture 04 : au logement, des charges déjà cochées, à deux et à chacun.
export const BROUILLON = {
  state: 'drafting',
  plan_version: 5,
  step: 'charges',
  theme: 1,
  month: '2026-12',
  places: [place(SAM, 1, 'Sam', true, 260_000), place(LEA, 2, 'Léa', false, 140_000)],
  charges: [
    charge('00000000-0000-4000-8000-0000000000e1', 'electricity', 'Électricité', 'shared', null, 6_000),
    charge('00000000-0000-4000-8000-0000000000e2', 'internet', 'Internet', 'shared', null, 3_000),
    charge('00000000-0000-4000-8000-0000000000e3', 'home_insurance', 'Assurance habitation', 'seat', LEA, 1_240),
  ],
  totals: { shared: euros(9_000), seats: [{ seat_id: SAM, own: euros(0) }, { seat_id: LEA, own: euros(1_240) }] },
}

export async function simuleLApi(context: BrowserContext, brouillon: object = BROUILLON) {
  await context.route('**/api/**', async (route) => {
    const chemin = new URL(route.request().url()).pathname
    if (chemin === '/api/v1/me') return route.fulfill({ json: MOI })
    if (chemin === '/api/v1/budget/setup') return route.fulfill({ json: brouillon })
    if (chemin === '/api/v1/budget/catalog') return route.fulfill({ json: CATALOGUE })
    if (chemin in QUIET_POPOTE) return route.fulfill({ json: QUIET_POPOTE[chemin] })
    return route.fulfill({ status: 404, contentType: PROBLEME, json: { title: 'x', code: 'introuvable' } })
  })
}
