import { useQueryClient } from '@tanstack/react-query'
import { Link, useRouter } from '@tanstack/react-router'
import * as m from 'motion/react-m'
import { useEffect, useEffectEvent, useRef, useState, type FormEvent, type Ref } from 'react'
import { ErreurApi, estRefus } from '../api/erreurs'
import { nouvelleCle } from '../api/idempotence'
import { foyerOptions, useFoyer, type MembreDuFoyer } from '../api/ressources/foyer'
import { invitationsOptions, useInvitation, useInvitations, type Invitation } from '../api/ressources/invitations'
import { useMoi } from '../api/ressources/moi'
import type { components } from '../api/schema'
import { estUneAdresse } from '../entrer/adresse'
import { Enveloppe } from '../entrer/Enveloppe'
import { phraseDErreur } from '../etats/phrase-erreur'
import { entrer } from '../textes/entrer'
import { foyer as textes } from '../textes/foyer'
import { Avatar } from '../ui/Avatar'
import { Badge } from '../ui/Badge'
import { Block } from '../ui/Block'
import { Bubble } from '../ui/Bubble'
import { Button } from '../ui/Button'
import { Confetti } from '../ui/Confetti'
import { Enter } from '../ui/Enter'
import { Field } from '../ui/Field'
import { Retour } from '../ui/icones'
import { initiale } from '../ui/initiale'
import type { MemberTone } from '../ui/memberTone'
import { variantesEnvol } from '../ui/mouvement'
import { Pot } from '../ui/Pot'
import { Screen } from '../ui/Screen'
import { Sheet } from '../ui/Sheet'
import { useMouvementReduit } from '../ui/useMouvementReduit'
import { couleurDeLaPlace, invitationSuivie, placesDuFoyer, type Place } from './places'
import { SuiviDeLInvitation } from './SuiviDeLInvitation'

/** Le prénom que l'API accepte : 30 caractères au plus (elle juge le reste : lettres, espaces, tirets, apostrophes). */
const PRENOM_MAX = 30

const nomDeLInvitee = (invitation: Invitation) => invitation.first_name ?? invitation.email ?? textes.sansPrenom

/**
 * « Notre foyer » (spec « Entrer », § 4.5) : les deux places, et la feuille qui invite dans la place libre. Une invitation envoyée se fête
 * la feuille fermée (le `<dialog>` modal couvre tout le reste) : l'enveloppe s'envole, les confettis partent de la place, la marmite le dit,
 * et le focus va au prénom de l'invitée, là où était le bouton « Inviter ». Puis le bloc de suivi : la liste relue toutes les 30 s dit
 * l'ouverture (la marmite l'annonce, sans prendre le focus) et l'arrivée (la place est la sienne, le focus reste sur son prénom ou y
 * va si le geste qui le tenait s'en va avec le suivi, les confettis repartent, le foyer est relu, et la marmite dit le prénom du membre,
 * que l'invitée a pu corriger en arrivant).
 * Au retour d'un retrait, la bulle dit que l'autre n'est plus dans le foyer, et prend le focus : le geste a mené ici.
 */
