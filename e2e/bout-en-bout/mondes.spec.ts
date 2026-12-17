import type { Page } from '@playwright/test'
import { expect, test } from '../garde.ts'
import { creeUnFoyer, entreParLeCode, sql, type Personne } from './aides/pile.ts'

/*
 * Un passage par monde contre la vraie API : ouvrir, une écriture par l'écran, puis relire la page rechargée, où rien ne vient plus que
 * de la base. Chaque test a son foyer. Le harnais n'appelle aucun modèle : ce que Cuisiner aurait rangé est posé dans la base.
 */

const LASAGNES = 'Lasagnes aux légumes'

/** Une recette du foyer écrite pour quatre parts ; son identifiant. */
function ecritUneRecette(personne: Personne): string {
  return sql(
    `insert into public.recipe (owner_household_id, origin, visibility, title, yield_servings, created_by)
       values (:'foyer', 'manuelle', 'privee', :'titre', 4, :'personne') returning id;`,
    { foyer: personne.foyer, personne: personne.id, titre: LASAGNES },
  )
}

/** Des parts de lasagnes cuites aujourd'hui, au frigo, bonnes trois jours ; leurs identifiants. */
function rangeDesParts(personne: Personne, nombre: number): string[] {
  return sql(
    `insert into public.portion (household_id, recipe_id, label, grams, kcal, protein_g, fiber_g, carb_g, fat_g, cooked_on, due_on, location)
       select :'foyer', :'recette', :'titre', 340, 480, 31, 5, 40, 15, current_date, current_date + 3, 'frigo'
         from generate_series(1, :nombre) returning id;`,
    { foyer: personne.foyer, recette: ecritUneRecette(personne), titre: LASAGNES, nombre: String(nombre) },
  ).split('\n')
}

/** Ce qu'Aujourd'hui montre en ce moment, selon l'horloge de l'API : son jour et son repas. */
async function momentDeLApi(page: Page): Promise<{ day: string; meal: 'lunch' | 'dinner' }> {
  const reponse = await page.request.get('/api/v1/me/today')
  expect(reponse.status()).toBe(200)
  return (await reponse.json()) as { day: string; meal: 'lunch' | 'dinner' }
}

