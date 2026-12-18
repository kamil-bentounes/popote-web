import { Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { useMoi } from '../api/ressources/moi'
import { useShoppingList, type Aisle, type RecipeToRemove, type ShoppingLine, type ShoppingList } from '../api/ressources/shopping'
import { StrongPhrase } from '../budget/StrongPhrase'
import { useEnLigne } from '../etats/reseau'
import type { Phrase } from '../textes/budget'
import { receipt } from '../textes/receipt'
import { shopping as texts } from '../textes/shopping'
import { Bubble } from '../ui/Bubble'
import { Button } from '../ui/Button'
import { Confetti } from '../ui/Confetti'
import { anySheetOpen, focusLost } from '../ui/focus'
import { Ground } from '../ui/Ground'
import { Camera, Fleche } from '../ui/icones'
import { Pot } from '../ui/Pot'
import { Screen } from '../ui/Screen'
import { Sheet } from '../ui/Sheet'
import { Sun } from '../ui/Sun'
import { useBackCloses } from '../ui/useBackCloses'
import { AtHomeCard } from './AtHomeCard'
import { CostQuestions } from './CostQuestions'
import { FinishSheet } from './FinishSheet'
import { LineSheet } from './LineSheet'
import { NewItemSheet } from './NewItemSheet'
import { NotFoundSheet } from './NotFoundSheet'
import { addedPhrase } from './details'
import { ShoppingLineRow } from './ShoppingLineRow'
import { useShoppingWrites, type BlockingLine, type ShoppingOutcome } from './useShoppingWrites'
import { writtenEstimate, writtenQuantities } from './written'

/**
 * Un double toucher sur une case : la ligne cochée glisse en bas de son rayon (§ 9.2) dès la réponse, et le second toucher tomberait
 * sur la case venue sous le doigt, ou décocherait la dernière du rayon. Un toucher au même endroit que le précédent, aussitôt après lui,
 * ne compte pas s'il tombe sur une autre ligne, ou sur la même que le premier a changée ; refusé, le premier se retouche.
 */
const DOUBLE_TAP_MS = 500
/** Ce que le doigt bouge entre les deux touchers d'un double toucher : moins que la moitié d'une case. */
const SAME_PLACE_PX = 20

const BACK =
  'lien grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0 shadow-dur-petit'

function outcomePhrase(outcome: ShoppingOutcome): Phrase {
  switch (outcome.kind) {
    case 'changed':
      return outcome.by === null ? texts.bubble.changed : texts.bubble.changedBy(outcome.by)
    case 'used':
      return texts.bubble.used(writtenQuantities(outcome.removed), outcome.name)
    case 'added':
      return texts.bubble.added(outcome.name)
    case 'already_on_list':
      return texts.bubble.alreadyOnList
    case 'ready':
      return texts.bubble.ready
    case 'finished':
      return texts.bubble.finished(outcome.left)
    case 'kept':
      return texts.bubble.kept(outcome.left)
    case 'substitute_refused':
      return texts.bubble.substituteRefused
    case 'not_for_a_recipe':
      return texts.bubble.notForARecipe
    case 'unsure':
      return texts.bubble.unsure
    case 'refused':
      return texts.bubble.refused
    case 'day_limit':
      return texts.bubble.dayLimit
  }
}

/**
 * « Léa est à la boucherie » (§ 9.2) : le rayon du dernier cochage de l'autre. L'API ne le rend qu'à moins d'un quart d'heure, à son
 * heure : celle du téléphone peut être fausse, et la liste relue toutes les quinze secondes l'efface à temps.
 */
function OtherWhereabouts({ list }: { list: ShoppingList }) {
  const last = list.last_aisle_of_other
  const name = last === null ? undefined : list.checked_by[last.person_id]?.name
  if (last === null || name === undefined) return null
  return <p className="pastille self-start bg-menthe-pale text-texte shadow-dur-petit">{texts.otherIn(name, last.aisle)}</p>
}

/** Le prénom de l'autre, quand c'est lui qui a coché la ligne. */
const otherWhoChecked = (list: ShoppingList, line: ShoppingLine, me: string) =>
  line.checked_by === null || line.checked_by === me ? null : (list.checked_by[line.checked_by]?.name ?? null)

/** Ce qui reste à prendre pour les sessions en courses : un article ajouté à la main n'en retient aucune. */
const leftFor = (list: ShoppingList) => list.aisles.flatMap((aisle) => aisle.lines).filter((line) => line.state !== 'checked' && line.needs.length > 0)

/** Les sessions que ces lignes attendent, chacune une fois, dans l'ordre de la liste. */
const sessionsOf = (lines: ShoppingLine[]) => [...new Set(lines.flatMap((line) => line.needs.map((need) => need.session_id)))]

/** Une ligne et celle qui la suit dans son rayon, où va le focus si elle s'en va. */
interface LineInAisle {
  line: ShoppingLine
  next: string | null
}

/** Tout est pris et une recette attendait : relue, la liste dit ce que le dernier cochage a dit (§ 9.5). */
const allTaken = (list: ShoppingList) =>
  list.counts.total > 0 && list.counts.done === list.counts.total && list.aisles.some((aisle) => aisle.lines.some((line) => line.for.recipes.length > 0))

function listPhrase(list: ShoppingList): Phrase {
  if (list.counts.total === 0 && list.at_home.length === 0) return texts.bubble.empty
  if (allTaken(list)) return texts.bubble.ready
  return texts.bubble.summary(list.counts.total, list.estimate_cents === null ? null : writtenEstimate(list.estimate_cents))
}

/** Une recette prévue dans plusieurs sessions se nomme une fois ; « Oui » la retire de chacune. */
const titlesOf = (recipes: RecipeToRemove[]) => [...new Map(recipes.map(({ recipe_id, title }) => [recipe_id, title])).values()]

/**
 * La liste de courses du foyer (spec du monde Cuisiner, § 9) : les rayons dans l'ordre du magasin, une case par ligne, et « Déjà chez
 * toi ». La liste est celle de l'API, relue souvent : ce que l'autre coche apparaît sans rien faire.
 */
export function ShoppingScreen() {
  const { data: list } = useShoppingList()
  const { data: me } = useMoi()
  const online = useEnLigne()
  const navigate = useNavigate()
  // La case à qui donner le focus quand elle arrivera dans un rayon : celle d'un ingrédient que le placard n'a plus.
  const focusOnArrival = useRef<string | null>(null)
  const boxes = useRef(new Map<string, HTMLButtonElement>())
  const moreButtons = useRef(new Map<string, HTMLButtonElement>())
  const addButton = useRef<HTMLButtonElement>(null)
  const finishButton = useRef<HTMLButtonElement>(null)
  const column = useRef<HTMLDivElement>(null)
  const [confetti, setConfetti] = useState({ count: 0, origin: { x: 0, y: 0 } })
  // Les confettis partent de la case qui a tout complété.
  const celebrate = (lineKey: string) => {
    const from = boxes.current.get(lineKey)?.getBoundingClientRect()
    const within = column.current?.getBoundingClientRect()
    if (from === undefined || within === undefined) return
    setConfetti(({ count }) => ({ count: count + 1, origin: { x: from.left - within.left + from.width / 2, y: from.top - within.top + from.height / 2 } }))
  }
  // La ligne qu'on retire, ou que ses recettes retiennent : quand elle quitte la liste, le focus qu'elle avait va à « Ajouter un article » ;
  // le geste refusé, ou la question des recettes laissée sans réponse, la ligne reste et son « … » le reprend.
  const removing = useRef<string | null>(null)
  // « Pas trouvé » : la ligne qui suit chaque ligne en cours, puis, la réponse arrivée, la case à qui rendre le focus (§ 19).
  const nextAfter = useRef(new Map<string, string | null>())
  const refocus = useRef<{ from: string; to: string; next: string | null } | null>(null)
  // « Changer de rayon » : la ligne remonte dans son nouveau rayon, sans le « … » qui avait le focus ; celui de la ligne arrivée le reprend.
  const moving = useRef<{ lineKey: string; aisle: Aisle } | null>(null)
  const writes = useShoppingWrites({
    me: me.id,
    onTakenOut: (lineKey) => (focusOnArrival.current = lineKey),
    onRecipesNeedIt: (line, recipes, notFound) => {
      removing.current = line.line_key
      ask([{ line, recipes }], notFound)
    },
    onReady: celebrate,
    onNotFoundDone: (lineKey, now) => {
      // « Non, je le fais sans » : la ligne part comme après « On fait sans », vers la suivante de son rayon, pas vers « Ajouter un article ».
      if (removing.current === lineKey) removing.current = null
      refocus.current = { from: lineKey, to: now, next: nextAfter.current.get(lineKey) ?? null }
      nextAfter.current.delete(lineKey)
    },
    onBlocked: (lines) => {
      askedByFinish.current = true
      ask(lines)
    },
  })
  // Chaque feuille garde son sujet après la fermeture : il reste affiché pendant qu'elle redescend.
  const [out, setOut] = useState<ShoppingLine | null>(null)
  const [asking, setAsking] = useState(false)
  const [adding, setAdding] = useState(false)
  const [opened, setOpened] = useState<(LineInAisle & { aisle: Aisle }) | null>(null)
  const [showingLine, setShowingLine] = useState(false)
  const [needed, setNeeded] = useState<BlockingLine | null>(null)
  const [askingRecipes, setAskingRecipes] = useState(false)
  // La question suit « Pas trouvé › On fait sans » : son « non » garde la recette sans l'ingrédient, qu'on n'a pas ; après « Retirer »
  // ou « J'ai fini », il dit qu'on l'a déjà.
  const [askedByNotFound, setAskedByNotFound] = useState(false)
  // Les questions qui suivent celle affichée : « J'ai fini » en pose une par ligne qui retient sa session.
  const [questions, setQuestions] = useState<BlockingLine[]>([])
  // Le menu que « Oui » change : la question suivante attend la liste relue, qu'une recette retirée a pu vider.
  const menuChange = useRef<Promise<void>>(Promise.resolve())
  // Les questions viennent de « J'ai fini » : la dernière répondue, le focus, tombé avec sa feuille, revient à ce bouton.
  const askedByFinish = useRef(false)
  const [missing, setMissing] = useState<LineInAisle | null>(null)
  const [askingMissing, setAskingMissing] = useState(false)
  // Ce qui restait quand la personne a dit « J'ai fini » : la question porte sur ce qu'elle a vu.
  const [finishing, setFinishing] = useState<ShoppingLine[] | null>(null)
  const [askingFinish, setAskingFinish] = useState(false)
  useBackCloses('atHome', asking, () => setAsking(false))
  useBackCloses('removeRecipe', askingRecipes, () => setAskingRecipes(false))

  const ask = ([first, ...rest]: BlockingLine[], notFound = false) => {
    if (first === undefined) return
    setNeeded(first)
    setQuestions(rest)
    setAskedByNotFound(notFound)
    setAskingRecipes(true)
  }

  const askNotFound = (missingLine: LineInAisle) => {
    setMissing(missingLine)
    setAskingMissing(true)
  }
  const answerNotFound = ({ line, next }: LineInAisle, gesture: () => void) => {
    nextAfter.current.set(line.line_key, next)
    gesture()
  }

  // Une feuille encore ouverte, même en train de redescendre, garde la main : la page derrière elle refuse le focus, et son corps inerte
  // l'a déjà laissé tomber sur `body`. Il sera rendu à sa fermeture (`afterClose`), peut-être à un « … » disparu.
  const focusAfterRemoval = () => {
    const removed = removing.current
    if (removed === null || anySheetOpen()) return
    const stayed = list?.aisles.some((aisle) => aisle.lines.some((line) => line.line_key === removed)) === true
    if (stayed && (writes.progressOf(removed, true) !== null || writes.changingMenu)) return
    removing.current = null
    if (focusLost()) (stayed ? moreButtons.current.get(removed) : addButton.current)?.focus()
  }
  useEffect(focusAfterRemoval)

  const focusable = (lineKey: string | null) => (lineKey === null ? undefined : boxes.current.get(lineKey))
  // La ligne changée garde le focus ; partie (« On fait sans »), il va à la suivante de son rayon, ou à « Ajouter un article ».
  const focusAfterNotFound = () => {
    const target = refocus.current
    if (target === null || anySheetOpen()) return
    refocus.current = null
    if (!focusLost() && !boxes.current.get(target.from)?.closest('li')?.contains(document.activeElement)) return
    const box = focusable(target.to) ?? focusable(target.next) ?? addButton.current
    box?.focus()
  }
  useEffect(focusAfterNotFound)

  const focusAfterMove = () => {
    const moved = moving.current
    if (moved === null || anySheetOpen()) return
    const arrived = list?.aisles.some(({ aisle, lines }) => aisle === moved.aisle && lines.some((line) => line.line_key === moved.lineKey))
    if (arrived !== true) return
    moving.current = null
    if (focusLost()) moreButtons.current.get(moved.lineKey)?.focus()
  }
  useEffect(focusAfterMove)

  const afterSheet = () => {
    focusAfterRemoval()
    focusAfterNotFound()
    focusAfterMove()
  }

  // La case arrivée avant que la feuille de « Je n'en ai plus » ait fini de descendre attend qu'elle rende le focus (`afterClose`).
  const focusArrived = () => {
    const box = focusOnArrival.current === null ? undefined : boxes.current.get(focusOnArrival.current)
    if (box === undefined || anySheetOpen()) return
    focusOnArrival.current = null
    if (focusLost()) box.focus()
  }

  const moreRef = (lineKey: string) => (button: HTMLButtonElement | null) => {
    if (button === null) moreButtons.current.delete(lineKey)
    else moreButtons.current.set(lineKey, button)
  }

  const boxRef = (lineKey: string) => (box: HTMLButtonElement | null) => {
    if (box === null) return void boxes.current.delete(lineKey)
    boxes.current.set(lineKey, box)
    if (focusOnArrival.current === lineKey) focusArrived()
  }

  const lastTap = useRef<{ x: number; y: number; at: number; lineKey: string; state: ShoppingLine['state'] } | null>(null)
  const secondTap = (line: ShoppingLine, event: MouseEvent) => {
    // Au clavier (`detail` à 0, aucun doigt), chaque appui compte.
    if (event.detail === 0) return false
    const tap = { x: event.clientX, y: event.clientY, at: Date.now(), lineKey: line.line_key, state: line.state }
    const previous = lastTap.current
    lastTap.current = tap
    if (previous === null || tap.at - previous.at >= DOUBLE_TAP_MS || Math.hypot(tap.x - previous.x, tap.y - previous.y) >= SAME_PLACE_PX) return false
    return previous.lineKey !== tap.lineKey || previous.state !== tap.state
  }

  const toggle = (line: ShoppingLine, next: ShoppingLine[], event: MouseEvent) => {
    if (secondTap(line, event)) return
    if (line.state === 'checked') return void writes.uncheck(line)
    // Au rayon, on coche en marchant : la case suivante à prendre a le focus tout de suite, sans attendre la réponse. Les cases cochées,
    // en bas du rayon, ne le prennent pas : le prochain Espace les décocherait ; sans case à prendre, celle-ci le garde.
    if (!writes.check(line)) return
    const toTake = next.filter((each) => each.state !== 'checked')
    toTake.map((each) => boxes.current.get(each.line_key)).find((box) => box !== undefined)?.focus()
  }

  const waiting = writes.waiting(online)
  const joyful = writes.outcome === null ? list !== undefined && allTaken(list) : writes.outcome.kind === 'ready' || writes.outcome.kind === 'finished'

  return (
    <Screen className="relative min-h-dvh overflow-clip">
      <Sun />
      <Ground className="top-66" />
      <div ref={column} className="relative z-10 mx-auto flex w-full max-w-180 flex-col gap-3 px-4 pt-4 pb-8">
        <header className="flex items-center gap-2">
          <Link to="/" aria-label={texts.backHome} className={BACK}>
            <Fleche className="size-5 rotate-180" />
          </Link>
          <h1 className="pastille h-11 bg-papier px-3.25 text-texte shadow-dur-petit">{texts.heading}</h1>
        </header>
        <div className="flex min-h-30 items-center gap-2">
          <Pot etat={joyful ? 'joie' : 'repos'} className="size-24 shrink-0" />
          <Bubble announce className="min-w-0 flex-auto text-texte">
            {writes.outcome !== null ? (
              <StrongPhrase phrase={outcomePhrase(writes.outcome)} />
            ) : list === undefined ? (
              texts.loading
            ) : (
              <StrongPhrase phrase={listPhrase(list)} />
            )}
          </Bubble>
        </div>
        <output className="flex flex-col gap-1 text-note">
          {!online && <span>{texts.offline.lastRead}</span>}
          {waiting && <span>{texts.offline.stay}</span>}
          {writes.waitingAdds(online).map((name, rank) => (
            <span key={`${rank}-${name}`}>{texts.offline.addWaiting(name)}</span>
          ))}
        </output>
        {list === undefined ? (
          <div aria-hidden="true" className="flex flex-col gap-3 pt-14">
            <div className="squelette h-28" />
            <div className="squelette h-28" />
          </div>
        ) : (
          <div className="flex flex-col gap-6 pt-14">
            <OtherWhereabouts list={list} />
            <CostQuestions />
            {list.counts.total > 0 && (
              <p className="self-end">
                <span aria-hidden="true" className="pastille bg-papier text-texte shadow-dur-petit">
                  {texts.counter.shown(list.counts.done, list.counts.total)}
                </span>
                <span className="sr-seul">{texts.counter.read(list.counts.done, list.counts.total)}</span>
              </p>
            )}
            {list.aisles.map(({ aisle, lines }) => (
              <AisleSection key={aisle} name={texts.aisles[aisle]}>
                {lines.map((line, index) => (
                  <ShoppingLineRow
                    key={line.line_key}
                    line={line}
                    progress={writes.progressOf(line.line_key, online)}
                    checkedBy={otherWhoChecked(list, line, me.id)}
                    added={addedPhrase(list, line, me.id)}
                    onToggle={(event) => toggle(line, lines.slice(index + 1), event)}
                    onMore={() => {
                      setOpened({ line, aisle, next: lines[index + 1]?.line_key ?? null })
                      setShowingLine(true)
                    }}
                    onNotFound={() => askNotFound({ line, next: lines[index + 1]?.line_key ?? null })}
                    onRemove={() => writes.remove(line)}
                    boxRef={boxRef(line.line_key)}
                    moreRef={moreRef(line.line_key)}
                  />
                ))}
              </AisleSection>
            ))}
            <Button ref={addButton} variant="blanc" onClick={() => setAdding(true)}>
              {texts.add.open}
            </Button>
            {list.counts.done > 0 && (
              <Link to="/courses/ticket" className="bouton bouton--blanc">
                <Camera />
                {receipt.open}
              </Link>
            )}
            {list.at_home.length > 0 && (
              <AtHomeCard
                lines={list.at_home}
                onOut={(line) => {
                  setOut(line)
                  setAsking(true)
                }}
              />
            )}
            <Button
              ref={finishButton}
              busy={writes.finishing}
              onClick={() => {
                const left = leftFor(list)
                if (left.length === 0) return void navigate({ to: '/cuisiner' })
                setFinishing(left)
                setAskingFinish(true)
              }}
            >
              {texts.finish.open}
            </Button>
          </div>
        )}
        <Confetti declencheur={confetti.count} origine={confetti.origin} />
      </div>
      {out !== null && (
        <Sheet open={asking} onClose={() => setAsking(false)} afterClose={focusArrived} title={texts.atHome.title(out.name)}>
          <p className="text-texte">{texts.atHome.explain(out.name)}</p>
          <Button
            className="mt-5"
            onClick={() => {
              setAsking(false)
              writes.takeOut(out)
            }}
          >
            {texts.atHome.confirm}
          </Button>
        </Sheet>
      )}
      <NewItemSheet open={adding} onClose={() => setAdding(false)} onAdd={writes.add} />
      {opened !== null && (
        <LineSheet
          line={opened.line}
          aisle={opened.aisle}
          open={showingLine}
          onClose={() => setShowingLine(false)}
          afterClose={afterSheet}
          onNotFound={() => askNotFound(opened)}
          onRemove={() => {
            removing.current = opened.line.line_key
            writes.remove(opened.line)
          }}
          onMove={(aisle) => {
            moving.current = { lineKey: opened.line.line_key, aisle }
            writes.move(opened.line, aisle)
          }}
          onRecurring={(recurring) => writes.setRecurring(opened.line, recurring)}
        />
      )}
      {missing !== null && (
        <NotFoundSheet
          line={missing.line}
          open={askingMissing}
          onClose={() => setAskingMissing(false)}
          afterClose={afterSheet}
          findReplacement={() => writes.findReplacement(missing.line)}
          onAccept={(proposal) => answerNotFound(missing, () => writes.substitute(missing.line, proposal))}
          onLater={() => answerNotFound(missing, () => writes.notFound(missing.line, 'later'))}
          onWithout={() => answerNotFound(missing, () => writes.notFound(missing.line, 'without'))}
        />
      )}
      {finishing !== null && (
        <FinishSheet
          left={finishing}
          open={askingFinish}
          onClose={() => setAskingFinish(false)}
          afterClose={afterSheet}
          onChoose={(mode) => writes.finish(sessionsOf(finishing), mode, mode === 'keep_them' ? finishing.length : 0)}
        />
      )}
      {needed !== null && (
        <Sheet
          open={askingRecipes}
          onClose={() => setAskingRecipes(false)}
          afterClose={() => {
            afterSheet()
            void menuChange.current.then(() => {
              const next = writes.stillBlocking(questions)
              if (next.length > 0) return ask(next)
              if (askedByFinish.current && focusLost()) finishButton.current?.focus()
              askedByFinish.current = false
            })
          }}
          title={texts.removeRecipe.title(needed.line.name, titlesOf(needed.recipes))}
        >
          <p className="text-texte">{texts.removeRecipe.question(titlesOf(needed.recipes).length)}</p>
          <div className="mt-5 flex flex-col gap-3">
            <Button
              onClick={() => {
                setAskingRecipes(false)
                menuChange.current = writes.removeRecipes(needed.recipes)
              }}
            >
              {texts.removeRecipe.yes}
            </Button>
            {askedByNotFound ? (
              <Button
                variant="blanc"
                onClick={() => {
                  setAskingRecipes(false)
                  writes.notFound(needed.line, 'without_anyway')
                }}
              >
                {texts.removeRecipe.without}
              </Button>
            ) : (
              <Button
                variant="blanc"
                onClick={() => {
                  setAskingRecipes(false)
                  writes.keepAtHome(needed.line)
                }}
              >
                {texts.removeRecipe.no}
              </Button>
            )}
          </div>
        </Sheet>
      )}
    </Screen>
  )
}

function AisleSection({ name, children }: { name: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="bloc flex flex-col rounded-champ p-3 shadow-dur-petit">
      <h2 id={id} className="titre text-titre-s">
        {name}
      </h2>
      <ul className="flex flex-col">{children}</ul>
    </section>
  )
}
