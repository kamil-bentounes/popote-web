import { useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { Fragment, useEffect, useRef, useState, type FormEvent } from 'react'
import { rereadCooking, sessionOptions, type CookingSession } from '../api/ressources/cooking'
import { CUSTOM_TIMER_MINUTES, isMyGuest, kitchenOptions, type KitchenRead, type OtherCook } from '../api/ressources/cooking-kitchen'
import { foyerOptions } from '../api/ressources/foyer'
import { crewOptions } from '../api/ressources/plan'
import { useEnLigne } from '../etats/reseau'
import { StrongPhrase } from '../budget/StrongPhrase'
import { readPlatform, usePermission } from '../push/platform'
import { browserSubscriptionOptions } from '../push/subscription'
import { formatDuration } from '../recipes/format'
import { ABOVE_TALK_BAR, TALK_BAR_CLEARANCE } from '../today/popote-clearance'
import type { Phrase } from '../textes/budget'
import { kitchen as texts } from '../textes/kitchen'
import { Bubble } from '../ui/Bubble'
import { Button } from '../ui/Button'
import { Field } from '../ui/Field'
import { focusLost } from '../ui/focus'
import { Points } from '../ui/icones'
import { Sheet } from '../ui/Sheet'
import { useBackCloses } from '../ui/useBackCloses'
import { useWideScreen } from '../ui/useWideScreen'
import { AppliancesOut } from './AppliancesOut'
import { EndSheet } from './EndSheet'
import { KitchenCard, NoCard, SharedCard } from './KitchenCard'
import { cookName, gestureOf, noCardPhrase, titleIn, waitingPhrase } from './kitchenPhrases'
import { KitchenAlarms } from './KitchenAlarms'
import { KitchenPaused } from './KitchenPaused'
import { KitchenTimers } from './KitchenTimers'
import { HandsFreeSwitch, KitchenTalkBar } from './KitchenVoice'
import { formatTime } from './phrases'
import { TroubleSheet, type TroubledCard } from './TroubleSheet'
import { useKitchenGestures, type KitchenFocus, type KitchenNotice } from './useKitchenGestures'
import { useWakeLock } from './useWakeLock'

const route = getRouteApi('/_connecte/cuisiner/session/$id/cuisine')

// Au téléphone, une seule colonne, dans l'ordre du DOM ; sur PC (§ 15), une colonne par cuisinier, puis les minuteurs à droite.
const WIDE_ROW = 'flex flex-col gap-5 min-[900px]:flex-row min-[900px]:items-start min-[900px]:gap-6'
const COOK_COLUMNS = 'flex flex-col gap-5 min-[900px]:grid min-[900px]:min-w-0 min-[900px]:flex-auto min-[900px]:auto-cols-fr min-[900px]:grid-flow-col min-[900px]:items-start min-[900px]:gap-6'
const COLUMN = 'flex min-w-0 flex-col gap-5'
const TIMERS_COLUMN = 'min-[900px]:w-80 min-[900px]:shrink-0'

const MORE =
  'lien grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0 text-encre shadow-nuit-petit'

/**
 * L'écran de cuisine (spec du monde Cuisiner, § 11.1), lu de loin, les mains prises : en haut l'avancement, la fin prévue et ce que
 * font les autres ; la carte de l'étape et son « Fait », ou ce qu'on attend ; les minuteurs ; la bulle de Popote. Il se relit toutes
 * les 3 s et ne se met pas en veille. Un cuisinier sans compte qu'on a ajouté a sa propre carte ; « On partage cet écran » en montre
 * une pour chacun, chacune avec son « Fait » (lue de la cuisine de son cuisinier). « … » dit aussi « Je m'en vais », qu'un autre
 * cuisinier s'en va, qu'un appareil est pris ou qu'il est libre (§ 11.4) : l'équipage, qui dit les appareils, ne se lit que feuille
 * ouverte ; et lance un minuteur à la demande (§ 11.3). Sous la bulle, chaque téléphone dit ce qu'un appareil pris fait attendre, et
 * propose de le rallumer ou d'enlever ces recettes. Parti, ou laissé hors de l'équipage, « Je suis là ! », sous l'avancement, met
 * qui tient le téléphone en cuisine, sans reprendre une pause. « Pause », dans « … » aussi, remplace les cartes par la pause,
 * minuteurs gardés ; « Arrêter la session » et « Terminer quand même », quand l'API l'offre, demandent ce qui est cuit (§ 11.6).
 * Sans réseau, il continue sur ce que l'API a donné d'avance, et se rouvre tel quel après un rechargement (§ 19), avec les noms de
 * la session et de ses recettes : sans les prénoms du foyer, qui se liront au retour du réseau, ni « Aider », qui demande le réseau.
 * Ce que l'appareil ne permet pas se dit en bas, une ligne chacun (§ 19). Tout en bas, « Parle-moi » : maintenir le micro, ou mains
 * libres (allumé dans « … », un seul appareil de la session à la fois), pour dire un geste ou poser une question (§ 11.5). Sur PC
 * (§ 15), l'écran posé dans la cuisine est partagé d'office : une colonne par cuisinier, les minuteurs à droite.
 */
export function KitchenScreen() {
  const { id } = route.useParams()
  const owner = route.useRouteContext({ select: (context) => context.owner })
  const reopened = route.useRouteContext({
    select: ({ reopenedKitchen }) => (reopenedKitchen?.session === id ? (reopenedKitchen.labels ?? null) : null),
  })
  const session = useQuery(sessionOptions(id)).data
  const foyer = useQuery(foyerOptions).data
  const read = useSuspenseQuery(kitchenOptions(id, null)).data
  const { kitchen } = read
  const [sharing, setSharing] = useState(false)
  const [actions, setActions] = useState(false)
  const [helping, setHelping] = useState(false)
  const [helped, setHelped] = useState<OtherCook | null>(null)
  const [timing, setTiming] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [finishing, setFinishing] = useState(false)
  useBackCloses('kitchenActions', actions, () => setActions(false))
  useBackCloses('customTimer', timing, () => setTiming(false))
  useBackCloses('help', helping, () => setHelping(false))
  // « Un minuteur » et « Arrêter la session » ferment « … » : leur feuille ne s'ouvre qu'une fois l'autre refermée, qui rendrait sinon
  // le focus derrière elle.
  const asked = useRef<(() => void) | null>(null)
  const online = useEnLigne()
  const gestures = useKitchenGestures(id, owner, read)
  const crew = useQuery({ ...crewOptions(id), enabled: actions }).data
  const appliances = crew?.appliances.filter((appliance) => appliance.available) ?? []
  const queryClient = useQueryClient()
  const screenOn = useWakeLock()
  const wide = useWideScreen()
  const shared = sharing || wide
  const recipes = session?.recipes ?? reopened?.recipes ?? []
  const titleOf = titleIn(recipes)
  const nameOf = (cook: OtherCook) => cookName(cook, foyer)
  const nothing = waitingPhrase(kitchen, titleOf, nameOf)
  const myCookId = kitchen.my_cook_id

  // L'écran sait avant la session qu'elle a changé d'étape (finie sur l'autre téléphone) : la relire emmène à la bonne page.
  useEffect(() => {
    if (session !== undefined && kitchen.session_state !== session.state) void rereadCooking(queryClient, id)
  }, [kitchen.session_state, session, queryClient, id])

  const shownAsCards = shared ? kitchen.others : kitchen.others.filter(isMyGuest)
  const shownAsLines = shared ? [] : kitchen.others.filter((cook) => !isMyGuest(cook))
  // L'offre retirée entre-temps (une étape a repris ailleurs) ferme sa feuille : elle ne se rouvrira pas seule.
  if (finishing && kitchen.forced_finish === null) setFinishing(false)
  // « Aider Léa » liste ses étapes déjà faisables (§ 11.2) : sans aucune, pas de bouton.
  const helpable = kitchen.others.filter((cook) => kitchen.others_todo.some((step) => step.cook_id === cook.cook_id))
  // L'arrivée pendant la pause se dit dans la pause : la bulle ne la redit pas.
  const { notice } = gestures
  const arrivalInPause = notice?.kind === 'back_in_pause' ? notice.arrival : null

  return (
    <div className={`flex flex-col gap-5 ${TALK_BAR_CLEARANCE}`}>
      <div className="flex items-center gap-3.5">
        <ProgressRing {...gestures.progress} />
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

      {/* Montée vide dès l'ouverture : une région `status` posée avec son texte n'est pas annoncée de façon fiable. Sous l'en-tête,
          comme sur « Aujourd'hui », et collée en haut quand on défile : sous « Pendant ce temps », un téléphone ne la montrait pas. */}
      <Bubble
        announce
        aria-label={texts.popote}
        className={notice === null || arrivalInPause !== null ? 'sr-seul' : 'bulle-collee text-texte'}
      >
        {notice !== null && notice.kind !== 'back_in_pause' && (
          <NoticeSaid notice={notice} finishAt={kitchen.finish_at} replanning={kitchen.replanning} nameOf={nameOf} titleOf={titleOf} />
        )}
      </Bubble>

      <AppliancesOut
        appliances={kitchen.appliances_out}
        titleOf={titleOf}
        busy={gestures.busy}
        onReturn={gestures.returnAppliance}
        onRemove={gestures.remove}
        onLeftWithoutFocus={() => gestures.focusCard(null)}
      />

      {myCookId === null && (
        <Button variant="jaune" busy={gestures.busy} onClick={gestures.arriveMyself}>
          {texts.arrive}
        </Button>
      )}

      <div className={WIDE_ROW}>
        <div className={COOK_COLUMNS}>
          {gestures.paused ? (
            <KitchenPaused
              id={id}
              serverNow={kitchen.server_now}
              readAt={read.readAt}
              busy={gestures.busy}
              arrival={arrivalInPause}
              onResume={gestures.resume}
              onStop={() => setStopping(true)}
            />
          ) : (
            <>
              <div className={COLUMN}>
                <CookSlot
                  cookId={null}
                  owner={null}
                  read={read}
                  nothing={nothing}
                  recipes={recipes}
                  gestures={gestures}
                />
                {online && kitchen.forced_finish !== null && (
                  <Button variant="blanc" onClick={() => setFinishing(true)}>
                    {texts.end.finish}
                  </Button>
                )}
                {helpable.length > 0 && (
                  <div className="flex flex-wrap gap-2.5">
                    {helpable.map((cook) => (
                      <Button
                        key={cook.cook_id}
                        variant="blanc"
                        size="petit"
                        busy={gestures.busy}
                        className="wrap-anywhere"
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
              </div>
              {shownAsCards.map((cook) => (
                <div key={cook.cook_id} className={COLUMN}>
                  <OtherCookSlot id={id} cook={cook} name={nameOf(cook)} recipes={recipes} gestures={gestures} />
                </div>
              ))}
            </>
          )}
        </div>
        <div className={TIMERS_COLUMN}>
          <KitchenTimers timers={gestures.timers} serverNow={kitchen.server_now} readAt={read.readAt} titleOf={titleOf} />
        </div>
      </div>

      <DeviceFallbacks screenOn={screenOn} />

      <KitchenTalkBar sessionId={id} read={read} gestures={gestures} recipes={recipes} nothing={nothing} titleOf={titleOf} />

      <Sheet
        open={actions}
        onClose={() => setActions(false)}
        afterClose={() => {
          asked.current?.()
          asked.current = null
        }}
        title={texts.actions}
      >
        <div className="mt-5 flex flex-col gap-3">
          <HandsFreeSwitch />
          {gestures.undoable && (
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
          {!wide && (
            <Button
              variant="blanc"
              onClick={() => {
                setSharing(!sharing)
                setActions(false)
              }}
            >
              {sharing ? texts.unshare : texts.share}
            </Button>
          )}
          {myCookId !== null && (
            <Button
              variant="blanc"
              onClick={() => {
                gestures.leaveMyself(myCookId)
                setActions(false)
              }}
            >
              {texts.leave}
            </Button>
          )}
          {kitchen.others.map((cook) => (
            <Button
              key={cook.cook_id}
              variant="blanc"
              className="wrap-anywhere"
              onClick={() => {
                gestures.leave(cook)
                setActions(false)
              }}
            >
              {texts.leaves(nameOf(cook))}
            </Button>
          ))}
          {appliances.map(({ code }) => (
            <Button
              key={code}
              variant="blanc"
              onClick={() => {
                gestures.outage(code)
                setActions(false)
              }}
            >
              {texts.taken(code)}
            </Button>
          ))}
          {kitchen.appliances_out.map(({ appliance }) => (
            <Button
              key={appliance}
              variant="blanc"
              onClick={() => {
                gestures.returnAppliance(appliance)
                setActions(false)
              }}
            >
              {texts.free(appliance)}
            </Button>
          ))}
          {/* Il ne se garde pas en file : sans réseau, il ne partirait pas. */}
          {online && (
            <Button
              variant="blanc"
              onClick={() => {
                asked.current = () => setTiming(true)
                setActions(false)
              }}
            >
              {texts.customTimer.open}
            </Button>
          )}
          {!gestures.paused && (
            <Button
              variant="blanc"
              onClick={() => {
                gestures.pause()
                setActions(false)
              }}
            >
              {texts.paused.open}
            </Button>
          )}
          {online && (
            <Button
              variant="blanc"
              onClick={() => {
                asked.current = () => setStopping(true)
                setActions(false)
              }}
            >
              {texts.end.stop}
            </Button>
          )}
        </div>
      </Sheet>

      <EndSheet id={id} ending={{ kind: 'stop' }} open={stopping} onClose={() => setStopping(false)} titleOf={titleOf} />
      <EndSheet
        id={id}
        ending={{ kind: 'finish', offer: kitchen.forced_finish }}
        open={finishing}
        onClose={() => setFinishing(false)}
        titleOf={titleOf}
      />

      <Sheet open={timing} onClose={() => setTiming(false)} title={texts.customTimer.open}>
        <CustomTimerForm
          start={(minutes) => {
            setTiming(false)
            gestures.startTimer(minutes)
          }}
        />
      </Sheet>

      <Sheet
        open={helping}
        onClose={() => setHelping(false)}
        // La page refuse le focus tant que la feuille redescend, et « Aider », qui l'avait, part avec la dernière étape à prendre : la
        // carte de qui tient le téléphone le reprend.
        afterClose={() => {
          if (focusLost()) gestures.focusCard(null)
        }}
        title={texts.help(helped === null ? '' : nameOf(helped))}
      >
        <div className="mt-5 flex flex-col gap-3">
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
        </div>
      </Sheet>

      <KitchenAlarms
        timers={gestures.timers}
        serverNow={kitchen.server_now}
        readAt={read.readAt}
        titleOf={titleOf}
        onOut={gestures.out}
        onPlus5={gestures.plus5}
        onLeftWithoutFocus={() => gestures.focusCard(null)}
      />
    </div>
  )
}

type KitchenGestures = ReturnType<typeof useKitchenGestures>

interface CookSlotProps {
  /** Le cuisinier dont c'est la place : `null` pour qui tient le téléphone. */
  cookId: string | null
  /** `null` : qui tient le téléphone. */
  owner: string | null
  /** L'écran de ce cuisinier : sa carte, et sans réseau celles qu'il a d'avance. */
  read: KitchenRead
  nothing: Phrase
  recipes: CookingSession['recipes']
  gestures: KitchenGestures
}

/**
 * La place d'un cuisinier : sa carte, son « Fait », « Passer » et « Un souci », ou ce qu'il attend, puis « Annuler » 10 secondes après
 * son « Fait », et « En attente. » tant que ses gestes attendent le réseau. Sa région `status` annonce la carte qui arrive, sans qu'on
 * la cherche. Sans réseau et sans plus aucune carte d'avance, elle le dit (§ 19).
 */
function CookSlot({ cookId, owner, read, nothing, recipes, gestures }: CookSlotProps) {
  const online = useEnLigne()
  const gestureRef = useRef<HTMLHeadingElement>(null)
  const nothingRef = useRef<HTMLParagraphElement>(null)
  const focused = useRef<KitchenFocus | null>(null)
  // Le focus donné à « Rien pour toi » attend la carte : quand elle arrive, ce `<p>` part et le focus tombait sur `body`.
  const focusAwaitsCard = useRef(false)
  // La carte vue à l'ouverture de « Un souci » : c'est elle qui a le souci, même si la carte change entre-temps. Elle reste le temps que
  // la feuille se ferme, pour ne pas changer sous le doigt.
  const [troubled, setTroubled] = useState<{ card: TroubledCard; open: boolean } | null>(null)
  const closeTrouble = () => setTroubled((trouble) => trouble && { ...trouble, open: false })
  const card = gestures.shownCard(cookId, read)
  const noCard = noCardPhrase(online, read.kitchen, nothing)
  // Sur un écran à plusieurs cartes, le nom dit pour qui ; il commence par le mot affiché (WCAG 2.5.3).
  const forOwner = (label: string) => (owner === null ? undefined : label + texts.forCook(owner))

  // Une fois par carte qui arrive : après un « Fait » sans réseau, quand la carte faite a laissé la place.
  const shown = card?.step_id
  const { focus } = gestures
  useEffect(() => {
    if (focus === null || focus === focused.current || focus.cookId !== cookId || (focus.leaving !== undefined && focus.leaving === shown))
      return
    focused.current = focus
    focusAwaitsCard.current = gestureRef.current === null
    ;(gestureRef.current ?? nothingRef.current)?.focus()
  }, [focus, cookId, shown])
  useEffect(() => {
    if (shown === undefined || !focusAwaitsCard.current) return
    focusAwaitsCard.current = false
    if (focusLost()) gestureRef.current?.focus()
  }, [shown])

  return (
    <>
      <output className="sr-seul">
        {card === null ? noCard.strong : texts.announced(owner === null ? texts.yours : texts.theirs(owner), gestureOf(card))}
      </output>
      {card === null ? (
        <NoCard ref={nothingRef} phrase={noCard} />
      ) : (
        <>
          {/* « Fait » colle au-dessus de la barre tant que sa carte est à l'écran : une longue carte ne le pousse pas dessous. */}
          <div className="flex flex-col gap-5">
            <KitchenCard
              key={card.step_id}
              card={card}
              owner={owner}
              recipes={recipes}
              withoutFoodIds={read.kitchen.without_food_ids}
              gestureRef={gestureRef}
            />
            <Button
              variant="jaune"
              busy={gestures.busy}
              onClick={() => gestures.done(cookId, card.step_id)}
              aria-label={forOwner(texts.done)}
              className={`sticky z-10 min-h-16 text-titre-s ${ABOVE_TALK_BAR}`}
            >
              {texts.done}
            </Button>
          </div>
          <div className="flex flex-wrap justify-center gap-2.5">
            <Button
              variant="blanc"
              size="petit"
              busy={gestures.busy}
              onClick={() => gestures.skip(cookId, card)}
              aria-label={forOwner(texts.skip)}
            >
              {texts.skip}
            </Button>
            <Button
              variant="blanc"
              size="petit"
              onClick={() => setTroubled({ card, open: true })}
              aria-label={forOwner(texts.trouble)}
            >
              {texts.trouble}
            </Button>
          </div>
        </>
      )}
      {troubled !== null && (
        <TroubleSheet
          open={troubled.open}
          card={troubled.card}
          recipes={recipes}
          titleOf={titleIn(recipes)}
          onClose={closeTrouble}
          afterClose={() => {
            setTroubled(null)
            // La carte du souci est partie pendant que la feuille redescendait : sans elle, le focus tombait sur `body`.
            if (focusLost()) gestures.focusCard(cookId)
          }}
          onFail={(choice) => {
            gestures.fail(cookId, troubled.card.step_id, choice)
            closeTrouble()
          }}
          onPause={() => {
            gestures.pause()
            closeTrouble()
          }}
          ask={(food) => gestures.askMissing(troubled.card.step_id, food.id)}
          onMissing={(chosen) => {
            gestures.missing(cookId, troubled.card.step_id, chosen)
            closeTrouble()
          }}
        />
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
      {gestures.waits(cookId) && <p className="self-center text-nuit-texte">{texts.queued}</p>}
    </>
  )
}

/**
 * Un autre cuisinier à l'écran : un cuisinier sans compte ajouté sur ce téléphone, ou un autre membre sur l'écran partagé. Sa cuisine se
 * relit comme la nôtre ; tant qu'elle ne se lit pas (ou que l'API la refuse), sa carte vient des autres, sans « Fait ». Celle d'un
 * cuisinier sans compte ajouté par l'autre membre ne se demande pas : l'API la refuse toujours.
 */
function OtherCookSlot({
  id,
  cook,
  name,
  recipes,
  gestures,
}: { id: string; cook: OtherCook; name: string } & Pick<CookSlotProps, 'recipes' | 'gestures'>) {
  const own = useQuery({ ...kitchenOptions(id, cook.cook_id), enabled: cook.person_id !== null || isMyGuest(cook) })
  if (own.data === undefined) return <SharedCard owner={name} card={cook.current} />
  return (
    <CookSlot
      cookId={cook.cook_id}
      owner={name}
      read={own.data}
      nothing={{ strong: texts.nothingFor(name) }}
      recipes={recipes}
      gestures={gestures}
    />
  )
}

/** Ce que dit la bulle du bas : tout, sauf le retour pendant la pause, que la pause dit. */
type SaidNotice = Exclude<KitchenNotice, { kind: 'back_in_pause' }>

interface NoticeSaidProps {
  notice: SaidNotice
  /** La fin prévue de l'écran lu, qui suit le recalcul parti après le geste. */
  finishAt: string | null
  /** Le recalcul tourne encore : la fin lue est celle du plan d'avant. */
  replanning: boolean
  nameOf: (cook: OtherCook) => string
  titleOf: (recipeId: string) => string
}

/**
 * Ce que dit la bulle (§ 11.2, § 11.4) : sa phrase, les étapes à refaire une par ligne, puis la nouvelle fin d'un plan refait. La fin
 * est celle de l'écran, pas celle de la réponse au geste : le recalcul la décale parfois juste après, et l'en-tête la redit. Tant qu'il
 * tourne, elle n'est pas dite : ce serait l'heure du plan d'avant.
 */
function NoticeSaid({ notice, finishAt, replanning, nameOf, titleOf }: NoticeSaidProps) {
  const replanned = 'finishAt' in notice
  return (
    <>
      <StrongPhrase phrase={noticePhrase(notice, nameOf, titleOf)} />
      {notice.kind === 'redo' &&
        notice.steps.map((step) => (
          <Fragment key={step.step_id}>
            {' '}
            <span className="block">{gestureOf(step)}</span>
          </Fragment>
        ))}
      {replanned && !replanning && finishAt !== null && ` ${texts.notices.finishAfter(formatTime(finishAt))}`}
    </>
  )
}

/**
 * Les minutes d'un minuteur à la demande : un nombre entier, bornes du contrat comprises ; sinon, le champ dit lesquelles, et qu'il
 * faut un entier quand on a tapé une décimale (« 2,5 » n'est pas hors bornes).
 */
function CustomTimerForm({ start }: { start: (minutes: number) => void }) {
  const [minutes, setMinutes] = useState('')
  const [error, setError] = useState<string>()
  const { min, max } = CUSTOM_TIMER_MINUTES
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const typed = minutes.trim()
    if (/^\d+[.,]\d*$/.test(typed)) return setError(texts.customTimer.wholeMinutes(min, max))
    const value = Number(typed)
    if (!/^\d+$/.test(typed) || value < min || value > max) return setError(texts.customTimer.bounds(min, max))
    start(value)
  }
  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-3">
      <Field
        label={texts.customTimer.minutes}
        autoComplete="off"
        inputMode="numeric"
        value={minutes}
        erreur={error}
        onChange={(event) => setMinutes(event.target.value)}
      />
      <Button type="submit">{texts.customTimer.start}</Button>
    </form>
  )
}

/**
 * Ce que l'appareil ne permet pas (§ 19), une ligne chacun : garder l'écran allumé, et prévenir quand Popote n'est pas à l'écran, ce que
 * seule la notification fait, sur un navigateur qui sait la recevoir, l'a permise et y est abonné. Rien tant que la réponse n'est pas
 * connue : une ligne qui disparaîtrait aussitôt ne dit rien.
 */
function DeviceFallbacks({ screenOn }: { screenOn: boolean | null }) {
  const [device] = useState(readPlatform)
  const permission = usePermission()
  const allowed = device.supported && permission === 'granted'
  const subscription = useQuery({ ...browserSubscriptionOptions, enabled: allowed }).data
  const lines = [
    ...(screenOn === false ? [texts.fallbacks.keepScreenOn] : []),
    ...(!allowed || subscription === null ? [texts.fallbacks.keepPopoteOpen] : []),
  ]
  return lines.map((line) => (
    <p key={line} className="text-note text-nuit-texte">
      {line}
    </p>
  ))
}

function noticePhrase(notice: SaidNotice, nameOf: (cook: OtherCook) => string, titleOf: (recipeId: string) => string): Phrase {
  switch (notice.kind) {
    case 'stale':
      return texts.notices.stale
    case 'lost':
      return texts.notices.lost(notice.gesture)
    case 'away':
      return notice.cookId === null ? texts.notices.away : texts.notices.otherAway
    case 'nobody_in':
      return texts.notices.nobodyIn
    case 'taken':
      return notice.holder === null ? texts.notices.takenUnknown : texts.notices.taken(nameOf(notice.holder))
    case 'undone':
      return texts.notices.undone
    case 'too_late':
      return texts.notices.tooLate
    case 'replaced':
      return texts.notices.replaced(notice.replacement)
    case 'without':
      return texts.notices.without(notice.food)
    case 'noted':
      return texts.notices.noted
    case 'missing_refused':
      return texts.notices.missingRefused
    case 'failed':
      return texts.notices.failed[notice.gesture]
    case 'finish':
      return texts.notices.finishMoved(formatTime(notice.at))
    case 'not_skippable':
      return texts.notices.notSkippable(notice.recipeIds.map(titleOf))
    case 'skipped':
      return notice.comesBack ? texts.notices.skippedComesBack : texts.notices.skipped
    case 'redo':
      return texts.notices.redo
    case 'dropped':
      return texts.notices.dropped(notice.recipeIds.map(titleOf))
    case 'left':
      return texts.notices.left(nameOf(notice.cook), notice.alone)
    case 'arrived':
      return texts.notices.arrived(nameOf(notice.cook), notice.cook.current === null ? null : gestureOf(notice.cook.current))
    case 'gone':
      return texts.notices.gone
    case 'back':
      return texts.notices.back[notice.arrival]
    case 'nobody_left':
      return texts.notices.nobodyLeft
    case 'outage':
      return texts.notices.outage(notice.appliance)
    case 'returned':
      return texts.notices.returned(notice.appliance)
    case 'removed':
      return texts.notices.dropped(notice.titles)
    case 'still_started':
      return texts.notices.stillStarted
    case 'timer':
      return texts.notices.timer(formatDuration(notice.minutes))
    case 'too_many_timers':
      return texts.notices.tooManyTimers
    case 'crew_full':
      return texts.notices.crewFull
    case 'voice':
      return notice.phrase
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