export function PageFoyer() {
  const queryClient = useQueryClient()
  const { data: foyer } = useFoyer()
  const { data: invitations } = useInvitations()
  const { data: moi } = useMoi()
  const reduit = useMouvementReduit()
  const router = useRouter()
  // L'annonce du retrait se prend à l'arrivée et s'efface de l'historique : revenir plus tard par « Précédent » n'est plus ce retour-là.
  const [retrait] = useState(() => router.state.location.state.removedMember)
  const bulleAuRepos = retrait ? textes.nEstPlusDansLeFoyer(retrait.firstName) : textes.bulleADeux
  const [arrivee, setArrivee] = useState<Invitation>()
  // L'arrivée à fêter : le foyer relu peut la compter déjà parmi les membres, sans que `arrivee` ait jamais tenu sa place à l'écran.
  const [arriveeAFeter, setArriveeAFeter] = useState<Invitation>()
  const [membreFete, setMembreFete] = useState<MembreDuFoyer>()
  const [bulle, setBulle] = useState<string>(bulleAuRepos)
  // La liste du rendu d'avant, avec le foyer d'alors : ce qui a changé depuis, c'est ce que le relevé a appris. Au retour sur l'écran, le
  // foyer et la liste sont relus ensemble ; le foyer qui répond le premier compte déjà l'invitée, et l'invitation suivie ne s'y lit plus.
  const [vus, setVus] = useState({ foyer, invitations })
  if (vus.invitations !== invitations) {
    setVus({ foyer, invitations })
    const avant = invitationSuivie(placesDuFoyer(vus.foyer, vus.invitations))
    const apres = avant && invitations.find((invitation) => invitation.id === avant.id)
    if (apres?.status === 'accepted') {
      setArrivee(apres)
      setArriveeAFeter(apres)
    } else if (apres?.status === 'opened' && avant?.status !== 'opened') {
      setBulle(textes.bulleOuverte(nomDeLInvitee(apres)))
    }
  }
  // Le foyer relu la compte parmi les membres : la place n'a plus à l'attendre, et la marmite dit le prénom qu'elle s'est donné.
  if (arrivee !== undefined && foyer.members.length >= foyer.seats) {
    const arrivante = foyer.members.find((membre) => !membre.is_me)
    setArrivee(undefined)
    setMembreFete(arrivante)
    setBulle(textes.bulleArrivee(arrivante?.first_name ?? nomDeLInvitee(arrivee)))
  }
  // Le foyer relu ne compte plus celle dont la marmite fête l'arrivée : elle est partie depuis, la marmite le dit.
  if (membreFete !== undefined && !foyer.members.some((membre) => membre.id === membreFete.id)) {
    setMembreFete(undefined)
    setBulle(textes.nEstPlusDansLeFoyer(membreFete.first_name))
  }
  const places = placesDuFoyer(foyer, invitations, arrivee)
  const suivie = invitationSuivie(places)
  const [feuilleOuverte, setFeuilleOuverte] = useState(false)
  // Les réussites fêtées : un compteur, que les confettis et la marmite suivent.
  const [fetes, setFetes] = useState(0)
  const [origine, setOrigine] = useState({ x: 0, y: 0 })
  const [envol, setEnvol] = useState(false)
  // L'invitation est partie : la fermeture de la feuille qui suit est la sienne, non un Échap.
  const envoyee = useRef(false)
  const cadre = useRef<HTMLDivElement>(null)
  const placeAPrendre = useRef<HTMLLIElement>(null)
  const nomDeLaPlace = useRef<HTMLParagraphElement>(null)
  const boutonInviter = useRef<HTMLButtonElement>(null)
  // L'invitation retirée : le focus ira à « Inviter » dès que la place libre sera rendue.
  const focusAInviter = useRef(false)
  const laBulle = useRef<HTMLParagraphElement>(null)
  const rangLibre = places.findIndex((place) => place.type !== 'membre')
  // Au complet, la place de l'autre : l'arrivée que le foyer relu compte déjà s'y fête (les confettis en partent, le focus y va).
  const rangAPrendre = rangLibre === -1 ? places.length - 1 : rangLibre

  const sousTitre = suivie
    ? (suivie.status === 'expired' ? textes.lienExpire : textes.estInvitee)(nomDeLInvitee(suivie))
    : places.some((place) => place.type === 'libre')
      ? textes.unePlaceLibre
      : textes.auComplet

  function fete() {
    const place = placeAPrendre.current?.getBoundingClientRect()
    const calque = cadre.current?.getBoundingClientRect()
    if (place && calque) setOrigine({ x: place.left - calque.left + place.width / 2, y: place.top - calque.top + place.height / 2 })
    setFetes((avant) => avant + 1)
  }

  const feteLArrivee = useEffectEvent(() => {
    // Le suivi est parti avec le geste qui avait le focus (« Copier le lien »…), que le navigateur a laissé tomber sur `body`.
    if (document.activeElement === document.body) nomDeLaPlace.current?.focus()
    fete()
    void queryClient.invalidateQueries({ queryKey: foyerOptions.queryKey })
  })

  useEffect(() => {
    if (arriveeAFeter !== undefined) feteLArrivee()
  }, [arriveeAFeter])

  useEffect(() => {
    if (router.state.location.state.removedMember === undefined) return
    // La coque porte le focus sur `data-focus-arrivee` à l'arrivée, mais au navigateur elle peut le faire avant que cet écran soit
    // monté (l'ancien est encore là) : il le pose aussi lui-même. Dans l'autre ordre, la coque le pose au même endroit.
    laBulle.current?.focus()
    void router.navigate({ to: '/foyer', replace: true, resetScroll: false, state: (avant) => ({ ...avant, removedMember: undefined }) })
  }, [router])

  useEffect(() => {
    if (!focusAInviter.current || boutonInviter.current === null) return
    focusAInviter.current = false
    boutonInviter.current.focus()
  })

  function surEnvoyee(invitation: Invitation) {
    queryClient.setQueryData(invitationsOptions.queryKey, (avant = []) => [invitation, ...avant.filter((autre) => autre.id !== invitation.id)])
    void queryClient.invalidateQueries({ queryKey: invitationsOptions.queryKey })
    envoyee.current = true
    setFeuilleOuverte(false)
  }

  function apresFermeture() {
    if (!envoyee.current) return
    envoyee.current = false
    fete()
    setBulle(textes.bulleJeLuiEcris)
    setEnvol(!reduit)
    nomDeLaPlace.current?.focus()
  }

  function surRetiree(invitation: Invitation) {
    queryClient.setQueryData(invitationsOptions.queryKey, (avant = []) => avant.filter((autre) => autre.id !== invitation.id))
    void queryClient.invalidateQueries({ queryKey: invitationsOptions.queryKey })
    setBulle(textes.bulleADeux)
    focusAInviter.current = true
  }

  return (
    <Screen className="flex min-h-dvh flex-col px-4.5 pt-11.5 pb-6">
      <div ref={cadre} className="relative mx-auto flex w-full max-w-130 flex-auto flex-col gap-3 min-[900px]:max-w-225">
        <Enter rang={0}>
          <Link to="/" aria-label={textes.retour} className="bouton bouton--blanc bouton--petit size-11.5 p-0 text-[22px]">
            <Retour />
          </Link>
        </Enter>
        <Enter rang={1}>
          <h1 className="titre mt-3 text-titre-m">{textes.titre}</h1>
          <p className="mt-1 text-libelle text-gris">{sousTitre}</p>
        </Enter>
        <Enter rang={2} className="mt-2 flex flex-col gap-3.5 min-[900px]:flex-row min-[900px]:items-start">
          <ul aria-label={textes.lesPlaces} className="grid grid-cols-2 gap-3.5 min-[900px]:shrink-0 min-[900px]:grid-cols-[220px_220px]">
            {places.map((place, rang) => (
              <LaPlace
                // Le rang, non la personne : la place libre qui devient l'invitée reste le même élément (le focus, l'origine des confettis).
                // oxlint-disable-next-line react/no-array-index-key -- deux places au plus, dans un ordre fixe
                key={rang}
                place={place}
                couleur={couleurDeLaPlace(place, foyer)}
                emailDeMoi={moi.email}
                responsable={moi.role === 'owner'}
                surInviter={() => setFeuilleOuverte(true)}
                ref={rang === rangAPrendre ? placeAPrendre : undefined}
                nomRef={rang === rangAPrendre ? nomDeLaPlace : undefined}
                inviterRef={rang === rangAPrendre ? boutonInviter : undefined}
              />
            ))}
          </ul>
          {suivie && (
            <div className="min-[900px]:min-w-0 min-[900px]:flex-auto">
              <SuiviDeLInvitation
                key={suivie.id}
                invitation={suivie}
                nom={nomDeLInvitee(suivie)}
                surRenvoyee={() => setBulle(textes.bulleJeLuiEcris)}
                surRetiree={() => surRetiree(suivie)}
              />
            </div>
          )}
        </Enter>
        <div className="mt-auto flex items-center gap-2 pt-6">
          <Pot key={fetes} etat={bulle === bulleAuRepos || bulle === textes.bulleADeux ? 'repos' : 'joie'} className="size-31 shrink-0" />
          <Bubble ref={laBulle} tabIndex={retrait ? -1 : undefined} data-focus-arrivee={retrait ? true : undefined} announce className="min-w-0 flex-auto">
            {bulle}
          </Bubble>
        </div>
        <Confetti declencheur={fetes} origine={origine} />
      </div>
      {envol && (
        <m.div
          key={fetes}
          data-envol=""
          aria-hidden="true"
          className="pointer-events-none fixed bottom-28 left-1/2 z-20 -ml-9 w-18"
          {...variantesEnvol()}
          onAnimationComplete={() => setEnvol(false)}
        >
          <Enveloppe />
        </m.div>
      )}
      <Sheet open={feuilleOuverte} onClose={() => setFeuilleOuverte(false)} afterClose={apresFermeture} title={textes.feuilleTitre}>
        <FormulaireDInvitation surEnvoyee={surEnvoyee} />
      </Sheet>
    </Screen>
  )
}

