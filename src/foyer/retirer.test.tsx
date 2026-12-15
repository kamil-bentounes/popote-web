import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { oublieLaCle } from '../entrer/empreinte'
import { compte } from '../textes/compte'
import { erreurs } from '../textes/erreurs'
import { foyer as textes } from '../textes/foyer'
import { maintien } from '../textes/maintien'
import { navigation } from '../textes/navigation'
import { verifieAxe } from '../test/axe'
import { API, apiDuFoyer, bulle, foyerDe, LEA, LEA_ID, monte, places, refuse, SAM, SAM_ID, SAM_MOI, titre } from '../test/foyer'
import { navigateurAvecCles, OPTIONS_DE_CONNEXION } from '../test/navigateur-cles'
import { DELAI_CONFIRMATION_MS } from '../ui/HoldButton'

// Le routeur réel, l'arbre de routes réel et le client réel : seul le réseau (et le navigateur des clés) est simulé.
const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  serveur.resetHandlers()
  Reflect.deleteProperty(navigator, 'credentials')
  oublieLaCle()
})
afterAll(() => serveur.close())

const ADRESSE = `/foyer/retirer/${LEA_ID}`
const LEA_MOI = { id: LEA_ID, email: 'lea@exemple.fr', display_name: 'Léa', household: { id: 'f1', name: 'Foyer de Sam' }, role: 'member' }
const retiree = () => new HttpResponse(null, { status: 204 })

/**
 * Le foyer de Sam et Léa, vu par `moi` (Sam, responsable, par défaut), et une personne qui prouve par sa clé. Le relevé compte les
 * retraits demandés ; `reponse` remplace celle du retrait. Une fois Léa retirée (`204`, ou `404 membre_introuvable`), le foyer ne la
 * compte plus.
 */
function apiDuRetrait({ moi = SAM_MOI as object, membres = [SAM, LEA], reponse = (): Response | Promise<Response> => retiree() } = {}) {
  const etat = apiDuFoyer(serveur, { moi, foyer: foyerDe(...membres) })
  const vu = { retraits: [] as string[] }
  serveur.use(
    http.post(`${API}/me/passkey-challenges`, () => HttpResponse.json({ options: OPTIONS_DE_CONNEXION })),
    http.post(`${API}/me/reauthentication`, () => new HttpResponse(null, { status: 204 })),
    http.delete(`${API}/household/members/:id`, async ({ params }) => {
      vu.retraits.push(String(params.id))
      const rendue = await reponse()
      if (rendue.ok || rendue.status === 404) etat.foyer = foyerDe(...membres.filter((membre) => membre.id !== params.id))
      return rendue
    }),
  )
  navigateurAvecCles()
  return { etat, vu }
}

const titreDuRetrait = (prenom: string | null = 'Léa') => screen.findByRole('heading', { name: textes.retirerDuFoyerTitre(prenom), level: 1 })
const effets = () => within(screen.getByRole('list')).getAllByRole('listitem')
const lu = (ligne: readonly string[]) => ligne.join('')
const maintenir = (prenom: string | null = 'Léa') => screen.getByRole('button', { name: textes.maintiensPourRetirer(prenom) })

async function prouve(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: compte.prouveQueCEstToi }))
  await screen.findByRole('button', { name: compte.cEstBienToi })
}

/** L'alternative au maintien (WCAG 2.5.1) : deux activations espacées, comme celles d'un lecteur d'écran. */
async function confirme(bouton: HTMLElement) {
  fireEvent.click(bouton)
  await new Promise((fin) => setTimeout(fin, DELAI_CONFIRMATION_MS + 50))
  fireEvent.click(bouton)
}

