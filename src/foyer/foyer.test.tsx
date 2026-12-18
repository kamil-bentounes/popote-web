import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { entrer } from '../textes/entrer'
import { foyer as textes } from '../textes/foyer'
import { navigation } from '../textes/navigation'
import { verifieAxe } from '../test/axe'
import { API, apiDuFoyer as apiDuFoyerSur, bulle, DANS_SEPT_JOURS, foyerDe, guette, invitation, INVITATION_ID, LEA, LEA_ID, monte, places, refuse, SAM, SAM_MOI, titre } from '../test/foyer'
import { plain } from '../test/plain'

// Le routeur réel, l'arbre de routes réel et le client réel : seul le réseau est simulé (`src/test/foyer.tsx`).
const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
afterEach(() => serveur.resetHandlers())
afterAll(() => serveur.close())

const apiDuFoyer = (options?: Parameters<typeof apiDuFoyerSur>[1]) => apiDuFoyerSur(serveur, options)

type Utilisateur = ReturnType<typeof userEvent.setup>

const feuille = () => screen.getByRole('dialog', { name: textes.feuilleTitre })
const champPrenom = () => within(feuille()).getByLabelText(textes.sonPrenom)
const champEmail = () => within(feuille()).getByLabelText(textes.sonEmail)
const envoyer = () => within(feuille()).getByRole('button', { name: textes.envoyer })

/** La couleur de l'avatar d'une place (un dessin caché aux lecteurs d'écran : le nom suit en texte). */
const couleurDe = (place: HTMLElement) => /\bavatar--(\w+)\b/.exec(within(place).getByRole('img', { hidden: true }).className)?.[1] ?? 'jaune'

async function ouvreLaFeuille(user: Utilisateur) {
  await user.click(await screen.findByRole('button', { name: textes.inviter }))
  return feuille()
}

async function remplis(user: Utilisateur, prenom: string, email: string) {
  if (prenom) await user.type(champPrenom(), prenom)
  if (email) await user.type(champEmail(), email)
  await user.click(envoyer())
}

