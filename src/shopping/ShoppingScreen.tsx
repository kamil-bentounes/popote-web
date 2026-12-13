import { Link } from '@tanstack/react-router'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useMoi } from '../api/ressources/moi'
import { useShoppingList, type Aisle, type RecipeToRemove, type ShoppingLine, type ShoppingList } from '../api/ressources/shopping'
import { StrongPhrase } from '../budget/StrongPhrase'
import { useEnLigne } from '../etats/reseau'
import type { Phrase } from '../textes/budget'
import { shopping as texts } from '../textes/shopping'
import { Bubble } from '../ui/Bubble'
import { Button } from '../ui/Button'
import { Confetti } from '../ui/Confetti'
import { Ground } from '../ui/Ground'
import { Fleche } from '../ui/icones'
import { Pot } from '../ui/Pot'
import { Screen } from '../ui/Screen'
import { Sheet } from '../ui/Sheet'
import { Sun } from '../ui/Sun'
import { AtHomeCard } from './AtHomeCard'
import { CostQuestions } from './CostQuestions'
import { LineSheet } from './LineSheet'
import { NewItemSheet } from './NewItemSheet'
import { ShoppingLineRow } from './ShoppingLineRow'
import { useShoppingWrites, type ShoppingOutcome } from './useShoppingWrites'
import { writtenEstimate, writtenQuantities } from './written'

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
    case 'unsure':
      return texts.bubble.unsure
    case 'refused':
      return texts.bubble.refused
  }
}

/** Un cochage de l'autre plus vieux qu'un quart d'heure (proposé) ne dit plus où il est : il a fini, ou il est passé ailleurs. */
const WHEREABOUTS_MS = 15 * 60_000

/** « Léa est à la boucherie » (§ 9.2) : le rayon du dernier cochage de l'autre, tant qu'il est récent. */
function OtherWhereabouts({ list }: { list: ShoppingList }) {
  const last = list.last_aisle_of_other
  const name = last === null ? undefined : list.checked_by[last.person_id]?.name
  const until = last === null ? 0 : Date.parse(last.checked_at) + WHEREABOUTS_MS
  const [now, setNow] = useState(Date.now)
  // La liste inchangée ne rend pas l'écran : le bandeau s'en va seul à l'heure dite.
  useEffect(() => {
    const left = until - Date.now()
    if (!(left > 0)) return
    const timer = setTimeout(() => setNow(Date.now()), left)
    return () => clearTimeout(timer)
  }, [until])
  if (last === null || name === undefined || !(until > now)) return null
  return <p className="pastille self-start bg-menthe-pale text-texte shadow-dur-petit">{texts.otherIn(name, last.aisle)}</p>
}

/** Le prénom de l'autre, quand c'est lui qui a coché la ligne. */
const otherWhoChecked = (list: ShoppingList, line: ShoppingLine, me: string) =>
  line.checked_by === null || line.checked_by === me ? null : (list.checked_by[line.checked_by]?.name ?? null)

function listPhrase(list: ShoppingList): Phrase {
  if (list.counts.total === 0 && list.at_home.length === 0) return texts.bubble.empty
  return texts.bubble.summary(list.counts.total, list.estimate_cents === null ? null : writtenEstimate(list.estimate_cents))
}

/**
 * La liste de courses du foyer (spec du monde Cuisiner, § 9) : les rayons dans l'ordre du magasin, une case par ligne, et « Déjà chez
 * toi ». La liste est celle de l'API, relue souvent : ce que l'autre coche apparaît sans rien faire.
 */
