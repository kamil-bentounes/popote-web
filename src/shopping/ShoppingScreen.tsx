import { Link } from '@tanstack/react-router'
import { useId, useRef, useState, type ReactNode } from 'react'
import { useMoi } from '../api/ressources/moi'
import { useShoppingList, type ShoppingLine, type ShoppingList } from '../api/ressources/shopping'
import { StrongPhrase } from '../budget/StrongPhrase'
import { useEnLigne } from '../etats/reseau'
import type { Phrase } from '../textes/budget'
import { shopping as texts } from '../textes/shopping'
import { Bubble } from '../ui/Bubble'
import { Button } from '../ui/Button'
import { Ground } from '../ui/Ground'
import { Fleche } from '../ui/icones'
import { Pot } from '../ui/Pot'
import { Screen } from '../ui/Screen'
import { Sheet } from '../ui/Sheet'
import { Sun } from '../ui/Sun'
import { AtHomeCard } from './AtHomeCard'
import { CostQuestions } from './CostQuestions'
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
    case 'unsure':
      return texts.bubble.unsure
    case 'refused':
      return texts.bubble.refused
  }
}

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
  const writes = useShoppingWrites({ me: me.id, onTakenOut: (lineKey) => (focusOnArrival.current = lineKey) })
  // L'ingrédient du « Je n'en ai plus » reste gardé après la fermeture : il quitte « Déjà chez toi » pendant que la feuille redescend.
  const [out, setOut] = useState<ShoppingLine | null>(null)
  const [asking, setAsking] = useState(false)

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

  const waiting = list?.aisles.some((aisle) => aisle.lines.some((line) => writes.progressOf(line.line_key, online) === 'waiting')) ?? false

  return (
    <Screen className="relative min-h-dvh overflow-hidden">
      <Sun />
      <Ground className="top-66" />
      <div className="relative z-10 mx-auto flex w-full max-w-180 flex-col gap-3 px-4 pt-4 pb-8">
        <header className="flex items-center gap-2">
          <Link to="/" aria-label={texts.backHome} className={BACK}>
            <Fleche className="size-5 rotate-180" />
          </Link>
          <h1 className="pastille h-11 bg-papier px-3.25 text-texte shadow-dur-petit">{texts.heading}</h1>
        </header>
        <div className="flex min-h-30 items-center gap-2">
          <Pot etat="repos" className="size-24 shrink-0" />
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
                    onToggle={() => toggle(line, lines.slice(index + 1))}
                    boxRef={boxRef(line.line_key)}
                  />
                ))}
              </AisleSection>
            ))}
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