describe('/foyer : les deux places', () => {
  it('seul : sa place, une place libre et « Inviter », et la marmite qui parle de cuisiner à deux', async () => {
    apiDuFoyer()
    const { container } = monte()
    await titre()
    await waitFor(() => expect(document.title).toBe(navigation.titreFoyer))
    expect(screen.getByText(textes.unePlaceLibre)).toBeInTheDocument()
    const [moi, libre] = places()
    expect(moi).toHaveTextContent('Sam')
    expect(within(moi!).getByText(textes.cEstToi)).toBeInTheDocument()
    expect(libre).toHaveTextContent(textes.placeLibre)
    expect(within(libre!).getByRole('button', { name: textes.inviter })).toBeInTheDocument()
    expect(bulle()).toHaveTextContent(plain(textes.bulleADeux))
    expect(bulle()).toHaveAttribute('role', 'status')
    await verifieAxe(container)
  })

  it('une invitation en attente : la place est celle de l’invitée, avec « Invitée », et plus aucun « Inviter »', async () => {
    apiDuFoyer({ invitations: [invitation()] })
    monte()
    await titre()
    expect(screen.getByText(textes.estInvitee('Léa'))).toBeInTheDocument()
    const [, invitee] = places()
    expect(invitee).toHaveTextContent('Léa')
    expect(within(invitee!).getByText(textes.invitee)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: textes.inviter })).toBeNull()
  })

  it('l’invitation la plus récente qui attend encore est celle qu’on suit ; une acceptée ne prend pas la place libre', async () => {
    const acceptee = invitation({ id: '00000000-0000-4000-8000-00000000b000', first_name: 'Alex', status: 'accepted', email: null })
    apiDuFoyer({ invitations: [acceptee, invitation({ first_name: 'Noa', email: 'noa@exemple.fr', status: 'expired' })] })
    monte()
    await titre()
    expect(places()[1]).toHaveTextContent('Noa')
    expect(screen.queryByText('Alex')).toBeNull()
  })

  it('une invitation échue : la place et le sous-titre disent que le lien a expiré, sans « En attente » ni la promesse de l’arrivée', async () => {
    apiDuFoyer({ invitations: [invitation({ status: 'expired' })] })
    monte()
    await titre()
    expect(screen.getByText(textes.lienExpire('Léa'))).toBeInTheDocument()
    expect(screen.queryByText(textes.estInvitee('Léa'))).toBeNull()
    expect(within(places()[1]!).getByText(textes.expiree)).toBeInTheDocument()
    expect(screen.queryByText(textes.invitee)).toBeNull()
  })

  it('une invitation sans prénom (filtré par l’API) : l’adresse nomme l’invitée', async () => {
    apiDuFoyer({ invitations: [invitation({ first_name: null })] })
    monte()
    await titre()
    expect(screen.getByText(textes.estInvitee('lea@exemple.fr'))).toBeInTheDocument()
    expect(places()[1]).toHaveTextContent('lea@exemple.fr')
  })

  it('au complet : l’autre est « Dans le foyer », sans place libre ni invitation, quoi que dise la liste', async () => {
    apiDuFoyer({ foyer: foyerDe(SAM, LEA), invitations: [invitation({ status: 'opened' })] })
    const { container } = monte()
    await titre()
    expect(screen.getByText(textes.auComplet)).toBeInTheDocument()
    const lignes = places()
    expect(lignes).toHaveLength(2)
    expect(lignes[1]).toHaveTextContent('Léa')
    expect(within(lignes[1]!).getByText(textes.dansLeFoyer)).toBeInTheDocument()
    expect(screen.queryByText(textes.invitee)).toBeNull()
    expect(screen.queryByRole('button', { name: textes.inviter })).toBeNull()
    await verifieAxe(container)
  })

  it('vu par l’autre membre : sa propre place d’abord, « C’est toi », puis le responsable', async () => {
    apiDuFoyer({
      moi: { ...SAM_MOI, id: LEA_ID, email: 'lea@exemple.fr', display_name: 'Léa', role: 'member' },
      foyer: foyerDe({ ...SAM, is_me: false }, { ...LEA, is_me: true }),
    })
    monte()
    await titre()
    const [moi, autre] = places()
    expect(moi).toHaveTextContent('Léa')
    expect(within(moi!).getByText(textes.cEstToi)).toBeInTheDocument()
    expect(autre).toHaveTextContent('Sam')
    expect(within(autre!).getByText(textes.dansLeFoyer)).toBeInTheDocument()
  })

  it('sans prénom, sa place est nommée par son adresse ; un autre membre sans prénom, par « Sans prénom »', async () => {
    apiDuFoyer({ moi: { ...SAM_MOI, display_name: null }, foyer: foyerDe({ ...SAM, first_name: null }, { ...LEA, first_name: null }) })
    monte()
    await titre()
    const [moi, autre] = places()
    expect(moi).toHaveTextContent('sam@exemple.fr')
    expect(autre).toHaveTextContent(textes.sansPrenom)
  })

  it('chaque avatar a la couleur choisie dans les réglages du foyer, comme partout ailleurs', async () => {
    apiDuFoyer({ foyer: foyerDe({ ...SAM, color_slot: 3 }, { ...LEA, color_slot: 6 }) })
    monte()
    await titre()
    const [moi, autre] = places()
    expect(couleurDe(moi!)).toBe('ciel')
    expect(couleurDe(autre!)).toBe('lilas')
  })

  it('l’invitée a déjà la première couleur libre, celle qu’elle recevra en arrivant', async () => {
    apiDuFoyer({ foyer: foyerDe({ ...SAM, color_slot: 2 }), invitations: [invitation()] })
    monte()
    await titre()
    const [moi, invitee] = places()
    expect(couleurDe(moi!)).toBe('menthe')
    expect(couleurDe(invitee!)).toBe('jaune')
  })

  it('« Retour » ramène à l’accueil', async () => {
    apiDuFoyer()
    const { user, routeur } = monte()
    await titre()
    await user.click(screen.getByRole('link', { name: textes.retour }))
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/'))
  })
})

