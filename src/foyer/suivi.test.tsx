import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { etatsVisuels } from '../textes/etats-visuels'
import { foyer as textes } from '../textes/foyer'
import { verifieAxe } from '../test/axe'
import { API, apiDuFoyer as apiDuFoyerSur, bulle, foyerDe, guette, invitation, INVITATION_ID, LEA, LIEN_DE_SECOURS, monte as monteLApp, places, refuse, SAM, titre } from '../test/foyer'
import { plain } from '../test/plain'

// Le suivi de l'invitation (spec « Entrer », § 4.5) : relu toutes les 30 s, et ses trois gestes. Seul le réseau est simulé (`src/test/foyer.tsx`).
const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  serveur.resetHandlers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  montre('visible')
})
afterAll(() => serveur.close())

const apiDuFoyer = (options?: Parameters<typeof apiDuFoyerSur>[1]) => apiDuFoyerSur(serveur, options)

const suivi = () => screen.getByRole('list', { name: textes.suivi })
const etapes = () => within(suivi()).getAllByRole('listitem')
const renvoyer = () => screen.getByRole('button', { name: /^Renvoyer/ })
const copier = () => screen.getByRole('button', { name: textes.copierLeLien })
const annuler = () => screen.getByRole('button', { name: textes.annuler })
const alerte = () => screen.getByRole('alert')
/** La région du bloc de suivi qui confirme un geste, à côté de lui (la bulle de la marmite est sous le pli au téléphone). */
const confirmation = () => within(suivi().parentElement!).getByRole('status')

/** Tout ce que la bulle aura dit, dans l'ordre : une annonce passée, même remplacée depuis, a été lue. */
function ecouteLaBulle() {
  const dites = [bulle().textContent]
  const veille = new MutationObserver(() => dites.push(bulle().textContent))
  veille.observe(bulle(), { childList: true, characterData: true, subtree: true })
  return () => {
    veille.disconnect()
    return dites
  }
}

function montre(etat: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: etat })
  // Comme au navigateur, l'évènement remonte jusqu'à `window`, où le client de requêtes l'écoute pour relire au retour.
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
}

/**
 * Monte l'appli. Le presse-papiers de user-event garde ce qu'on lui donne sans le lire : comme un navigateur, il attend ici le contenu
 * promis de chaque `ClipboardItem`, et refuse l'écriture quand cette promesse échoue.
 */
function monte() {
  const rendu = monteLApp()
  const ecris = navigator.clipboard.write.bind(navigator.clipboard)
  vi.spyOn(navigator.clipboard, 'write').mockImplementation(async (items) => {
    await Promise.all(items.flatMap((item) => item.types.map((type) => item.getType(type))))
    await ecris(items)
  })
  return rendu
}

/** Avance l'horloge simulée, et laisse React et le réseau simulé finir ce qu'elle a déclenché. */
const avance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

