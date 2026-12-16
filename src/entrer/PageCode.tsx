import { useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { ErreurApi, ErreurReseau, TropDeDemandes } from '../api/erreurs'
import { moiOptions } from '../api/ressources/moi'
import { useDemandeDeCode, useOuvertureParCode } from '../api/ressources/connexion'
import { useCompteARebours } from '../etats/compte-a-rebours'
import { readableMinutes } from '../etats/duree-lisible'
import { phraseDErreur } from '../etats/phrase-erreur'
import { entrer as textes } from '../textes/entrer'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Confetti } from '../ui/Confetti'
import { classes } from '../ui/classes'
import { CodeCells, type EtatDuCode } from '../ui/CodeCells'
import { Enter } from '../ui/Enter'
import { Fleche } from '../ui/icones'
import { DUREES } from '../ui/mouvement'
import { BulleDeLEmpreinte } from './BulleDeLEmpreinte'
import { DecorEntree } from './DecorEntree'
import { oublieLaDemande, retiensLaDemande, type DemandeDeCode } from './demande-de-code'
import { empreinteProposee, type CapaciteDeCle } from './empreinte'
import { Enveloppe } from './Enveloppe'
import { origineDesConfettis } from './origine-des-confettis'
import { Renvoi } from './Renvoi'
import { useEntreeParEmpreinte, type EntreeParEmpreinte } from './useEntreeParEmpreinte'

/** Le temps de laisser sauter les six cases (160 ms chacune, 50 ms d'écart : spec § 10) avant de quitter l'écran. */
const SAUT_DES_CASES_MS = DUREES.decalageEntree * 6 + 160 + 100

/** « 14:59 » : les minutes et les secondes qu'il reste. */
const decompte = (secondes: number) => `${String(Math.floor(secondes / 60)).padStart(2, '0')}:${String(secondes % 60).padStart(2, '0')}`

interface Props {
  demande: DemandeDeCode
  /** Où aller après la connexion (déjà passé par `cheminSur`) ; sinon l'accueil. */
  retour?: string
  /** Ce que le navigateur sait faire d'une clé d'accès (`capaciteDuNavigateur`). */
  capacite: CapaciteDeCle
}

/**
 * Le code (spec « Entrer », § 4.2). Un seul champ réel porte la saisie (`CodeCells`) ; à six chiffres l'envoi part seul. Trois issues : juste
 * (les cases sautent, puis la proposition d'empreinte, qui se saute elle-même au besoin), refusé (`401` : un seul état pour faux, expiré ou
 * épuisé, jamais un compteur d'essais) et la pause (`429`), dont le temps vient de l'API ; l'empreinte proposée y reste une porte. La pause
 * d'un code tapé fige les cases ; celle d'un nouveau code demandé ne freine que les demandes : le code déjà reçu fait encore entrer. Les
 * adresses et le code ne quittent jamais la mémoire de la page.
 */
