import { startAuthentication, type AuthenticationResponseJSON } from '@simplewebauthn/browser'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { ErreurApi, ErreurReseau, TropDeDemandes } from '../api/erreurs'
import { demandeUnDefiDeConnexion, ouvreUneSessionParCle } from '../api/ressources/cles'
import { dureeLisible } from '../etats/duree-lisible'
import { phraseDErreur } from '../etats/phrase-erreur'
import { entrer as textes } from '../textes/entrer'
import { erreurs } from '../textes/erreurs'
import { oublieLaDemande } from './demande-de-code'
import { oublieLaCle, retiensLaCle } from './empreinte'

/** Le défi vaut 10 minutes (contrat) : celui que le remplissage garde en attente est redemandé avant. */
export const DEFI_RENOUVELE_MS = 9 * 60_000

interface Options {
  /** Où aller une fois entré (déjà passé par `cheminSur`) ; sinon l'accueil. */
  retour?: string
  /** Proposer les clés de l'appareil dans le champ e-mail, tant que l'écran est là (le champ doit porter `autocomplete="… webauthn"`). */
  remplissage: boolean
}

export interface EntreeParEmpreinte {
  /** « Entrer avec mon empreinte » : le navigateur demande la clé. */
  entre: () => void
  occupe: boolean
  /** L'empreinte a été annulée ou refusée : la marmite le dit (« Pas grave… »), ce n'est pas une alerte. */
  refusee: boolean
  /** Une panne de l'API pendant l'entrée : la phrase à dire dans une alerte. */
  erreur?: string
}

/**
 * Entrer avec une clé d'accès (spec « Entrer », § 4.1) : le défi (`POST /passkey-challenges`), le navigateur, puis la session
 * (`POST /sessions {method:"passkey"}`). Deux façons de la demander, jamais sur le même écran : le bouton, ou le remplissage du champ
 * e-mail, en attente tant que l'écran est là. Ce qui vient du navigateur (annulation, refus, délai, appareil sans clé) ne fait jamais
 * d'alerte : la bulle seule. Le remplissage ne dit rien de ses propres échecs (défi refusé, pause) : la personne n'a rien demandé.
 * Une fois entré, `occupe` ne retombe plus : rien ne repart pendant qu'on quitte l'écran.
 */
export function useEntreeParEmpreinte({ retour, remplissage }: Options): EntreeParEmpreinte {
  const routeur = useRouter()
  const cache = useQueryClient()
  const [occupe, setOccupe] = useState(false)
  const [refusee, setRefusee] = useState(false)
  const [erreur, setErreur] = useState<string>()

  /** La preuve du navigateur ouvre la session ; le cache est vidé (rien de la personne d'avant ne reste), puis l'adresse demandée. */
  async function ouvre(preuve: AuthenticationResponseJSON) {
    try {
      await ouvreUneSessionParCle(preuve)
    } catch (cause) {
      traite(cause)
      return
    }
    cache.clear()
    oublieLaDemande()
    retiensLaCle()
    void routeur.history.replace(retour ?? '/accueil')
  }

  function traite(cause: unknown) {
    setOccupe(false)
    if (cause instanceof ErreurApi && cause.status === 401) {
      // Une seule réponse de l'API pour toute clé qui n'est pas valable : celle de l'appareil n'est plus à la personne.
      oublieLaCle()
      setRefusee(true)
    } else if (cause instanceof TropDeDemandes) setErreur(textes.tropDeDemandes(dureeLisible(cause.retryApresS)))
    // Une adresse de Popote qui n'admet pas les clés (un aperçu) : la spec veut le message réseau, rien de plus technique.
    else if (cause instanceof ErreurApi && cause.status === 403 && cause.code === 'cle_origine_non_admise') setErreur(erreurs.reseau)
    else if (cause instanceof ErreurApi || cause instanceof ErreurReseau) setErreur(phraseDErreur(cause).phrase)
    else setRefusee(true)
  }

  function commence() {
    setOccupe(true)
    setRefusee(false)
    setErreur(undefined)
  }

  /** Le bouton : sa demande est arrêtée si l'écran s'en va, pour que le navigateur ne la montre pas par-dessus l'écran suivant. */
  const arretDuBouton = useRef<AbortController>(undefined)
  useEffect(() => () => arretDuBouton.current?.abort(), [])

  function entre() {
    if (occupe) return
    commence()
    const arret = new AbortController()
    arretDuBouton.current = arret
    void (async () => {
      let preuve: AuthenticationResponseJSON
      try {
        preuve = await demandeUnePreuve(arret.signal, false)
      } catch (cause) {
        if (!arret.signal.aborted) traite(cause)
        return
      }
      if (!arret.signal.aborted) await ouvre(preuve)
    })()
  }

  const entreParLeRemplissage = useEffectEvent(async (preuve: AuthenticationResponseJSON) => {
    commence()
    await ouvre(preuve)
  })

  const [renouvellements, setRenouvellements] = useState(0)
  useEffect(() => {
    if (!remplissage || occupe) return
    const arret = new AbortController()
    const demandeLe = Date.now()
    const renouvelle = () => setRenouvellements((nombre) => nombre + 1)
    const minuteur = setTimeout(renouvelle, DEFI_RENOUVELE_MS)
    // Un appareil en veille arrête les minuteurs, pas l'horloge de l'API : au retour sur l'écran, l'heure dit si le défi a passé.
    const auRetour = () => {
      if (document.visibilityState === 'visible' && Date.now() - demandeLe >= DEFI_RENOUVELE_MS) renouvelle()
    }
    document.addEventListener('visibilitychange', auRetour)
    void (async () => {
      let preuve: AuthenticationResponseJSON
      try {
        preuve = await demandeUnePreuve(arret.signal, true)
      } catch {
        return
      }
      if (!arret.signal.aborted) await entreParLeRemplissage(preuve)
    })()
    return () => {
      arret.abort()
      clearTimeout(minuteur)
      document.removeEventListener('visibilitychange', auRetour)
    }
  }, [remplissage, occupe, renouvellements])

  return { entre, occupe, refusee, erreur }
}

/**
 * Le défi, puis la clé demandée au navigateur, arrêtables par `signal`. Notre signal plutôt que celui de la bibliothèque : elle ne crée
 * le sien qu'après le défi, qu'un départ de l'écran peut devancer, et la demande partirait alors sans que rien ne puisse l'arrêter.
 * Un signal déjà levé la fait échouer tout de suite.
 */
async function demandeUnePreuve(signal: AbortSignal, useBrowserAutofill: boolean): Promise<AuthenticationResponseJSON> {
  const optionsJSON = await demandeUnDefiDeConnexion(signal)
  return startAuthentication({ optionsJSON, useBrowserAutofill, overrideGetOptions: (demande) => ({ ...demande, signal }) })
}
