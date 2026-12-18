import { useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import * as m from 'motion/react-m'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ErreurApi, ErreurReseau, TropDeDemandes } from '../api/erreurs'
import {
  CLE_DU_VERDICT,
  hoteDuLienEchu,
  inspecteLeLien,
  lienMort,
  useAcceptation,
  useDemandeDeCodeDuLien,
  useDemandeDeNouveauLien,
  type VerdictDuLien,
} from '../api/ressources/lien-d-invitation'
import { moiOptions } from '../api/ressources/moi'
import { dureeLisible } from '../etats/duree-lisible'
import { phraseDErreur } from '../etats/phrase-erreur'
import { useAnnonce } from '../etats/useAnnonce'
import { LegalLinks } from '../legal/LegalLinks'
import { entrer } from '../textes/entrer'
import { invitation as textes } from '../textes/invitation'
import { Avatar } from '../ui/Avatar'
import { Block } from '../ui/Block'
import { Button } from '../ui/Button'
import { classes } from '../ui/classes'
import { CodeCells, type EtatDuCode } from '../ui/CodeCells'
import { Confetti } from '../ui/Confetti'
import { Enter } from '../ui/Enter'
import type { EtatMarmite } from '../ui/etatsMarmite'
import { Field } from '../ui/Field'
import { initiale } from '../ui/initiale'
import { toneAmong } from '../ui/memberTone'
import { COURBES, DUREES } from '../ui/mouvement'
import { useMouvementReduit } from '../ui/useMouvementReduit'
import { DecorEntree } from './DecorEntree'
import { isFirstNameTooLong } from './first-name'
import { oublieLeJeton } from './jeton-d-invitation'
import { origineDesConfettis } from './origine-des-confettis'
import { Renvoi } from './Renvoi'

/** Le temps de la fête (maquette) : les avatars se rejoignent, les confettis tombent, puis la proposition d'empreinte. */
const FETE_MS = 1700
/** Le pas dont chaque avatar glisse vers l'autre à la réussite (maquette). */
const RAPPROCHEMENT_PX = 17
/** Les chiffres du code reçu par mail. */
const LONGUEUR_DU_CODE = 6
/**
 * Le contrat du code d'invitation ne dit pas quand en redemander un (pas de `resend_after_s`) ; l'API, elle, ne remplace pas un code de moins de
 * 60 secondes (elle rend la même demande, sans mail). Le bouton attend donc ce temps-là : il ne promet pas un mail qui ne partirait pas.
 */
const RENVOI_APRES_S = 60

/** Les refus de l'acceptation qui ont leur écran (`409`), et le lien qui ne mène plus au foyer. */
const REFUS = ['compte_existant', 'foyer_complet', 'deja_dans_un_foyer', 'session_differente'] as const
type Refus = (typeof REFUS)[number]
type Issue = 'morte' | Refus

const estUnRefus = (code: string | undefined): code is Refus => REFUS.some((refus) => refus === code)

const estUtilise = (erreur: unknown) => erreur instanceof ErreurApi && erreur.status === 410 && erreur.code === 'invitation_utilisee'

type LienValable = Extract<VerdictDuLien, { issue: 'valable' }>

/** Rejoindre un foyer par le lien de l'invitation (spec « Entrer », § 4.7). */
export function PageInvitation({ verdict }: { verdict: VerdictDuLien }) {
  if (verdict.issue === 'morte') return <IssueDuLien issue="morte" />
  if (verdict.issue === 'echue') return <LienEchu key={verdict.jeton} jeton={verdict.jeton} hote={verdict.hote} />
  // Un autre lien ouvert dans la même page est un autre écran : rien de la saisie du précédent ne reste.
  return <Rejoindre key={verdict.jeton} lien={verdict} />
}

interface DemandeDuCode {
  codeRequestId?: string
  /** L'heure à partir de laquelle l'API enverra un nouveau code. */
  renvoiPossibleA: number
}

/**
 * Le lien valable : le prénom à confirmer, et le code du mail quand le lien a été copié (`needs_mail_code`). L'appui envoie l'acceptation, une
 * seule fois même appuyé deux fois. Réussite : la session est ouverte, le cache vidé (rien de la personne d'avant ne reste), le jeton oublié,
 * puis la fête et la proposition d'empreinte, qui mène à la bienvenue. Les refus ont chacun leur écran ; le code refusé se retape.
 */