interface LaPlaceProps {
  place: Place
  couleur: MemberTone | undefined
  emailDeMoi: string | null
  /** Le responsable du foyer peut retirer l'autre personne (spec « Entrer », § 4.5). */
  responsable: boolean
  surInviter: () => void
  ref?: Ref<HTMLLIElement>
  nomRef?: Ref<HTMLParagraphElement>
  inviterRef?: Ref<HTMLButtonElement>
}

/** Une place : un avatar (le dessin ; le nom suit en texte), le nom, sa pastille ou le bouton « Inviter », et pour le responsable, sous l'autre, « Retirer du foyer ». */
function LaPlace({ place, couleur, emailDeMoi, responsable, surInviter, ref, nomRef, inviterRef }: LaPlaceProps) {
  const nom = nomDeLaPlace(place, emailDeMoi)
  return (
    <li ref={ref}>
      <Block className="flex h-full min-h-51.5 flex-col items-center gap-2 px-2.5 pt-4.5 pb-4 text-center">
        {place.type === 'libre' ? (
          <Avatar free aria-hidden="true" className="size-21.5 text-[40px]" />
        ) : (
          <Avatar
            name={nom}
            letter={initiale(nom)}
            tone={couleur}
            aria-hidden="true"
            className="size-21.5 text-[40px]"
          />
        )}
        {/* Focalisable même quand la place n'est plus à prendre : le focus posé sur le nom de l'invitée y reste à son arrivée. */}
        <p ref={nomRef} tabIndex={-1} className="titre max-w-full text-[22px] break-words">
          {nom}
        </p>
        <PastilleDeLaPlace place={place} surInviter={surInviter} inviterRef={inviterRef} />
        {responsable && place.type === 'membre' && !place.membre.is_me && (
          <Link to="/foyer/retirer/$id" params={{ id: place.membre.id }} className="lien lien--danger text-libelle">
            {textes.retirerDuFoyer}
          </Link>
        )}
      </Block>
    </li>
  )
}

