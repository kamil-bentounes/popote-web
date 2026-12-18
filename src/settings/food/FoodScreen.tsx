import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { nouvelleCle } from '../../api/idempotence'
import {
  ALLERGENS,
  foodPreferencesOptions,
  useAllergiesSave,
  useAllergiesWithdraw,
  useTasteWrite,
  type Allergen,
  type MemberFood,
  type TasteKey,
} from '../../api/ressources/food-preferences'
import { phraseDErreur } from '../../etats/phrase-erreur'
import { settings } from '../../textes/settings'
import { Bubble } from '../../ui/Bubble'
import { Button } from '../../ui/Button'
import { Pot } from '../../ui/Pot'
import { Screen } from '../../ui/Screen'
import { Switch } from '../../ui/Switch'
import { SUBJECT_SCREEN } from '../SettingsSubject'

const textes = settings.food
const CARD = 'bloc flex flex-col gap-2 px-3 pt-2.5 pb-3'

// L'API peut connaître un allergène avant l'écran : il le laisse de côté plutôt que d'écrire un code.
const knownAllergens = (allergens: readonly string[]): Allergen[] => ALLERGENS.filter((allergen) => allergens.includes(allergen))

/**
 * « Ce que je mange » (décision du propriétaire du 14/11) : les goûts et les allergies de la personne, que « Cuisiner » applique, et ce
 * qu'ont dit les autres membres, en lecture seule. Rien ne change avant la réponse de l'API.
 */
export function FoodScreen() {
  const { data: members } = useSuspenseQuery(foodPreferencesOptions)
  const me = members.find((member) => member.is_me)
  if (me === undefined) throw new Error('« Ce que je mange » : l’API n’a pas rendu la ligne de la personne')
  return (
    <Screen className={SUBJECT_SCREEN}>
      <h1 className="titre text-titre-m">{textes.title}</h1>
      <div className="flex items-center gap-2">
        <Pot etat="repos" className="size-21 shrink-0" />
        <Bubble className="min-w-0 flex-auto text-texte">
          <strong>{textes.bubble.strong}</strong> {textes.bubble.after}
        </Bubble>
      </div>
      <TastesCard me={me} />
      <AllergiesCard me={me} />
      {members
        .filter((member) => !member.is_me)
        .map((member) => (
          <OtherCard key={member.member_id} member={member} />
        ))}
    </Screen>
  )
}

function TastesCard({ me }: { me: MemberFood }) {
  const headingId = useId()
  return (
    <section aria-labelledby={headingId} className={CARD}>
      <h2 id={headingId} className="titre text-titre-s">
        {textes.tastes.title}
      </h2>
      <TasteSwitch name="vegetarian" label={textes.tastes.vegetarian} hint={textes.tastes.vegetarianHint} me={me} />
      <TasteSwitch name="more_protein" label={textes.tastes.moreProtein} hint={textes.tastes.moreProteinHint} me={me} />
    </section>
  )
}

/** Un goût, qui s'écrit seul et ne bascule qu'à la réponse de l'API. */
function TasteSwitch({ name, label, hint, me }: { name: TasteKey; label: string; hint: string; me: MemberFood }) {
  const queryClient = useQueryClient()
  const write = useTasteWrite()
  // L'API rend la ligne de la personne après chaque écriture : une autre passée après un refus (un goût, les allergies), ce refus ne dit
  // plus rien de l'écran. Une écriture encore en cours, elle, garde son état : l'oublier la priverait de sa fin.
  const forgetRefusal = useEffectEvent(() => {
    if (write.isError) write.reset()
  })
  useEffect(() => forgetRefusal(), [me])
  // L'état de l'écriture n'est vu qu'au rendu suivant : deux appuis dans le même instant liraient tous deux « rien ne part ».
  const attempt = useRef<AbortController>(undefined)

  const toggle = (enabled: boolean) => {
    if (attempt.current !== undefined) return
    const controller = new AbortController()
    attempt.current = controller
    write.mutate(
      { key: name, enabled, cle: nouvelleCle(), signal: controller.signal },
      {
        onSettled: () => {
          if (attempt.current === controller) attempt.current = undefined
        },
      },
    )
  }

  // L'API a pu écrire avant l'abandon : l'écran relit ce qu'elle garde.
  const cancel = () => {
    attempt.current?.abort()
    attempt.current = undefined
    write.reset()
    void queryClient.invalidateQueries({ queryKey: foodPreferencesOptions.queryKey })
  }

  return (
    <>
      <Switch label={label} description={hint} checked={me[name]} pending={write.isPending} onToggle={toggle} onCancel={cancel} />
      {write.isError && (
        <p role="alert" className="text-note text-erreur">
          {phraseDErreur(write.error).phrase}
        </p>
      )}
    </>
  )
}