test('Aujourd’hui : « Mangé » note la part prévue ; relue, la page offre d’annuler le repas et le frigo a une part de moins', async ({ page }) => {
  const sam = creeUnFoyer()
  const [prevue] = rangeDesParts(sam, 2)
  await entreParLeCode(page, sam)
  const { day, meal } = await momentDeLApi(page)
  sql(
    `insert into public.meal_slot (household_id, user_profile_id, day, meal, state, portion_id)
       values (:'foyer', :'personne', :'jour', :'repas', 'prevu', :'part');`,
    { foyer: sam.foyer, personne: sam.id, jour: day, repas: meal === 'lunch' ? 'dejeuner' : 'diner', part: prevue! },
  )
  await page.reload()
  await expect(page.getByRole('link', { name: 'Frigo : 2 parts de lasagnes aux légumes' })).toBeVisible()

  await page.getByRole('button', { name: 'Mangé' }).click()
  await expect(page.getByRole('button', { name: 'Annuler le repas' })).toBeVisible()

  await page.reload()
  await expect(page.getByRole('button', { name: 'Annuler le repas' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Mangé' })).toBeHidden()
  await expect(page.getByRole('link', { name: /^Frigo\s: 1 part de lasagnes aux légumes$/ })).toBeVisible()
})

test('Budget : le revenu de Sam tapé à la première étape est enregistré ; relue, l’étape le montre', async ({ page }) => {
  const sam = creeUnFoyer()
  await entreParLeCode(page, sam)

  await page.getByRole('link', { name: 'Budget : À régler', exact: true }).click()
  await expect(page).toHaveURL(/\/budget\/poser$/)
  const revenu = page.getByRole('textbox', { name: 'Sam gagne' })
  await revenu.fill('2600')
  const enregistre = page.waitForResponse((reponse) => reponse.request().method() === 'PUT' && /\/api\/v1\/budget\/seats\/[^/]+\/income$/.test(reponse.url()))
  await revenu.press('Tab')
  expect((await enregistre).status()).toBe(200)

  await page.reload()
  await expect(page.getByRole('textbox', { name: 'Sam gagne' })).toHaveValue(/^2\s600\s€$/)
})

test('Semaine : une part placée demain midi ; relue, la semaine la montre à ce repas', async ({ page }) => {
  const sam = creeUnFoyer()
  rangeDesParts(sam, 1)
  await entreParLeCode(page, sam)

  await page.getByRole('link', { name: 'Semaine : Rien de prévu' }).click()
  const demain = page.getByRole('region', { name: 'Demain' })
  await demain.getByRole('button', { name: /, midi : rien de prévu$/ }).click()
  await page.getByRole('button', { name: 'Un autre plat' }).click()
  await page.getByRole('button', { name: /^Lasagnes aux légumes/ }).click()
  await expect(demain.getByRole('button', { name: /, midi : Lasagnes aux légumes$/ })).toBeVisible()

  await page.reload()
  await expect(page.getByRole('region', { name: 'Demain' }).getByRole('button', { name: /, midi : Lasagnes aux légumes$/ })).toBeVisible()
})

test('Frigo : « Jeter 1 part » des lasagnes ; relu, le plat n’en a plus qu’une', async ({ page }) => {
  const sam = creeUnFoyer()
  rangeDesParts(sam, 2)
  await entreParLeCode(page, sam)

  await page.getByRole('link', { name: 'Frigo : 2 parts de lasagnes aux légumes' }).click()
  await page.getByRole('link', { name: /^Lasagnes aux légumes, 2 parts/ }).click()
  const fiche = page.getByRole('dialog', { name: LASAGNES })
  await fiche.getByRole('button', { name: 'Jeter' }).click()
  await fiche.getByRole('button', { name: 'Jeter 1 part' }).click()
  await expect(page.getByRole('link', { name: /^Lasagnes aux légumes, 1 part/ })).toBeVisible()

  await page.reload()
  await expect(page.getByRole('link', { name: /^Lasagnes aux légumes, 1 part/ })).toBeVisible()
})

test('Cuisiner : une session ouverte et une recette au menu ; relue, la session a ses parts', async ({ page }) => {
  const sam = creeUnFoyer()
  ecritUneRecette(sam)
  await entreParLeCode(page, sam)

  await page.getByRole('link', { name: /^Cuisiner : / }).click()
  await page.getByRole('button', { name: 'Nouvelle session' }).first().click()
  await page.getByRole('button', { name: 'Je choisis' }).click()
  await expect(page).toHaveURL(/\/cuisiner\/session\/[^/]+\/menu$/)
  await page.getByRole('button', { name: `Ajouter « ${LASAGNES} » au menu` }).click()
  await expect(page.getByText('4 / 10 parts')).toBeVisible()

  await page.reload()
  await expect(page.getByText('4 / 10 parts')).toBeVisible()
})

test('Réglages : le foyer renommé ; relu, les réglages portent le nouveau nom', async ({ page }) => {
  const sam = creeUnFoyer()
  await entreParLeCode(page, sam)

  await page.getByRole('link', { name: 'Réglages' }).click()
  await page.getByRole('link', { name: /^Notre foyer/ }).click()
  await page.getByRole('button', { name: 'Changer le nom' }).click()
  await page.getByRole('textbox', { name: 'Le nom du foyer' }).fill('Les Popotiers')
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Le foyer s’appelle maintenant Les Popotiers.' })).toBeVisible()

  await page.reload()
  await expect(page.getByText('Les Popotiers', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Retour' }).click()
  await expect(page.getByRole('heading', { name: 'Réglages', level: 1 })).toBeVisible()
  await expect(page.getByText('Les Popotiers')).toBeVisible()
})