function nomDeLaPlace(place: Place, emailDeMoi: string | null): string {
  switch (place.type) {
    case 'libre':
      return textes.placeLibre
    case 'invitee':
    case 'arrivee':
      return nomDeLInvitee(place.invitation)
    case 'membre':
      return place.membre.first_name ?? (place.membre.is_me ? emailDeMoi : null) ?? textes.sansPrenom
  }
}

function PastilleDeLaPlace({ place, surInviter, inviterRef }: { place: Place; surInviter: () => void; inviterRef?: Ref<HTMLButtonElement> }) {
  switch (place.type) {
    case 'libre':
      return (
        <Button ref={inviterRef} variant="jaune" size="petit" onClick={surInviter}>
          {textes.inviter}
        </Button>
      )
    case 'invitee':
      return place.invitation.status === 'expired' ? <Badge>{textes.expiree}</Badge> : <Badge tone="menthe">{textes.invitee}</Badge>
    case 'arrivee':
      return <Badge tone="menthe">{textes.dansLeFoyer}</Badge>
    case 'membre':
      return place.membre.is_me ? <Badge>{textes.cEstToi}</Badge> : <Badge tone="menthe">{textes.dansLeFoyer}</Badge>
  }
}

interface Refus {
  prenom?: string
  email?: string
}

/**
 * La feuille d'invitation. Le prénom vide et l'adresse mal formée sont refusés ici ; le reste, par l'API (`422`, sur le champ qu'elle
 * désigne, ou sur l'adresse quand c'est celle de l'hôte : `invitation_a_soi_meme`). Une clé d'idempotence par envoi : les reprises
 * automatiques d'un même envoi la gardent, une saisie corrigée en prend une neuve.
 */
