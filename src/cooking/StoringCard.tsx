import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import { dressingOptions, type Dressing } from '../api/ressources/cooking-dressing'
import {
  COOKED_ON_DAYS_BACK,
  COOKED_ON_INVALID,
  DRESSING_CHANGED,
  storagePreviewOptions,
  storeAll,
  storingKey,
  WEIGHING_NEEDED,
  type Storage,
  type StoragePlacement,
  type StoragePreview,
} from '../api/ressources/cooking-storing'
import { delaiDeReprise, optionsEcriture } from '../api/reprises'
import { Choices } from '../budget/setup/Choices'
import { StrongPhrase } from '../budget/StrongPhrase'
import { kitchen } from '../textes/kitchen'
import { capitalized } from '../textes/plan'
import { Block } from '../ui/Block'
import { Button } from '../ui/Button'
import { initiale } from '../ui/initiale'
import { formatWeekdayIn, shiftDay } from '../week/days'
import { PantryCard } from './PantryCard'
import { recipeColor } from './recipeColor'
import type { Stored } from './StoredEnd'
import { StorePlaces, type Place } from './StorePlaces'

const texts = kitchen.storing

/** Ce que la bulle dit après « Tout ranger » ou « Cuit le » : le dressage changé, le jour trop loin, l'écriture qui n'est pas partie. */
export type StoringEvent = 'changed' | 'tooFar' | 'failed'

interface StoringCardProps {
  id: string
  dressing: Dressing
  titleOf: (recipeId: string) => string
  nameOf: (personId: string) => string
  onEvent: (event: StoringEvent) => void
  /** Tout est rangé : les barquettes que dit l'API, les mêmes quand un autre téléphone l'avait déjà fait. */
  onStored: (stored: Stored) => void
}

/**
 * Où ranger, puis « Tout ranger » (spec du monde Cuisiner, § 12.2 à § 12.4). Popote propose, lue sur le dressage du moment : la
 * proposition se relit quand il change, et les jetons déplacés repartent d'elle. « Tout ranger » écrit les barquettes et le placard en
 * une fois, sur la version lue ; refusé parce que l'autre a changé le dressage entre-temps, rien n'est rangé et l'écran se relit.
 */