describe('/foyer : le bloc de suivi', () => {
  it('lancée : l’adresse, trois étapes dont « Lancée » faite, et les trois gestes', async () => {
    apiDuFoyer({ invitations: [invitation()] })
    const { container } = monte()
    await titre()
    expect(screen.getByText(textes.mailPartVers, { exact: false })).toHaveTextContent(`${textes.mailPartVers} lea@exemple.fr`)
    const [lancee, ouverte, arrivee] = etapes()
    expect(lancee).toHaveTextContent(`${textes.lancee}${etatsVisuels.etape.faite}`)
    expect(lancee).toHaveAttribute('aria-current', 'step')
    expect(ouverte).toHaveTextContent(`${textes.ouverte}${etatsVisuels.etape.aVenir}`)
    expect(arrivee).toHaveTextContent(`${textes.arrivee}${etatsVisuels.etape.aVenir}`)
    expect(renvoyer()).toHaveAccessibleName(textes.renvoyer)
    expect(renvoyer()).toHaveClass('bouton--blanc')
    expect(copier()).toBeInTheDocument()
    expect(annuler()).toBeInTheDocument()
    expect(screen.queryByText(textes.renvoisEpuises)).toBeNull()
    await verifieAxe(container)
  })

  it('sans invitation, ou au complet : aucun suivi', async () => {
    apiDuFoyer({ foyer: foyerDe(SAM, LEA), invitations: [invitation()] })
    monte()
    await titre()
    expect(screen.queryByRole('list', { name: textes.suivi })).toBeNull()
    expect(screen.queryByRole('button', { name: textes.copierLeLien })).toBeNull()
  })

  it('ouverte : « Ouverte » est faite', async () => {
    apiDuFoyer({ invitations: [invitation({ status: 'opened' })] })
    monte()
    await titre()
    expect(etapes()[1]).toHaveTextContent(`${textes.ouverte}${etatsVisuels.etape.faite}`)
    expect(etapes()[1]).toHaveAttribute('aria-current', 'step')
  })

  it('expirée : la troisième étape dit « Expirée », manquée et non faite, et « Renvoyer » passe en jaune', async () => {
    apiDuFoyer({ invitations: [invitation({ status: 'expired' })] })
    monte()
    await titre()
    const expiree = etapes()[2]!
    expect(expiree).toHaveTextContent(`${textes.expiree}${etatsVisuels.etape.manquee}`)
    expect(expiree).not.toHaveAttribute('data-fait')
    expect(expiree).toHaveAttribute('data-manquee')
    expect(expiree).toHaveAttribute('aria-current', 'step')
    expect(screen.queryByText(textes.arrivee)).toBeNull()
    expect(renvoyer()).toHaveClass('bouton--jaune')
  })

  it('une demande de nouveau lien : le bloc la dit et met « Renvoyer » en avant', async () => {
    apiDuFoyer({ invitations: [invitation({ status: 'expired', renewal_requested_at: new Date().toISOString() })] })
    monte()
    await titre()
    expect(screen.getByText(textes.demandeUnNouveauLien('Léa'))).toBeInTheDocument()
    expect(renvoyer()).toHaveClass('bouton--jaune')
  })

  it('trois renvois déjà faits : « Renvoyer » ne part plus, et le bloc dit quoi faire', async () => {
    const releve = apiDuFoyer({ invitations: [invitation({ resend_count: 3 })] })
    const { user } = monte()
    await titre()
    expect(screen.getByText(textes.renvoisEpuises)).toBeInTheDocument()
    expect(renvoyer()).toHaveAttribute('aria-disabled', 'true')
    await user.click(renvoyer())
    expect(releve.renvois).toEqual([])
  })
})