function FormulaireDInvitation({ surEnvoyee }: { surEnvoyee: (invitation: Invitation) => void }) {
  const queryClient = useQueryClient()
  const invitation = useInvitation()
  const [refus, setRefus] = useState<Refus>({})
  const [alerte, setAlerte] = useState<string>()
  const enCours = useRef(false)
  const champPrenom = useRef<HTMLInputElement>(null)
  const champEmail = useRef<HTMLInputElement>(null)

  function refuse(nouveaux: Refus) {
    setRefus(nouveaux)
    ;(nouveaux.prenom ? champPrenom : champEmail).current?.focus()
  }

  async function envoie(evenement: FormEvent<HTMLFormElement>) {
    evenement.preventDefault()
    if (enCours.current) return
    const saisie = new FormData(evenement.currentTarget)
    const prenom = String(saisie.get('prenom') ?? '').trim()
    const email = String(saisie.get('email') ?? '').trim()
    setAlerte(undefined)
    const ici: Refus = { prenom: prenom === '' ? textes.prenomRefuse : undefined, email: estUneAdresse(email) ? undefined : entrer.emailMalForme }
    if (ici.prenom || ici.email) return refuse(ici)
    setRefus({})
    enCours.current = true
    try {
      const creee = await invitation.mutateAsync({ cle: nouvelleCle(), demande: { first_name: prenom, email } })
      surEnvoyee(invitationEnvoyee(creee, prenom, email))
    } catch (cause) {
      if (estRefus(cause, 422, 'invitation_a_soi_meme')) return refuse({ email: textes.tonAdresse })
      const champs = cause instanceof ErreurApi && cause.status === 422 ? champsRefuses(cause) : {}
      if (champs.prenom || champs.email) return refuse(champs)
      if (estRefus(cause, 409, 'foyer_complet')) void queryClient.invalidateQueries({ queryKey: foyerOptions.queryKey })
      // Déjà invitée : souvent par un premier envoi dont la réponse s'est perdue. Le suivi relu montre cette invitation.
      if (estRefus(cause, 409, 'invitation_deja_en_attente')) void queryClient.invalidateQueries({ queryKey: invitationsOptions.queryKey })
      setAlerte(phraseDuRefus(cause))
    } finally {
      enCours.current = false
    }
  }

  return (
    <form noValidate onSubmit={(evenement) => void envoie(evenement)} className="mt-4 flex flex-col gap-3">
      <Field ref={champPrenom} name="prenom" label={textes.sonPrenom} autoComplete="off" maxLength={PRENOM_MAX} erreur={refus.prenom} />
      <Field ref={champEmail} name="email" type="email" label={textes.sonEmail} autoComplete="off" erreur={refus.email} />
      {alerte && (
        <p role="alert" className="text-erreur">
          {alerte}
        </p>
      )}
      <Button type="submit" variant="jaune" busy={invitation.isPending}>
        {textes.envoyer}
      </Button>
      <p className="text-center text-libelle text-gris">{textes.note}</p>
    </form>
  )
}

function champsRefuses(cause: ErreurApi): Refus {
  const designe = (pointeur: string) => cause.errors?.some((erreur) => erreur.pointer === pointeur) ?? false
  return { prenom: designe('/first_name') ? textes.prenomRefuse : undefined, email: designe('/email') ? entrer.emailMalForme : undefined }
}

function phraseDuRefus(cause: unknown): string {
  if (estRefus(cause, 409, 'invitation_deja_en_attente')) return textes.dejaInvitee
  if (estRefus(cause, 429, 'quota_invitations')) return textes.quota
  if (estRefus(cause, 409, 'foyer_complet')) return textes.foyerComplet
  return phraseDErreur(cause).phrase
}

/**
 * L'invitation telle que la liste la rendra, écrite dans le cache sans attendre sa relecture. Le prénom et l'adresse sont ceux qu'on a tapés
 * quand la réponse est un rejeu (`null`) ; l'heure est celle de l'appareil, que la relecture remplace.
 */
function invitationEnvoyee(creee: components['schemas']['InvitationCreee'], prenom: string, email: string): Invitation {
  const maintenant = new Date().toISOString()
  return {
    id: creee.id,
    first_name: creee.first_name ?? prenom,
    email: creee.email ?? email,
    status: creee.status,
    mail: creee.mail,
    created_at: maintenant,
    expires_at: creee.expires_at,
    last_sent_at: maintenant,
    resend_count: 0,
    renewal_requested_at: null,
  }
}