describe('/foyer : « Retirer du foyer », pour le responsable seulement', () => {
  it('le responsable le voit sous le bloc de l’autre, et lui seul y mène', async () => {
    apiDuRetrait()
    const { routeur, user } = monte()
    await titre()
    const [moi, lea] = places()
    expect(within(moi!).queryByRole('link', { name: textes.retirerDuFoyer })).not.toBeInTheDocument()
    await user.click(within(lea!).getByRole('link', { name: textes.retirerDuFoyer }))
    await titreDuRetrait()
    expect(routeur.state.location.pathname).toBe(ADRESSE)
  })

  it('l’avatar de la personne à retirer a sa couleur du foyer', async () => {
    apiDuRetrait({ membres: [SAM, { ...LEA, color_slot: 5 }] })
    monte(ADRESSE)
    await titreDuRetrait()
    expect(screen.getByLabelText('Léa')).toHaveClass('avatar--orange')
  })

  it('un membre ne voit aucun chemin vers « retirer », et l’adresse tapée le ramène au foyer sans rien demander', async () => {
    const { vu } = apiDuRetrait({ moi: LEA_MOI, membres: [{ ...SAM, is_me: false }, { ...LEA, is_me: true }] })
    const foyer = monte()
    await titre()
    expect(screen.queryByRole('link', { name: textes.retirerDuFoyer })).not.toBeInTheDocument()
    foyer.unmount()

    const tapee = monte(`/foyer/retirer/${SAM_ID}`)
    await waitFor(() => expect(tapee.routeur.state.location.pathname).toBe('/foyer'))
    expect(screen.queryByRole('heading', { name: textes.retirerDuFoyerTitre('Sam') })).not.toBeInTheDocument()
    expect(vu.retraits).toEqual([])
  })

  it('le responsable ne se retire pas lui-même, ni une personne hors du foyer : l’adresse ramène au foyer', async () => {
    apiDuRetrait()
    const soiMeme = monte(`/foyer/retirer/${SAM_ID}`)
    await waitFor(() => expect(soiMeme.routeur.state.location.pathname).toBe('/foyer'))
    soiMeme.unmount()
    const inconnue = monte('/foyer/retirer/00000000-0000-4000-8000-00000000ffff')
    await waitFor(() => expect(inconnue.routeur.state.location.pathname).toBe('/foyer'))
  })
})