function Rejoindre({ lien }: { lien: LienValable }) {
  const { jeton, invitation } = lien
  const hote = invitation.host_first_name
  const avecCode = lien.codeRequestId !== undefined
  const naviguer = useNavigate()
  const cache = useQueryClient()
  const acceptation = useAcceptation()
  const renvoi = useDemandeDeCodeDuLien()
  const champ = useRef<HTMLInputElement>(null)
  // Levé de l'appui à la fin de son traitement, vérification du réseau comprise : `isPending` retombe dès la réponse.
  const enCours = useRef(false)
  const fini = useRef(false)
  // Une acceptation partie sans réponse peut être passée : l'essai suivant l'apprendra du lien qui a servi.
  const sansReponse = useRef(false)
  const [prenom, setPrenom] = useState(invitation.invited_first_name ?? '')
  const [erreurDuPrenom, setErreurDuPrenom] = useState<string>()
  const [alerte, setAlerte] = useState<string>()
  const [verification, setVerification] = useState(false)
  const [issue, setIssue] = useState<Issue>()
  // Échu entre l'ouverture et l'appui : l'hôte qui peut en renvoyer un.
  const [hoteAPrevenir, setHoteAPrevenir] = useState<string>()
  const [rejoint, setRejoint] = useState(false)
  const annonce = useAnnonce(rejoint ? textes.teVoila : '')

  const [demande, setDemande] = useState<DemandeDuCode>(() => ({ codeRequestId: lien.codeRequestId, renvoiPossibleA: Date.now() + RENVOI_APRES_S * 1000 }))
  const [code, setCode] = useState('')
  const [etatDuCode, setEtatDuCode] = useState<EtatDuCode>('saisie')
  // Changer d'essai remonte les cases : c'est ainsi que le code d'un refus se vide (voir `CodeCells`).
  const [essai, setEssai] = useState(0)
  // Le bouton « Recevoir un nouveau code » n'apparaît qu'après un code refusé (maquette), avec le temps qu'il reste à attendre.
  const [renvoiApresS, setRenvoiApresS] = useState<number>()
  const [nouveau, setNouveau] = useState(false)

  function videLesCases(etat: EtatDuCode) {
    setEtatDuCode(etat)
    setCode('')
    setEssai((precedent) => precedent + 1)
  }

  /** Un refus qui a son écran : le lien n'a plus rien à faire en mémoire. */
  function abandonne(suivante: Issue) {
    oublieLeJeton()
    cache.removeQueries({ queryKey: CLE_DU_VERDICT })
    setIssue(suivante)
  }

  function reussit() {
    if (fini.current) return
    fini.current = true
    cache.clear()
    oublieLeJeton()
    setRejoint(true)
    // La suite ne dépend pas de l'écran : la personne est dans le foyer, elle ne reste pas sur un lien qui a servi.
    setTimeout(() => void naviguer({ to: '/entrer/cle', search: { retour: '/bienvenue' }, replace: true }), FETE_MS)
  }

  async function dansUnFoyer(): Promise<boolean> {
    try {
      return (await cache.fetchQuery({ ...moiOptions, staleTime: 0 })).household !== null
    } catch {
      return false
    }
  }

  async function lienUtilise(): Promise<boolean> {
    try {
      await inspecteLeLien(jeton)
      return false
    } catch (erreur) {
      return estUtilise(erreur)
    }
  }

  /**
   * Une acceptation restée sans réponse est passée si une session est ouverte dans un foyer ET que le lien a servi. La session seule ne
   * suffit pas : une personne déjà connectée dans son foyer en a une, que l'acceptation soit passée ou non.
   */
  async function aRejoint(lienDejaUtilise: boolean): Promise<boolean> {
    setVerification(true)
    try {
      const [foyer, utilise] = await Promise.all([dansUnFoyer(), lienDejaUtilise || lienUtilise()])
      return foyer && utilise
    } finally {
      setVerification(false)
    }
  }

  /** Ce que toute demande de l'écran peut recevoir : la pause, le lien échu ou mort, ou la phrase commune. */
  function ditLaPanne(erreur: unknown) {
    const hoteDuLien = hoteDuLienEchu(erreur)
    if (erreur instanceof TropDeDemandes) setAlerte(entrer.tropDeDemandes(dureeLisible(erreur.retryApresS)))
    else if (hoteDuLien !== undefined) setHoteAPrevenir(hoteDuLien)
    else if (lienMort(erreur)) abandonne('morte')
    else setAlerte(phraseDErreur(erreur).phrase)
  }

  async function traiteLeRefus(erreur: unknown) {
    if (erreur instanceof ErreurApi && erreur.status === 409 && estUnRefus(erreur.code)) return abandonne(erreur.code)
    if (erreur instanceof ErreurApi && erreur.status === 401 && avecCode) {
      videLesCases('faux')
      // Le décompte part de la demande du code, pas du refus : l'API compte depuis la demande.
      setRenvoiApresS((deja) => deja ?? Math.max(0, Math.ceil((demande.renvoiPossibleA - Date.now()) / 1000)))
      return
    }
    if (erreur instanceof ErreurApi && erreur.status === 422 && erreur.errors?.some((refus) => refus.pointer === '/first_name')) {
      setErreurDuPrenom(textes.prenomRefuse)
      champ.current?.focus()
      return
    }
    // Sans réponse, ou le lien a servi depuis un essai resté sans réponse : peut-être l'acceptation même.
    const aVerifier = erreur instanceof ErreurReseau || (sansReponse.current && estUtilise(erreur))
    if (erreur instanceof ErreurReseau) sansReponse.current = true
    if (aVerifier && (await aRejoint(estUtilise(erreur)))) return reussit()
    ditLaPanne(erreur)
  }

  async function rejoins(evenement: FormEvent<HTMLFormElement>) {
    evenement.preventDefault()
    if (enCours.current || fini.current || renvoi.isPending || (avecCode && code.length < LONGUEUR_DU_CODE)) return
    const corrige = prenom.trim()
    if (isFirstNameTooLong(corrige)) {
      setErreurDuPrenom(textes.prenomRefuse)
      champ.current?.focus()
      return
    }
    enCours.current = true
    setAlerte(undefined)
    setNouveau(false)
    try {
      await acceptation.mutateAsync({
        token: jeton,
        firstName: corrige === '' ? undefined : corrige,
        ...(avecCode ? { codeRequestId: demande.codeRequestId, code } : {}),
      })
      reussit()
    } catch (erreur) {
      await traiteLeRefus(erreur)
    } finally {
      enCours.current = false
    }
  }

  async function demandeUnNouveauCode() {
    if (enCours.current || fini.current || renvoi.isPending) return
    setAlerte(undefined)
    try {
      const { code_request_id } = await renvoi.mutateAsync(jeton)
      if (fini.current) return
      // La même demande revient quand l'API garde le code d'avant : aucun mail n'est parti, l'écran ne dit pas le contraire.
      setNouveau(code_request_id !== demande.codeRequestId)
      setDemande({ codeRequestId: code_request_id, renvoiPossibleA: Date.now() + RENVOI_APRES_S * 1000 })
      setRenvoiApresS(RENVOI_APRES_S)
      videLesCases('saisie')
    } catch (erreur) {
      ditLaPanne(erreur)
    }
  }

  if (issue) return <IssueDuLien issue={issue} hote={hote} apresUnEssai />
  if (hoteAPrevenir !== undefined) return <LienEchu jeton={jeton} hote={hoteAPrevenir} apresUnEssai />

  const nomDeLInvitee = prenom.trim()
  return (
    <DecorEntree
      disposition="invitation"
      figure={<DeuxPlaces hote={hote} couleurDeLHote={invitation.host_color_slot} invitee={nomDeLInvitee} rejoint={rejoint} />}
      fete={<Confetti declencheur={rejoint ? 1 : 0} origine={origineDesConfettis()} />}
    >
      <form noValidate onSubmit={rejoins} className="flex flex-col gap-2.5 pt-2 min-[900px]:pt-0">
        <Enter rang={1}>
          <h1 className="titre text-center text-titre-l break-words">{textes.salut(invitation.invited_first_name)}</h1>
        </Enter>
        {hote && (
          <Enter rang={2}>
            <p className="text-center text-gris">{textes.tAttend(hote)}</p>
          </Enter>
        )}
        <Enter rang={3}>
          <Block className="flex items-center gap-3 px-4 py-3.5">
            <span
              aria-hidden="true"
              className={classes(
                'grid size-11.5 flex-none place-items-center rounded-petit border-[length:var(--trait)] border-encre font-titre text-bouton',
                avecCode ? 'bg-jaune-pale' : 'bg-menthe-pale',
              )}
            >
              {avecCode ? '@' : '✓'}
            </span>
            <span>
              <b className="block">{avecCode ? textes.codePart : textes.adresseVerifiee}</b>
              <span className="text-note text-gris">{avecCode ? textes.ouTuAsRecu : textes.parLeLien}</span>
            </span>
          </Block>
        </Enter>
        <Enter rang={4}>
          <Field
            ref={champ}
            label={textes.prenom}
            name="prenom"
            autoComplete="given-name"
            value={prenom}
            readOnly={rejoint}
            onChange={(evenement) => {
              setPrenom(evenement.target.value)
              setErreurDuPrenom(undefined)
            }}
            erreur={erreurDuPrenom}
          />
        </Enter>
        {avecCode && (
          <Enter rang={5}>
            <CodeCells
              key={essai}
              label={entrer.codeLibelle}
              etat={etatDuCode}
              messages={{ saisie: nouveau ? entrer.nouveauCodeParti : undefined, faux: entrer.codeRefuse }}
              readOnly={rejoint}
              // oxlint-disable-next-line jsx-a11y/no-autofocus -- les cases remontées après un refus reprennent le focus que la remontée leur a ôté
              autoFocus={essai > 0}
              onChange={(saisi) => {
                setCode(saisi)
                if (etatDuCode === 'faux') setEtatDuCode('saisie')
              }}
            />
          </Enter>
        )}
        <Enter rang={6}>
          <Button type="submit" pause={avecCode && code.length < LONGUEUR_DU_CODE && !rejoint} busy={acceptation.isPending || verification} className="w-full">
            {rejoint ? textes.teVoila : textes.rejoindre}
          </Button>
        </Enter>
        {!avecCode && (
          <Enter rang={7}>
            <p className="text-center text-note text-gris">{textes.rienDAutre}</p>
          </Enter>
        )}
        {alerte && (
          <p role="alert" className="text-center text-erreur">
            {alerte}
          </p>
        )}
        {renvoiApresS !== undefined && !rejoint && (
          <Renvoi key={demande.codeRequestId} apresS={renvoiApresS} depuis={demande} jaune occupe={renvoi.isPending} renvoie={() => void demandeUnNouveauCode()} />
        )}
        <output className="sr-seul">{annonce}</output>
      </form>
      <Enter rang={8}>
        <LegalLinks className="mt-2.5 pb-8 text-note min-[900px]:pb-0" />
      </Enter>
    </DecorEntree>
  )
}

