import { useNavigate } from '@tanstack/react-router'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ErreurApi, TropDeDemandes } from '../api/erreurs'
import { useDemandeDeCode } from '../api/ressources/connexion'
import { useCompteARebours } from '../etats/compte-a-rebours'
import { readableMinutes } from '../etats/duree-lisible'
import { phraseDErreur } from '../etats/phrase-erreur'
import { SessionExpiree } from '../etats/SessionExpiree'
import { useAnnonce } from '../etats/useAnnonce'
import type { RaisonDuRetour } from '../etats/raison-du-retour'
import { LegalLinks } from '../legal/LegalLinks'
import { entrer as textes } from '../textes/entrer'
import { Button } from '../ui/Button'
import { Enter } from '../ui/Enter'
import { Field } from '../ui/Field'
import { LinkButton } from '../ui/LinkButton'
import { useSaisieEnCours } from '../pwa/saisie-en-cours'
import { ADRESSE_MAX, estUneAdresse } from './adresse'
import { BulleDeLEmpreinte } from './BulleDeLEmpreinte'
import { DecorEntree } from './DecorEntree'
import { oublieLaDemande, retiensLaDemande } from './demande-de-code'
import { empreinteProposee, type CapaciteDeCle } from './empreinte'
import { useEntreeParEmpreinte } from './useEntreeParEmpreinte'

interface Props {
  /** Où aller après la connexion (déjà passé par `cheminSur`). */
  retour?: string
  /** Ce qui a ramené ici (session expirée, appareil déconnecté, compte supprimé) : la marmite s'inquiète et dit pourquoi. */
  raison?: RaisonDuRetour
  /** Ce que le navigateur sait faire d'une clé d'accès (`capaciteDuNavigateur`). */
  capacite: CapaciteDeCle
}

/**
 * La porte (spec « Entrer », § 4.1). Deux versions : l'adresse seule, ou « Content de te revoir » quand une clé a été créée ou a servi ici
 * (`empreinteProposee`), avec le code en second. L'adresse propose aussi l'empreinte, sans rien affirmer de la personne (hypothèse du plan) :
 * dans le champ quand le navigateur sait la proposer au remplissage, sinon par un lien. « Trop de demandes » (`429`) ne juge pas l'adresse :
 * une note décompte la pause et « Continuer » attend, tant que l'adresse ne change pas (la limite de l'API est celle de chaque adresse).
 */
export function Porte({ retour, raison, capacite }: Props) {
  // Lue au montage : la clé retenue par une entrée réussie ne doit pas changer la porte pendant qu'on la quitte.
  const [empreinteConnue] = useState(() => empreinteProposee(capacite))
  const [versLeCode, setVersLeCode] = useState(false)
  if (empreinteConnue && !versLeCode) return <PorteEmpreinte retour={retour} recevoirUnCode={() => setVersLeCode(true)} raison={raison} />
  return <PorteAdresse retour={retour} raison={raison} capacite={capacite} focusEmail={versLeCode} />
}

// Une entrée par empreinte à chaque porte : passer de l'une à l'autre arrête la demande en cours avec l'écran qui s'en va.
function PorteEmpreinte({ retour, recevoirUnCode, raison }: { retour?: string; recevoirUnCode: () => void; raison?: RaisonDuRetour }) {
  const empreinte = useEntreeParEmpreinte({ retour, remplissage: false })
  return (
    <DecorEntree marmite={raison ? 'inquiet' : 'repos'} bulle={<BulleDeLEmpreinte refusee={empreinte.refusee} sinon={textes.retourBulle} />}>
      <div className="flex flex-col gap-3.5 pt-10 text-center">
        <Enter rang={1}>
          <h1 className="titre text-titre-l">{textes.retourTitre}</h1>
        </Enter>
        <Enter rang={2}>
          <p className="text-gris">{textes.retourTexte}</p>
        </Enter>
        {raison && <SessionExpiree raison={raison} marmite={false} />}
        <Enter rang={3} className="mt-6 flex flex-col gap-3.5">
          <Button busy={empreinte.occupe} onClick={empreinte.entre}>
            {textes.entrerAvecEmpreinte}
          </Button>
          <Button variant="blanc" onClick={recevoirUnCode}>
            {textes.recevoirUnCodeParMail}
          </Button>
        </Enter>
        <AlerteDeLEmpreinte erreur={empreinte.erreur} />
        <Enter rang={4}>
          <LegalLinks className="pb-8 text-note min-[900px]:pb-0" />
        </Enter>
      </div>
    </DecorEntree>
  )
}

/** Une panne de l'API pendant l'entrée par empreinte : la phrase commune (le message réseau pour une adresse sans clés d'accès). */
function AlerteDeLEmpreinte({ erreur }: { erreur?: string }) {
  if (erreur === undefined) return null
  return (
    <p role="alert" className="text-center text-erreur">
      {erreur}
    </p>
  )
}

