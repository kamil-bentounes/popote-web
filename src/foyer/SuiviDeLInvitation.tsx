import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { ErreurApi, estRefus, TropDeDemandes } from '../api/erreurs'
import { nouvelleCle } from '../api/idempotence'
import { foyerOptions } from '../api/ressources/foyer'
import { invitationsOptions, useLienDeSecours, useRenvoi, useRetraitDInvitation, type Invitation } from '../api/ressources/invitations'
import { useCompteARebours } from '../etats/compte-a-rebours'
import { phraseDErreur } from '../etats/phrase-erreur'
import { foyer as textes } from '../textes/foyer'
import { Block } from '../ui/Block'
import { Button } from '../ui/Button'
import { Field } from '../ui/Field'
import { LinkButton } from '../ui/LinkButton'
import { Steps } from '../ui/Steps'
import { useMouvementReduit } from '../ui/useMouvementReduit'

/** L'API refuse le quatrième renvoi (`429 renvois_epuises`) : passé trois, « Renvoyer » ne part plus. */
const RENVOIS_MAX = 3

interface Props {
  invitation: Invitation
  /** Le nom que montre sa place. */
  nom: string
  surRenvoyee: () => void
  surRetiree: () => void
}

/**
 * Le bloc de suivi d'une invitation en attente (spec « Entrer », § 4.5) : où part le mail, les trois étapes, et les trois gestes.
 * Aucun texte n'affirme que le mail est arrivé (l'envoi part après la réponse, sans retour d'échec) : « Renvoyer » reste là. Chaque
 * geste garde le focus sur son bouton, qui attend (`busy`, `pause`) au lieu de disparaître ; seule la confirmation d'« Annuler » le
 * déplace, vers « Non », puis le rend. « Lien copié » s'annonce ici, sous les gestes : au téléphone, la bulle de la marmite est sous le
 * pli.
 */
