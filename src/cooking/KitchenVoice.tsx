import { useQueryClient } from '@tanstack/react-query'
import { useRouterState } from '@tanstack/react-router'
import { useRef } from 'react'
import type { CookingSession } from '../api/ressources/cooking'
import { CUSTOM_TIMER_MINUTES, type KitchenRead } from '../api/ressources/cooking-kitchen'
import { preferencesOptions } from '../api/ressources/preferences'
import { recipeSheetOptions } from '../api/ressources/recipes'
import { useEnLigne } from '../etats/reseau'
import { formatDuration, formatQuantity } from '../recipes/format'
import { hasDeviceVoice, sayWithDeviceVoice } from '../settings/popote/deviceVoice'
import type { Phrase } from '../textes/budget'
import { kitchen as texts } from '../textes/kitchen'
import { MICROPHONE, TalkBar } from '../today/TalkBar'
import { useHidesTalkBar } from '../today/talk-bar-visibility'
import { classes } from '../ui/classes'
import { Micro } from '../ui/icones'
import { gestureOf, noCardPhrase } from './kitchenPhrases'
import { lineFor, understood, type VoiceRequest } from './kitchenVoice'
import type { useKitchenGestures } from './useKitchenGestures'
import { useHoldToTalk, type Heard } from './useHoldToTalk'
import { serverTime } from './useServerClock'

interface KitchenTalkBarProps {
  /** L'écran de qui tient le téléphone : c'est sa carte que la voix fait ou redit. */
  read: KitchenRead
  gestures: ReturnType<typeof useKitchenGestures>
  recipes: CookingSession['recipes']
  /** Ce que dit sa place quand elle n'a pas de carte. */
  nothing: Phrase
  titleOf: (recipeId: string) => string
}

/**
 * La barre « Parle-moi » de la cuisine, avec « maintenir pour parler » (spec du monde Cuisiner, § 11.5) à la place du mode vocal : sans
 * reconnaissance de la parole sur l'appareil, elle n'a pas de micro. Une phrase de la liste fixe (`kitchenVoice.ts`) fait le geste de
 * son bouton, avec ses refus ; une question, ou ce qui n'est pas compris, se répond dans la bulle, et se dit par la voix de l'appareil
 * quand « Popote parle ». Elle ne lit pas la carte suivante (mains libres seulement) ; un montant ne se dit jamais, aucune phrase n'en
 * demande. Seule compte la réponse à la dernière demande.
 */
export function KitchenTalkBar({ read, gestures, recipes, nothing, titleOf }: KitchenTalkBarProps) {
  useHidesTalkBar()
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const queryClient = useQueryClient()
  const online = useEnLigne()
  const asked = useRef(0)

  const answer = async (heard: Heard, request: number) => {
    const reply = async (phrase: Phrase) => {
      if (request !== asked.current) return
      gestures.tell({ kind: 'voice', phrase })
      if (!hasDeviceVoice()) return
      const preferences = await queryClient.ensureQueryData(preferencesOptions).catch(() => null)
      if (request === asked.current && preferences?.person.speak_replies === true) sayWithDeviceVoice(textOf(phrase))
    }
    if (heard.kind !== 'said') return reply(texts.voice[heard.kind])
    const said = understood(heard.transcript)
    if (said === null) return reply(texts.voice.notUnderstood)
    const phrase = await perform(said)
    if (phrase !== null) return reply(phrase)
  }

  /** Fait ce que demande la phrase ; la réponse à dire, ou `null` quand c'est le geste qui répond, comme à son bouton. */
  const perform = async (said: VoiceRequest): Promise<Phrase | null> => {
    const card = gestures.paused ? null : gestures.shownCard(null, read)
    switch (said.kind) {
      case 'done':
        if (card === null) return texts.voice.nothingToFinish
        gestures.done(null, card.step_id)
        return null
      case 'repeat':
        if (card !== null) return { strong: gestureOf(card) }
        return gestures.paused ? texts.paused.said : noCardPhrase(online, read.kitchen, nothing)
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

  const voice = useHoldToTalk((heard) => {
    asked.current += 1
    void answer(heard, asked.current)
  })

  return (
    <TalkBar
      pathname={pathname}
      microphone={voice.supported ? <HoldMicrophone listening={voice.listening} press={voice.press} release={voice.release} /> : null}
    />
  )
}

const textOf = ({ before = '', strong, after = '' }: Phrase) => before + strong + after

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