interface PropsAdresse {
  retour?: string
  raison?: RaisonDuRetour
  capacite: CapaciteDeCle
  /** Venue de « Recevoir un code par mail » : le bouton qui avait le focus est parti, le champ le prend. */
  focusEmail: boolean
}

function PorteAdresse({ retour, raison, capacite, focusEmail }: PropsAdresse) {
  const empreinte = useEntreeParEmpreinte({ retour, remplissage: capacite === 'remplissage' })
  const naviguer = useNavigate()
  const demande = useDemandeDeCode()
  const [email, setEmail] = useState('')
  const [erreurDeChamp, setErreurDeChamp] = useState<string>()
  const [pause, setPause] = useState<TropDeDemandes>()
  const champ = useRef<HTMLInputElement>(null)
  useSaisieEnCours(email !== '')

  // Levé jusqu'à la fin de la navigation : `isPending` retombe dès la réponse, un second Entrée avant l'écran du code redemanderait un code.
  const enCours = useRef(false)
  // Une adresse laissée par un essai d'avant (« Retour » depuis le code) n'a plus rien à faire en mémoire.
  useEffect(() => oublieLaDemande(), [])
  useEffect(() => {
    if (focusEmail) champ.current?.focus()
  }, [focusEmail])

  async function envoie(evenement: FormEvent<HTMLFormElement>) {
    evenement.preventDefault()
    if (enCours.current || pause) return
    const adresse = email.trim()
    if (!estUneAdresse(adresse)) {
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
      if (erreur instanceof TropDeDemandes) {
        setPause(erreur)
        return
      }
      setErreurDeChamp(phraseDeLaPorte(erreur))
      champ.current?.focus()
    } finally {
      enCours.current = false
    }
  }

  return (
    <DecorEntree
      marmite={raison ? 'inquiet' : 'repos'}
      bulle={capacite === 'aucune' ? undefined : <BulleDeLEmpreinte refusee={empreinte.refusee} />}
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
      <form noValidate onSubmit={envoie} className="mt-10 flex flex-col gap-3.5 min-[900px]:mt-0">
        <h2 className="titre hidden text-titre-m min-[900px]:block">{textes.entrer}</h2>
        {raison && <SessionExpiree raison={raison} marmite={false} />}
        <Enter rang={3}>
          <Field
            ref={champ}
            label={textes.email}
            type="email"
            name="email"
            // `webauthn` : le navigateur propose les clés de l'appareil dans le champ (le remplissage de `useEntreeParEmpreinte`).
            autoComplete={capacite === 'remplissage' ? 'email webauthn' : 'email'}
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={ADRESSE_MAX}
            placeholder={textes.emailExemple}
            value={email}
            onChange={(evenement) => {
              setEmail(evenement.target.value)
              setErreurDeChamp(undefined)
              setPause(undefined)
            }}
            erreur={erreurDeChamp}
          />
        </Enter>
        <Enter rang={4}>
          <Button type="submit" busy={demande.isPending} pause={pause !== undefined} className="w-full">
            {textes.continuer}
          </Button>
        </Enter>
        <Enter rang={5}>
          {pause ? (
            <PauseDeLaPorte erreur={pause} surFin={() => setPause(undefined)} />
          ) : (
            <p className="text-center text-note text-gris">{textes.sansMotDePasse}</p>
          )}
        </Enter>
        {capacite === 'bouton' && (
          <Enter rang={6} className="flex justify-center">
            <LinkButton aria-disabled={empreinte.occupe || undefined} onClick={empreinte.entre}>
              {textes.entrerAvecEmpreinte}
            </LinkButton>
          </Enter>
        )}
        <AlerteDeLEmpreinte erreur={empreinte.erreur} />
      </form>
      <Enter rang={7}>
        <LegalLinks className="mt-3.5 pb-8 text-note min-[900px]:pb-0" />
      </Enter>
    </DecorEntree>
  )
}

/**
 * La note de la pause, à la place de « Sans mot de passe » : « Réessaie dans N minutes », N décompté à la minute entamée depuis le temps
 * de l'API ; à zéro, la pause rend la main. Sa région n'existe que pendant la pause : sans elle, celle de la session expirée reste la seule.
 */
function PauseDeLaPorte({ erreur, surFin }: { erreur: TropDeDemandes; surFin: () => void }) {
  const restant = useCompteARebours(erreur.retryApresS, erreur)
  const dite = useAnnonce(textes.tropDeDemandes(readableMinutes(restant)))
  useEffect(() => {
    if (restant === 0) surFin()
  }, [restant, surFin])
  return <output className="block text-center text-note text-gris">{dite}</output>
}

/** Ce que la porte dit sous le champ : la forme refusée, sinon la phrase commune de l'erreur. */
function phraseDeLaPorte(erreur: unknown): string {
  if (erreur instanceof ErreurApi && erreur.status === 422) return textes.emailMalForme
  return phraseDErreur(erreur).phrase
}