describe('/foyer : la feuille d’invitation', () => {
  // Le focus sur le premier champ est celui du navigateur (`showModal()`), que jsdom ne fait pas : le scénario de navigateur le vérifie.
  it('« Inviter » ouvre la feuille : le prénom, l’e-mail, le bouton et la note', async () => {
    apiDuFoyer()
    const { user } = monte()
    await ouvreLaFeuille(user)
    expect(champEmail()).toHaveAttribute('type', 'email')
    expect(envoyer()).toBeInTheDocument()
    expect(within(feuille()).getByText(textes.note)).toBeInTheDocument()
  })

  it('un prénom vide est refusé ici, sans appel, et le champ dit pourquoi', async () => {
    const releve = apiDuFoyer()
    const { user } = monte()
    await ouvreLaFeuille(user)
    await remplis(user, '   ', 'lea@exemple.fr')
    expect(champPrenom()).toHaveAccessibleDescription(textes.prenomRefuse)
    expect(champPrenom()).toHaveAttribute('aria-invalid', 'true')
    expect(champPrenom()).toHaveFocus()
    expect(releve.envois).toEqual([])
  })

  it('un prénom de plus de 30 caractères n’est pas coupé : refusé ici, sans appel, et le champ dit la limite', async () => {
    const releve = apiDuFoyer()
    const { user } = monte()
    await ouvreLaFeuille(user)
    await remplis(user, "Marie-Bénédicte de La Tour-d'Auvergne", 'marie@exemple.fr')
    expect(champPrenom()).toHaveValue("Marie-Bénédicte de La Tour-d'Auvergne")
    expect(champPrenom()).toHaveAccessibleDescription(textes.prenomTropLong)
    expect(champPrenom()).toHaveFocus()
    expect(releve.envois).toEqual([])
  })

  it('une adresse mal formée est refusée ici, sans appel, avec la phrase de la porte', async () => {
    const releve = apiDuFoyer()
    const { user } = monte()
    await ouvreLaFeuille(user)
    await remplis(user, 'Léa', 'lea@exemple')
    expect(champEmail()).toHaveAccessibleDescription(entrer.emailMalForme)
    expect(champEmail()).toHaveFocus()
    expect(releve.envois).toEqual([])
  })

  it.each([
    ['/first_name', champPrenom, textes.prenomRefuse],
    ['/email', champEmail, entrer.emailMalForme],
  ])('un `422` sur %s : le champ refusé le dit et prend le focus', async (pointer, champ, phrase) => {
    apiDuFoyer()
    serveur.use(http.post(`${API}/me/invitations`, () => refuse(422, { errors: [{ message: 'x', pointer }] })))
    const { user } = monte()
    await ouvreLaFeuille(user)
    await remplis(user, 'L3a', 'lea@exemple.fr')
    await waitFor(() => expect(champ()).toHaveAccessibleDescription(phrase))
    expect(champ()).toHaveFocus()
  })

  it('sa propre adresse (`422 invitation_a_soi_meme`) : le champ de l’adresse le dit et prend le focus', async () => {
    apiDuFoyer()
    serveur.use(http.post(`${API}/me/invitations`, () => refuse(422, { code: 'invitation_a_soi_meme' })))
    const { user } = monte()
    await ouvreLaFeuille(user)
    await remplis(user, 'Léa', 'sam@exemple.fr')
    await waitFor(() => expect(champEmail()).toHaveAccessibleDescription(textes.tonAdresse))
    expect(champEmail()).toHaveFocus()
  })

  it.each([
    [409, 'invitation_deja_en_attente', textes.dejaInvitee],
    [429, 'quota_invitations', textes.quota],
    [409, 'foyer_complet', textes.foyerComplet],
  ])('un `%i %s` : la feuille le dit, et garde la saisie', async (statut, code, phrase) => {
    apiDuFoyer()
    serveur.use(http.post(`${API}/me/invitations`, () => refuse(statut, { code })))
    const { user } = monte()
    await ouvreLaFeuille(user)
    await remplis(user, 'Léa', 'lea@exemple.fr')
    expect(await within(feuille()).findByRole('alert')).toHaveTextContent(phrase)
    expect(champPrenom()).toHaveValue('Léa')
    expect(champEmail()).toHaveValue('lea@exemple.fr')
  })

  it('« foyer complet » relit le foyer : quelqu’un est arrivé entre-temps', async () => {
    const releve = apiDuFoyer()
    serveur.use(http.post(`${API}/me/invitations`, () => refuse(409, { code: 'foyer_complet' })))
    const { user } = monte()
    await ouvreLaFeuille(user)
    const avant = releve.lecturesDuFoyer
    await remplis(user, 'Léa', 'lea@exemple.fr')
    await within(feuille()).findByRole('alert')
    await waitFor(() => expect(releve.lecturesDuFoyer).toBeGreaterThan(avant))
  })

  it('« déjà invitée » relit le suivi : une invitation partie d’un premier envoi dont la réponse s’est perdue', async () => {
    const releve = apiDuFoyer()
    serveur.use(http.post(`${API}/me/invitations`, () => refuse(409, { code: 'invitation_deja_en_attente' })))
    const { user } = monte()
    await ouvreLaFeuille(user)
    const avant = releve.lecturesDesInvitations
    await remplis(user, 'Léa', 'lea@exemple.fr')
    await within(feuille()).findByRole('alert')
    await waitFor(() => expect(releve.lecturesDesInvitations).toBeGreaterThan(avant))
  })

  it('une autre panne : la phrase commune', async () => {
    apiDuFoyer()
    serveur.use(http.post(`${API}/me/invitations`, () => refuse(500, { code: 'erreur_interne' })))
    const { user } = monte()
    await ouvreLaFeuille(user)
    await remplis(user, 'Léa', 'lea@exemple.fr')
    expect(await within(feuille()).findByRole('alert')).toHaveTextContent('Popote a un souci de son côté.')
  })
})

