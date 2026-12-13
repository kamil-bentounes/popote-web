import { useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { rereadCooking, useSession, type CookingSession } from '../api/ressources/cooking'
import { isMyGuest, kitchenOptions, type CurrentCard, type OtherCook } from '../api/ressources/cooking-kitchen'
import { useFoyer } from '../api/ressources/foyer'
import { StrongPhrase } from '../budget/StrongPhrase'
import type { Phrase } from '../textes/budget'
import { kitchen as texts } from '../textes/kitchen'
import { Bubble } from '../ui/Bubble'
import { Button } from '../ui/Button'
import { Points } from '../ui/icones'
import { Sheet } from '../ui/Sheet'
import { KitchenCard, NoCard, SharedCard } from './KitchenCard'
import { cookName, gestureOf, titleIn, waitingPhrase } from './kitchenPhrases'
import { KitchenTimers } from './KitchenTimers'
import { formatTime } from './phrases'
import { useKitchenGestures, type KitchenNotice } from './useKitchenGestures'
import { useWakeLock } from './useWakeLock'

const route = getRouteApi('/_connecte/cuisiner/session/$id/cuisine')

const MORE =
  'lien grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0 text-encre shadow-nuit-petit'

/**
 * L'écran de cuisine (spec du monde Cuisiner, § 11.1), lu de loin, les mains prises : en haut l'avancement, la fin prévue et ce que font
 * les autres ; la carte de l'étape et son « Fait », ou ce qu'on attend ; les minuteurs ; la bulle de Popote. Il se relit toutes les 3 s
 * et ne se met pas en veille. Un cuisinier sans compte qu'on a ajouté a sa propre carte ; « On partage cet écran » en montre une pour
 * chacun (sans « Fait » pour un autre compte : l'API ne le prend que de son téléphone).
 */
export function KitchenScreen() {
  const { id } = route.useParams()
  const session = useSession(id)
  const { data: foyer } = useFoyer()
  const { kitchen, clockOffsetMs } = useSuspenseQuery(kitchenOptions(id, null)).data
  const [shared, setShared] = useState(false)
  const [actions, setActions] = useState(false)
  const [helping, setHelping] = useState(false)
  const [helped, setHelped] = useState<OtherCook | null>(null)
  const gestures = useKitchenGestures(id, kitchen.finish_at)
  const queryClient = useQueryClient()
  useWakeLock()
  const titleOf = titleIn(session.recipes)
  const nameOf = (cook: OtherCook) => cookName(cook, foyer)

  // L'écran sait avant la session qu'elle a changé d'étape (finie sur l'autre téléphone) : la relire emmène à la bonne page.
  useEffect(() => {
    if (kitchen.session_state !== session.state) void rereadCooking(queryClient, id)
  }, [kitchen.session_state, session.state, queryClient, id])

  const guests = kitchen.others.filter(isMyGuest)
  const shownAsCards = shared ? kitchen.others.filter((cook) => !isMyGuest(cook)) : []
  const shownAsLines = shared ? [] : kitchen.others.filter((cook) => !isMyGuest(cook))
  // « Aider Léa » liste ses étapes déjà faisables (§ 11.2) : sans aucune, pas de bouton.
  const helpable = kitchen.others.filter((cook) => kitchen.others_todo.some((step) => step.cook_id === cook.cook_id))

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-3.5">
        <ProgressRing done={kitchen.progress.done} total={kitchen.progress.total} />
        <div className="flex min-w-0 flex-auto flex-col gap-1.5">
          {kitchen.finish_at !== null && <p className="titre text-repere leading-none">{texts.finish(formatTime(kitchen.finish_at))}</p>}
          {shownAsLines.map((cook) => (
            <p key={cook.cook_id} className="break-words text-nuit-texte">
              {cook.current === null ? texts.otherWaiting(nameOf(cook)) : texts.other(nameOf(cook), gestureOf(cook.current))}
            </p>
          ))}
        </div>
        <button type="button" aria-label={texts.more} onClick={() => setActions(true)} className={MORE}>
          <Points className="size-6" />
        </button>
      </div>

      <CookSlot
        cookId={null}
        owner={null}
        card={kitchen.current}
        nothing={waitingPhrase(kitchen, titleOf, nameOf)}
        recipes={session.recipes}
        gestures={gestures}
      />
      {helpable.length > 0 && (
        <div className="flex flex-wrap gap-2.5">
          {helpable.map((cook) => (
            <Button
              key={cook.cook_id}
              variant="blanc"
              size="petit"
              busy={gestures.busy}
              onClick={() => {
                setHelped(cook)
                setHelping(true)
              }}
            >
              {texts.help(nameOf(cook))}
            </Button>
          ))}
        </div>
      )}
      {guests.map((cook) => (
        <GuestSlot key={cook.cook_id} id={id} cook={cook} name={nameOf(cook)} recipes={session.recipes} gestures={gestures} />
      ))}
      {shownAsCards.map((cook) => (
        <SharedCard key={cook.cook_id} owner={nameOf(cook)} card={cook.current} />
      ))}

      <KitchenTimers timers={kitchen.timers} clockOffsetMs={clockOffsetMs} titleOf={titleOf} />

      {/* Montée vide dès l'ouverture : une région `status` posée avec son texte n'est pas annoncée de façon fiable. */}
      <Bubble announce aria-label={texts.popote} className={gestures.notice === null ? 'sr-seul' : 'text-texte'}>
        {gestures.notice !== null && <StrongPhrase phrase={noticePhrase(gestures.notice, nameOf)} />}
      </Bubble>

      <Sheet open={actions} onClose={() => setActions(false)} title={texts.actions}>
        {gestures.lastDone !== null && (
          <Button
            variant="blanc"
            onClick={() => {
              gestures.undo()
              setActions(false)
            }}
          >
            {texts.undoLast}
          </Button>
        )}
        <Button
          variant="blanc"
          onClick={() => {
            setShared(!shared)
            setActions(false)
          }}
        >
          {shared ? texts.unshare : texts.share}
        </Button>
      </Sheet>

      <Sheet open={helping} onClose={() => setHelping(false)} title={texts.help(helped === null ? '' : nameOf(helped))}>
        {kitchen.others_todo
          .filter((step) => step.cook_id === helped?.cook_id)
          .map((step) => (
            <Button
              key={step.step_id}
              variant="blanc"
              onClick={() => {
                gestures.claim(step)
                setHelping(false)
              }}
            >
              {gestureOf(step)}
            </Button>
          ))}
      </Sheet>
    </div>
  )
}