export function ShoppingScreen() {
  const { data: list } = useShoppingList()
  const { data: me } = useMoi()
  const online = useEnLigne()
  // La case à qui donner le focus quand elle arrivera dans un rayon : celle d'un ingrédient que le placard n'a plus.
  const focusOnArrival = useRef<string | null>(null)
  const boxes = useRef(new Map<string, HTMLButtonElement>())
  const addButton = useRef<HTMLButtonElement>(null)
  const column = useRef<HTMLDivElement>(null)
  const [confetti, setConfetti] = useState({ count: 0, origin: { x: 0, y: 0 } })
  // Les confettis partent de la case qui a tout complété.
  const celebrate = (lineKey: string) => {
    const from = boxes.current.get(lineKey)?.getBoundingClientRect()
    const within = column.current?.getBoundingClientRect()
    if (from === undefined || within === undefined) return
    setConfetti(({ count }) => ({ count: count + 1, origin: { x: from.left - within.left + from.width / 2, y: from.top - within.top + from.height / 2 } }))
  }
  // La ligne retirée depuis son « … » : quand elle quitte la liste, le focus qu'elle avait va à « Ajouter un article ».
  const removing = useRef<string | null>(null)
  const writes = useShoppingWrites({
    me: me.id,
    onTakenOut: (lineKey) => (focusOnArrival.current = lineKey),
    onRecipesNeedIt: (line, recipes) => {
      setNeeded({ line, recipes })
      setAskingRecipes(true)
    },
    onReady: celebrate,
  })
  // Chaque feuille garde son sujet après la fermeture : il reste affiché pendant qu'elle redescend.
  const [out, setOut] = useState<ShoppingLine | null>(null)
  const [asking, setAsking] = useState(false)
  const [adding, setAdding] = useState(false)
  const [opened, setOpened] = useState<{ line: ShoppingLine; aisle: Aisle } | null>(null)
  const [showingLine, setShowingLine] = useState(false)
  const [needed, setNeeded] = useState<{ line: ShoppingLine; recipes: RecipeToRemove[] } | null>(null)
  const [askingRecipes, setAskingRecipes] = useState(false)

  // Une feuille encore ouverte garde le focus : il sera rendu à sa fermeture (`afterClose`), peut-être à un « … » disparu.
  const focusAfterRemoval = () => {
    const removed = removing.current
    if (removed === null || list?.aisles.some((aisle) => aisle.lines.some((line) => line.line_key === removed))) return
    const focused = document.activeElement
    if (focused?.closest('dialog[open]')) return
    removing.current = null
    if (focused === null || focused === document.body || focused.closest('dialog') !== null) addButton.current?.focus()
  }
  useEffect(focusAfterRemoval)

  const focusArrived = () => {
    const box = focusOnArrival.current === null ? undefined : boxes.current.get(focusOnArrival.current)
    if (box === undefined) return
    focusOnArrival.current = null
    box.focus()
  }

  const boxRef = (lineKey: string) => (box: HTMLButtonElement | null) => {
    if (box === null) return void boxes.current.delete(lineKey)
    boxes.current.set(lineKey, box)
    // La feuille ouverte ou une autre case gardent le focus : la case ne le prend qu'à un focus perdu avec le bouton qui l'avait.
    if (focusOnArrival.current === lineKey && (document.activeElement === null || document.activeElement === document.body)) focusArrived()
  }

  const toggle = (line: ShoppingLine, next: ShoppingLine[]) => {
    if (line.state === 'checked') return void writes.uncheck(line)
    // Au rayon, on coche en marchant : la case suivante prend le focus tout de suite, sans attendre la réponse.
    if (writes.check(line)) next.map((each) => boxes.current.get(each.line_key)).find((box) => box !== undefined && !box.disabled)?.focus()
  }

  const waiting = writes.waiting(online)

  return (
    <Screen className="relative min-h-dvh overflow-hidden">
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
          <Pot etat={writes.outcome?.kind === 'ready' ? 'joie' : 'repos'} className="size-24 shrink-0" />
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
                    onToggle={() => toggle(line, lines.slice(index + 1))}
                    onMore={() => {
                      setOpened({ line, aisle })
                      setShowingLine(true)
                    }}
                    onRemove={() => writes.remove(line)}
                    boxRef={boxRef(line.line_key)}
                  />
                ))}
              </AisleSection>
            ))}
            <Button ref={addButton} variant="blanc" onClick={() => setAdding(true)}>
              {texts.add.open}
            </Button>
            {list.at_home.length > 0 && (
              <AtHomeCard
                lines={list.at_home}
                onOut={(line) => {
                  setOut(line)
                  setAsking(true)
                }}
              />
            )}
          </div>
        )}
        <Confetti declencheur={confetti.count} origine={confetti.origin} />
      </div>
      {out !== null && (
        <Sheet open={asking} onClose={() => setAsking(false)} afterClose={focusArrived} title={texts.atHome.title(out.name)}>
          <p className="text-texte">{texts.atHome.explain}</p>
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
          afterClose={focusAfterRemoval}
          onRemove={() => {
            removing.current = opened.line.line_key
            writes.remove(opened.line)
          }}
          onMove={(aisle) => writes.move(opened.line, aisle)}
          onRecurring={(recurring) => writes.setRecurring(opened.line, recurring)}
        />
      )}
      {needed !== null && (
        <Sheet
          open={askingRecipes}
          onClose={() => setAskingRecipes(false)}
          afterClose={focusAfterRemoval}
          title={texts.removeRecipe.title(needed.line.name, needed.recipes.map((recipe) => recipe.title))}
        >
          <p className="text-texte">{texts.removeRecipe.question}</p>
          <div className="mt-5 flex flex-col gap-3">
            <Button
              onClick={() => {
                setAskingRecipes(false)
                writes.removeRecipes(needed.recipes)
              }}
            >
              {texts.removeRecipe.yes}
            </Button>
            <Button
              variant="blanc"
              onClick={() => {
                removing.current = null
                setAskingRecipes(false)
              }}
            >
              {texts.removeRecipe.no}
            </Button>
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
