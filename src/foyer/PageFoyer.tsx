import { useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import * as m from 'motion/react-m'
import { useRef, useState, type FormEvent, type Ref } from 'react'
import { ErreurApi } from '../api/erreurs'
import { nouvelleCle } from '../api/idempotence'
import { foyerOptions, useFoyer } from '../api/ressources/foyer'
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
import { variantesEnvol } from '../ui/mouvement'
import { Pot } from '../ui/Pot'
import { Screen } from '../ui/Screen'
import { Sheet } from '../ui/Sheet'
import { useMouvementReduit } from '../ui/useMouvementReduit'
import { invitationSuivie, placesDuFoyer, type Place } from './places'

/** Le prénom que l'API accepte : 30 caractères au plus (elle juge le reste : lettres, espaces, tirets, apostrophes). */
const PRENOM_MAX = 30

const initiale = (nom: string) => (Array.from(nom)[0] ?? '').toLocaleUpperCase('fr')

const nomDeLInvitee = (invitation: Invitation) => invitation.first_name ?? invitation.email ?? textes.sansPrenom

/**
 * « Notre foyer » (spec « Entrer », § 4.5) : les deux places, et la feuille qui invite dans la place libre. Une invitation envoyée se fête
 * la feuille fermée (le `<dialog>` modal couvre tout le reste) : l'enveloppe s'envole, les confettis partent de la place, la marmite le dit,
 * et le focus va au prénom de l'invitée, là où était le bouton « Inviter ».
 */
export function PageFoyer() {
  const queryClient = useQueryClient()
  const { data: foyer } = useFoyer()
  const { data: invitations } = useInvitations()
  const { data: moi } = useMoi()
  const reduit = useMouvementReduit()
  const places = placesDuFoyer(foyer, invitations)
  const suivie = invitationSuivie(places)
  const [feuilleOuverte, setFeuilleOuverte] = useState(false)
  // Les invitations fêtées : un compteur, que les confettis et la marmite suivent.
  const [fetes, setFetes] = useState(0)
  const [origine, setOrigine] = useState({ x: 0, y: 0 })
  const [envol, setEnvol] = useState(false)
  // L'invitation est partie : la fermeture de la feuille qui suit est la sienne, non un Échap.
  const envoyee = useRef(false)
  const cadre = useRef<HTMLDivElement>(null)
  const placeAPrendre = useRef<HTMLLIElement>(null)
  const nomDeLaPlace = useRef<HTMLParagraphElement>(null)
  const rangAPrendre = places.findIndex((place) => place.type !== 'membre')

  const sousTitre = suivie ? textes.estInvitee(nomDeLInvitee(suivie)) : rangAPrendre === -1 ? textes.auComplet : textes.unePlaceLibre

  function surEnvoyee(invitation: Invitation) {
    queryClient.setQueryData(invitationsOptions.queryKey, (avant = []) => [invitation, ...avant.filter((autre) => autre.id !== invitation.id)])
    void queryClient.invalidateQueries({ queryKey: invitationsOptions.queryKey })
    envoyee.current = true
    setFeuilleOuverte(false)
  }

  function apresFermeture() {
    if (!envoyee.current) return
    envoyee.current = false
    const place = placeAPrendre.current?.getBoundingClientRect()
    const calque = cadre.current?.getBoundingClientRect()
    if (place && calque) setOrigine({ x: place.left - calque.left + place.width / 2, y: place.top - calque.top + place.height / 2 })
    setFetes((avant) => avant + 1)
    setEnvol(!reduit)
    nomDeLaPlace.current?.focus()
  }

  return (
    <Screen className="flex min-h-dvh flex-col px-4.5 pt-11.5 pb-6">
      <div ref={cadre} className="relative mx-auto flex w-full max-w-130 flex-auto flex-col gap-3 min-[900px]:max-w-225">
        <Enter rang={0}>
          <Link to="/accueil" aria-label={textes.retour} className="bouton bouton--blanc bouton--petit size-11.5 p-0 text-[22px]">
            <Retour />
          </Link>
        </Enter>
        <Enter rang={1}>
          <h1 className="titre mt-3 text-titre-m">{textes.titre}</h1>
          <p className="mt-1 text-libelle text-gris">{sousTitre}</p>
        </Enter>
        <Enter rang={2}>
          <ul aria-label={textes.lesPlaces} className="mt-2 grid grid-cols-2 gap-3.5 min-[900px]:grid-cols-[220px_220px]">
            {places.map((place, rang) => (
              <LaPlace
                // Le rang, non la personne : la place libre qui devient l'invitée reste le même élément (le focus, l'origine des confettis).
                // oxlint-disable-next-line react/no-array-index-key -- deux places au plus, dans un ordre fixe
                key={rang}
                place={place}
                emailDeMoi={moi.email}
                surInviter={() => setFeuilleOuverte(true)}
                ref={rang === rangAPrendre ? placeAPrendre : undefined}
                nomRef={rang === rangAPrendre ? nomDeLaPlace : undefined}
              />
            ))}
          </ul>
        </Enter>
        <div className="mt-auto flex items-center gap-2 pt-6">
          <Pot key={fetes} etat={fetes > 0 ? 'joie' : 'repos'} className="size-31 shrink-0" />
          <Bubble announce className="min-w-0 flex-auto">
            {fetes > 0 ? textes.bulleJeLuiEcris : textes.bulleADeux}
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
  emailDeMoi: string | null
  surInviter: () => void
  ref?: Ref<HTMLLIElement>
  nomRef?: Ref<HTMLParagraphElement>
}

/** Une place : un avatar (le dessin ; le nom suit en texte), le nom, et sa pastille ou le bouton « Inviter ». */
function LaPlace({ place, emailDeMoi, surInviter, ref, nomRef }: LaPlaceProps) {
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
            tone={place.type === 'membre' && place.membre.is_me ? 'jaune' : 'menthe'}
            aria-hidden="true"
            className="size-21.5 text-[40px]"
          />
        )}
        <p ref={nomRef} tabIndex={nomRef ? -1 : undefined} className="titre max-w-full text-[22px] break-words">
          {nom}
        </p>
        <PastilleDeLaPlace place={place} surInviter={surInviter} />
      </Block>
    </li>
  )
}

function nomDeLaPlace(place: Place, emailDeMoi: string | null): string {
  switch (place.type) {
    case 'libre':
      return textes.placeLibre
    case 'invitee':
      return nomDeLInvitee(place.invitation)
    case 'membre':
      return place.membre.first_name ?? (place.membre.is_me ? emailDeMoi : null) ?? textes.sansPrenom
  }
}

function PastilleDeLaPlace({ place, surInviter }: { place: Place; surInviter: () => void }) {
  switch (place.type) {
    case 'libre':
      return (
        <Button variant="jaune" size="petit" onClick={surInviter}>
          {textes.inviter}
        </Button>
      )
    case 'invitee':
      return <Badge tone="menthe">{textes.invitee}</Badge>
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
 * désigne). Une clé d'idempotence par envoi : les reprises automatiques d'un même envoi la gardent, une saisie corrigée en prend une neuve.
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
      const champs = cause instanceof ErreurApi && cause.status === 422 ? champsRefuses(cause) : {}
      if (champs.prenom || champs.email) return refuse(champs)
      if (estRefus(cause, 409, 'foyer_complet')) void queryClient.invalidateQueries({ queryKey: foyerOptions.queryKey })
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

const estRefus = (cause: unknown, statut: number, code: string) => cause instanceof ErreurApi && cause.status === statut && cause.code === code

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