describe('/foyer/retirer/:id : ce qui change pour elle, la preuve, puis le maintien', () => {
  it('son avatar, la phrase, les lignes d’effet ; avant la preuve, le maintien est en pause ; « Annuler » revient au foyer', async () => {
    const { vu } = apiDuRetrait()
    const { container, routeur, user } = monte(ADRESSE)
    await titreDuRetrait()
    await waitFor(() => expect(document.title).toBe(navigation.titreRetirer))
    expect(screen.getByText(textes.sessionsFermees)).toBeInTheDocument()
    expect(container.querySelector('.avatar')).toHaveTextContent('L')
    expect(effets().map((ligne) => [ligne.querySelector('b')?.textContent, ligne.textContent])).toEqual([
      [textes.neVoitPlus('Léa')[1], expect.stringContaining(lu(textes.neVoitPlus('Léa')))],
      [textes.garde30Jours('Léa')[1], expect.stringContaining(lu(textes.garde30Jours('Léa')))],
      [textes.tuGardesTout[1], expect.stringContaining(lu(textes.tuGardesTout))],
      [textes.sesChargesPerso[1], expect.stringContaining(lu(textes.sesChargesPerso))],
    ])
    await verifieAxe(container)
    const enPause = screen.getByRole('button', { name: maintien.preuveRequise })
    expect(enPause).toHaveAttribute('aria-disabled', 'true')
    await confirme(enPause)
    expect(vu.retraits).toEqual([])
    expect(screen.getByRole('link', { name: compte.retourEnArriere })).toHaveAttribute('href', '/foyer')
    // Le retour et « Annuler » mènent au foyer, l'écran parent : aucun des deux n'est la page courante.
    expect(screen.queryAllByRole('link', { current: 'page' })).toEqual([])
    await user.click(screen.getByRole('link', { name: textes.annuler }))
    await titre()
    expect(routeur.state.location.pathname).toBe('/foyer')
  })

  it('sans son prénom : « l’autre personne », sans avatar', async () => {
    apiDuRetrait({ membres: [SAM, { ...LEA, first_name: null }] })
    const { container, user } = monte(ADRESSE)
    await titreDuRetrait(null)
    await prouve(user)
    expect(maintenir(null)).toBeInTheDocument()
    expect(container.querySelector('.avatar')).not.toBeInTheDocument()
  })

  it('la preuve faite, le geste part une fois ; au foyer relu, sa place est libre et la bulle, qui prend le focus, le dit', async () => {
    const { etat, vu } = apiDuRetrait()
    const { queryClient, routeur, user } = monte(ADRESSE)
    await titreDuRetrait()
    queryClient.setQueryData(['budget', 'etat'], { lu: 'avant le retrait' })
    const lecturesAvant = etat.lecturesDuFoyer
    await prouve(user)
    await confirme(maintenir())

    await titre()
    expect(routeur.state.location.pathname).toBe('/foyer')
    expect(vu.retraits).toEqual([LEA_ID])
    expect(etat.lecturesDuFoyer).toBeGreaterThan(lecturesAvant)
    const [, libre] = places()
    expect(libre).toHaveTextContent(textes.placeLibre)
    expect(screen.getByText(textes.unePlaceLibre)).toBeInTheDocument()
    expect(bulle()).toHaveTextContent(textes.nEstPlusDansLeFoyer('Léa'))
    await waitFor(() => expect(bulle()).toHaveFocus())
    expect(queryClient.getQueryState(['budget', 'etat'])?.isInvalidated).toBe(true)
    // L'annonce ne vaut que pour l'arrivée : l'historique l'oublie, un rechargement ne la redirait pas.
    await waitFor(() => expect(routeur.state.location.state.removedMember).toBeUndefined())
  })

  it('pendant le retrait, un second geste n’en demande pas un autre', async () => {
    const { vu } = apiDuRetrait({
      reponse: async () => {
        await delay(400)
        return retiree()
      },
    })
    const { user } = monte(ADRESSE)
    await titreDuRetrait()
    await prouve(user)
    await confirme(maintenir())
    await waitFor(() => expect(vu.retraits).toHaveLength(1))
    const enCours = screen.getByRole('button', { name: textes.retraitFait })
    expect(enCours).toHaveAttribute('aria-disabled', 'true')
    await confirme(enCours)
    await titre()
    expect(vu.retraits).toHaveLength(1)
  })

  it('déjà sortie (`404 membre_introuvable` : un retrait dont la réponse s’est perdue, ou elle est partie) : c’est fait aussi', async () => {
    apiDuRetrait({ reponse: () => refuse(404, { code: 'membre_introuvable' }) })
    const { routeur, user } = monte(ADRESSE)
    await titreDuRetrait()
    await prouve(user)
    await confirme(maintenir())
    await titre()
    expect(routeur.state.location.pathname).toBe('/foyer')
    expect(bulle()).toHaveTextContent(textes.nEstPlusDansLeFoyer('Léa'))
  })

  it('le réseau coupé : la page le dit, une seule demande est partie (le retrait ne se rejoue pas seul) et le geste reste possible', async () => {
    const { vu } = apiDuRetrait({ reponse: () => HttpResponse.error() })
    const { routeur, user } = monte(ADRESSE)
    await titreDuRetrait()
    await prouve(user)
    await confirme(maintenir())
    expect(await screen.findByRole('alert')).toHaveTextContent(erreurs.reseau)
    expect(vu.retraits).toHaveLength(1)
    expect(maintenir()).not.toHaveAttribute('aria-disabled')
    expect(routeur.state.location.pathname).toBe(ADRESSE)
  })
})
