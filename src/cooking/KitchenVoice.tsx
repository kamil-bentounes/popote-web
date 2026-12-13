import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouterState } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { nouvelleCle } from '../api/idempotence'
import type { CookingSession } from '../api/ressources/cooking'
import { CUSTOM_TIMER_MINUTES, type KitchenRead } from '../api/ressources/cooking-kitchen'
import { foyerOptions, type MembreDuFoyer } from '../api/ressources/foyer'
import { preferencesOptions, useHandsFreeWrite } from '../api/ressources/preferences'
import { recipeSheetOptions } from '../api/ressources/recipes'
import { phraseDErreur } from '../etats/phrase-erreur'
import { useEnLigne } from '../etats/reseau'
import { formatDuration, formatQuantity } from '../recipes/format'
import { hasDeviceVoice, sayWithDeviceVoice } from '../settings/popote/deviceVoice'
import type { Phrase } from '../textes/budget'
import { kitchen as texts } from '../textes/kitchen'
import { plan as planTexts } from '../textes/plan'
import { MICROPHONE, TalkBar } from '../today/TalkBar'
import { useHidesTalkBar } from '../today/talk-bar-visibility'
import { classes } from '../ui/classes'
import { Micro } from '../ui/icones'
import { Switch } from '../ui/Switch'
import { gestureOf, noCardPhrase } from './kitchenPhrases'
import { addressesPopote, lineFor, understood, type VoiceRequest } from './kitchenVoice'
import { memberName } from './phrases'
import { canListenHandsFree } from './speechRecognition'
import type { useKitchenGestures } from './useKitchenGestures'
import { useHandsFree } from './useHandsFree'
import { useHandsFreeLease } from './useHandsFreeLease'
import { useHoldToTalk, type Heard } from './useHoldToTalk'
import { serverTime } from './useServerClock'

interface KitchenTalkBarProps {
  sessionId: string
  /** L'écran de qui tient le téléphone : c'est sa carte que la voix fait ou redit. */
  read: KitchenRead
  gestures: ReturnType<typeof useKitchenGestures>
  recipes: CookingSession['recipes']
  /** Ce que dit sa place quand elle n'a pas de carte. */
  nothing: Phrase
  titleOf: (recipeId: string) => string
}

/**
 * La barre « Parle-moi » de la cuisine (spec du monde Cuisiner, § 11.5), à la place du mode vocal : « maintenir pour parler », ou, quand
 * cet appareil l'a allumé, mains libres et son point rouge ; sans reconnaissance de la parole sur l'appareil, elle n'a pas de micro. Une
 * phrase de la liste fixe (`kitchenVoice.ts`) fait le geste de son bouton, avec ses refus ; une question, ou ce qui n'est pas compris,
 * se répond dans la bulle. En mains libres, seule une phrase qui commence par « Popote » compte, les autres ne vont nulle part ; la
 * réponse est dite par la voix de l'appareil, et après « c'est fait », la carte suivante. En maintenant le micro, la réponse n'est dite
 * que quand « Popote parle ». Un montant ne se dit jamais : aucune phrase n'en demande, et une carte dit un geste. Seule compte la
 * réponse à la dernière demande. Un seul appareil de la session écoute en mains libres (`useHandsFreeLease`) : ailleurs, la bulle dit qui
 * écoute déjà, et le micro reste à maintenir.
 */
