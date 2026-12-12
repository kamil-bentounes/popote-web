import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { RetentionItem } from '../../api/ressources/data-retention'
import { creeRouteur } from '../../router'
import { settings } from '../../textes/settings'
import { verifieAxe } from '../../test/axe'
import { MotionProvider } from '../../ui/MotionProvider'
import { describeRetention } from './retention'

const textes = settings.data

// Le routeur réel, l'arbre de routes réel et le client réel : seul le réseau est simulé.
const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
afterEach(() => serveur.resetHandlers())
afterAll(() => serveur.close())

const API = 'http://localhost:3000/api/v1'
const PROBLEME = { 'Content-Type': 'application/problem+json' }
const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Sam et Léa' } }

const item = (thing: string, unit: string, value: number | null, onDeletion: string, inBackupsDays: number | null) =>
  ({ thing, duration: { unit, value }, on_account_deletion: onDeletion, in_backups_days: inBackupsDays }) as RetentionItem

const REPAS = item('meals_and_settings', 'until_account_deletion', null, 'erased_now', 30)
const FIL = item('popote_thread', 'days', 30, 'erased_now', 30)
const BANQUE = item('bank_operations', 'months', 12, 'stays_with_household', 30)
const IMAGES = item('bug_report_images', 'until_closed_plus_days', 0, 'erased_now', null)

function api({ registre = (): Response => HttpResponse.json({ items: [REPAS, FIL, BANQUE] }), moi = SAM as object } = {}) {
  const lectures = { registre: 0 }
  serveur.use(
    http.get(`${API}/me`, () => HttpResponse.json(moi)),
    http.get(`${API}/me/data-retention`, () => {
      lectures.registre += 1
      return registre()
    }),
  )
  return lectures
}

function monte(adresse = '/reglages/donnees') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: [adresse] }) })
  const rendu = render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <MotionProvider>
          <RouterProvider router={routeur} />
        </MotionProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
  return { ...rendu, routeur }
}

const titre = () => screen.findByRole('heading', { name: settings.lines.data, level: 1 })
const garde = () => screen.getByRole('region', { name: textes.kept })
// Ce qu'une cellule dit au lecteur d'écran : sans le rappel de sa colonne, qui n'est là que pour l'œil.
const lu = (cellule: HTMLElement) =>
  [...cellule.childNodes].filter((noeud) => !(noeud instanceof HTMLElement && noeud.getAttribute('aria-hidden') === 'true')).map((noeud) => noeud.textContent).join('')
const lignes = () =>
  within(screen.getByRole('table', { name: textes.kept }))
    .getAllByRole('row')
    .slice(1)
    .map((ligne) => [...within(ligne).getAllByRole('rowheader'), ...within(ligne).getAllByRole('cell')].map(lu))

describe('une chose gardée, en phrases', () => {
  it('dit la durée et la suite du code que rend l’API, accordées au nom', () => {
    expect(describeRetention(REPAS)).toEqual({
      thing: 'meals_and_settings',
      name: 'Tes repas notés, tes réglages',
      duration: 'jusqu’à la suppression de ton compte',
      onDeletion: 'effacés tout de suite, puis des sauvegardes sous 30 jours',
    })
    expect(describeRetention(FIL)).toMatchObject({ duration: '30 jours', onDeletion: 'effacé tout de suite, puis des sauvegardes sous 30 jours' })
    expect(describeRetention(BANQUE)).toMatchObject({ duration: '1 an', onDeletion: 'restent au foyer' })
    expect(describeRetention(IMAGES)).toMatchObject({ duration: 'jusqu’à «\u00a0Réparé\u00a0» ou «\u00a0Fermé\u00a0»', onDeletion: 'effacées tout de suite' })
    expect(describeRetention(item('closed_bug_report_texts', 'until_closed_plus_days', 90, 'erased_now', 30))).toMatchObject({ duration: '90 jours après la clôture' })
    expect(describeRetention(item('photos_read', 'until_read_end', null, 'not_applicable', null))).toMatchObject({
      duration: 'effacées à la fin de la lecture',
      onDeletion: 'sans objet',
    })
    expect(describeRetention(item('usage_counter', 'months', 13, 'anonymised', 30))).toMatchObject({ duration: '13 mois', onDeletion: 'rendu anonyme tout de suite' })
    expect(describeRetention(item('household_data', 'while_household_exists', null, 'anonymised', 30))).toMatchObject({
      duration: 'tant que le foyer existe',
      onDeletion: 'rendus anonymes tout de suite',
    })
    expect(describeRetention(item('signed_in_device', 'days', 1, 'stays_with_household', 30))).toMatchObject({ duration: '1 jour', onDeletion: 'reste au foyer' })
    expect(describeRetention(item('model_call_log', 'months', 24, 'erased_now', 30))).toMatchObject({ duration: '2 ans' })
  })

  it('un nombre aux limites : 0 et 1 au singulier, des mois nuls ne font pas « 0 an », mille avec son espace', () => {
    expect(describeRetention(item('popote_thread', 'days', 0, 'erased_now', 1))).toMatchObject({
      duration: '0 jour',
      onDeletion: 'effacé tout de suite, puis des sauvegardes sous 1 jour',
    })
    expect(describeRetention(item('usage_counter', 'months', 0, 'anonymised', null))).toMatchObject({ duration: '0 mois' })
    expect(describeRetention(item('closed_bug_report_texts', 'until_closed_plus_days', 1, 'erased_now', null))).toMatchObject({ duration: '1 jour après la clôture' })
    expect(describeRetention(item('signed_in_device', 'days', 1000, 'erased_now', null))).toMatchObject({ duration: '1\u202f000 jours' })
  })

  it.each([
    ['une chose', item('ses_empreintes', 'days', 30, 'erased_now', 30)],
    ['une durée', item('popote_thread', 'weeks', 4, 'erased_now', 30)],
    ['une suite', item('popote_thread', 'days', 30, 'archived', 30)],
    ['un nombre qui manque', item('popote_thread', 'days', null, 'erased_now', 30)],
  ])('%s que l’écran ne sait pas dire : la ligne est laissée de côté plutôt que mal dite', (_, inconnu) => {
    expect(describeRetention(inconnu)).toBeNull()
  })

  it('aucune durée n’est écrite dans les textes de l’écran : elles viennent toutes de l’API (critère 19)', () => {
    // Les phrases fixes, sans les fonctions qui mettent en mots un nombre rendu par l'API.
    expect(JSON.stringify(textes)).not.toMatch(/\d/)
  })
})