export function PageCode({ demande: demandeInitiale, retour, capacite }: Props) {
  const naviguer = useNavigate()
  const cache = useQueryClient()
  const ouverture = useOuvertureParCode()
  const renvoi = useDemandeDeCode()
  const [demande, setDemande] = useState(demandeInitiale)
  const fini = useRef(false)
  const champ = useRef<HTMLInputElement>(null)
  const pauses = useRef(0)
  const [etat, setEtat] = useState<EtatDuCode>('saisie')
  // Changer d'essai remonte les cases : c'est ainsi que le code d'un refus se vide (voir `CodeCells`).
  const [essai, setEssai] = useState(0)
  // `de` : ce que l'API a freiné, le code tapé (`ouverture`) ou la demande d'un nouveau code (`renvoi`).
  const [pause, setPause] = useState<{ erreur: TropDeDemandes; depuis: number; de: 'ouverture' | 'renvoi' }>()
  const restant = useCompteARebours(pause?.erreur.retryApresS ?? 0, pause?.erreur)
  const [autre, setAutre] = useState<string>()
  const [nouveau, setNouveau] = useState(false)
  // Combien de codes ont été demandés : le renvoi repart de zéro à chaque nouveau (sa pause, `resend_after_s`, est celle de la dernière demande).
  const [demandes, setDemandes] = useState(0)
  const proposee = empreinteProposee(capacite)
  const empreinte = useEntreeParEmpreinte({ retour, remplissage: false })

  const refuse = etat === 'faux'
  const joie = etat === 'juste'
  const fige = pause?.de === 'ouverture'

  function recommence(suivant: EtatDuCode) {
    setEtat(suivant)
    setEssai((precedent) => precedent + 1)
  }

  function traite(erreur: unknown, de: 'ouverture' | 'renvoi') {
    if (erreur instanceof TropDeDemandes) {
      pauses.current += 1
      setPause({ erreur, depuis: pauses.current, de })
      setAutre(undefined)
      setEtat('saisie')
      // Le bouton du renvoi, qui avait peut-être le focus, laisse place à la pastille : le focus va aux cases, que la note décrit.
      champ.current?.focus()
      return
    }
    if (erreur instanceof ErreurApi && erreur.status === 401) {
      setAutre(undefined)
      recommence('faux')
      return
    }
    if (erreur instanceof ErreurReseau) {
      // Le code est peut-être passé sans que la réponse nous revienne : la session existe-t-elle ? Une `moi` lue maintenant (jamais celle du cache) le dit.
      void cache
        .fetchQuery({ ...moiOptions, staleTime: 0 })
        .then(reussit, () => aPeineDit(erreur))
      return
    }
    aPeineDit(erreur)
  }

  /**
   * Le code gardé pendant une pause du code tapé est plein : il ne repartirait pas tout seul. Les cases se vident et reprennent le focus.
   * Après celle d'un nouveau code, les chiffres en cours de saisie restent.
   */
  function finitLaPause() {
    setPause(undefined)
    if (fige) recommence('saisie')
  }

  /** Une panne : la phrase commune, et des cases vides à retaper (un code plein ne repartirait pas tout seul). */
  function aPeineDit(erreur: unknown) {
    setAutre(phraseDErreur(erreur).phrase)
    recommence('saisie')
  }

  /**
   * La session est ouverte : le cache est vidé (rien de ce que la personne d'avant avait lu ne reste pour celle qui entre, constat de F21),
   * la demande oubliée, les cases sautent, puis la proposition d'empreinte. La redirection ne dépend pas de l'écran : « Retour » appuyé
   * pendant l'envoi ne laisse pas une personne connectée à la porte.
   */
  function reussit() {
    if (fini.current) return
    fini.current = true
    cache.clear()
    oublieLaDemande()
    setEtat('juste')
    setTimeout(() => void naviguer({ to: '/entrer/cle', search: { retour }, replace: true }), SAUT_DES_CASES_MS)
  }

  async function ouvre(code: string) {
    if (ouverture.isPending || renvoi.isPending || fige || fini.current) return
    setAutre(undefined)
    setNouveau(false)
    try {
      await ouverture.mutateAsync({ email: demande.email, codeRequestId: demande.codeRequestId, code })
    } catch (erreur) {
      traite(erreur, 'ouverture')
      return
    }
    reussit()
  }

  async function demandeUnNouveauCode() {
    if (renvoi.isPending || ouverture.isPending || fini.current) return
    setAutre(undefined)
    try {
      const reponse = await renvoi.mutateAsync(demande.email)
      if (fini.current) return
      const suivante: DemandeDeCode = { email: demande.email, codeRequestId: reponse.code_request_id, renvoiApresS: reponse.resend_after_s }
      retiensLaDemande(suivante)
      setDemande(suivante)
      setDemandes((precedent) => precedent + 1)
      setNouveau(true)
      recommence('saisie')
    } catch (erreur) {
      traite(erreur, 'renvoi')
    }
  }

  const messages = {
    saisie: pause ? textes.pause(readableMinutes(restant)) : nouveau ? textes.nouveauCodeParti : textes.codeDuree,
    juste: textes.codeJuste,
    faux: textes.codeRefuse,
  }

  return (
    <DecorEntree
      soleil="rose"
      disposition="code"
      bulle={proposee ? <BulleDeLEmpreinte refusee={empreinte.refusee} /> : undefined}
      marmite={joie ? 'joie' : refuse ? 'inquiet' : pause ? 'sommeil' : 'repos'}
      retour={
        <Link to="/entrer" search={{ retour }} aria-label={textes.codeRetour} onClick={oublieLaDemande} className="lien absolute top-4 left-4 z-10 grid size-12 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0 shadow-dur-petit">
          <Fleche className="size-5 rotate-180" />
        </Link>
      }
      decor={<Enveloppe className="absolute top-2 -right-14 w-20 rotate-[10deg] min-[900px]:top-6 min-[900px]:-right-24 min-[900px]:w-36" />}
      fete={<Confetti declencheur={joie ? 1 : 0} origine={origineDesConfettis()} />}
    >
      <div className="flex flex-col gap-3 pt-2 pb-8 min-[900px]:pt-0 min-[900px]:pb-0">
        <Enter rang={1}>
          <h1 className="titre text-titre-m">{textes.codeTitre}</h1>
        </Enter>
        <Enter rang={2}>
          <p className="text-gris">
            {textes.codePartDebut}
            <b className="text-encre break-words">{demande.email}</b>
            {textes.codePartFin}
          </p>
        </Enter>
        <Enter rang={3}>
          <CodeCells
            key={essai}
            ref={champ}
            label={textes.codeLibelle}
            etat={etat}
            messages={messages}
            readOnly={fige}
            // oxlint-disable-next-line jsx-a11y/no-autofocus -- les cases remontées après un refus reprennent le focus que la remontée leur a ôté
            autoFocus={essai > 0}
            className={classes(pause && '[&_.cases-message]:text-erreur', 'mt-1')}
            onChange={() => {
              if (refuse) setEtat('saisie')
            }}
            onComplete={(code) => void ouvre(code)}
          />
        </Enter>
        {(autre ?? empreinte.erreur) && (
          <p role="alert" className="text-center text-erreur">
            {autre ?? empreinte.erreur}
          </p>
        )}
        {pause ? (
          <Pause key={pause.depuis} restant={restant} surFin={finitLaPause} empreinte={proposee ? empreinte : undefined} />
        ) : (
          <Renvoi key={demandes} apresS={demande.renvoiApresS} depuis={demande} jaune={refuse} occupe={renvoi.isPending || joie} renvoie={() => void demandeUnNouveauCode()} />
        )}
      </div>
    </DecorEntree>
  )
}

/**
 * La pastille du décompte de la pause, « Nouveau code possible dans MM:SS », qui rend la main à zéro. L'empreinte proposée y garde son
 * bouton : la pause ne bloque que les codes.
 */
function Pause({ restant, surFin, empreinte }: { restant: number; surFin: () => void; empreinte?: EntreeParEmpreinte }) {
  useEffect(() => {
    if (restant === 0) surFin()
  }, [restant, surFin])
  return (
    <Enter rang={4} className="flex flex-col items-center gap-3">
      <Badge tone="lilas">{textes.nouveauCodePossible(decompte(restant))}</Badge>
      {empreinte && (
        <Button busy={empreinte.occupe} onClick={empreinte.entre} className="w-full">
          {textes.entrerAvecEmpreinte}
        </Button>
      )}
    </Enter>
  )
}
