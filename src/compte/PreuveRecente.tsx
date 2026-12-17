import { browserSupportsWebAuthn, startAuthentication } from '@simplewebauthn/browser'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type Ref } from 'react'
import { ErreurApi, TropDeDemandes } from '../api/erreurs'
import { empreintesOptions } from '../api/ressources/cles'
import { demandeUnCodeDePreuve, demandeUnDefiDePreuve, prouveParCle, prouveParCode } from '../api/ressources/preuve'
import { Renvoi } from '../entrer/Renvoi'
import { dureeLisible } from '../etats/duree-lisible'
import { phraseDErreur } from '../etats/phrase-erreur'
import { useAnnonce } from '../etats/useAnnonce'
import { compte as textes } from '../textes/compte'
import { entrer } from '../textes/entrer'
import { Button } from '../ui/Button'
import { classes } from '../ui/classes'
import { CodeCells, type EtatDuCode } from '../ui/CodeCells'
import { Cadenas, Coche } from '../ui/icones'
import { Sheet } from '../ui/Sheet'

interface DemandeDeCode {
  codeRequestId: string
  renvoiApresS: number
}

/** Les refus qui renvoient au code sans rien dire : pas de clé, une page qui n'en admet pas, une empreinte que l'API ne reconnaît pas. */
const versLeCode = (erreur: unknown, statut: number, code: string) => erreur instanceof ErreurApi && erreur.status === statut && erreur.code === code

interface Props {
  /** L'adresse où part le code ; `null` pour un compte qui n'en a pas. */
  email: string | null
  /** La preuve est faite : l'API accepte les gestes sensibles pendant 5 minutes. */
  surPreuve: () => void
  ref?: Ref<HTMLButtonElement>
  'aria-describedby'?: string
}

/**
 * « Prouve que c'est toi » (spec « Entrer », § 5) : l'empreinte d'abord, et sinon (pas de clé, empreinte annulée ou refusée, navigateur
 * qui n'en sait rien) une feuille où l'on tape le code reçu par mail. Réussie, le bouton reste à sa place, menthe pâle : « C'est bien
 * toi ». Le focus ne bouge pas, la région `status` le dit. Une panne s'affiche sous le bouton sans envoyer de mail : le code ne part que
 * si l'empreinte n'a pas pu servir.
 */
export function PreuveRecente({ email, surPreuve, ref, 'aria-describedby': decritPar }: Props) {
  const [prouvee, setProuvee] = useState(false)
  const [occupe, setOccupe] = useState(false)
  const [alerte, setAlerte] = useState<string>()
  const [demande, setDemande] = useState<DemandeDeCode>()
  const enCours = useRef(false)
  const queryClient = useQueryClient()
  const annonce = useAnnonce(prouvee ? textes.cEstBienToi : '')
  // L'empreinte en cours, arrêtée si l'on quitte l'écran : le navigateur ne la demande pas sur la page suivante.
  const essai = useRef<AbortController>(undefined)
  useEffect(() => () => essai.current?.abort(), [])

  async function prouve() {
    if (enCours.current || prouvee || demande) return
    enCours.current = true
    const controle = new AbortController()
    essai.current = controle
    setAlerte(undefined)
    setOccupe(true)
    try {
      if (browserSupportsWebAuthn() && (await parEmpreinte(controle.signal))) reussit()
      else if (!controle.signal.aborted) await demandeUnCode()
    } catch (erreur) {
      if (!controle.signal.aborted) setAlerte(erreur instanceof TropDeDemandes ? entrer.tropDeDemandes(dureeLisible(erreur.retryApresS)) : phraseDErreur(erreur).phrase)
    } finally {
      enCours.current = false
      setOccupe(false)
    }
  }

  /** Vrai si l'empreinte a prouvé ; faux si c'est au code de le faire ; une panne remonte. */
  async function parEmpreinte(signal: AbortSignal): Promise<boolean> {
    let optionsJSON
    try {
      optionsJSON = await demandeUnDefiDePreuve(signal)
    } catch (erreur) {
      if (versLeCode(erreur, 409, 'aucune_cle') || versLeCode(erreur, 403, 'cle_origine_non_admise')) return false
      throw erreur
    }
    let reponse
    try {
      reponse = await startAuthentication({ optionsJSON, overrideGetOptions: (options) => ({ ...options, signal }) })
    } catch {
      // Annulée, refusée, ou aucune clé de la personne sur cet appareil : le navigateur ne dit pas laquelle, le code reste.
      return false
    }
    try {
      await prouveParCle(reponse)
    } catch (erreur) {
      if (versLeCode(erreur, 403, 'preuve_incorrecte')) return false
      throw erreur
    }
    // L'API vient de poser l'usage de la clé : « Mes empreintes », sur le même écran, le dit sans attendre un rechargement.
    void queryClient.invalidateQueries({ queryKey: empreintesOptions.queryKey })
    return true
  }

  async function demandeUnCode() {
    const reponse = await demandeUnCodeDePreuve()
    setDemande({ codeRequestId: reponse.code_request_id, renvoiApresS: reponse.resend_after_s })
  }

  function reussit() {
    setDemande(undefined)
    setProuvee(true)
    surPreuve()
  }

  return (
    <div className="flex flex-col gap-2">
      <Button
        ref={ref}
        variant="blanc"
        busy={occupe}
        // Faite, elle reste focalisable et n'agit plus : le focus ne se perd pas, et l'on ne prouve pas deux fois.
        pause={prouvee}
        className={classes(prouvee && 'bg-menthe-pale text-encre')}
        aria-describedby={decritPar}
        onClick={() => void prouve()}
      >
        {prouvee ? <Coche className="size-5" /> : <Cadenas className="size-5" />}
        {prouvee ? textes.cEstBienToi : textes.prouveQueCEstToi}
      </Button>
      {alerte !== undefined && (
        <p role="alert" className="text-center text-erreur">
          {alerte}
        </p>
      )}
      <output className="sr-seul">{annonce}</output>
      <Sheet open={demande !== undefined} onClose={() => setDemande(undefined)} title={textes.unCodePartVers(email ?? textes.tonAdresse)}>
        {demande && <FeuilleDuCode demande={demande} surJuste={reussit} />}
      </Sheet>
    </div>
  )
}

