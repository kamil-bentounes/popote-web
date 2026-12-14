import { useEffect, useRef, useState } from 'react'
import { recognitionOfDevice, type ListeningTrouble } from '../cooking/speechRecognition'
import { useHandsFree } from '../cooking/useHandsFree'
import { addRecipe } from '../textes/recipe-drafts'
import { Button } from '../ui/Button'
import { LinkButton } from '../ui/LinkButton'
import { textRefusal } from './useRecipeReading'

const texts = addRecipe.dictation

/** Le plus long qu'une dictée écoute, pauses non comptées (spec du monde Cuisiner, § 8.1). */
export const DICTATION_MAX_MS = 3 * 60_000

/** Ce qu'une dictée a entendu, et combien de temps elle a écouté : gardé par l'écran, la feuille se vidant à chaque fermeture. */
export interface Dictated {
  phrases: readonly string[]
  listenedMs: number
}

export const NOTHING_DICTATED: Dictated = { phrases: [], listenedMs: 0 }

interface DictationProps {
  dictated: Dictated
  change: (update: (dictated: Dictated) => Dictated) => void
  /** « C'est tout » : le texte dicté, à lire. */
  done: (text: string) => void
  /** Mène au texte collé, quand l'écoute est impossible. */
  paste: () => void
}

/**
 * « La dicter » (spec du monde Cuisiner, § 8.1) : le micro écoute dès l'ouverture, en continu, et chaque phrase finie s'écrit. Une
 * recette se dicte avec des pauses : le silence ne coupe pas l'écoute (le navigateur qui s'arrête est relancé), « C'est tout » la coupe,
 * ou 3 minutes d'écoute. Passer à une autre appli la met en pause, comme le mode vocal d'« Aujourd'hui » ; le micro la reprend. Fermer
 * la feuille, qui démonte son contenu, coupe le micro ; ce qui a été entendu reste à l'écran (`dictated`).
 */
export function Dictation({ dictated, change, done, paste }: DictationProps) {
  const [supported] = useState(() => recognitionOfDevice() !== undefined)
  const [paused, setPaused] = useState(false)
  const [trouble, setTrouble] = useState<ListeningTrouble | null>(null)
  const [refusal, setRefusal] = useState<string | null>(null)
  const timeUp = dictated.listenedMs >= DICTATION_MAX_MS
  const on = supported && !paused && trouble === null && !timeUp

  const { listening } = useHandsFree(
    on,
    (transcript) => {
      const phrase = transcript.trim()
      if (phrase !== '') change((current) => ({ ...current, phrases: [...current.phrases, phrase] }))
    },
    setTrouble,
  )
  useListeningBudget(on, dictated.listenedMs, (milliseconds) =>
    change((current) => ({ ...current, listenedMs: current.listenedMs + milliseconds })),
  )
  useEffect(() => {
    const pauseWhenHidden = () => {
      if (document.visibilityState === 'hidden') setPaused(true)
    }
    document.addEventListener('visibilitychange', pauseWhenHidden)
    return () => document.removeEventListener('visibilitychange', pauseWhenHidden)
  }, [])

  if (!supported)
    return (
      <div className="flex flex-col gap-3">
        <p>{texts.unsupported}</p>
        <Button onClick={paste}>{texts.paste}</Button>
      </div>
    )

  const listen = () => {
    setPaused(false)
    setTrouble(null)
    setRefusal(null)
  }
  const finish = () => {
    setPaused(true)
    const text = dictated.phrases.join(' ')
    const refused = textRefusal(text, texts)
    if (refused === null) done(text)
    else setRefusal(refused)
  }

  let status: string = texts.paused
  if (trouble !== null) status = texts[trouble]
  else if (timeUp) status = texts.timeUp
  else if (on) status = texts.listening

  return (
    <div className="flex flex-col gap-3">
      <output className="flex min-h-11 items-center gap-2 text-texte">
        {listening && (
          <span
            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- un point dessiné, pas une image : un `<img>` voudrait une adresse
            role="img"
            aria-label={texts.open}
            className="size-4.5 shrink-0 rounded-pastille border-[length:var(--trait)] border-encre bg-tomate"
          />
        )}
        {status}
      </output>
      {/* Ce qui est entendu est une donnée : écrit tel quel, jamais annoncé (le lecteur d'écran parlerait dans le micro). */}
      <p className="bulle max-h-60 overflow-y-auto bg-jaune-pale whitespace-pre-wrap">
        {dictated.phrases.length === 0 ? texts.help : dictated.phrases.join(' ')}
      </p>
      {refusal !== null && (
        <p role="alert" className="text-note text-erreur">
          {refusal}
        </p>
      )}
      {trouble === 'refused' ? (
        <Button variant="blanc" onClick={paste}>
          {texts.paste}
        </Button>
      ) : (
        !timeUp && (
          <Button variant="blanc" onClick={on ? () => setPaused(true) : listen}>
            {on ? texts.cut : texts.resume}
          </Button>
        )
      )}
      <Button onClick={finish}>{texts.done}</Button>
      {dictated.phrases.length > 0 && (
        <LinkButton
          className="self-center"
          onClick={() => {
            change(() => NOTHING_DICTATED)
            listen()
          }}
        >
          {texts.restart}
        </LinkButton>
      )}
    </div>
  )
}

/** Compte le temps d'écoute tant que `on`, et l'ajoute à `listenedMs` à chaque coupure ; arrivé à la borne, il l'atteint, ce qui coupe. */
function useListeningBudget(on: boolean, listenedMs: number, add: (milliseconds: number) => void) {
  const latest = useRef({ listenedMs, add })
  useEffect(() => {
    latest.current = { listenedMs, add }
  })
  useEffect(() => {
    if (!on) return
    const startedAt = Date.now()
    const left = DICTATION_MAX_MS - latest.current.listenedMs
    // Le minuteur qui atteint la borne a déjà compté : la coupure qui suit ne recompte pas.
    const span = { counted: false }
    const count = (milliseconds: number) => {
      if (span.counted) return
      span.counted = true
      latest.current.add(milliseconds)
    }
    const timer = setTimeout(() => count(left), left)
    return () => {
      clearTimeout(timer)
      count(Math.min(Date.now() - startedAt, left))
    }
  }, [on])
}