/**
 * Les deux places du foyer : l'hôte, plein, et l'invitée, en pointillés, dont la lettre suit le prénom tapé. À la réussite, ils glissent l'un
 * vers l'autre et l'invitée se remplit ; en mouvement réduit, elle se remplit sans glisser. Chacun a déjà la couleur qu'il aura dans le
 * foyer : l'hôte la sienne, l'invitée la première libre, celle qu'elle recevra en arrivant.
 */
function DeuxPlaces({
  hote,
  couleurDeLHote,
  invitee,
  rejoint,
}: {
  hote: string | null
  couleurDeLHote: number | null
  invitee: string
  rejoint: boolean
}) {
  const reduit = useMouvementReduit()
  const pas = rejoint && !reduit ? RAPPROCHEMENT_PX : 0
  const transition = { duration: DUREES.entree / 1000, ease: COURBES.rebond }
  return (
    <div className="flex gap-8.5">
      {hote && (
        <m.div animate={{ x: pas }} transition={transition}>
          <Avatar name={hote} letter={initiale(hote)} tone={toneAmong(couleurDeLHote, [])} className="size-27.5" />
        </m.div>
      )}
      <m.div animate={{ x: -pas }} transition={transition}>
        {invitee === '' ? (
          <Avatar free className="size-27.5" />
        ) : (
          <Avatar
            name={invitee}
            letter={initiale(invitee)}
            tone={toneAmong(null, [couleurDeLHote])}
            className={classes('size-27.5', !rejoint && 'avatar--libre')}
          />
        )}
      </m.div>
    </div>
  )
}

