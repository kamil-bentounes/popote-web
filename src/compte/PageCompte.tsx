import { useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { AnimatePresence, useIsPresent } from 'motion/react'
import * as m from 'motion/react-m'
import { Fragment, useId, useRef, useState, type FormEvent, type Ref } from 'react'
import { ErreurApi } from '../api/erreurs'
import { appareilsOptions, useAppareils, useDeconnexion, useDeconnexionDesAutres, useDeconnexionDUnAppareil, type Appareil } from '../api/ressources/appareils'
import { nouvelleCle } from '../api/idempotence'
import { useFoyer } from '../api/ressources/foyer'
import { moiOptions, useChangementDePrenom, useMoi } from '../api/ressources/moi'
import { forgetEveryKitchen } from '../cooking/kept-kitchen'
import { phraseDErreur } from '../etats/phrase-erreur'
import { oublieLaSession } from '../etats/session-vue'
import { useAnnonce } from '../etats/useAnnonce'
import { compte as textes } from '../textes/compte'
import { Avatar } from '../ui/Avatar'
import { Badge } from '../ui/Badge'
import { Block } from '../ui/Block'
import { Button } from '../ui/Button'
import { classes } from '../ui/classes'
import { Enter } from '../ui/Enter'
import { Field } from '../ui/Field'
import { Ordinateur, Retour, Telephone } from '../ui/icones'
import { LinkButton } from '../ui/LinkButton'
import { initiale } from '../ui/initiale'
import { memberTone } from '../ui/memberTone'
import { variantesFermeture } from '../ui/mouvement'
import { Screen } from '../ui/Screen'
import { Sheet } from '../ui/Sheet'
import { useMouvementReduit } from '../ui/useMouvementReduit'
import { detailDeLAppareil, estUnTelephone, nomDeLAppareil, rangeLesAppareils } from './appareil'
import { MesEmpreintes } from './MesEmpreintes'
import { TelechargerMesDonnees } from './TelechargerMesDonnees'

/** La limite du prénom dans l'API (lettres, espaces, tirets, apostrophes : elle seule juge le reste). */
const PRENOM_MAX = 30

/** « Mon compte » (spec « Entrer », § 4.9) : qui est connecté, sur quels appareils, avec quelles empreintes ; et la sortie (§ 4.10). */
export function PageCompte() {
  return (
    <Screen className="min-h-dvh px-4.5 pt-11.5 pb-10">
      <div className="mx-auto flex max-w-130 flex-col gap-3">
        <Enter rang={0}>
          <Link to="/" aria-label={textes.retour} className="bouton bouton--blanc bouton--petit size-11.5 p-0 text-[22px]">
            <Retour />
          </Link>
        </Enter>
        <Enter rang={1}>
          <h1 className="titre mt-3 text-titre-m">{textes.titre}</h1>
        </Enter>
        <Enter rang={2}>
          <Identite />
        </Enter>
        <MesAppareils />
        <MesEmpreintes />
        <Enter rang={7}>
          <TelechargerMesDonnees />
        </Enter>
        <Enter rang={8}>
          <MeDeconnecter />
        </Enter>
        <Enter rang={9} className="mt-2 flex flex-col items-center">
          <QuitterPopote />
        </Enter>
      </div>
    </Screen>
  )
}

const TAILLE_DE_L_AVATAR = 'size-14 shrink-0 text-[27px]'

/** L'adresse passe à la ligne après « @ » ou devant un point ; `break-words` ne coupe un morceau qu'en dernier recours, s'il est trop long. */
function EmailWithBreaks({ email }: { email: string }) {
  return email.split(/(?<=@)|(?=\.)/).map((part, index) => (
    <Fragment key={index}>
      {index > 0 && <wbr />}
      {part}
    </Fragment>
  ))
}

/** Dans un foyer, l'avatar prend la couleur choisie dans « Notre foyer » : elle change l'avatar partout (spec « Foyer et réglages », § 8). */
function AvatarDansLeFoyer({ nom }: { nom: string }) {
  const { data: foyer } = useFoyer()
  const moi = foyer.members.find((membre) => membre.is_me)
  return <Avatar name={nom} letter={initiale(nom)} tone={moi && memberTone(moi.color_slot)} className={TAILLE_DE_L_AVATAR} />
}

/** Dans un foyer, partir se choisit d'abord (quitter le foyer, ou tout supprimer) ; sans foyer, il ne reste qu'à supprimer son compte. */
function QuitterPopote() {
  const { data: moi } = useMoi()
  return (
    <Link to={moi.household === null ? '/compte/supprimer' : '/compte/partir'} className="lien lien--danger">
      {textes.quitterPopote}
    </Link>
  )
}

/**
 * Le prénom et l'adresse ; sans prénom (pas encore donné), l'adresse nomme la personne. « Modifier » change le prénom, seulement dans un
 * foyer : l'API le refuse à qui n'en a plus (`403 aucun_foyer`).
 */
function Identite() {
  const { data: moi } = useMoi()
  const [feuilleOuverte, setFeuilleOuverte] = useState(false)
  const [note, setNote] = useState('')
  const annonce = useAnnonce(note)
  const nom = moi.display_name ?? moi.email ?? ''

  function change(prenom: string) {
    setFeuilleOuverte(false)
    setNote(textes.prenomChange(prenom))
  }

  return (
    <div className="flex flex-col gap-2">
      <Block className="flex items-center gap-3 px-3.5 py-3">
        {moi.household === null ? <Avatar name={nom} letter={initiale(nom)} className={TAILLE_DE_L_AVATAR} /> : <AvatarDansLeFoyer nom={nom} />}
        <div className="min-w-0 flex-auto">
          {moi.display_name !== null && <p className="titre break-words text-bouton">{moi.display_name}</p>}
          <p className="break-words text-libelle text-gris">{moi.email && <EmailWithBreaks email={moi.email} />}</p>
        </div>
        {moi.household !== null && (
          <Button variant="blanc" size="petit" className="px-3 text-effet" aria-label={textes.modifierTonPrenom} onClick={() => setFeuilleOuverte(true)}>
            {textes.modifier}
          </Button>
        )}
      </Block>
      <output className="mx-1 text-note">{annonce}</output>
      <Sheet open={feuilleOuverte} onClose={() => setFeuilleOuverte(false)} title={textes.modifierTonPrenom}>
        {feuilleOuverte && <FormulaireDuPrenom prenom={moi.display_name ?? ''} surChange={change} />}
      </Sheet>
    </div>
  )
}

/**
 * Le nouveau prénom, dans la feuille. Vide, il ne part pas (le prénom ne se retire pas) ; l'API juge le reste (`422`). Une clé
 * d'idempotence par envoi : les reprises automatiques d'un même envoi la gardent, un prénom corrigé en prend une neuve.
 */
function FormulaireDuPrenom({ prenom, surChange }: { prenom: string; surChange: (prenom: string) => void }) {
  const queryClient = useQueryClient()
  const changement = useChangementDePrenom()
  const [erreur, setErreur] = useState<string>()
  const [alerte, setAlerte] = useState<string>()
  const enCours = useRef(false)
  const champ = useRef<HTMLInputElement>(null)

  async function envoie(evenement: FormEvent<HTMLFormElement>) {
    evenement.preventDefault()
    if (enCours.current) return
    const nouveau = String(new FormData(evenement.currentTarget).get('prenom') ?? '').trim()
    setAlerte(undefined)
    if (nouveau === '') {
      setErreur(textes.prenomRefuse)
      champ.current?.focus()
      return
    }
    enCours.current = true
    setErreur(undefined)
    try {
      const moi = await changement.mutateAsync({ cle: nouvelleCle(), prenom: nouveau })
      queryClient.setQueryData(moiOptions.queryKey, moi)
      surChange(moi.display_name ?? nouveau)
    } catch (cause) {
      if (cause instanceof ErreurApi && cause.status === 422) {
        setErreur(textes.prenomRefuse)
        champ.current?.focus()
      } else setAlerte(phraseDErreur(cause).phrase)
    } finally {
      enCours.current = false
    }
  }

  return (
    <form noValidate onSubmit={(evenement) => void envoie(evenement)} className="mt-4 flex flex-col gap-3">
      <Field ref={champ} name="prenom" label={textes.tonPrenom} autoComplete="given-name" maxLength={PRENOM_MAX} defaultValue={prenom} erreur={erreur} />
      {alerte && (
        <p role="alert" className="text-erreur">
          {alerte}
        </p>
      )}
      <Button type="submit" busy={changement.isPending}>
        {textes.enregistrer}
      </Button>
    </form>
  )
}

/**
 * Les appareils, celui-ci d'abord : chacun se déconnecte d'un geste, ou tous les autres ensemble. Une seule fermeture à la fois :
 * la garde (`enCours`) retient le second appui, que `busy` ne retient qu'au rendu suivant. Après une fermeture, le focus ne se perd
 * pas avec la ligne qui part : il va au bouton de la ligne suivante, ou au titre du bloc (spec « Entrer », § 11).
 */
function MesAppareils() {
  const queryClient = useQueryClient()
  const { data } = useAppareils()
  const appareils = rangeLesAppareils(data)
  const deconnexion = useDeconnexionDUnAppareil()
  const deconnexionDesAutres = useDeconnexionDesAutres()
  const [note, setNote] = useState('')
  const [alerte, setAlerte] = useState<string>()
  const annonce = useAnnonce(note)
  const enCours = useRef(false)
  const titre = useRef<HTMLHeadingElement>(null)
  const boutons = useRef(new Map<string, HTMLButtonElement>())
  const titreId = useId()
  // Les dates se lisent par rapport à l'ouverture de la page : « hier à 19 h 40 » ne bouge pas sous les yeux.
  const [maintenant] = useState(() => new Date())
  const autres = appareils.filter((appareil) => !appareil.current)
  const retenu = deconnexion.isPending || deconnexionDesAutres.isPending

  const garde = async (action: () => Promise<void>) => {
    if (enCours.current) return
    enCours.current = true
    setAlerte(undefined)
    try {
      await action()
    } catch (erreur) {
      setAlerte(phraseDErreur(erreur).phrase)
    } finally {
      enCours.current = false
    }
  }

  const retire = (fermes: (appareil: Appareil) => boolean) =>
    queryClient.setQueryData(appareilsOptions.queryKey, (avant) => avant?.filter((appareil) => !fermes(appareil)))

  const deconnecte = (appareil: Appareil) =>
    garde(async () => {
      try {
        await deconnexion.mutateAsync(appareil.id)
      } catch (erreur) {
        // L'API ne la connaît plus : elle est déjà fermée, ce qu'on voulait.
        if (!(erreur instanceof ErreurApi && erreur.status === 404)) throw erreur
      }
      const suivant = appareils.slice(appareils.indexOf(appareil) + 1).find((autre) => !autre.current)
      ;(suivant === undefined ? titre.current : boutons.current.get(suivant.id))?.focus()
      setNote(textes.estDeconnecte(nomDeLAppareil(appareil)))
      retire((ferme) => ferme.id === appareil.id)
    })

  const deconnecteLesAutres = () =>
    garde(async () => {
      await deconnexionDesAutres.mutateAsync()
      titre.current?.focus()
      setNote(textes.autresDeconnectes)
      retire((appareil) => !appareil.current)
    })

  return (
    <>
      <Enter rang={3}>
        <h2 ref={titre} id={titreId} tabIndex={-1} className="titre mt-1 text-[19px]">
          {textes.mesAppareils}
        </h2>
      </Enter>
      <Enter rang={4} className="flex flex-col gap-2">
        <Block className="px-3.5 py-1">
          <ul aria-labelledby={titreId} className="divide-y-[length:var(--trait-fin)] divide-filet">
            <AnimatePresence initial={false}>
              {appareils.map((appareil) => (
                <LigneDAppareil
                  key={appareil.id}
                  appareil={appareil}
                  maintenant={maintenant}
                  occupe={deconnexion.isPending && deconnexion.variables === appareil.id}
                  retenu={retenu}
                  deconnecte={() => void deconnecte(appareil)}
                  refBouton={(bouton) => {
                    if (bouton) boutons.current.set(appareil.id, bouton)
                    return () => {
                      boutons.current.delete(appareil.id)
                    }
                  }}
                />
              ))}
            </AnimatePresence>
          </ul>
        </Block>
        {alerte && (
          <p role="alert" className="text-erreur">
            {alerte}
          </p>
        )}
        <output className="mx-1 text-note">{annonce}</output>
        {autres.length > 0 && (
          <LinkButton className="self-start" onClick={() => void deconnecteLesAutres()} aria-disabled={retenu || undefined}>
            {textes.deconnecterLesAutres}
          </LinkButton>
        )}
      </Enter>
    </>
  )
}

interface LigneProps {
  appareil: Appareil
  maintenant: Date
  /** Sa fermeture est en cours. */
  occupe: boolean
  /** Une fermeture est en cours, la sienne ou une autre. */
  retenu: boolean
  deconnecte: () => void
  refBouton: Ref<HTMLButtonElement>
}

/** Une ligne : l'appareil, sa dernière activité, et son bouton. Elle se referme en partant, et n'est plus atteignable pendant ce temps. */
function LigneDAppareil({ appareil, maintenant, occupe, retenu, deconnecte, refBouton }: LigneProps) {
  const present = useIsPresent()
  const reduit = useMouvementReduit()
  const detailId = useId()
  const nom = nomDeLAppareil(appareil)
  const Icone = estUnTelephone(appareil.os) ? Telephone : Ordinateur
  return (
    <m.li {...variantesFermeture(reduit)} inert={!present} className={classes('flex items-center gap-3 py-2.5', !present && 'overflow-hidden')}>
      <span className="grid size-10.5 flex-none place-items-center rounded-tampon border-[length:var(--trait-fin)] border-encre bg-lilas-pale text-[22px]">
        <Icone />
      </span>
      <div className="min-w-0 flex-auto">
        <p className="font-extrabold">{nom}</p>
        <p id={detailId} className="text-pastille text-gris">
          {detailDeLAppareil(appareil, maintenant)}
        </p>
      </div>
      {appareil.current ? (
        <Badge tone="menthe">{textes.ici}</Badge>
      ) : (
        <Button
          ref={refBouton}
          variant="blanc"
          size="petit"
          className="px-3 text-effet"
          aria-label={textes.deconnecterLAppareil(nom)}
          aria-describedby={detailId}
          busy={occupe}
          pause={retenu && !occupe}
          onClick={deconnecte}
        >
          {textes.deconnecter}
        </Button>
      )}
    </m.li>
  )
}

/**
 * Fermer la session de cet appareil. La page part d'abord, le cache se vide ensuite : vidé sous la page encore montée, il la ferait relire
 * ses données, sans session (une `401`, lue comme une session expirée). Une session déjà finie (`401`) mène aussi à la porte.
 */
function MeDeconnecter() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const deconnexion = useDeconnexion()
  const [alerte, setAlerte] = useState<string>()
  const enCours = useRef(false)

  const deconnecte = async () => {
    if (enCours.current) return
    enCours.current = true
    setAlerte(undefined)
    try {
      await deconnexion.mutateAsync()
    } catch (erreur) {
      if (!(erreur instanceof ErreurApi && erreur.status === 401)) {
        setAlerte(phraseDErreur(erreur).phrase)
        enCours.current = false
        return
      }
    }
    await forgetEveryKitchen()
    oublieLaSession('fermee')
    await navigate({ to: '/entrer', replace: true })
    queryClient.clear()
  }

  return (
    <div className="flex flex-col gap-2">
      <Button variant="blanc" busy={deconnexion.isPending} onClick={() => void deconnecte()}>
        {textes.meDeconnecter}
      </Button>
      {alerte && (
        <p role="alert" className="text-center text-erreur">
          {alerte}
        </p>
      )}
    </div>
  )
}