/**
 * Le code de la preuve, dans la feuille : six chiffres, l'envoi part seul. Refusé (`403 preuve_incorrecte`, un seul état pour faux, expiré
 * ou épuisé), les cases se vident ; trop d'essais (`429`), elles attendent la fin de la pause. Un nouveau code remplace la demande.
 * La feuille ne garde pas son contenu : rouverte, elle repart de la demande qu'on lui donne.
 */
function FeuilleDuCode({ demande: demandeInitiale, surJuste }: { demande: DemandeDeCode; surJuste: () => void }) {
  const [demande, setDemande] = useState(demandeInitiale)
  const [etat, setEtat] = useState<EtatDuCode>('saisie')
  // Changer d'essai remonte les cases : c'est ainsi que le code d'un refus se vide (voir `CodeCells`).
  const [essai, setEssai] = useState(0)
  const [demandes, setDemandes] = useState(0)
  const [nouveau, setNouveau] = useState(false)
  const [pause, setPause] = useState<TropDeDemandes>()
  const [alerte, setAlerte] = useState<string>()
  const [occupe, setOccupe] = useState(false)
  const enCours = useRef(false)

  function recommence(suivant: EtatDuCode) {
    setEtat(suivant)
    setEssai((precedent) => precedent + 1)
  }

  useEffect(() => {
    if (!pause) return
    // Le code gardé pendant la pause est plein et ne repartirait pas tout seul : les cases se vident et reprennent le focus.
    const fin = setTimeout(() => {
      setPause(undefined)
      recommence('saisie')
    }, pause.retryApresS * 1000)
    return () => clearTimeout(fin)
  }, [pause])

  async function garde(action: () => Promise<void>) {
    if (enCours.current) return
    enCours.current = true
    setOccupe(true)
    setAlerte(undefined)
    try {
      await action()
    } catch (erreur) {
      if (erreur instanceof TropDeDemandes) {
        setPause(erreur)
        setEtat('saisie')
      } else if (versLeCode(erreur, 403, 'preuve_incorrecte')) {
        recommence('faux')
      } else {
        setAlerte(phraseDErreur(erreur).phrase)
        recommence('saisie')
      }
    } finally {
      enCours.current = false
      setOccupe(false)
    }
  }

  const verifie = (code: string) =>
    garde(async () => {
      setNouveau(false)
      await prouveParCode({ codeRequestId: demande.codeRequestId, code })
      setEtat('juste')
      surJuste()
    })

  const renvoie = () =>
    garde(async () => {
      const reponse = await demandeUnCodeDePreuve()
      setDemande({ codeRequestId: reponse.code_request_id, renvoiApresS: reponse.resend_after_s })
      setDemandes((precedent) => precedent + 1)
      setNouveau(true)
      recommence('saisie')
    })

  const messages = {
    saisie: pause ? entrer.pause(dureeLisible(pause.retryApresS)) : nouveau ? entrer.nouveauCodeParti : entrer.codeDuree,
    juste: entrer.codeJuste,
    faux: entrer.codeRefuse,
  }

  return (
    <div className="mt-4 flex flex-col gap-3">
      <CodeCells
        key={`code-${essai}`}
        label={entrer.codeLibelle}
        etat={etat}
        messages={messages}
        readOnly={pause !== undefined}
        // oxlint-disable-next-line jsx-a11y/no-autofocus -- la feuille s'ouvre pour cette saisie, et les cases remontées après un refus perdent le focus
        autoFocus
        className={classes(pause && '[&_.cases-message]:text-erreur')}
        onChange={() => {
          if (etat === 'faux') setEtat('saisie')
        }}
        onComplete={(code) => pause === undefined && void verifie(code)}
      />
      {alerte !== undefined && (
        <p role="alert" className="text-center text-erreur">
          {alerte}
        </p>
      )}
      {!pause && <Renvoi key={`renvoi-${demandes}`} apresS={demande.renvoiApresS} depuis={demande} jaune={etat === 'faux'} occupe={occupe} renvoie={() => void renvoie()} />}
    </div>
  )
}
