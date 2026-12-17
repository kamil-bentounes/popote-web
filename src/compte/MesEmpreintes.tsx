import { browserSupportsWebAuthn, startRegistration } from '@simplewebauthn/browser'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { AnimatePresence, useIsPresent } from 'motion/react'
import * as m from 'motion/react-m'
import { useEffect, useId, useRef, useState, type FormEvent, type Ref } from 'react'
import { ErreurApi } from '../api/erreurs'
import { nouvelleCle } from '../api/idempotence'
import { appareilsOptions } from '../api/ressources/appareils'
import {
  demandeUnDefiDEnregistrement,
  empreintesOptions,
  MAXIMUM_D_EMPREINTES,
  useEmpreintes,
  useEnregistrementDeCle,
  useRenommageDeCle,
  useRetraitDeCle,
  type Empreinte,
} from '../api/ressources/cles'
import { forgetEveryKitchen } from '../cooking/kept-kitchen'
import { retiensLaCle } from '../entrer/empreinte'
import { phraseDErreur } from '../etats/phrase-erreur'
import { oublieLaSession } from '../etats/session-vue'
import { useAnnonce } from '../etats/useAnnonce'
import { compte as textes } from '../textes/compte'
import { Block } from '../ui/Block'
import { Button } from '../ui/Button'
import { classes } from '../ui/classes'
import { Enter } from '../ui/Enter'
import { Field } from '../ui/Field'
import { variantesFermeture } from '../ui/mouvement'
import { Sheet } from '../ui/Sheet'
import { useMouvementReduit } from '../ui/useMouvementReduit'
import { derniereActivite } from './appareil'
import { preuveRequise, usePreuveAuBesoin } from './usePreuveAuBesoin'

/** Le nom d'une clé : 1 à 40 caractères visibles (le contrat), comptés en caractères et non en unités UTF-16. */
const NOM_MAXIMUM = 40

const refus = (erreur: unknown, statut: number, code: string) => erreur instanceof ErreurApi && erreur.status === statut && erreur.code === code

function phraseDuRefus(erreur: unknown): string {
  if (refus(erreur, 409, 'cle_deja_enregistree')) return textes.dejaEnregistree
  if (refus(erreur, 409, 'trop_de_cles')) return textes.tropDEmpreintes
  return phraseDErreur(erreur).phrase
}

/**
 * « Mes empreintes » (spec « Entrer », § 4.9) : les clés de la personne, à renommer, retirer, ou ajouter. Retirer et ajouter demandent une
 * preuve récente : « Prouve que c'est toi » apparaît sous la liste (`usePreuveAuBesoin`). Une seule écriture à la fois, comme pour les
 * appareils. Retirer une clé ferme les sessions qu'elle a ouvertes : les appareils sont relus. Celle qui a ouvert la session de cet appareil
 * le dit sur sa ligne ; retirée, la session est finie : on part à « Entrer » comme « Me déconnecter » (la page d'abord, le cache ensuite),
 * qui dit pourquoi. Chaque geste efface ce que disait le précédent : une alerte et une annonce d'avant ne restent jamais côte à côte.
 */
