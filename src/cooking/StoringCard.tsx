import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import { dressingOptions, type Dressing } from '../api/ressources/cooking-dressing'
import {
  COOKED_ON_DAYS_BACK,
  COOKED_ON_INVALID,
  DRESSING_CHANGED,
  FREEZE_TOO_LATE,
  PANTRY_CHANGED,
  placeContainers,
  storagePreviewOptions,
  storeAll,
  storingKey,
  WEIGHING_NEEDED,
  type Storage,
  type StoragePlacement,
  type StoredBefore,
} from '../api/ressources/cooking-storing'
import { delaiDeReprise, optionsEcriture } from '../api/reprises'
import { Choices } from '../budget/setup/Choices'
import { StrongPhrase } from '../budget/StrongPhrase'
import { kitchen } from '../textes/kitchen'
import { capitalized } from '../textes/plan'
import { Block } from '../ui/Block'
import { Button } from '../ui/Button'
import { initiale } from '../ui/initiale'
import { formatWeekdayIn, formatWeekdayNumber, offsetFrom, shiftDay } from '../week/days'
import { PantryCard } from './PantryCard'
import { recipeColor } from './recipeColor'
import type { Stored, StoredToken } from './StoredEnd'
import { StorePlaces, type Place } from './StorePlaces'

const texts = kitchen.storing

/**
 * Ce que la bulle dit après « Tout ranger » ou « Cuit le » : le dressage changé (`changedBy`, le prénom de l'autre quand l'API le dit),
 * le placard changé, le jour trop loin, trop tard pour congeler, l'écriture qui n'est pas partie.
 */
export type StoringEvent = { changedBy: string | null } | 'pantryChanged' | 'tooFar' | 'freezeTooLate' | 'failed'

interface StoringCardProps {
  id: string
  dressing: Dressing
  titleOf: (recipeId: string) => string
  nameOf: (personId: string) => string
  onEvent: (event: StoringEvent) => void
  /** Tout est rangé : par cet écran, ou par un autre « Tout ranger » passé avant (`elsewhere`). */
  onStored: (stored: Stored) => void
}

