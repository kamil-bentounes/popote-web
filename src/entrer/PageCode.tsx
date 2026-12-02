import { useQueryClient } from '@tanstack/react-query'
import { Link, useRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { ErreurApi, TropDeDemandes } from '../api/erreurs'
import { useDemandeDeCode, useOuvertureParCode } from '../api/ressources/connexion'
import { useCompteARebours } from '../etats/compte-a-rebours'
import { dureeLisible } from '../etats/duree-lisible'
import { phraseDErreur } from '../etats/phrase-erreur'
import { entrer as textes } from '../textes/entrer'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Confetti } from '../ui/Confetti'
import { classes } from '../ui/classes'
import { CodeCells, type EtatDuCode } from '../ui/CodeCells'
import { Enter } from '../ui/Enter'
import { Fleche } from '../ui/icones'
import { LinkButton } from '../ui/LinkButton'
import { DUREES } from '../ui/mouvement'
import { DecorEntree } from './DecorEntree'
import { oublieLaDemande, retiensLaDemande, type DemandeDeCode } from './demande-de-code'
import { Enveloppe } from './Enveloppe'

/** Le temps de laisser sauter les six cases (160 ms chacune, 50 ms d'écart : spec § 10) avant de quitter l'écran. */
const SAUT_DES_CASES_MS = DUREES.decalageEntree * 6 + 160 + 100

/** « 14:59 » : les minutes et les secondes qu'il reste. */
const decompte = (secondes: number) => `${String(Math.floor(secondes / 60)).padStart(2, '0')}:${String(secondes % 60).padStart(2, '0')}`

/** Le jet part du milieu du décor : toute la largeur sur un téléphone, la moitié gauche sur un PC (900 px et plus). */
const origineDesConfettis = () => ({ x: window.matchMedia('(min-width: 900px)').matches ? window.innerWidth / 4 : window.innerWidth / 2, y: 160 })

interface Props {
  demande: DemandeDeCode
  /** Où aller après la connexion (déjà passé par `cheminSur`) ; sinon l'accueil. */
  retour?: string
}

/**
 * Le code (spec « Entrer », § 4.2). Un seul champ réel porte la saisie (`CodeCells`) ; à six chiffres l'envoi part seul. Trois issues : juste
 * (les cases sautent, puis l'écran suivant), refusé (`401` : un seul état pour faux, expiré ou épuisé, jamais un compteur d'essais) et la
 * pause (`429`), dont le temps vient de l'API. Les adresses et le code ne quittent jamais la mémoire de la page.
 */