interface ContenuDeLIssue {
  marmite: EtatMarmite
  titre: string
  texte?: string
  suite: ReactNode
}

function contenuDeLIssue(issue: Issue, hote: string | null): ContenuDeLIssue {
  const dejaUnCompte = (
    <Link to="/entrer" className="lien">
      {textes.dejaUnCompte}
    </Link>
  )
  const retourAccueil = (
    <Link to="/" className="lien">
      {textes.retourAccueil}
    </Link>
  )
  switch (issue) {
    case 'morte':
      return { marmite: 'inquiet', titre: textes.lienMortTitre, texte: textes.lienMortTexte, suite: dejaUnCompte }
    case 'foyer_complet':
      return { marmite: 'inquiet', titre: textes.foyerComplet, suite: dejaUnCompte }
    case 'compte_existant':
      return {
        marmite: 'repos',
        titre: textes.compteExistantTitre,
        texte: textes.compteExistantTexte,
        suite: (
          <Link to="/entrer" className="bouton">
            {entrer.entrer}
          </Link>
        ),
      }
    case 'deja_dans_un_foyer':
      return { marmite: 'inquiet', titre: textes.dejaDansUnFoyerTitre, texte: textes.dejaDansUnFoyerTexte(hote), suite: retourAccueil }
    case 'session_differente':
      return { marmite: 'inquiet', titre: textes.autreCompteTitre, texte: textes.autreCompteTexte, suite: retourAccueil }
  }
}