describe('/foyer : l’invitation envoyée', () => {
  it('envoie le prénom et l’adresse, sans espaces autour, avec une clé d’idempotence', async () => {
    const releve = apiDuFoyer()
    const { user } = monte()
    await ouvreLaFeuille(user)
    await remplis(user, ' Léa ', ' lea@exemple.fr ')
    await waitFor(() => expect(releve.envois).toHaveLength(1))
    expect(releve.envois[0]!.corps).toEqual({ first_name: 'Léa', email: 'lea@exemple.fr' })
    expect(releve.envois[0]!.cle).toMatch(/^"[0-9a-f-]{36}"$/)
  })

  it('la feuille se ferme, la place devient l’invitée, la marmite le dit, les confettis partent et le focus va au prénom', async () => {
    apiDuFoyer()
    const { user, container } = monte()
    await ouvreLaFeuille(user)
    const confettis = guette('[data-confettis="en-vol"]')
    const enveloppe = guette('[data-envol]')
    await remplis(user, 'Léa', 'lea@exemple.fr')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByText(textes.estInvitee('Léa'))).toBeInTheDocument()
    const invitee = places()[1]!
    expect(within(invitee).getByText(textes.invitee)).toBeInTheDocument()
    expect(bulle()).toHaveTextContent(plain(textes.bulleJeLuiEcris))
    await waitFor(() => expect(within(invitee).getByText('Léa')).toHaveFocus())
    await waitFor(() => expect(confettis()).toBe(true))
    expect(enveloppe()).toBe(true)
    await verifieAxe(container)
  })

  it('un rejeu (la même clé) rend l’invitation sans prénom ni adresse : l’écran garde ceux qu’on a tapés', async () => {
    apiDuFoyer()
    let lectures = 0
    serveur.use(
      http.post(`${API}/me/invitations`, () =>
        HttpResponse.json({ id: INVITATION_ID, first_name: null, email: null, status: 'sent', mail: { state: 'queued' }, expires_at: DANS_SEPT_JOURS }, { status: 201 }),
      ),
      // La liste relue après l'envoi ne revient pas : l'écran ne montre que ce que la réponse et la saisie lui ont appris.
      http.get(`${API}/me/invitations`, async () => {
        lectures += 1
        if (lectures > 1) await delay('infinite')
        return HttpResponse.json({ items: [], next_cursor: null })
      }),
    )
    const { user } = monte()
    await ouvreLaFeuille(user)
    await remplis(user, 'Léa', 'lea@exemple.fr')
    expect(await screen.findByText(textes.estInvitee('Léa'))).toBeInTheDocument()
    expect(places()[1]).toHaveTextContent('Léa')
  })

  it('en mouvement réduit, ni confettis ni enveloppe : le texte et la marmite disent l’envoi', async () => {
    apiDuFoyer()
    const { user } = monte('/foyer', { reduit: true })
    await ouvreLaFeuille(user)
    const confettis = guette('[data-confettis]')
    const enveloppe = guette('[data-envol]')
    await remplis(user, 'Léa', 'lea@exemple.fr')
    await waitFor(() => expect(bulle()).toHaveTextContent(plain(textes.bulleJeLuiEcris)))
    expect(screen.getByText(textes.estInvitee('Léa'))).toBeInTheDocument()
    expect(confettis()).toBe(false)
    expect(enveloppe()).toBe(false)
  })
})