type AllergiesStep = 'unknown' | 'consent' | 'pick'
type FocusTarget = 'tell' | 'accept' | 'pick' | 'withdraw' | 'keep'

/**
 * « Mes allergies », une donnée de santé : rien ne se choisit avant l'accord explicite de la personne, qui part avec chaque
 * enregistrement ; « Retirer » retire l'accord et efface.
 */
function AllergiesCard({ me }: { me: MemberFood }) {
  const headingId = useId()
  const { consented, allergens } = me.allergies
  const [chosenStep, setStep] = useState<AllergiesStep>('unknown')
  // L'accord enregistré, ici ou sur un autre appareil, mène droit au choix.
  const step = consented ? 'pick' : chosenStep
  const [choice, setChoice] = useState<Allergen[]>(() => knownAllergens(allergens))
  const [confirming, setConfirming] = useState(false)
  const [spoken, setSpoken] = useState('')
  const save = useAllergiesSave()
  const withdraw = useAllergiesWithdraw()
  // Deux appuis dans le même instant ne font qu'une écriture : `isPending` n'est vu qu'au rendu suivant.
  const writing = useRef(false)
  const card = useRef<HTMLElement>(null)
  const focusNext = useRef<FocusTarget | null>(null)

  // Après chaque rendu : l'élément à atteindre n'existe qu'une fois l'étape suivante dessinée. Après « Retirer », elle attend la relecture
  // de l'accord : la cible reste demandée jusqu'à ce qu'elle paraisse.
  useEffect(() => {
    if (focusNext.current === null) return
    const target = card.current?.querySelector<HTMLElement>(`[data-focus="${focusNext.current}"]`)
    if (!target) return
    target.focus()
    focusNext.current = null
  })

  const go = (next: AllergiesStep, focus: FocusTarget) => {
    focusNext.current = focus
    setSpoken('')
    setStep(next)
  }
  const toggle = (allergen: Allergen) => {
    setSpoken('')
    // Effacer une écriture en cours la détacherait de l'écran : elle finirait sans relâcher la garde.
    if (!save.isPending) save.reset()
    setChoice((chosen) => (chosen.includes(allergen) ? chosen.filter((one) => one !== allergen) : knownAllergens([...chosen, allergen])))
  }
  const send = () => {
    if (writing.current) return
    writing.current = true
    save.mutate(
      { allergens: choice, cle: nouvelleCle() },
      {
        // Le choix à l'écran reste tel quel : il a pu changer pendant l'envoi.
        onSuccess: () => setSpoken(textes.allergies.saved),
        onSettled: () => {
          writing.current = false
        },
      },
    )
  }
  const erase = () => {
    if (writing.current) return
    writing.current = true
    withdraw.mutate(undefined, {
      onSuccess: () => {
        setConfirming(false)
        setChoice([])
        go('unknown', 'tell')
        setSpoken(textes.allergies.withdrawn)
      },
      onSettled: () => {
        writing.current = false
      },
    })
  }
  const failure = save.error ?? withdraw.error

  // Chaque étape se pose à la place de la précédente : le second clic d'une double tape (`detail` 2 et plus) cocherait l'allergène ou
  // répondrait à la question qui vient d'apparaître. Il ne va à aucun bouton de la carte ; le clavier (`detail` 0) et un appui simple, si.
  return (
    <section
      ref={card}
      aria-labelledby={headingId}
      className={CARD}
      onClickCapture={(event) => {
        if (event.detail > 1) event.stopPropagation()
      }}
    >
      <h2 id={headingId} className="titre text-titre-s">
        {textes.allergies.title}
      </h2>
      {step === 'unknown' && (
        <>
          <p>{textes.allergies.unknown}</p>
          <Button variant="blanc" size="petit" className="self-start" data-focus="tell" onClick={() => go('consent', 'accept')}>
            {textes.allergies.tell}
          </Button>
        </>
      )}
      {step === 'consent' && (
        <>
          <p>
            <strong>{textes.allergies.consent.strong}</strong> {textes.allergies.consent.after}
          </p>
          <div className="flex flex-wrap gap-2.5">
            <Button size="petit" data-focus="accept" onClick={() => go('pick', 'pick')}>
              {textes.allergies.consent.accept}
            </Button>
            <Button variant="blanc" size="petit" onClick={() => go('unknown', 'tell')}>
              {textes.allergies.consent.decline}
            </Button>
          </div>
        </>
      )}
      {step === 'pick' && (
        <>
          {consented && allergens.length === 0 && <p>{textes.allergies.none}</p>}
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-note">{textes.allergies.pick}</legend>
            <div className="flex flex-wrap gap-2">
              {ALLERGENS.map((allergen, rank) => {
                const pressed = choice.includes(allergen)
                return (
                  <Button
                    key={allergen}
                    size="petit"
                    variant={pressed ? 'jaune' : 'blanc'}
                    aria-pressed={pressed}
                    data-focus={rank === 0 ? 'pick' : undefined}
                    onClick={() => toggle(allergen)}
                  >
                    {textes.allergens[allergen]}
                  </Button>
                )
              })}
            </div>
          </fieldset>
          <Button className="w-full" busy={save.isPending} onClick={send}>
            {textes.allergies.save}
          </Button>
          {consented &&
            (confirming ? (
              <div className="flex flex-col gap-2">
                <p>{textes.allergies.withdrawQuestion}</p>
                <div className="flex flex-wrap gap-2.5">
                  <Button variant="danger" size="petit" busy={withdraw.isPending} onClick={erase}>
                    {textes.allergies.withdrawYes}
                  </Button>
                  <Button
                    variant="blanc"
                    size="petit"
                    data-focus="keep"
                    onClick={() => {
                      focusNext.current = 'withdraw'
                      if (!withdraw.isPending) withdraw.reset()
                      setConfirming(false)
                    }}
                  >
                    {textes.allergies.withdrawNo}
                  </Button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                data-focus="withdraw"
                className="lien lien--danger self-start"
                onClick={() => {
                  focusNext.current = 'keep'
                  setSpoken('')
                  setConfirming(true)
                }}
              >
                {textes.allergies.withdraw}
              </button>
            ))}
        </>
      )}
      {failure !== null && (
        <p role="alert" className="text-note text-erreur">
          {phraseDErreur(failure).phrase}
        </p>
      )}
      <output className="block empty:hidden">{spoken}</output>
    </section>
  )
}

/** Ce qu'a dit un autre membre, en lecture seule. */
function OtherCard({ member }: { member: MemberFood }) {
  const headingId = useId()
  const { consented, allergens } = member.allergies
  const named = knownAllergens(allergens).map((allergen) => textes.allergens[allergen])
  return (
    <section aria-labelledby={headingId} className={CARD}>
      <h2 id={headingId} className="titre text-titre-s">
        {textes.other.title(member.first_name ?? settings.unnamed)}
      </h2>
      <ul>
        {member.vegetarian && <li>{textes.other.vegetarian}</li>}
        {member.more_protein && <li>{textes.other.moreProtein}</li>}
        <li>{!consented ? textes.other.unknownAllergies : named.length === 0 ? textes.other.noAllergy : textes.other.allergies(named)}</li>
      </ul>
    </section>
  )
}