describe('/foyer : le suivi relu', () => {
  it('toutes les 30 s tant que l’écran est visible ; plus rien quand il est caché ; de nouveau à son retour', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const releve = apiDuFoyer({ invitations: [invitation()] })
    monte()
    await titre()
    const lues = releve.lecturesDesInvitations
    await avance(30_000)
    expect(releve.lecturesDesInvitations).toBe(lues + 1)
    act(() => montre('hidden'))
    await avance(90_000)
    expect(releve.lecturesDesInvitations).toBe(lues + 1)
    act(() => montre('visible'))
    await avance(30_000)
    expect(releve.lecturesDesInvitations).toBeGreaterThan(lues + 1)
  })

  it('l’ouverture relevée : « Ouverte » se fait et la marmite l’annonce, sans prendre le focus', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const releve = apiDuFoyer({ invitations: [invitation()] })
    monte()
    await titre()
    const focus = document.activeElement
    releve.invitations = [invitation({ status: 'opened' })]
    await avance(30_000)
    expect(bulle()).toHaveTextContent(plain(textes.bulleOuverte('Léa')))
    expect(bulle()).toHaveAttribute('role', 'status')
    expect(etapes()[1]).toHaveTextContent(`${textes.ouverte}${etatsVisuels.etape.faite}`)
    expect(document.activeElement).toBe(focus)
  })

  it('l’arrivée relevée : « Dans le foyer », les confettis, la marmite le dit, le foyer est relu, le suivi s’en va', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const releve = apiDuFoyer({ invitations: [invitation({ status: 'opened' })] })
    const { container } = monte()
    await titre()
    const confettis = guette('[data-confettis="en-vol"]')
    const lecturesDuFoyer = releve.lecturesDuFoyer
    releve.invitations = [invitation({ status: 'accepted', email: null })]
    releve.foyer = foyerDe(SAM, LEA)
    await avance(30_000)
    await waitFor(() => expect(releve.lecturesDuFoyer).toBeGreaterThan(lecturesDuFoyer))
    await waitFor(() => expect(screen.getByText(textes.auComplet)).toBeInTheDocument())
    expect(within(places()[1]!).getByText(textes.dansLeFoyer)).toBeInTheDocument()
    expect(bulle()).toHaveTextContent(plain(textes.bulleArrivee('Léa')))
    expect(screen.queryByRole('list', { name: textes.suivi })).toBeNull()
    expect(confettis()).toBe(true)
    await verifieAxe(container)
  })

  it('l’arrivée fêtée, puis l’autre quitte le foyer : au retour sur l’écran, le foyer relu sans elle, la marmite ne la fête plus', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const releve = apiDuFoyer({ invitations: [invitation({ status: 'opened' })] })
    monte()
    await titre()
    releve.invitations = [invitation({ status: 'accepted', email: null })]
    releve.foyer = foyerDe(SAM, LEA)
    await avance(30_000)
    await waitFor(() => expect(bulle()).toHaveTextContent(plain(textes.bulleArrivee('Léa'))))
    act(() => montre('hidden'))
    releve.foyer = foyerDe(SAM)
    await avance(31_000)
    act(() => montre('visible'))
    await waitFor(() => expect(screen.getByRole('button', { name: textes.inviter })).toBeInTheDocument())
    expect(bulle()).toHaveTextContent(plain(textes.nEstPlusDansLeFoyer('Léa')))
  })

  it('l’arrivée relevée, le focus sur le prénom de l’invitée : il y reste, la place devenue la sienne (clavier, lecteur d’écran)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const releve = apiDuFoyer({ invitations: [invitation({ status: 'opened' })] })
    monte()
    await titre()
    // Là où l'envoi de l'invitation l'a posé.
    const prenom = within(places()[1]!).getByText('Léa')
    act(() => prenom.focus())
    releve.invitations = [invitation({ status: 'accepted', email: null })]
    releve.foyer = foyerDe(SAM, LEA)
    await avance(30_000)
    await waitFor(() => expect(screen.getByText(textes.auComplet)).toBeInTheDocument())
    expect(within(places()[1]!).getByText('Léa')).toBe(prenom)
    expect(prenom).toHaveFocus()
    // Un élément qui perd son `tabindex` perd le focus au navigateur : il tombe sur `body`.
    expect(prenom).toHaveAttribute('tabindex', '-1')
  })

  it('l’arrivée relevée, le focus sur un geste du suivi qui s’en va : il va au prénom de sa place, non à `body`', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const releve = apiDuFoyer({ invitations: [invitation({ status: 'opened' })] })
    monte()
    await titre()
    act(() => copier().focus())
    releve.invitations = [invitation({ status: 'accepted', email: null })]
    releve.foyer = foyerDe(SAM, LEA)
    await avance(30_000)
    await waitFor(() => expect(screen.getByText(textes.auComplet)).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: textes.copierLeLien })).toBeNull()
    expect(within(places()[1]!).getByText('Léa')).toHaveFocus()
  })

  it('l’arrivée relevée d’une invitée qui a corrigé son prénom : la marmite ne dit que le prénom du membre, celui de sa place', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const invitee = { first_name: 'Marie-Léa d’Arc', status: 'opened' } as const
    const releve = apiDuFoyer({ invitations: [invitation(invitee)] })
    monte()
    await titre()
    const ditParLaBulle = ecouteLaBulle()
    releve.invitations = [invitation({ ...invitee, status: 'accepted', email: null })]
    releve.foyer = foyerDe(SAM, LEA)
    await avance(30_000)
    await waitFor(() => expect(bulle()).toHaveTextContent(plain(textes.bulleArrivee('Léa'))))
    expect(places()[1]).toHaveTextContent('Léa')
    expect(places()[1]).not.toHaveTextContent('Marie')
    expect(ditParLaBulle().filter((texte) => texte?.includes('Marie'))).toEqual([])
  })

  it('l’arrivée relevée avant la relecture du foyer : la place est déjà la sienne, jamais « Inviter »', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const releve = apiDuFoyer({ invitations: [invitation({ status: 'opened' })] })
    // La première lecture du foyer répond ; sa relecture reste en suspens.
    let lectures = 0
    serveur.use(http.get(`${API}/household`, async () => (++lectures === 1 ? Response.json(foyerDe(SAM)) : new Promise<never>(() => undefined))))
    monte()
    await titre()
    releve.invitations = [invitation({ status: 'accepted', email: null })]
    await avance(30_000)
    await waitFor(() => expect(within(places()[1]!).getByText(textes.dansLeFoyer)).toBeInTheDocument())
    expect(places()[1]).toHaveTextContent('Léa')
    expect(screen.queryByRole('button', { name: textes.inviter })).toBeNull()
    expect(screen.getByText(textes.auComplet)).toBeInTheDocument()
  })

  it('l’arrivée apprise au retour sur l’écran, le foyer relu avant la liste : la marmite la dit, les confettis partent, le focus va à son prénom', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const releve = apiDuFoyer({ invitations: [invitation()] })
    monte()
    await titre()
    releve.invitations = [invitation({ status: 'opened' })]
    await avance(30_000)
    expect(bulle()).toHaveTextContent(plain(textes.bulleOuverte('Léa')))
    act(() => copier().focus())
    const confettis = guette('[data-confettis="en-vol"]')
    act(() => montre('hidden'))
    releve.invitations = [invitation({ status: 'accepted', email: null })]
    releve.foyer = foyerDe(SAM, LEA)
    // Caché plus de 30 s, le foyer et la liste ont vieilli : au retour, ils sont relus ensemble ; la liste ne répond qu'une fois le foyer à l'écran.
    await avance(31_000)
    let rendsLaListe = () => {}
    const listeRetenue = new Promise<void>((rends) => (rendsLaListe = rends))
    serveur.use(
      http.get(`${API}/me/invitations`, async () => {
        await listeRetenue
        return HttpResponse.json({ items: releve.invitations, next_cursor: null })
      }),
    )
    act(() => montre('visible'))
    await waitFor(() => expect(screen.getByText(textes.auComplet)).toBeInTheDocument())
    expect(bulle()).toHaveTextContent(plain(textes.bulleOuverte('Léa')))
    rendsLaListe()
    await waitFor(() => expect(bulle()).toHaveTextContent(plain(textes.bulleArrivee('Léa'))))
    await waitFor(() => expect(confettis()).toBe(true))
    expect(within(places()[1]!).getByText('Léa')).toHaveFocus()
  })
})