type KitchenGestures = ReturnType<typeof useKitchenGestures>

interface CookSlotProps {
  /** Le cuisinier dont c'est la place : `null` pour qui tient le téléphone. */
  cookId: string | null
  /** `null` : qui tient le téléphone. */
  owner: string | null
  card: CurrentCard | null
  nothing: Phrase
  recipes: CookingSession['recipes']
  gestures: KitchenGestures
}

/**
 * La place d'un cuisinier : sa carte et son « Fait », ou ce qu'il attend, puis « Annuler » 10 secondes après son « Fait ». Sa région
 * `status` annonce la carte qui arrive, sans qu'on la cherche.
 */
function CookSlot({ cookId, owner, card, nothing, recipes, gestures }: CookSlotProps) {
  const gestureRef = useRef<HTMLHeadingElement>(null)
  const nothingRef = useRef<HTMLParagraphElement>(null)
  // Sur un écran à plusieurs cartes, le nom dit pour qui ; il commence par le mot affiché (WCAG 2.5.3).
  const forOwner = (label: string) => (owner === null ? undefined : label + texts.forCook(owner))

  useEffect(() => {
    if (gestures.focus?.cookId === cookId) (gestureRef.current ?? nothingRef.current)?.focus()
  }, [gestures.focus, cookId])

  return (
    <>
      <output className="sr-seul">
        {card === null ? nothing.strong : texts.announced(owner === null ? texts.yours : texts.theirs(owner), gestureOf(card))}
      </output>
      {card === null ? (
        <NoCard ref={nothingRef} phrase={nothing} />
      ) : (
        <>
          <KitchenCard key={card.step_id} card={card} owner={owner} recipes={recipes} gestureRef={gestureRef} />
          <Button
            variant="jaune"
            busy={gestures.busy}
            onClick={() => gestures.done(cookId, card.step_id)}
            aria-label={forOwner(texts.done)}
            className="min-h-16 text-titre-s"
          >
            {texts.done}
          </Button>
        </>
      )}
      {gestures.undoUnder === cookId && (
        <Button
          variant="blanc"
          size="petit"
          busy={gestures.busy}
          onClick={gestures.undo}
          aria-label={forOwner(texts.undo)}
          className="self-center"
        >
          {texts.undo}
        </Button>
      )}
    </>
  )
}

/** Un cuisinier sans compte ajouté sur ce téléphone : son écran se relit comme le nôtre ; tant qu'il ne se lit pas, sa carte vient des autres. */
function GuestSlot({
  id,
  cook,
  name,
  recipes,
  gestures,
}: { id: string; cook: OtherCook; name: string } & Pick<CookSlotProps, 'recipes' | 'gestures'>) {
  const own = useQuery(kitchenOptions(id, cook.cook_id))
  if (own.data === undefined) return <SharedCard owner={name} card={cook.current} />
  return (
    <CookSlot
      cookId={cook.cook_id}
      owner={name}
      card={own.data.kitchen.current}
      nothing={{ strong: texts.nothingFor(name) }}
      recipes={recipes}
      gestures={gestures}
    />
  )
}

/** Ce que dit la bulle (§ 11.2, § 11.4). */
function noticePhrase(notice: KitchenNotice, nameOf: (cook: OtherCook) => string): Phrase {
  switch (notice.kind) {
    case 'stale':
      return texts.notices.stale
    case 'taken':
      return notice.holder === null ? texts.notices.takenUnknown : texts.notices.taken(nameOf(notice.holder))
    case 'undone':
      return texts.notices.undone
    case 'too_late':
      return texts.notices.tooLate
    case 'failed':
      return texts.notices.failed[notice.gesture]
    case 'finish':
      return texts.notices.finishMoved(formatTime(notice.at))
  }
}

const RADIUS = 42
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

/** L'anneau des étapes faites : « 7 / 31 » se voit, « 7 étapes faites sur 31 » s'entend. */
function ProgressRing({ done, total }: { done: number; total: number }) {
  const ratio = total === 0 ? 0 : Math.min(1, done / total)
  return (
    <div className="relative size-23.5 shrink-0">
      <svg viewBox="0 0 100 100" aria-hidden="true" className="size-full -rotate-90">
        <circle cx="50" cy="50" r={RADIUS} fill="none" strokeWidth="12" className="stroke-nuit-piste" />
        {ratio > 0 && (
          <circle
            cx="50"
            cy="50"
            r={RADIUS}
            fill="none"
            strokeWidth="12"
            strokeLinecap="round"
            strokeDasharray={CIRCUMFERENCE}
            strokeDashoffset={CIRCUMFERENCE * (1 - ratio)}
            className="stroke-menthe"
          />
        )}
      </svg>
      <span aria-hidden="true" className="titre absolute inset-0 grid place-items-center text-bouton whitespace-nowrap">
        {texts.progress.shown(done, total)}
      </span>
      <span className="sr-seul">{texts.progress.said(done, total)}</span>
    </div>
  )
}