describe('« Mes données » (§ 11)', () => {
  it('rend le tableau de l’API, dans son ordre, avec ses trois colonnes', async () => {
    api()
    const { container } = monte()
    expect(await titre()).toBeVisible()
    expect(screen.getByText(textes.intro.strong)).toBeVisible()
    await within(garde()).findByRole('table', { name: textes.kept })
    expect(screen.getAllByRole('columnheader').map((entete) => entete.textContent)).toEqual([textes.columns.thing, textes.columns.duration, textes.columns.onDeletion])
    expect(lignes()).toEqual([
      ['Tes repas notés, tes réglages', 'jusqu’à la suppression de ton compte', 'effacés tout de suite, puis des sauvegardes sous 30 jours'],
      ['Le fil de ta conversation avec Popote', '30 jours', 'effacé tout de suite, puis des sauvegardes sous 30 jours'],
      ['Les opérations de la banque', '1 an', 'restent au foyer'],
    ])
    await verifieAxe(container)
  })

  it('une durée que l’API change change à l’écran : rien n’y est écrit en dur', async () => {
    api({ registre: () => HttpResponse.json({ items: [item('popote_thread', 'days', 7, 'erased_now', 30)] }) })
    monte()
    await within(await screen.findByRole('region', { name: textes.kept })).findByRole('table')
    expect(lignes()).toEqual([['Le fil de ta conversation avec Popote', '7 jours', 'effacé tout de suite, puis des sauvegardes sous 30 jours']])
  })

  it('une ligne que l’écran ne sait pas dire est laissée de côté, les autres restent', async () => {
    api({ registre: () => HttpResponse.json({ items: [REPAS, item('ses_empreintes', 'days', 30, 'erased_now', 30), BANQUE] }) })
    monte()
    await within(await screen.findByRole('region', { name: textes.kept })).findByRole('table')
    expect(lignes().map(([nom]) => nom)).toEqual(['Tes repas notés, tes réglages', 'Les opérations de la banque'])
  })

  it('une lecture en échec ne montre pas un tableau vide : elle le dit, « Tout effacer » reste, et « Réessayer » relit', async () => {
    let enPanne = true
    const lectures = api({
      registre: () =>
        enPanne
          ? HttpResponse.json({ type: 'x', title: 'Panne', status: 500, detail: '', instance: 'r1', code: 'erreur_interne' }, { status: 500, headers: PROBLEME })
          : HttpResponse.json({ items: [REPAS] }),
    })
    monte()
    await titre()
    expect(await within(garde()).findByText(textes.readFailed)).toBeVisible()
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.getByRole('link', { name: textes.deleteAccount })).toBeVisible()
    enPanne = false
    const avant = lectures.registre
    await userEvent.click(within(garde()).getByRole('button', { name: textes.retry }))
    await within(garde()).findByRole('table')
    expect(lectures.registre).toBe(avant + 1)
    expect(screen.queryByText(textes.readFailed)).toBeNull()
  })

  it('« Supprimer mon compte » mène à la suppression du compte', async () => {
    api()
    monte()
    await titre()
    const tout = screen.getByRole('region', { name: textes.eraseAll })
    expect(within(tout).getByRole('link', { name: textes.deleteAccount })).toHaveAttribute('href', '/compte/supprimer')
  })

  it('sans foyer, la page s’ouvre et lit le registre', async () => {
    const lectures = api({ moi: { ...SAM, household: null } })
    const { routeur } = monte()
    await within(await screen.findByRole('region', { name: textes.kept })).findByRole('table')
    expect(routeur.state.location.pathname).toBe('/reglages/donnees')
    expect(lectures.registre).toBe(1)
  })

  it('le registre se lit pendant l’ouverture de la page, pas après', async () => {
    // Sans foyer, la page des réglages ne lit rien d'autre que la personne.
    const lectures = api({ moi: { ...SAM, household: null } })
    const { routeur } = monte('/reglages')
    await screen.findByRole('heading', { name: settings.title, level: 1 })
    await routeur.preloadRoute({ to: '/reglages/donnees' })
    await waitFor(() => expect(lectures.registre).toBe(1))
  })
})