describe('/foyer : « Renvoyer »', () => {
  it('renvoie avec une clé d’idempotence, relit le suivi, et la marmite dit qu’elle écrit', async () => {
    const releve = apiDuFoyer({ invitations: [invitation({ status: 'expired' })] })
    const { user } = monte()
    await titre()
    const lues = releve.lecturesDesInvitations
    await user.click(renvoyer())
    await waitFor(() => expect(bulle()).toHaveTextContent(plain(textes.bulleJeLuiEcris)))
    expect(releve.renvois).toEqual([{ id: INVITATION_ID, cle: expect.stringMatching(/^"[0-9a-f-]{36}"$/) }])
    await waitFor(() => expect(releve.lecturesDesInvitations).toBeGreaterThan(lues))
    await waitFor(() => expect(etapes()[2]).toHaveTextContent(`${textes.arrivee}${etatsVisuels.etape.aVenir}`))
    expect(renvoyer()).toHaveFocus()
  })

  it('trop tôt (`429 renvoi_trop_proche`) : « Renvoyer dans N min », en pause, le focus reste, rien ne repart', async () => {
    const releve = apiDuFoyer({ invitations: [invitation()] })
    serveur.use(
      http.post(`${API}/me/invitations/:id/deliveries`, () => {
        releve.renvois.push({ id: INVITATION_ID, cle: null })
        return refuse(429, { code: 'renvoi_trop_proche' }, { 'Retry-After': '481' })
      }),
    )
    const { user } = monte()
    await titre()
    await user.click(renvoyer())
    await waitFor(() => expect(renvoyer()).toHaveAccessibleName(textes.renvoyerDans(9)))
    expect(renvoyer()).toHaveAttribute('aria-disabled', 'true')
    expect(renvoyer()).toHaveFocus()
    await user.click(renvoyer())
    expect(releve.renvois).toHaveLength(1)
  })

  it('le décompte fini, « Renvoyer » revient', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    apiDuFoyer({ invitations: [invitation()] })
    serveur.use(http.post(`${API}/me/invitations/:id/deliveries`, () => refuse(429, { code: 'renvoi_trop_proche' }, { 'Retry-After': '60' })))
    const { user } = monte()
    await titre()
    await user.click(renvoyer())
    await waitFor(() => expect(renvoyer()).toHaveAccessibleName(textes.renvoyerDans(1)))
    await avance(61_000)
    expect(renvoyer()).toHaveAccessibleName(textes.renvoyer)
    expect(renvoyer()).not.toHaveAttribute('aria-disabled')
  })

  it('épuisé (`429 renvois_epuises`) : le bloc annonce quoi faire, « Renvoyer » ne part plus', async () => {
    apiDuFoyer({ invitations: [invitation()] })
    serveur.use(http.post(`${API}/me/invitations/:id/deliveries`, () => refuse(429, { code: 'renvois_epuises' })))
    const { user } = monte()
    await titre()
    await user.click(renvoyer())
    await waitFor(() => expect(alerte()).toHaveTextContent(textes.renvoisEpuises))
    expect(renvoyer()).toHaveAttribute('aria-disabled', 'true')
    expect(renvoyer()).toHaveFocus()
  })

  it('terminée entre-temps (`409 invitation_terminee`) : le bloc le dit, le suivi et le foyer sont relus', async () => {
    const releve = apiDuFoyer({ invitations: [invitation()] })
    serveur.use(http.post(`${API}/me/invitations/:id/deliveries`, () => refuse(409, { code: 'invitation_terminee' })))
    const { user } = monte()
    await titre()
    const avant = { foyer: releve.lecturesDuFoyer, invitations: releve.lecturesDesInvitations }
    await user.click(renvoyer())
    await waitFor(() => expect(alerte()).toHaveTextContent(textes.terminee))
    await waitFor(() => expect(releve.lecturesDuFoyer).toBeGreaterThan(avant.foyer))
    expect(releve.lecturesDesInvitations).toBeGreaterThan(avant.invitations)
  })

  it('une autre panne : la phrase commune', async () => {
    apiDuFoyer({ invitations: [invitation()] })
    serveur.use(http.post(`${API}/me/invitations/:id/deliveries`, () => refuse(500, { code: 'erreur_interne' })))
    const { user } = monte()
    await titre()
    await user.click(renvoyer())
    expect(await screen.findByText('Popote a un souci de son côté.', { exact: false })).toBe(alerte())
  })
})