export function KitchenTalkBar({ sessionId, read, gestures, recipes, nothing, titleOf }: KitchenTalkBarProps) {
  useHidesTalkBar()
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const queryClient = useQueryClient()
  const online = useEnLigne()
  const asked = useRef(0)
  const [handsFreeHere] = useState(canListenHandsFree)
  const preferences = useQuery({ ...preferencesOptions, enabled: handsFreeHere }).data
  const lease = useHandsFreeLease(sessionId, handsFreeHere && preferences?.device.hands_free === true)
  const foyer = useQuery(foyerOptions)
  // Le « Fait » dit en mains libres : la carte qui remplace la sienne se lit à voix haute.
  const announcing = useRef<{ request: number; after: string } | null>(null)
  const card = gestures.paused ? null : gestures.shownCard(null, read)
  const cardPhrase: Phrase =
    card !== null ? { strong: gestureOf(card) } : gestures.paused ? texts.paused.said : noCardPhrase(online, read.kitchen, nothing)

  const shownStep = card?.step_id ?? null
  const cardText = textOf(cardPhrase)
  useEffect(() => {
    const done = announcing.current
    if (done === null || done.after === shownStep) return
    announcing.current = null
    if (done.request === asked.current && hasDeviceVoice()) sayWithDeviceVoice(cardText)
  }, [shownStep, cardText])

  /** `aloud` : mains libres, la réponse se dit toujours ; sinon, seulement quand « Popote parle ». */
  const answer = async (heard: Heard, request: number, aloud: boolean) => {
    const reply = async (phrase: Phrase) => {
      if (request !== asked.current) return
      gestures.tell({ kind: 'voice', phrase })
      if (!hasDeviceVoice()) return
      const speaks = aloud || (await queryClient.ensureQueryData(preferencesOptions).catch(() => null))?.person.speak_replies === true
      if (request === asked.current && speaks) sayWithDeviceVoice(textOf(phrase))
    }
    if (heard.kind !== 'said') return reply(texts.voice[heard.kind])
    const said = understood(heard.transcript)
    if (said === null) return reply(texts.voice.notUnderstood)
    const phrase = await perform(said, request, aloud)
    if (phrase !== null) return reply(phrase)
  }

  /** Fait ce que demande la phrase ; la réponse à dire, ou `null` quand c'est le geste qui répond, comme à son bouton. */
  const perform = async (said: VoiceRequest, request: number, aloud: boolean): Promise<Phrase | null> => {
    switch (said.kind) {
      case 'done':
        if (card === null) return texts.voice.nothingToFinish
        if (aloud) announcing.current = { request, after: card.step_id }
        gestures.done(null, card.step_id)
        return null
      case 'repeat':
        return cardPhrase
      case 'pause':
        if (gestures.paused) return texts.voice.alreadyPaused
        gestures.pause()
        return null
      case 'undo':
        if (gestures.lastDone === null) return texts.voice.nothingToUndo
        gestures.undo()
        return null
      case 'timer': {
        const { min, max } = CUSTOM_TIMER_MINUTES
        if (!online) return texts.voice.timerOffline
        if (said.minutes < min || said.minutes > max) return { strong: texts.customTimer.bounds(min, max) }
        gestures.startTimer(said.minutes)
        return null
      }
      case 'time_left': {
        const now = serverTime(read.kitchen.server_now, read.readAt)
        const next = gestures.timers
          .filter(
            ({ timer, endsAt, silenced }) => !silenced && endsAt > now && (said.appliance === null || timer.appliance === said.appliance),
          )
          .sort((one, other) => one.endsAt - other.endsAt)[0]
        if (next === undefined) return texts.voice.noTimer(said.appliance)
        const left = formatDuration(Math.ceil((next.endsAt - now) / 60_000))
        return texts.voice.timeLeft(left, next.timer.appliance, next.timer.recipe_ids.map(titleOf))
      }
      case 'quantity':
        return quantityOf(said.food, card?.recipe_ids ?? [])
    }
  }

  /** La quantité à l'échelle, lue dans les fiches aux parts de la session : d'abord celles des recettes de la carte. */
  const quantityOf = async (food: string, first: readonly string[]): Promise<Phrase> => {
    const inCard = (recipe: CookingSession['recipes'][number]) => (first.includes(recipe.recipe_id) ? 0 : 1)
    try {
      for (const recipe of recipes.toSorted((one, other) => inCard(one) - inCard(other))) {
        const sheet = await queryClient.ensureQueryData(recipeSheetOptions(recipe.recipe_id, recipe.servings))
        const line = lineFor(food, sheet.ingredients)
        if (line === undefined) continue
        if (line.quantity === null) return texts.voice.noQuantity(line.food?.name ?? line.text)
        return texts.voice.quantity(formatQuantity(line.quantity, line.unit), sheet.servings)
      }
    } catch {
      return { strong: texts.ingredientsFailed }
    }
    return texts.voice.noIngredient
  }

  const hold = useHoldToTalk((heard) => {
    asked.current += 1
    void answer(heard, asked.current, false)
  })
  // Dit une fois, quand un autre appareil prend l'écoute, et non à chaque reprise qui le redit ; avec le prénom, donc le foyer lu.
  const listener = lease.kind === 'taken' ? lease.personId : null
  const toldListener = useRef<string | null>(null)
  useEffect(() => {
    if (toldListener.current === listener || (listener !== null && foyer.isPending)) return
    toldListener.current = listener
    if (listener !== null) gestures.tell({ kind: 'voice', phrase: takenPhrase(foyer.data?.members.find(({ id }) => id === listener)) })
  })
  const handsFree = useHandsFree(
    lease.kind === 'held',
    (transcript) => {
      if (!addressesPopote(transcript)) return
      asked.current += 1
      void answer({ kind: 'said', transcript }, asked.current, true)
    },
    (trouble) => {
      asked.current += 1
      void answer({ kind: trouble }, asked.current, true)
    },
  )

  return (
    <TalkBar
      pathname={pathname}
      microphone={
        handsFree.listening ? (
          <OpenMicrophone />
        ) : hold.supported ? (
          <HoldMicrophone listening={hold.listening} press={hold.press} release={hold.release} />
        ) : null
      }
    />
  )
}