/**
 * Où ranger, puis « Tout ranger » (spec du monde Cuisiner, § 12.2 à § 12.4). Popote propose, lue sur le dressage du moment : la
 * proposition se relit quand il change. Un jeton déplacé s'écrit aussitôt sur la version lue, qu'il avance : les deux téléphones lisent
 * les mêmes places, les avertissements se recomptent, et un « Tout ranger » d'avant est refusé. « Tout ranger » écrit les barquettes et
 * le placard en une fois, sur la version lue ; refusé parce que l'autre a changé le dressage entre-temps, rien n'est rangé et l'écran se
 * relit. « Cuit le » et le placard ne vivent qu'ici jusqu'à « Tout ranger » : rangé par l'autre (le dressage relu le dit, ou le refus de
 * ce « Tout ranger »), l'écran passe à la fin, dit ce qui est rangé et si ce qu'il avait choisi est perdu.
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

  // Les jetons déplacés, montrés tant que la proposition relue ne les porte pas : `version`, celle que leur écriture a laissée, nulle
  // tant qu'elle n'a pas répondu.
  const [moves, setMoves] = useState<{ placements: readonly StoragePlacement[]; version: number | null } | null>(null)
  if (moves?.version != null && read !== null && !preview.isPlaceholderData && read.version >= moves.version) setMoves(null)
  const placements = moves?.placements ?? read?.placements ?? []
  // La version sur laquelle écrire le prochain jeton : celle que l'écriture d'avant a laissée, lue à la réponse et non au rendu, les
  // jetons touchés d'affilée partant l'un après l'autre. Nulle après un refus : ceux qui attendaient ne partent pas.
  const version = useRef<number | null>(null)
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

  const sessionRecipes = () => recipeIds.map((recipeId) => ({ recipeId, title: titleOf(recipeId) }))
  const storedElsewhere = ({ portions, cooked_on, stored_by }: StoredBefore) =>
    onStored({
      portions,
      tokens: storedTokens(placements, recipeIds, nameOf),
      recipes: sessionRecipes(),
      elsewhere: {
        by: stored_by,
        cookedDay: today === null ? formatWeekdayNumber(cooked_on) : dayName(today, cooked_on, -offsetFrom(today, cooked_on)).toLowerCase(),
        lost: (cookedOn !== null && cookedOn !== cooked_on) || corrections.size > 0 || !touch,
      },
    })
  // Le dressage relu dit la session rangée : par l'autre, ou par ce « Tout ranger » dont la réponse dira la suite.
  const seenStored = useEffectEvent((stored: StoredBefore) => {
    if (!storing.current) storedElsewhere(stored)
  })
  useEffect(() => {
    if (dressing.stored !== null) seenStored(dressing.stored)
  }, [dressing.stored])

  const store = useMutation({
    ...optionsEcriture(({ cle, storage }: { cle: CleIdempotence; storage: Storage }) => storeAll(id, storage, cle)),
    mutationKey: storingKey(id),
    scope: { id: `rangement-${id}` },
    retryDelay: delaiDeReprise,
    onSuccess: async (answer, { storage }) => {
      if (answer === COOKED_ON_INVALID) {
        backToToday()
        return
      }
      if (answer === PANTRY_CHANGED) {
        // La carte relue a d'autres bornes : une correction d'avant n'y tiendrait peut-être plus.
        setCorrections(new Map())
        onEvent('pantryChanged')
        await queryClient.invalidateQueries({ queryKey: storagePreviewOptions(id, dressing.version, cookedOn).queryKey })
        return
      }
      if (answer === FREEZE_TOO_LATE) {
        onEvent('freezeTooLate')
        await queryClient.invalidateQueries({ queryKey: storagePreviewOptions(id, dressing.version, cookedOn).queryKey })
        return
      }
      if ('storedBefore' in answer) {
        storedElsewhere(answer.storedBefore)
        return
      }
      if ('changedBy' in answer) {
        onEvent(answer)
        await queryClient.invalidateQueries({ queryKey: dressingOptions(id).queryKey })
        return
      }
      onStored({
        portions: answer.portion_ids.length,
        tokens: storedTokens(storage.placements, recipeIds, nameOf),
        recipes: sessionRecipes(),
        elsewhere: null,
      })
    },
    onError: () => onEvent('failed'),
    onSettled: () => {
      storing.current = false
    },
  })

  const backToRead = (event: StoringEvent) => {
    version.current = null
    setMoves(null)
    onEvent(event)
  }
  const place = useMutation({
    // oxlint-disable-next-line react/refs -- la fonction d'écriture lit la version quand l'écriture part, jamais au rendu
    ...optionsEcriture(({ cle, placements }: { cle: CleIdempotence; placements: readonly StoragePlacement[] }) =>
      version.current === null ? Promise.resolve(null) : placeContainers(id, version.current, placements, cle),
    ),
    scope: { id: `rangement-${id}` },
    retryDelay: delaiDeReprise,
    onSuccess: (answer, { placements }) => {
      if (answer === null) return
      if (answer === DRESSING_CHANGED) backToRead({ changedBy: null })
      else {
        version.current = answer.version
        setMoves((current) => (current?.placements === placements ? { placements, version: answer.version } : current))
      }
      void queryClient.invalidateQueries({ queryKey: dressingOptions(id).queryKey })
    },
    onError: () => {
      backToRead('failed')
      void queryClient.invalidateQueries({ queryKey: dressingOptions(id).queryKey })
    },
  })

  // « Tout ranger » attend que la proposition relue porte les jetons déplacés : il range ce que les deux téléphones lisent.
  const settling = moves !== null || preview.isPlaceholderData
  const storeAllNow = () => {
    if (read === null || settling || storing.current) return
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
    if (read === null) return
    if (moves === null) version.current = read.version
    setMoves({ placements: next, version: null })
    place.mutate({ cle: nouvelleCle(), placements: next })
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
              <StrongPhrase
                phrase={
                  read.freezer_offered
                    ? texts.said(...countsOf(placements), weekday(shiftDay(read.to_eat_before.fridge, 1)))
                    : texts.tooLateToFreeze(countsOf(placements)[0], weekday(shiftDay(read.to_eat_before.fridge, 1)))
                }
              />
            </p>
            {read.warnings.map((warning) => (
              <p key={warning.recipe_id}>
                <StrongPhrase
                  phrase={(warning.known ? texts.notFreezable : texts.freezableUnknown)(
                    titleOf(warning.recipe_id),
                    warning.count,
                    weekday(warning.until),
                  )}
                />
              </p>
            ))}
            <StorePlaces
              placements={placements}
              recipeIds={recipeIds}
              titleOf={titleOf}
              nameOf={nameOf}
              freezerOffered={read.freezer_offered}
              onMove={move}
            />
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
          <Button variant="jaune" busy={store.isPending || settling} onClick={storeAllNow}>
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

/** Les barquettes rangées, comme leurs jetons les montraient. */
const storedTokens = (
  stored: readonly StoragePlacement[],
  recipeIds: readonly string[],
  nameOf: (personId: string) => string,
): StoredToken[] =>
  stored.flatMap(({ recipe_id, person_id, fridge, freezer }) =>
    Array.from({ length: fridge + freezer }, () => ({ color: recipeColor(recipeIds, recipe_id), initial: initiale(nameOf(person_id)) })),
  )

const countsOf = (placements: readonly StoragePlacement[]) =>
  placements.reduce<[number, number]>(([fridge, freezer], placement) => [fridge + placement.fridge, freezer + placement.freezer], [0, 0])
