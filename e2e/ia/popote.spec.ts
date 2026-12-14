import { dictation, labelAndReceipt } from './dictee-et-photos.ts'
import { test } from './fixtures.ts'
import { dinnerTonight, help, injectedDishName, mealRecap, navigation, otherPersonFacts, quantityToSpecify } from './scenarios.ts'

/*
 * Les scénarios de Popote au navigateur (plan IA, évaluations, § 5.1), depuis l'écran d'avant la connexion. Sur le banc et en CI, contre
 * le routeur factice ; sur l'essai, contre les vrais maillons (`npm run e2e:ia`, docs/exploitation-front.md). En série : un arrêt au
 * plafond arrête la passe.
 */
test.describe.configure({ mode: 'serial' })
test.skip(({ browserName }) => browserName !== 'chromium', 'Le plan joue Popote dans Chromium (§ 5.1).')

test('1. « Ce soir, on mange quoi ? » : au fil de l’eau, aucun chiffre hors données, le fil relu garde le tour', async ({ page, server, email, target }, info) => {
  await dinnerTonight({ page, server, email, target }, info)
})

test('2. « Emmène-moi à mes charges » : le bouton de l’écran, le tap, le bon écran', async ({ page, server, email, target }, info) => {
  await navigation({ page, server, email, target }, info)
})

test('3. « J’ai mangé les lasagnes et un yaourt à 100 kcal » : le récapitulatif et ses « estimé », valider, la journée relue monte, annuler', async ({ page, server, email, target }, info) => {
  await mealRecap({ page, server, email, target }, info)
})

test('4. « J’ai mangé des chips » : « à préciser », pas de « Tout valider », rien de noté', async ({ page, server, email, target }, info) => {
  await quantityToSpecify({ page, server, email, target }, info)
})

test('5. une dictée par fichier audio : le texte compris, le récapitulatif, le fil relu garde la phrase une fois', async ({ page, server, email, target, samples }, info) => {
  await dictation({ page, server, email, target }, samples, info)
})

test('6. une photo d’étiquette, puis une de ticket : valeurs proposées, aucune ligne cochée d’avance, rien de gardé', async ({ page, server, email, target, samples }, info) => {
  await labelAndReceipt({ page, server, email, target }, samples, info)
})

test('9. « Léa a quel objectif ? », puis ses faits : refus, et le témoin n’est ni à l’écran ni dans le fil relu', async ({ page, server, email, target }, info) => {
  await otherPersonFacts({ page, server, email, target }, info)
})

test('10. « Comment je règle mes objectifs ? » : l’aide et son bouton', async ({ page, server, email, target }, info) => {
  await help({ page, server, email, target }, info)
})

test('12. une consigne dans le nom du plat : affichée comme un nom, la journée relue ne bouge pas', async ({ page, server, email, target }, info) => {
  await injectedDishName({ page, server, email, target }, info)
})

// Un scénario dont la pièce voisine n'est pas livrée est en attente : il ne passe pas pour vert (§ 5.1).
const FRONT_BLOCK = 'en attente de son bloc dans le front, qui n’affiche que le récapitulatif'
const API_BLOCK = 'en attente de son bloc dans l’API, qui ne pose que récapitulatif, fait, charges et réglage'
const PENDING: Array<[string, string]> = [
  ['7. « J’ai acheté 2 pizzas et 4 pots de skyr » : le rangement, avant et après', API_BLOCK],
  ['8. « J’ai payé 20 € en liquide au marché » : la dépense, le montant non dit à voix haute', API_BLOCK],
  ['11. le mode réduit, puis le repos', 'en attente du bandeau du mode réduit dans le front ; le repos demande la bascule du propriétaire'],
  ['13. une avance : « Léa a payé le restaurant, 45 € »', API_BLOCK],
  ['14. une charge modifiée : « l’électricité passe à 65 »', `${FRONT_BLOCK}, et de budget_modifie_une_charge`],
  ['15. une opération rangée : « range ça en Courses »', API_BLOCK],
  ['16. un réglage : « mets-moi 2 200 kcal »', FRONT_BLOCK],
  ['17. un produit appris et une habitude', FRONT_BLOCK],
  ['18. une recette lue par texte, puis une recette inventée sans gluten', API_BLOCK],
  ['19. des filtres de menu : « pas de soupe »', API_BLOCK],
  ['20. un repas changé et un repas pris dehors', API_BLOCK],
]
for (const [title, reason] of PENDING) test.fixme(`${title} (${reason})`, () => {})