export function PageCode({ demande: demandeInitiale, retour }: Props) {
  const routeur = useRouter()
  const cache = useQueryClient()
  const ouverture = useOuvertureParCode()
  const renvoi = useDemandeDeCode()
  const [demande, setDemande] = useState(demandeInitiale)
  const [etat, setEtat] = useState<EtatDuCode>('saisie')
  // Changer d'essai remonte les cases : c'est ainsi que le code d'un refus se vide (voir `CodeCells`).
  const [essai, setEssai] = useState(0)
  const [pause, setPause] = useState<{ erreur: TropDeDemandes; depuis: number }>()
  const [autre, setAutre] = useState<string>()
  const [nouveau, setNouveau] = useState(false)

  const refuse = etat === 'faux'
  const joie = etat === 'juste'

  useEffect(() => {
    if (!joie) return
    const minuteur = setTimeout(() => void routeur.history.replace(retour ?? '/accueil'), SAUT_DES_CASES_MS)
    return () => clearTimeout(minuteur)
  }, [joie, retour, routeur])

  function recommence(suivant: EtatDuCode) {
    setEtat(suivant)
    setEssai((precedent) => precedent + 1)
  }

  function traite(erreur: unknown) {
    if (erreur instanceof TropDeDemandes) {
      setPause({ erreur, depuis: Date.now() })
      setAutre(undefined)
      setEtat('saisie')
      return
    }
    if (erreur instanceof ErreurApi && erreur.status === 401) {
      setAutre(undefined)
      recommence('faux')
      return
    }
    setAutre(phraseDErreur(erreur).phrase)
  }

  async function ouvre(code: string) {
    if (ouverture.isPending || pause || joie) return
    setAutre(undefined)
    setNouveau(false)
    try {
      await ouverture.mutateAsync({ email: demande.email, codeRequestId: demande.codeRequestId, code })
    } catch (erreur) {
      traite(erreur)
      return
    }
    // Rien de ce que la personne d'avant avait lu ne reste pour celle qui entre : le cache est vidé à chaque connexion (constat de F21).
    cache.clear()
    oublieLaDemande()
    setEtat('juste')
  }

  async function demandeUnNouveauCode() {
    if (renvoi.isPending) return
    setAutre(undefined)
    try {
      const reponse = await renvoi.mutateAsync(demande.email)
      const suivante: DemandeDeCode = { email: demande.email, codeRequestId: reponse.code_request_id, renvoiApresS: reponse.resend_after_s }
      retiensLaDemande(suivante)
      setDemande(suivante)
      setNouveau(true)
      recommence('saisie')
    } catch (erreur) {
      traite(erreur)
    }
  }

  const messages = {
    saisie: pause ? textes.pause(dureeLisible(pause.erreur.retryApresS)) : nouveau ? textes.nouveauCodeParti : textes.codeDuree,
    juste: textes.codeJuste,
    faux: textes.codeRefuse,
  }

  return (
    <DecorEntree
      soleil="rose"
      petit
      marmite={joie ? 'joie' : refuse ? 'inquiet' : pause ? 'sommeil' : 'repos'}
      retour={
        <Link to="/entrer" search={{ retour }} aria-label={textes.codeRetour} className="lien absolute top-4 left-4 z-10 grid size-12 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0 shadow-dur-petit">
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
            <b className="text-encre">{demande.email}</b>
            {textes.codePartFin}
          </p>
        </Enter>
        <Enter rang={3}>
          <CodeCells
            key={essai}
            label={textes.codeLibelle}
            etat={etat}
            messages={messages}
            readOnly={pause !== undefined}
            // oxlint-disable-next-line jsx-a11y/no-autofocus -- les cases remontées après un refus reprennent le focus que la remontée leur a ôté
            autoFocus={essai > 0}
            className={classes(pause && '[&_.cases-message]:text-erreur', 'mt-1')}
            onChange={() => {
              if (refuse) setEtat('saisie')
            }}
            onComplete={(code) => void ouvre(code)}
          />
        </Enter>
        {autre && (
          <p role="alert" className="text-center text-erreur">
            {autre}
          </p>
        )}
        {pause ? (
          <Pause key={pause.depuis} erreur={pause.erreur} surFin={() => setPause(undefined)} />
        ) : (
          <Renvoi demande={demande} jaune={refuse} occupe={renvoi.isPending} renvoie={() => void demandeUnNouveauCode()} />
        )}
      </div>
    </DecorEntree>
  )
}

/** Le gîte du décompte de la pause : la pastille « Nouveau code possible dans MM:SS », qui rend la main à zéro. */
function Pause({ erreur, surFin }: { erreur: TropDeDemandes; surFin: () => void }) {
  const restant = useCompteARebours(erreur.retryApresS, erreur)
  useEffect(() => {
    if (restant === 0) surFin()
  }, [restant, surFin])
  return (
    <Enter rang={4} className="flex justify-center">
      <Badge tone="lilas">{textes.nouveauCodePossible(decompte(restant))}</Badge>
    </Enter>
  )
}

/** « Recevoir un nouveau code », toujours visible : en pause (`aria-disabled`, il garde le focus) tant que `renvoiApresS` court. */
function Renvoi({ demande, jaune, occupe, renvoie }: { demande: DemandeDeCode; jaune: boolean; occupe: boolean; renvoie: () => void }) {
  const restant = useCompteARebours(demande.renvoiApresS, demande)
  const attend = restant > 0
  const libelle = attend ? textes.nouveauCodeDans(restant) : textes.nouveauCode
  return (
    <Enter rang={4} className="flex justify-center">
      {jaune ? (
        <Button variant="jaune" pause={attend} busy={occupe} onClick={renvoie} className="w-full">
          {libelle}
        </Button>
      ) : (
        <LinkButton aria-disabled={attend || occupe || undefined} onClick={() => !attend && !occupe && renvoie()}>
          {libelle}
        </LinkButton>
      )}
    </Enter>
  )
}