/**
 * Un lien qui ne mène pas au foyer : il ne marche plus, ou l'acceptation a été refusée. Venu après un appui (`apresUnEssai`), l'écran a
 * remplacé le formulaire sous le focus : le titre le prend, sans quoi un lecteur d'écran resterait sur un bouton disparu.
 */
function IssueDuLien({ issue, hote = null, apresUnEssai = false }: { issue: Issue; hote?: string | null; apresUnEssai?: boolean }) {
  const titre = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (apresUnEssai) titre.current?.focus()
  }, [apresUnEssai])
  const { marmite, titre: texteDuTitre, texte, suite } = contenuDeLIssue(issue, hote)
  return (
    <DecorEntree soleil="ciel" marmite={marmite} disposition="issue">
      <div className="flex flex-col gap-3 pt-6 pb-8 text-center min-[900px]:pt-0 min-[900px]:pb-0">
        <Enter rang={1}>
          <h1 ref={titre} tabIndex={-1} className="titre text-titre-m outline-none">
            {texteDuTitre}
          </h1>
        </Enter>
        {texte && (
          <Enter rang={2}>
            <p className="text-gris">{texte}</p>
          </Enter>
        )}
        <Enter rang={3} className="mt-3 flex flex-col items-center">
          {suite}
        </Enter>
      </div>
    </DecorEntree>
  )
}

interface LienEchuProps {
  jeton: string
  hote: string
  apresUnEssai?: boolean
}

/**
 * Le lien échu (spec « Entrer », § 4.7) : la personne demande un neuf, l'hôte reçoit sa demande (R1). L'API répond pareil pour tout jeton :
 * l'écran dit « Demande envoyée » sans savoir si un mail part (un par jour au plus). La demande faite, le jeton n'a plus rien à faire en
 * mémoire ; la phrase remplace le bouton sous le focus, et le prend.
 */
function LienEchu({ jeton, hote, apresUnEssai = false }: LienEchuProps) {
  const cache = useQueryClient()
  const demande = useDemandeDeNouveauLien()
  const titre = useRef<HTMLHeadingElement>(null)
  const envoyee = useRef<HTMLParagraphElement>(null)
  const [alerte, setAlerte] = useState<string>()
  useEffect(() => {
    if (apresUnEssai) titre.current?.focus()
  }, [apresUnEssai])
  useEffect(() => {
    if (demande.isSuccess) envoyee.current?.focus()
  }, [demande.isSuccess])

  async function demandeUnLien() {
    if (demande.isPending) return
    setAlerte(undefined)
    try {
      await demande.mutateAsync(jeton)
    } catch (erreur) {
      setAlerte(erreur instanceof TropDeDemandes ? entrer.tropDeDemandes(dureeLisible(erreur.retryApresS)) : phraseDErreur(erreur).phrase)
      return
    }
    oublieLeJeton()
    cache.removeQueries({ queryKey: CLE_DU_VERDICT })
  }

  return (
    <DecorEntree soleil="ciel" marmite={demande.isSuccess ? 'joie' : 'inquiet'} disposition="issue">
      <div className="flex flex-col gap-3 pt-6 pb-8 text-center min-[900px]:pt-0 min-[900px]:pb-0">
        <Enter rang={1}>
          <h1 ref={titre} tabIndex={-1} className="titre text-titre-m outline-none">
            {textes.lienEchuTitre}
          </h1>
        </Enter>
        <Enter rang={2}>
          <p className="text-gris">{textes.lienEchuTexte(hote)}</p>
        </Enter>
        <Enter rang={3} className="mt-3 flex flex-col items-center gap-4">
          {demande.isSuccess ? (
            <p ref={envoyee} tabIndex={-1} className="titre text-[18px] outline-none">
              {textes.demandeEnvoyee(hote)}
            </p>
          ) : (
            <Button variant="jaune" busy={demande.isPending} onClick={() => void demandeUnLien()} className="w-full">
              {textes.demanderUnNouveauLien}
            </Button>
          )}
          {alerte && (
            <p role="alert" className="text-erreur">
              {alerte}
            </p>
          )}
          <Link to="/entrer" className="lien">
            {textes.dejaUnCompte}
          </Link>
        </Enter>
      </div>
    </DecorEntree>
  )
}