describe('/foyer : « Copier le lien »', () => {
  it('deux appuis dans le même instant, avant que le bouton se dise occupé : un seul renvoi, un seul lien', async () => {
    const releve = apiDuFoyer({ invitations: [invitation({ status: 'expired' })] })
    monte()
    await titre()
    act(() => {
      fireEvent.click(renvoyer())
      fireEvent.click(renvoyer())
      fireEvent.click(copier())
      fireEvent.click(copier())
    })
    await waitFor(() => expect(confirmation()).toHaveTextContent(plain(textes.lienCopie)))
    expect(releve.renvois).toHaveLength(1)
    expect(releve.liens).toHaveLength(1)
  })

  it('demande le lien avec une clé d’idempotence, le donne au presse-papiers dans le geste même (Safari), le bloc l’annonce, le focus reste', async () => {
    const releve = apiDuFoyer({ invitations: [invitation()] })
    let repondre = () => {}
    const reponse = new Promise<void>((resolve) => (repondre = resolve))
    const { user } = monte()
    await titre()
    // Sans réponse, la route laisse la main à celle de la fausse API, une fois la réponse permise.
    serveur.use(http.post(`${API}/me/invitations/:id/links`, () => reponse))
    await user.click(copier())
    expect(navigator.clipboard.write).toHaveBeenCalledTimes(1)
    expect(copier()).toHaveAttribute('aria-busy', 'true')
    repondre()
    await waitFor(() => expect(confirmation()).toHaveTextContent(plain(textes.lienCopie)))
    expect(await navigator.clipboard.readText()).toBe(LIEN_DE_SECOURS)
    expect(releve.liens).toEqual([{ id: INVITATION_ID, cle: expect.stringMatching(/^"[0-9a-f-]{36}"$/) }])
    expect(copier()).toHaveFocus()
  })

  it('sans `ClipboardItem` : le lien est écrit en texte à son arrivée', async () => {
    apiDuFoyer({ invitations: [invitation()] })
    const { user } = monte()
    await titre()
    vi.stubGlobal('ClipboardItem', undefined)
    await user.click(copier())
    await waitFor(() => expect(confirmation()).toHaveTextContent(plain(textes.lienCopie)))
    expect(await navigator.clipboard.readText()).toBe(LIEN_DE_SECOURS)
    expect(navigator.clipboard.write).not.toHaveBeenCalled()
  })

  it('la confirmation s’écrit dans le bloc, à côté du geste, dans une région posée d’avance ; la marmite n’en redit rien ; le geste suivant l’efface', async () => {
    apiDuFoyer({ invitations: [invitation()] })
    const { user } = monte()
    await titre()
    const region = confirmation()
    expect(region).toBeEmptyDOMElement()
    await user.click(copier())
    await waitFor(() => expect(region).toHaveTextContent(plain(textes.lienCopie)))
    expect(confirmation()).toBe(region)
    expect(bulle()).toHaveTextContent(plain(textes.bulleADeux))
    await user.click(renvoyer())
    await waitFor(() => expect(bulle()).toHaveTextContent(plain(textes.bulleJeLuiEcris)))
    expect(region).toBeEmptyDOMElement()
  })

  it('un rejeu rend `link: null` : rien n’est copié, le bloc dit de redemander', async () => {
    apiDuFoyer({ invitations: [invitation()] })
    serveur.use(http.post(`${API}/me/invitations/:id/links`, () => Response.json({ link: null, expires_at: new Date().toISOString() }, { status: 201 })))
    const { user } = monte()
    await titre()
    await navigator.clipboard.writeText('avant')
    await user.click(copier())
    await waitFor(() => expect(alerte()).toHaveTextContent(textes.lienPerdu))
    expect(await navigator.clipboard.readText()).toBe('avant')
    expect(confirmation()).toBeEmptyDOMElement()
  })

  it('le presse-papiers refusé : le lien s’affiche dans un champ à copier à la main, choisi et sélectionné', async () => {
    apiDuFoyer({ invitations: [invitation()] })
    const { user } = monte()
    await titre()
    vi.mocked(navigator.clipboard.write).mockRejectedValue(new DOMException('refusé', 'NotAllowedError'))
    await user.click(copier())
    const champ = await screen.findByRole<HTMLInputElement>('textbox', { name: textes.lienACopier })
    expect(champ).toHaveValue(LIEN_DE_SECOURS)
    expect(champ).toHaveAttribute('readonly')
    expect(champ).toHaveFocus()
    expect([champ.selectionStart, champ.selectionEnd]).toEqual([0, LIEN_DE_SECOURS.length])
    expect(confirmation()).toBeEmptyDOMElement()
  })

  it('terminée entre-temps (`409 invitation_terminee`) : le bloc le dit, le suivi est relu', async () => {
    const releve = apiDuFoyer({ invitations: [invitation()] })
    serveur.use(http.post(`${API}/me/invitations/:id/links`, () => refuse(409, { code: 'invitation_terminee' })))
    const { user } = monte()
    await titre()
    const lues = releve.lecturesDesInvitations
    await user.click(copier())
    await waitFor(() => expect(alerte()).toHaveTextContent(textes.terminee))
    await waitFor(() => expect(releve.lecturesDesInvitations).toBeGreaterThan(lues))
  })
})

