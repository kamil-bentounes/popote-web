import { useNavigate } from '@tanstack/react-router'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ErreurApi, TropDeDemandes } from '../api/erreurs'
import { useDemandeDeCode } from '../api/ressources/connexion'
import { dureeLisible } from '../etats/duree-lisible'
import { phraseDErreur } from '../etats/phrase-erreur'
import { SessionExpiree } from '../etats/SessionExpiree'
import { entrer as textes } from '../textes/entrer'
import { Bubble } from '../ui/Bubble'
import { Button } from '../ui/Button'
import { Enter } from '../ui/Enter'
import { Field } from '../ui/Field'
import { useSaisieEnCours } from '../pwa/saisie-en-cours'
import { DecorEntree } from './DecorEntree'
import { oublieLaDemande, retiensLaDemande } from './demande-de-code'

// Une adresse qui a un « @ » et un point après, sans espace : le serveur juge le reste. Le contrôle du navigateur (`type="email"`) est éteint
// (`noValidate`) : son message est en anglais ou tronqué, le nôtre est celui de la spec.
const FORME_D_ADRESSE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const ADRESSE_MAX = 254

interface Props {
  /** Où aller après la connexion (déjà passé par `cheminSur`). */
  retour?: string
  /** La session a expiré : la marmite s'inquiète et dit pourquoi. */
  expiree?: boolean
  /** Proposer l'empreinte (E3) : la porte « Content de te revoir ». Absent, seul le chemin du code existe. */
  empreinte?: { entrer: () => void }
}

/** La porte (spec « Entrer », § 4.1). Deux versions : l'adresse seule, ou l'empreinte proposée avec le code en second. */
export function Porte({ retour, expiree = false, empreinte }: Props) {
  const [versLeCode, setVersLeCode] = useState(false)
  if (empreinte && !versLeCode) return <PorteEmpreinte empreinte={empreinte} recevoirUnCode={() => setVersLeCode(true)} expiree={expiree} />
  return <PorteAdresse retour={retour} expiree={expiree} />
}

function PorteEmpreinte({ empreinte, recevoirUnCode, expiree }: { empreinte: { entrer: () => void }; recevoirUnCode: () => void; expiree: boolean }) {
  return (
    <DecorEntree
      marmite={expiree ? 'inquiet' : 'repos'}
      bulle={<Bubble className="absolute -top-11 left-2">{textes.retourBulle}</Bubble>}
    >
      <div className="flex flex-col gap-3.5 pt-10 text-center">
        <Enter rang={1}>
          <h1 className="titre text-titre-l">{textes.retourTitre}</h1>
        </Enter>
        <Enter rang={2}>
          <p className="text-gris">{textes.retourTexte}</p>
        </Enter>
        {expiree && <SessionExpiree marmite={false} />}
        <Enter rang={3} className="mt-6 flex flex-col gap-3.5">
          <Button onClick={empreinte.entrer}>{textes.entrerAvecEmpreinte}</Button>
          <Button variant="blanc" onClick={recevoirUnCode}>
            {textes.recevoirUnCodeParMail}
          </Button>
        </Enter>
      </div>
    </DecorEntree>
  )
}

function PorteAdresse({ retour, expiree }: { retour?: string; expiree: boolean }) {
  const naviguer = useNavigate()
  const demande = useDemandeDeCode()
  const [email, setEmail] = useState('')
  const [erreurDeChamp, setErreurDeChamp] = useState<string>()
  const champ = useRef<HTMLInputElement>(null)
  useSaisieEnCours(email !== '')

  // Levé jusqu'à la fin de la navigation : `isPending` retombe dès la réponse, un second Entrée avant l'écran du code redemanderait un code.
  const enCours = useRef(false)
  // Une adresse laissée par un essai d'avant (« Retour » depuis le code) n'a plus rien à faire en mémoire.
  useEffect(() => oublieLaDemande(), [])

  async function envoie(evenement: FormEvent<HTMLFormElement>) {
    evenement.preventDefault()
    if (enCours.current) return
    const adresse = email.trim()
    if (adresse.length > ADRESSE_MAX || !FORME_D_ADRESSE.test(adresse)) {
      setErreurDeChamp(textes.emailMalForme)
      champ.current?.focus()
      return
    }
    setErreurDeChamp(undefined)
    enCours.current = true
    try {
      const reponse = await demande.mutateAsync(adresse)
      retiensLaDemande({ email: adresse, codeRequestId: reponse.code_request_id, renvoiApresS: reponse.resend_after_s })
      await naviguer({ to: '/entrer/code', search: { retour } })
    } catch (erreur) {
      setErreurDeChamp(phraseDeLaPorte(erreur))
      champ.current?.focus()
    } finally {
      enCours.current = false
    }
  }

  return (
    <DecorEntree
      marmite={expiree ? 'inquiet' : 'repos'}
      marque={
        <div className="relative mt-4 flex flex-col items-center gap-1 px-4 text-center min-[900px]:mt-6">
          <Enter rang={1}>
            <h1 className="titre text-titre-xl min-[900px]:text-[5.75rem]">{textes.marque}</h1>
          </Enter>
          <Enter rang={2}>
            <p className="text-gris min-[900px]:text-titre-s min-[900px]:text-encre">
              <span className="block min-[900px]:inline">{textes.accroche[0]}</span> <span className="block min-[900px]:inline">{textes.accroche[1]}</span>
            </p>
          </Enter>
        </div>
      }
    >
      <form noValidate onSubmit={envoie} className="mt-10 flex flex-col gap-3.5 pb-8 min-[900px]:mt-0 min-[900px]:pb-0">
        <h2 className="titre hidden text-titre-m min-[900px]:block">{textes.entrer}</h2>
        {expiree && <SessionExpiree marmite={false} />}
        <Enter rang={3}>
          <Field
            ref={champ}
            label={textes.email}
            type="email"
            name="email"
            autoComplete="email"
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={ADRESSE_MAX}
            placeholder={textes.emailExemple}
            value={email}
            onChange={(evenement) => {
              setEmail(evenement.target.value)
              setErreurDeChamp(undefined)
            }}
            erreur={erreurDeChamp}
          />
        </Enter>
        <Enter rang={4}>
          <Button type="submit" busy={demande.isPending} className="w-full">
            {textes.continuer}
          </Button>
        </Enter>
        <Enter rang={5}>
          <p className="text-center text-note text-gris">{textes.sansMotDePasse}</p>
        </Enter>
      </form>
    </DecorEntree>
  )
}

/** Ce que la porte dit sous le champ : la forme refusée, la pause (le temps vient de l'API), sinon la phrase commune de l'erreur. */
function phraseDeLaPorte(erreur: unknown): string {
  if (erreur instanceof TropDeDemandes) return textes.tropDeDemandes(dureeLisible(erreur.retryApresS))
  if (erreur instanceof ErreurApi && erreur.status === 422) return textes.emailMalForme
  return phraseDErreur(erreur).phrase
}