export function MesEmpreintes() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { data: empreintes } = useEmpreintes()
  const retrait = useRetraitDeCle()
  const enregistrement = useEnregistrementDeCle()
  const [note, setNote] = useState('')
  const [alerte, setAlerte] = useState<string>()
  const [ajoutEnCours, setAjoutEnCours] = useState(false)
  const [aRenommer, setARenommer] = useState<Empreinte>()
  const [feuilleOuverte, setFeuilleOuverte] = useState(false)
  const annonce = useAnnonce(note)
  const enCours = useRef(false)
  const titre = useRef<HTMLHeadingElement>(null)
  const boutons = useRef(new Map<string, HTMLButtonElement>())
  // L'empreinte demandée au navigateur, arrêtée si l'on quitte la page.
  const essai = useRef<AbortController>(undefined)
  useEffect(() => () => essai.current?.abort(), [])
  const titreId = useId()
  const [maintenant] = useState(() => new Date())
  const [sansCles] = useState(() => !browserSupportsWebAuthn())
  const retenu = retrait.isPending || ajoutEnCours
  const preuve = usePreuveAuBesoin()

  /** Une relecture encore en route (lancée par une preuve) est arrêtée avant : revenue après le geste, elle le déferait. */
  async function changeLaListe(change: (avant: Empreinte[]) => Empreinte[]) {
    await queryClient.cancelQueries({ queryKey: empreintesOptions.queryKey })
    queryClient.setQueryData(empreintesOptions.queryKey, (avant) => avant && change(avant))
  }

  async function garde(action: () => Promise<void>) {
    if (enCours.current) return
    enCours.current = true
    setAlerte(undefined)
    setNote('')
    try {
      await action()
      preuve.oublie()
    } catch (erreur) {
      if (preuveRequise(erreur)) return preuve.demande()
      preuve.oublie()
      setAlerte(phraseDuRefus(erreur))
    } finally {
      enCours.current = false
    }
  }

  const retire = (empreinte: Empreinte) =>
    garde(async () => {
      try {
        await retrait.mutateAsync(empreinte.id)
      } catch (erreur) {
        // L'API ne la connaît plus : elle est déjà retirée, ce qu'on voulait.
        if (!(erreur instanceof ErreurApi && erreur.status === 404)) throw erreur
      }
      if (empreinte.opened_this_session) {
        await forgetEveryKitchen()
        oublieLaSession('retiree')
        await navigate({ to: '/entrer', search: { raison: 'retiree', retour: '/compte' }, replace: true })
        queryClient.clear()
        return
      }
      const suivante = empreintes[empreintes.indexOf(empreinte) + 1]
      ;(suivante === undefined ? titre.current : boutons.current.get(suivante.id))?.focus()
      setNote(textes.estRetiree(empreinte.name))
      await changeLaListe((avant) => avant.filter((autre) => autre.id !== empreinte.id))
      void queryClient.invalidateQueries({ queryKey: appareilsOptions.queryKey })
    })

  const ajoute = () =>
    garde(async () => {
      const controle = new AbortController()
      essai.current = controle
      const { signal } = controle
      setAjoutEnCours(true)
      try {
        const optionsJSON = await demandeUnDefiDEnregistrement(signal)
        let nouvelle
        try {
          nouvelle = await startRegistration({ optionsJSON, overrideCreateOptions: (options) => ({ ...options, signal }) })
        } catch (erreur) {
          // Annulée ou refusée, la personne l'a voulu : rien à dire. Une clé déjà sur l'appareil (`excludeCredentials`), si.
          if (erreur instanceof Error && erreur.name === 'InvalidStateError') setAlerte(textes.dejaEnregistree)
          return
        }
        await enregistrement.mutateAsync({ cle: nouvelleCle(), nouvelle })
        retiensLaCle()
        await queryClient.invalidateQueries({ queryKey: empreintesOptions.queryKey })
        setNote(textes.empreinteAjoutee)
      } finally {
        setAjoutEnCours(false)
      }
    })

  function ouvreLaFeuille(empreinte: Empreinte) {
    setARenommer(empreinte)
    setFeuilleOuverte(true)
  }

  function renommee(empreinte: Empreinte) {
    void changeLaListe((avant) => avant.map((autre) => (autre.id === empreinte.id ? empreinte : autre)))
    setFeuilleOuverte(false)
    setAlerte(undefined)
    setNote(textes.estRenommee(empreinte.name))
  }

  return (
    <>
      <Enter rang={5}>
        <h2 ref={titre} id={titreId} tabIndex={-1} className="titre mt-1 text-[19px]">
          {textes.mesEmpreintes}
        </h2>
      </Enter>
      <Enter rang={6} className="flex flex-col gap-2">
        <Block className="px-3.5 py-1">
          {empreintes.length === 0 ? (
            <p className="py-3 text-gris">{textes.aucuneEmpreinte}</p>
          ) : (
            <ul aria-labelledby={titreId} className="divide-y-[length:var(--trait-fin)] divide-filet">
              <AnimatePresence initial={false}>
                {empreintes.map((empreinte) => (
                  <LigneDEmpreinte
                    key={empreinte.id}
                    empreinte={empreinte}
                    maintenant={maintenant}
                    occupe={retrait.isPending && retrait.variables === empreinte.id}
                    retenu={retenu}
                    renomme={() => ouvreLaFeuille(empreinte)}
                    retire={() => void retire(empreinte)}
                    refBouton={(bouton) => {
                      if (bouton) boutons.current.set(empreinte.id, bouton)
                      return () => {
                        boutons.current.delete(empreinte.id)
                      }
                    }}
                  />
                ))}
              </AnimatePresence>
            </ul>
          )}
        </Block>
        {alerte && (
          <p role="alert" className="text-erreur">
            {alerte}
          </p>
        )}
        <output className="mx-1 text-note">{annonce}</output>
        {preuve.rendu}
        {!sansCles && empreintes.length < MAXIMUM_D_EMPREINTES && (
          <Button variant="blanc" busy={ajoutEnCours} pause={retenu && !ajoutEnCours} onClick={() => void ajoute()}>
            {textes.enAjouterUne}
          </Button>
        )}
      </Enter>
      {aRenommer && (
        <Sheet open={feuilleOuverte} onClose={() => setFeuilleOuverte(false)} title={textes.renommerLEmpreinte(aRenommer.name)}>
          <FormulaireDuNom empreinte={aRenommer} surRenommee={renommee} />
        </Sheet>
      )}
    </>
  )
}