describe('/foyer : « Annuler »', () => {
  const confirmation = () => screen.getByRole('group', { name: textes.annulerLInvitation('Léa') })

  it('demande confirmation en ligne, le focus sur « Non » ; « Non » referme et rend le focus à « Annuler »', async () => {
    const releve = apiDuFoyer({ invitations: [invitation()] })
    const { user, container } = monte()
    await titre()
    await user.click(annuler())
    expect(within(confirmation()).getByRole('button', { name: textes.oui })).toHaveClass('bouton--danger')
    expect(within(confirmation()).getByRole('button', { name: textes.non })).toHaveFocus()
    await verifieAxe(container)
    await user.keyboard('{Enter}')
    expect(screen.queryByRole('group', { name: textes.annulerLInvitation('Léa') })).toBeNull()
    expect(annuler()).toHaveFocus()
    expect(releve.retraits).toEqual([])
  })

  it('« Oui » retire l’invitation : la place redevient libre, le focus va à « Inviter »', async () => {
    const releve = apiDuFoyer({ invitations: [invitation()] })
    const { user } = monte()
    await titre()
    await user.click(annuler())
    await user.click(within(confirmation()).getByRole('button', { name: textes.oui }))
    const inviter = await screen.findByRole('button', { name: textes.inviter })
    expect(releve.retraits).toEqual([INVITATION_ID])
    expect(places()[1]).toHaveTextContent(textes.placeLibre)
    expect(screen.getByText(textes.unePlaceLibre)).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: textes.suivi })).toBeNull()
    await waitFor(() => expect(inviter).toHaveFocus())
  })

  it('déjà retirée ailleurs (`404`) : la place redevient libre de même', async () => {
    const releve = apiDuFoyer({ invitations: [invitation()] })
    serveur.use(
      http.delete(`${API}/me/invitations/:id`, () => {
        releve.invitations = []
        return refuse(404, { code: 'introuvable' })
      }),
    )
    const { user } = monte()
    await titre()
    await user.click(annuler())
    await user.click(within(confirmation()).getByRole('button', { name: textes.oui }))
    expect(await screen.findByRole('button', { name: textes.inviter })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('déjà acceptée (`409 invitation_utilisee`) : le bloc le dit, le foyer et le suivi sont relus', async () => {
    const releve = apiDuFoyer({ invitations: [invitation()] })
    serveur.use(http.delete(`${API}/me/invitations/:id`, () => refuse(409, { code: 'invitation_utilisee' })))
    const { user } = monte()
    await titre()
    const avant = { foyer: releve.lecturesDuFoyer, invitations: releve.lecturesDesInvitations }
    await user.click(annuler())
    await user.click(within(confirmation()).getByRole('button', { name: textes.oui }))
    await waitFor(() => expect(alerte()).toHaveTextContent(textes.dejaArrivee('Léa')))
    await waitFor(() => expect(releve.lecturesDuFoyer).toBeGreaterThan(avant.foyer))
    expect(releve.lecturesDesInvitations).toBeGreaterThan(avant.invitations)
  })
})