export function SuiviDeLInvitation({ invitation, nom, surRenvoyee, surRetiree }: Props) {
  const queryClient = useQueryClient()
  const renvoi = useRenvoi()
  const lien = useLienDeSecours()
  const retrait = useRetraitDInvitation()
  const [alerte, setAlerte] = useState<string>()
  const [attente, setAttente] = useState<TropDeDemandes>()
  const [epuisee, setEpuisee] = useState(false)
  const [lienACopier, setLienACopier] = useState<string>()
  const [lienCopie, setLienCopie] = useState(false)
  const [confirme, setConfirme] = useState(false)
  const boutonAnnuler = useRef<HTMLButtonElement>(null)
  const boutonNon = useRef<HTMLButtonElement>(null)
  const champDuLien = useRef<HTMLInputElement>(null)
  const confirmation = useRef<HTMLOutputElement>(null)
  const messageDAlerte = useRef<HTMLParagraphElement>(null)
  const reduit = useMouvementReduit()
  // `busy` ne retient le bouton qu'au rendu suivant : deux appuis dans le même instant passeraient tous les deux, d'où ces gardes.
  const renvoiEnVol = useRef(false)
  const lienEnVol = useRef(false)
  const restant = useCompteARebours(attente?.retryApresS ?? 0, attente)
  const plusDeRenvoi = epuisee || invitation.resend_count >= RENVOIS_MAX
  const expiree = invitation.status === 'expired'
  const renvoiEnAvant = expiree || invitation.renewal_requested_at !== null

  // Au téléphone, les gestes sont au bas de la page, juste au-dessus de la barre « Parle-moi » : ce qu'ils disent paraît dessous, et
  // remonte sous les yeux. Le focus reste sur le bouton.
  const montre = useEffectEvent((element: HTMLElement | null) => element?.scrollIntoView({ block: 'nearest', behavior: reduit ? 'instant' : 'smooth' }))
  useEffect(() => {
    if (lienCopie) montre(confirmation.current)
  }, [lienCopie])
  useEffect(() => {
    if (alerte) montre(messageDAlerte.current)
  }, [alerte])

  // Le presse-papiers refusé : le lien s'affiche, choisi et sélectionné, prêt pour un copier à la main.
  useEffect(() => {
    champDuLien.current?.focus()
    champDuLien.current?.select()
  }, [lienACopier])

  const relisLeSuivi = () => void queryClient.invalidateQueries({ queryKey: invitationsOptions.queryKey })

  function relisTout() {
    relisLeSuivi()
    void queryClient.invalidateQueries({ queryKey: foyerOptions.queryKey })
  }

  function commence() {
    setAlerte(undefined)
    setLienACopier(undefined)
    setLienCopie(false)
  }

  /** Acceptée, annulée ou trop ancienne entre-temps : l'écran se relit et dira où elle en est. */
  function echoue(cause: unknown) {
    if (!estRefus(cause, 409, 'invitation_terminee')) return setAlerte(phraseDErreur(cause).phrase)
    setAlerte(textes.terminee)
    relisTout()
  }

  async function renvoie() {
    if (renvoiEnVol.current) return
    renvoiEnVol.current = true
    commence()
    try {
      await renvoi.mutateAsync({ cle: nouvelleCle(), id: invitation.id })
    } catch (cause) {
      if (cause instanceof TropDeDemandes && cause.code === 'renvoi_trop_proche') return setAttente(cause)
      if (cause instanceof TropDeDemandes && cause.code === 'renvois_epuises') return setEpuisee(true)
      return echoue(cause)
    } finally {
      renvoiEnVol.current = false
    }
    relisLeSuivi()
    surRenvoyee()
  }

  async function copieLeLien() {
    if (lienEnVol.current) return
    lienEnVol.current = true
    commence()
    const demande = lien.mutateAsync({ cle: nouvelleCle(), id: invitation.id }).then(({ link }) => link)
    // Le presse-papiers reçoit la promesse du lien dans le geste même : attendre la réponse d'abord, Safari refuserait l'écriture.
    const [donne, copie] = await Promise.allSettled([demande, ecrisDansLePressePapiers(demande)])
    lienEnVol.current = false
    if (donne.status === 'rejected') return echoue(donne.reason)
    // Un rejeu de la même demande : le lien a été donné à la première, qui ne nous est pas revenue.
    if (donne.value === null) return setAlerte(textes.lienPerdu)
    relisLeSuivi()
    if (copie.status === 'fulfilled') setLienCopie(true)
    else setLienACopier(donne.value)
  }

  function demandeConfirmation() {
    commence()
    flushSync(() => setConfirme(true))
    boutonNon.current?.focus()
  }

  function renonce() {
    flushSync(() => setConfirme(false))
    boutonAnnuler.current?.focus()
  }

  async function retire() {
    commence()
    try {
      await retrait.mutateAsync(invitation.id)
    } catch (cause) {
      // `404` : déjà retirée (ailleurs, ou par un premier essai dont la réponse s'est perdue). Le résultat est le même.
      const dejaRetiree = cause instanceof ErreurApi && cause.status === 404
      if (!dejaRetiree) {
        if (!estRefus(cause, 409, 'invitation_utilisee')) return setAlerte(phraseDErreur(cause).phrase)
        setAlerte(textes.dejaArrivee(nom))
        return relisTout()
      }
    }
    surRetiree()
  }

  return (
    <Block className="flex flex-col gap-3 px-4 pt-4 pb-4.5">
      {invitation.renewal_requested_at !== null && <p className="titre text-[18px]">{textes.demandeUnNouveauLien(nom)}</p>}
      {invitation.email !== null && (
        <p className="break-words">
          {textes.mailPartVers} <b>{invitation.email}</b>
        </p>
      )}
      <Steps
        name={textes.suivi}
        steps={[
          { label: textes.lancee, done: true },
          { label: textes.ouverte, done: invitation.status === 'opened' },
          expiree ? { label: textes.expiree, done: false, missed: true } : { label: textes.arrivee, done: false },
        ]}
      />
      <div className="flex flex-wrap items-center gap-2.5">
        <Button
          variant={renvoiEnAvant ? 'jaune' : 'blanc'}
          size="petit"
          busy={renvoi.isPending}
          pause={restant > 0 || plusDeRenvoi}
          onClick={() => void renvoie()}
        >
          {restant > 0 ? textes.renvoyerDans(Math.ceil(restant / 60)) : textes.renvoyer}
        </Button>
        <Button variant="blanc" size="petit" busy={lien.isPending} onClick={() => void copieLeLien()}>
          {textes.copierLeLien}
        </Button>
        {!confirme && (
          <LinkButton ref={boutonAnnuler} onClick={demandeConfirmation}>
            {textes.annuler}
          </LinkButton>
        )}
      </div>
      {/* Posée d'avance et vide : une région `status` qui naît avec son texte n'est pas toujours annoncée. La marge annule l'écart du bloc. */}
      <output ref={confirmation} className="block empty:-mt-3">{lienCopie && textes.lienCopie}</output>
      {confirme && (
        <fieldset>
          <legend className="mb-2.5">{textes.annulerLInvitation(nom)}</legend>
          <div className="flex flex-wrap items-center gap-2.5">
            <Button variant="danger" size="petit" busy={retrait.isPending} onClick={() => void retire()}>
              {textes.oui}
            </Button>
            <Button ref={boutonNon} variant="blanc" size="petit" onClick={renonce}>
              {textes.non}
            </Button>
          </div>
        </fieldset>
      )}
      {plusDeRenvoi && <p role={epuisee ? 'alert' : undefined}>{textes.renvoisEpuises}</p>}
      {lienACopier !== undefined && (
        <Field ref={champDuLien} label={textes.lienACopier} value={lienACopier} readOnly autoComplete="off" onFocus={(evenement) => evenement.currentTarget.select()} />
      )}
      {alerte && (
        <p ref={messageDAlerte} role="alert" className="text-erreur">
          {alerte}
        </p>
      )}
    </Block>
  )
}

/**
 * Écrit le lien quand il arrive. Avec `ClipboardItem`, l'écriture part tout de suite, avec la promesse du texte : Safari ne laisse
 * écrire que pendant le geste. Sans lui, le texte est écrit à son arrivée. Rejetée si le presse-papiers refuse, ou s'il n'y a pas de lien.
 */
async function ecrisDansLePressePapiers(demande: Promise<string | null>): Promise<void> {
  const texte = demande.then((lien) => lien ?? Promise.reject(new Error('aucun lien à copier')))
  if (typeof window.ClipboardItem === 'function') {
    return navigator.clipboard.write([new ClipboardItem({ 'text/plain': texte.then((lien) => new Blob([lien], { type: 'text/plain' })) })])
  }
  return navigator.clipboard.writeText(await texte)
}