interface LigneProps {
  empreinte: Empreinte
  maintenant: Date
  /** Son retrait est en cours. */
  occupe: boolean
  /** Une écriture est en cours, la sienne ou une autre. */
  retenu: boolean
  renomme: () => void
  retire: () => void
  refBouton: Ref<HTMLButtonElement>
}

/** Une ligne : le nom de la clé, sa dernière utilisation, et ses deux boutons, qui la citent. Elle se referme en partant. */
function LigneDEmpreinte({ empreinte, maintenant, occupe, retenu, renomme, retire, refBouton }: LigneProps) {
  const present = useIsPresent()
  const reduit = useMouvementReduit()
  const detailId = useId()
  const avertissementId = useId()
  const detail = empreinte.last_used_at === null ? textes.pasEncoreUtilisee : textes.utilisee(derniereActivite(new Date(empreinte.last_used_at), maintenant))
  return (
    <m.li
      {...variantesFermeture(reduit)}
      inert={!present}
      className={classes('flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5', !present && 'overflow-hidden')}
    >
      <div className="min-w-0 flex-auto basis-40">
        <p className="break-words font-extrabold">{empreinte.name}</p>
        <p id={detailId} className="text-pastille text-gris">
          {detail}
        </p>
        {empreinte.opened_this_session && (
          <p id={avertissementId} className="text-pastille text-gris">
            {textes.ouvreCetteSession}
          </p>
        )}
      </div>
      <div className="flex gap-2">
        <Button
          variant="blanc"
          size="petit"
          className="px-3 text-effet"
          aria-label={textes.renommerLEmpreinte(empreinte.name)}
          aria-describedby={detailId}
          pause={retenu}
          onClick={renomme}
        >
          {textes.renommer}
        </Button>
        <Button
          ref={refBouton}
          variant="blanc"
          size="petit"
          className="px-3 text-effet"
          aria-label={textes.retirerLEmpreinte(empreinte.name)}
          aria-describedby={empreinte.opened_this_session ? `${detailId} ${avertissementId}` : detailId}
          busy={occupe}
          pause={retenu && !occupe}
          onClick={retire}
        >
          {textes.retirer}
        </Button>
      </div>
    </m.li>
  )
}

/**
 * Le nouveau nom, dans la feuille. Vérifié ici (1 à 40 caractères, sans les espaces autour), puis par l'API (`422`). Une clé d'idempotence par
 * envoi : les reprises automatiques d'un même envoi la gardent, un nom corrigé en prend une neuve.
 */
function FormulaireDuNom({ empreinte, surRenommee }: { empreinte: Empreinte; surRenommee: (empreinte: Empreinte) => void }) {
  const renommage = useRenommageDeCle()
  const [erreur, setErreur] = useState<string>()
  const [alerte, setAlerte] = useState<string>()
  const enCours = useRef(false)
  const champ = useRef<HTMLInputElement>(null)

  async function envoie(evenement: FormEvent<HTMLFormElement>) {
    evenement.preventDefault()
    if (enCours.current) return
    const nom = String(new FormData(evenement.currentTarget).get('nom') ?? '').trim()
    const longueur = Array.from(nom).length
    setAlerte(undefined)
    if (longueur < 1 || longueur > NOM_MAXIMUM) {
      setErreur(textes.nomInvalide)
      champ.current?.focus()
      return
    }
    enCours.current = true
    setErreur(undefined)
    try {
      surRenommee(await renommage.mutateAsync({ cle: nouvelleCle(), id: empreinte.id, nom }))
    } catch (cause) {
      if (cause instanceof ErreurApi && cause.status === 422) setErreur(textes.nomInvalide)
      else setAlerte(phraseDErreur(cause).phrase)
    } finally {
      enCours.current = false
    }
  }

  return (
    <form noValidate onSubmit={(evenement) => void envoie(evenement)} className="mt-4 flex flex-col gap-3">
      <Field ref={champ} name="nom" label={textes.nomDeLEmpreinte} autoComplete="off" defaultValue={empreinte.name} erreur={erreur} />
      {alerte && (
        <p role="alert" className="text-erreur">
          {alerte}
        </p>
      )}
      <Button type="submit" busy={renommage.isPending}>
        {textes.enregistrer}
      </Button>
    </form>
  )
}
