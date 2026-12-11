import { startRegistration } from '@simplewebauthn/browser'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate, useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { ErreurApi, ErreurReseau, TropDeDemandes } from '../api/erreurs'
import { nouvelleCle } from '../api/idempotence'
import { demandeUnDefiDEnregistrement, useEnregistrementDeCle } from '../api/ressources/cles'
import { dureeLisible } from '../etats/duree-lisible'
import { phraseDErreur } from '../etats/phrase-erreur'
import { useAnnonce } from '../etats/useAnnonce'
import { entrer as textes } from '../textes/entrer'
import { Button } from '../ui/Button'
import { Confetti } from '../ui/Confetti'
import { Enter } from '../ui/Enter'
import { LinkButton } from '../ui/LinkButton'
import { DUREES } from '../ui/mouvement'
import { DecorEntree } from './DecorEntree'
import { retiensLaCle } from './empreinte'
import { origineDesConfettis } from './origine-des-confettis'
import { PastilleEmpreinte } from './PastilleEmpreinte'

/** « C'est activé ! » se lit le temps que l'anneau se ferme, s'il ne l'est pas encore, avant l'écran suivant. */
const FETE_MS = DUREES.anneau

type Etape = 'proposee' | 'attente' | 'activee'

/**
 * La proposition d'empreinte, juste après un code juste (spec « Entrer », § 4.3). « Activer » : le défi, l'empreinte, puis la clé enregistrée
 * (une clé d'idempotence par empreinte : l'API ne l'écrit qu'une fois, même rejouée). « Plus tard », un refus ou une annulation du navigateur,
 * une clé déjà sur l'appareil, une API qui n'en veut pas de plus : on continue sans rien dire. Seule une panne qu'un nouvel essai peut guérir
 * s'affiche, et la personne peut alors réessayer ou passer.
 */
export function PageCle({ retour }: { retour?: string }) {
  const routeur = useRouter()
  const naviguer = useNavigate()
  const cache = useQueryClient()
  const enregistrement = useEnregistrementDeCle()
  const [etape, setEtape] = useState<Etape>('proposee')
  const [erreur, setErreur] = useState<string>()
  const fini = useRef(false)
  const annonce = useAnnonce(etape === 'activee' ? textes.cleActivee : '')
  // L'essai en cours, arrêté si l'on passe ou quitte l'écran : le navigateur ne demande pas l'empreinte sur l'écran suivant, et la fête
  // ne ramène pas vers l'adresse demandée qui est déjà ailleurs.
  const essaiEnCours = useRef<AbortController>(undefined)
  useEffect(() => () => essaiEnCours.current?.abort(), [])

  function continue_() {
    if (fini.current) return
    fini.current = true
    essaiEnCours.current?.abort()
    void routeur.history.replace(retour ?? '/accueil')
  }

  async function active() {
    if (etape !== 'proposee' || fini.current) return
    const essai = new AbortController()
    essaiEnCours.current = essai
    const { signal } = essai
    setErreur(undefined)
    setEtape('attente')
    try {
      const optionsJSON = await demandeUnDefiDEnregistrement(signal)
      const nouvelle = await startRegistration({ optionsJSON, overrideCreateOptions: (demande) => ({ ...demande, signal }) })
      await enregistrement.mutateAsync({ cle: nouvelleCle(), nouvelle })
    } catch (cause) {
      if (!signal.aborted) traite(cause)
      return
    }
    retiensLaCle()
    if (signal.aborted) return
    setEtape('activee')
    const fete = setTimeout(continue_, FETE_MS)
    signal.addEventListener('abort', () => clearTimeout(fete))
  }

  function traite(cause: unknown) {
    if (cause instanceof ErreurApi && cause.status === 401) {
      // La session s'est perdue entre le code et l'empreinte : rien de ce qui a été lu ne reste, et la porte ramènera où l'on allait.
      fini.current = true
      cache.clear()
      void naviguer({ to: '/entrer', search: { retour }, replace: true })
      return
    }
    if (cause instanceof TropDeDemandes) return reprend(textes.tropDeDemandes(dureeLisible(cause.retryApresS)))
    if (cause instanceof ErreurReseau || (cause instanceof ErreurApi && cause.status >= 500)) return reprend(phraseDErreur(cause).phrase)
    // La clé existe déjà sur cet appareil (l'API l'a mise dans `excludeCredentials`) : elle est connue ici, l'écran ne reviendra pas.
    if (cause instanceof Error && cause.name === 'InvalidStateError') retiensLaCle()
    continue_()
  }

  function reprend(phrase: string) {
    setErreur(phrase)
    setEtape('proposee')
  }

  const activee = etape === 'activee'
  return (
    <DecorEntree
      soleil="ciel"
      disposition="cle"
      figure={<PastilleEmpreinte ferme={etape !== 'proposee'} className="size-42.5 min-[900px]:size-80" />}
      fete={<Confetti declencheur={activee ? 1 : 0} origine={origineDesConfettis()} />}
    >
      <div className="flex flex-col gap-3.5 pt-2.5 pb-8 text-center min-[900px]:pt-0 min-[900px]:pb-0">
        <Enter rang={1}>
          <h1 className="titre text-titre-m">
            <span className="block">{textes.cleTitre[0]}</span> <span className="block">{textes.cleTitre[1]}</span>
          </h1>
        </Enter>
        <Enter rang={2}>
          <p className="text-gris min-[900px]:hidden">{textes.cleTexteTelephone}</p>
          <p className="hidden text-gris min-[900px]:block">{textes.cleTextePc}</p>
        </Enter>
        <Enter rang={3} className="mt-6 flex flex-col items-center gap-3.5">
          <Button busy={etape === 'attente'} onClick={() => void active()} className="w-full">
            {activee ? textes.cleActivee : etape === 'attente' ? textes.poseTonDoigt : textes.activer}
          </Button>
          <LinkButton onClick={continue_}>{textes.plusTard}</LinkButton>
        </Enter>
        {erreur !== undefined && (
          <p role="alert" className="text-erreur">
            {erreur}
          </p>
        )}
        <output className="sr-seul">{annonce}</output>
      </div>
    </DecorEntree>
  )
}