export function StoringCard({ id, dressing, titleOf, nameOf, onEvent, onStored }: StoringCardProps) {
  const queryClient = useQueryClient()
  const heading = useId()
  const recipeIds = dressing.recipes.map(({ recipe_id }) => recipe_id)
  // `null` : aujourd'hui pour l'API, que la première proposition dit.
  const [cookedOn, setCookedOn] = useState<string | null>(null)
  const [today, setToday] = useState<string | null>(null)
  const preview = useQuery(storagePreviewOptions(id, dressing.version, cookedOn))
  const read = typeof preview.data === 'object' ? preview.data : null
  if (cookedOn === null && read !== null && read.cooked_on !== today) setToday(read.cooked_on)

  // Les jetons déplacés valent pour la proposition qu'ils déplacent : une autre (dressage changé, autre jour) repart de la sienne.
  const [moves, setMoves] = useState<{ from: StoragePreview; placements: readonly StoragePlacement[] } | null>(null)
  const placements = read === null ? [] : moves?.from === read ? moves.placements : read.placements
  const [corrections, setCorrections] = useState<ReadonlyMap<string, number>>(new Map())
  const [touch, setTouch] = useState(true)
  // La clé du rangement suit son contenu : renvoyé tel quel après un refus, il garde la sienne, et l'API ne range rien deux fois.
  const sent = useRef<{ content: string; storageKey: string } | null>(null)
  // Posé dès l'appui : `isPending` ne se lit qu'au rendu suivant, et un double appui partirait deux fois.
  const storing = useRef(false)

  // Le jour choisi que l'API refuse (minuit est passé depuis) revient à aujourd'hui, et la bulle le dit.
  const backToToday = useCallback(() => {
    setCookedOn(null)
    onEvent('tooFar')
  }, [onEvent])
  const tooFar = preview.data === COOKED_ON_INVALID
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- répondre au refus de l'API (le jour et la bulle vont ensemble), pas dériver un état
    if (tooFar) backToToday()
  }, [tooFar, backToToday])

  const store = useMutation({
    ...optionsEcriture(({ cle, storage }: { cle: CleIdempotence; storage: Storage }) => storeAll(id, storage, cle)),
    mutationKey: storingKey(id),
    scope: { id: `rangement-${id}` },
    retryDelay: delaiDeReprise,
    onSuccess: async (answer, { storage }) => {
      if (answer === DRESSING_CHANGED) {
        onEvent('changed')
        await queryClient.invalidateQueries({ queryKey: dressingOptions(id).queryKey })
        return
      }
      if (answer === COOKED_ON_INVALID) {
        backToToday()
        return
      }
      onStored({
        portions: answer.portion_ids.length,
        tokens: storage.placements.flatMap(({ recipe_id, person_id, fridge, freezer }) =>
          Array.from({ length: fridge + freezer }, () => ({
            color: recipeColor(recipeIds, recipe_id),
            initial: initiale(nameOf(person_id)),
          })),
        ),
        recipes: recipeIds.map((recipeId) => ({ recipeId, title: titleOf(recipeId) })),
      })
    },
    onError: () => onEvent('failed'),
    onSettled: () => {
      storing.current = false
    },
  })

  const storeAllNow = () => {
    if (read === null || storing.current) return
    storing.current = true
    const content = {
      dressingVersion: read.version,
      cookedOn: read.cooked_on,
      placements,
      corrections: touch ? [...corrections].map(([food_id, remaining]) => ({ food_id, remaining })) : [],
      touchPantry: touch,
    }
    const serialized = JSON.stringify(content)
    if (sent.current?.content !== serialized) sent.current = { content: serialized, storageKey: crypto.randomUUID() }
    store.mutate({ cle: nouvelleCle(), storage: { ...content, storageKey: sent.current.storageKey } })
  }

  const move = (rank: number, to: Place) => {
    const from: Place = to === 'fridge' ? 'freezer' : 'fridge'
    const next = placements.map((placement, index) =>
      index === rank ? { ...placement, [from]: placement[from] - 1, [to]: placement[to] + 1 } : placement,
    )
    if (read !== null) setMoves({ from: read, placements: next })
  }

  const weekday = (day: string) => formatWeekdayIn(today ?? day, day)
  return (
    <>
      <Block as="section" aria-labelledby={heading} className="flex flex-col gap-3 px-5 py-4 text-texte">
        <h2 id={heading} className="titre text-titre-s">
          {texts.title}
        </h2>
        {today !== null && (
          <Choices
            legend={texts.cookedOn}
            name={`cuit-le-${id}`}
            options={Array.from({ length: COOKED_ON_DAYS_BACK + 1 }, (_, back) => {
              const day = shiftDay(today, -back)
              return { value: day, text: dayName(today, day, back) }
            })}
            value={cookedOn ?? today}
            onChange={(day) => setCookedOn(day === today ? null : day)}
            wrap
          />
        )}
        {preview.data === WEIGHING_NEEDED ? (
          <p>{texts.toWeigh}</p>
        ) : read === null ? (
          <p>{preview.isError ? texts.readFailed : texts.reading}</p>
        ) : (
          <>
            <p>
              <StrongPhrase phrase={texts.said(...countsOf(placements), weekday(shiftDay(read.to_eat_before.fridge, 1)))} />
            </p>
            {read.warnings.map((warning) => (
              <p key={warning.recipe_id}>
                <StrongPhrase phrase={texts.notFreezable(titleOf(warning.recipe_id), warning.count, weekday(warning.until))} />
              </p>
            ))}
            <StorePlaces placements={placements} recipeIds={recipeIds} titleOf={titleOf} nameOf={nameOf} onMove={move} />
          </>
        )}
      </Block>
      {read !== null && (
        <>
          <PantryCard
            card={read.pantry}
            corrections={corrections}
            onCorrect={(foodId, remaining) => setCorrections(new Map(corrections).set(foodId, remaining))}
            touch={touch}
            onTouch={setTouch}
          />
          <p>{texts.cool}</p>
          <Button variant="jaune" busy={store.isPending} onClick={storeAllNow}>
            {texts.store}
          </Button>
        </>
      )}
    </>
  )
}

function dayName(today: string, day: string, back: number) {
  if (back === 0) return texts.today
  if (back === 1) return texts.yesterday
  if (back === 2) return texts.dayBefore
  return capitalized(formatWeekdayIn(today, day))
}

const countsOf = (placements: readonly StoragePlacement[]) =>
  placements.reduce<[number, number]>(([fridge, freezer], placement) => [fridge + placement.fridge, freezer + placement.freezer], [0, 0])