/**
 * « Mains libres », dans « … » : un réglage de cet appareil, éteint au départ, qui ne bascule qu'à la réponse de l'API, avec ce qu'il
 * implique écrit dessous. Il n'existe que là où l'écoute continue marche (`canListenHandsFree`).
 */
export function HandsFreeSwitch() {
  const [shown] = useState(canListenHandsFree)
  const preferences = useQuery({ ...preferencesOptions, enabled: shown }).data
  const write = useHandsFreeWrite()
  // L'état de l'écriture n'est vu qu'au rendu suivant : deux appuis dans le même instant liraient tous deux « rien ne part ».
  const writing = useRef(false)
  if (!shown) return null

  const toggle = (enabled: boolean) => {
    if (writing.current) return
    writing.current = true
    write.mutate(
      { enabled, cle: nouvelleCle() },
      {
        onSettled: () => {
          writing.current = false
        },
      },
    )
  }

  return (
    <div className="flex flex-col">
      <Switch
        label={texts.voice.handsFree}
        description={texts.voice.handsFreeConsent}
        checked={preferences?.device.hands_free === true}
        pending={write.isPending}
        disabled={preferences === undefined}
        onToggle={toggle}
      />
      {write.isError && (
        <p role="alert" className="text-note text-erreur">
          {phraseDErreur(write.error).phrase}
        </p>
      )}
    </div>
  )
}

const takenPhrase = (listener: MembreDuFoyer | undefined): Phrase =>
  listener?.is_me === true
    ? texts.voice.takenByMe
    : texts.voice.taken(listener === undefined ? planTexts.timeline.someone : memberName(listener))

const textOf = ({ before = '', strong, after = '' }: Phrase) => before + strong + after

/** Le point rouge de la barre, à la place du micro : il écoute. Son nom le dit au lecteur d'écran. */
function OpenMicrophone() {
  return (
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- un point dessiné, pas une image : un `<img>` voudrait une adresse
    <span role="img" aria-label={texts.voice.open} className="grid size-12.5 shrink-0 place-items-center">
      <span className="size-4.5 rounded-pastille border-[length:var(--trait)] border-encre bg-tomate" />
    </span>
  )
}

interface HoldMicrophoneProps {
  listening: boolean
  press: () => void
  release: () => void
}

/**
 * Le gros micro, à garder sous le doigt : il écoute de l'appui au lâcher de ce doigt-là, un second doigt n'y change rien. Au clavier ou au
 * lecteur d'écran, l'appui est un clic sans pointeur : l'écoute se ferme seule après la phrase. Un appui long n'ouvre pas le menu.
 */
function HoldMicrophone({ listening, press, release }: HoldMicrophoneProps) {
  const holder = useRef<number | null>(null)
  const lift = ({ pointerId }: { pointerId: number }) => {
    if (pointerId !== holder.current) return
    holder.current = null
    release()
  }
  return (
    <button
      type="button"
      aria-label={texts.voice.hold}
      onPointerDown={({ button, pointerId }) => {
        if (button !== 0 || holder.current !== null) return
        holder.current = pointerId
        press()
      }}
      onPointerUp={lift}
      onPointerCancel={lift}
      onPointerLeave={lift}
      onClick={({ detail }) => {
        if (detail === 0) press()
      }}
      onContextMenu={(event) => event.preventDefault()}
      className={classes(MICROPHONE, 'touch-none select-none', listening ? 'bg-tomate' : 'bg-ciel')}
    >
      <Micro className="size-6.5" />
    </button>
  )
}
