import { Link } from '@tanstack/react-router'
import { useState, type PointerEvent } from 'react'
import type { Week, WeekDay, WeekMeal } from '../api/ressources/week'
import { week as texts } from '../textes/week'
import { Avatar } from '../ui/Avatar'
import { Enter } from '../ui/Enter'
import { memberTone } from '../ui/memberTone'
import { Coche } from '../ui/icones'
import { classes } from '../ui/classes'
import { dayHeadingId, dayNumber, formatShortWeekday, formatWeekdayNumber, offsetFrom } from './days'
import { entryId, mealEntries, type MealEntry, type MealView } from './entries'
import type { MealTarget } from './meal/useMealChange'
import { proposedKey } from './placement/plan'

const NOTHING_PROPOSED: ReadonlySet<string> = new Set()

/** On déplace une carte : le repas d'où elle part, ce que fait le toucher d'un repas visé, et celui que survole la carte glissée. */
export interface MealPicking {
  from: { day: string; meal: WeekMeal['meal'] }
  onPick: (day: string, meal: WeekMeal) => void
  over: string | null
}

/** Ce qui nomme la cible d'un repas (`data-move-target`) : la carte glissée la reconnaît sous le pointeur. */
const moveTargetOf = (day: string, meal: WeekMeal['meal']) => `${day} ${meal}`

/**
 * La liste des jours (§ 5) : aujourd'hui et les six jours à venir, et au-dessus, à la demande, les sept jours d'avant ; à deux,
 * « Moi seulement » ne garde que mes repas. Un bloc par jour, son nom puis le midi et le soir ; chaque ligne se lit d'une phrase (§ 16),
 * et ce qu'elle montre est caché du lecteur d'écran. Une ligne d'un repas à venir, pas encore mangé, ouvre sa feuille (§ 5.2). Pendant
 * qu'on déplace une carte, aucune ligne ne s'ouvre : chaque repas à venir, sauf celui d'où elle part, se touche en entier pour l'y mettre.
 * Une ligne qui s'ouvre sur une carte se prend aussi au pointeur (`onGrab`), pour la glisser. Sur PC (§ 12), la même liste se pose en
 * grille : un jour par colonne, sept par rangée, le midi puis le soir alignés d'un jour à l'autre ; l'ordre de lecture ne change pas.
 */
export function DayList({
  week,
  shown,
  pastOpen,
  onTogglePast,
  onlyMe,
  onToggleOnlyMe,
  proposed = NOTHING_PROPOSED,
  onOpenMeal,
  onGrab,
  picking = null,
}: {
  week: Week
  shown: ReadonlySet<string>
  pastOpen: boolean
  onTogglePast: () => void
  onlyMe: boolean
  /** Bascule « Moi seulement » ; absent, le bouton se cache (l'aperçu du placement montre tous les repas proposés). */
  onToggleOnlyMe?: () => void
  /** Les cartes que Popote propose de poser (`proposedKey`), dans l'ordre où elles arrivent. */
  proposed?: ReadonlySet<string>
  /** Ouvre la feuille d'un repas ; absent, aucune ligne ne s'ouvre (l'aperçu du placement n'est pas encore écrit). */
  onOpenMeal?: (target: MealTarget) => void
  onGrab?: (target: MealTarget, event: PointerEvent) => void
  picking?: MealPicking | null
}) {
  const days = week.days.filter((day) => pastOpen || offsetFrom(week.today, day.day) >= 0)
  const arrivals = [...proposed]
  // Sur PC, la semaine reste sous le panneau du jour : à sa fermeture, la coque rend le focus au nom du jour qui l'a ouvert.
  const [openedDay, setOpenedDay] = useState<string | null>(null)
  return (
    <section aria-label={texts.days} className="relative z-10 flex flex-col gap-2.25 px-4 pt-3 pb-6">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" aria-expanded={pastOpen} onClick={onTogglePast} className="bouton bouton--blanc bouton--petit">
          {texts.daysBefore}
        </button>
        {week.people.length > 1 && onToggleOnlyMe !== undefined && (
          <button
            type="button"
            aria-pressed={onlyMe}
            onClick={onToggleOnlyMe}
            className={classes('bouton bouton--petit ml-auto', onlyMe ? 'bouton--jaune' : 'bouton--blanc')}
          >
            {texts.onlyMe}
          </button>
        )}
      </div>
      {/*
        Sur PC, une colonne-jour lisible demande 6,5rem : tant que la colonne de Popote lui en laisse moins (jusque vers 1 200 px),
        la grille défile de côté plutôt que d'écraser ses cartes. Le haut et le bas gardent la place de l'étiquette « Aujourd’hui »
        et de l'ombre, que le défilement couperait.
      */}
      <div className="pt-1.5 min-[900px]:-mb-2 min-[900px]:overflow-x-auto min-[900px]:pt-4 min-[900px]:pb-2">
        <ol className="bloc flex flex-col min-[900px]:grid min-[900px]:grid-cols-[repeat(7,minmax(6.5rem,1fr))] min-[900px]:pl-12">
          {days.map((day, index) => (
            <li
              key={day.day}
              className="border-filet max-[900px]:not-last:border-b-2 min-[900px]:row-span-3 min-[900px]:grid min-[900px]:grid-rows-subgrid min-[900px]:not-nth-[7n]:border-r-2 min-[900px]:nth-[n+8]:border-t-2"
            >
              <Day
                day={day}
                rowStart={index % 7 === 0}
                view={{ today: week.today, day: day.day, people: week.people, shown }}
                arrivals={arrivals}
                opened={openedDay === day.day}
                onOpenDay={() => setOpenedDay(day.day)}
                onOpenMeal={picking === null ? onOpenMeal : undefined}
                onGrab={onGrab}
                picking={picking}
              />
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

function Day({
  day,
  rowStart,
  view,
  arrivals,
  opened,
  onOpenDay,
  onOpenMeal,
  onGrab,
  picking,
}: {
  day: WeekDay
  /** Le premier jour d'une rangée de la grille du PC : ses cases nomment la ligne du midi et celle du soir. */
  rowStart: boolean
  view: MealView
  arrivals: readonly string[]
  /** Ce jour a ouvert son détail depuis la liste. */
  opened: boolean
  onOpenDay: () => void
  onOpenMeal?: (target: MealTarget) => void
  onGrab?: (target: MealTarget, event: PointerEvent) => void
  picking: MealPicking | null
}) {
  const offset = offsetFrom(view.today, day.day)
  const word = offset === 0 ? texts.today : offset === 1 ? texts.tomorrow : null
  const date = (
    <>
      <span className="block text-pastille">{formatShortWeekday(day.day)}</span> <span className="block text-titre leading-none">{dayNumber(day.day)}</span>
    </>
  )
  return (
    <section
      aria-labelledby={dayHeadingId(day.day)}
      className={classes(
        'relative grid grid-cols-[3rem_1fr_1fr] items-start gap-2 p-2 min-[900px]:row-span-3 min-[900px]:grid-cols-1 min-[900px]:grid-rows-subgrid min-[900px]:items-stretch',
        word !== null && 'pt-8',
      )}
    >
      <div className={classes('flex flex-col items-center gap-1 rounded-petit py-1.5 text-center font-extrabold', offset === 0 && 'bg-jaune-pale')}>
        {/*
          « Aujourd’hui » et « Demain » se posent sur le filet du jour, comme une étiquette : la colonne garde la date. Le lien
          garde ses 44 px sous l'étiquette ; le jour commence après lui, pour qu'il ne couvre ni la date ni un repas.
        */}
        <h2 id={dayHeadingId(day.day)} tabIndex={-1} className={classes('scroll-mt-4 font-extrabold', word !== null && 'absolute -top-3.5 left-1 z-10')}>
          <Link
            to="/semaine/jour/$date"
            params={{ date: day.day }}
            state={{ fromWeek: true }}
            onClick={onOpenDay}
            data-focus-arrivee={opened || undefined}
            className={classes('lien', word === null ? 'block min-w-11' : 'flex items-start no-underline')}
          >
            {word === null ? date : <span className="pastille px-2 py-0 underline underline-offset-3">{word}</span>}
          </Link>
        </h2>
        {word !== null && <p aria-hidden="true">{date}</p>}
        {day.marked && <p className="pastille pastille--lilas px-1.5 py-0.5 text-center text-wrap">{texts.dayMarked}</p>}
      </div>
      {day.meals.map((meal) => {
        const pickable = picking !== null && !meal.passed && !(picking.from.day === day.day && picking.from.meal === meal.meal)
        const moveTarget = moveTargetOf(day.day, meal.meal)
        return (
          <div key={meal.meal} className="@container relative min-w-0">
            {/* La phrase de chaque ligne dit déjà son moment : le nom de la ligne n'est que pour l'œil. */}
            {rowStart && (
              <span aria-hidden="true" className="absolute top-1/2 right-full mr-3 hidden -translate-y-1/2 text-pastille font-extrabold min-[900px]:block">
                {texts.meals[meal.meal]}
              </span>
            )}
            <ul className="flex flex-col gap-1.5">
              {mealEntries(meal, view).map((entry) => {
                const arrival = arrivals.indexOf(proposedKey(day.day, meal.meal, entry.key))
                if (arrival === -1) {
                  // Un repas passé se note (« Noter ce repas ») et un repas mangé s'annule : ni l'un ni l'autre ne se change ici.
                  const open = onOpenMeal && !meal.passed && !entry.eaten ? onOpenMeal : undefined
                  const line = (
                    <>
                      <span className="sr-seul">{entry.sentence}</span>
                      <Entry entry={entry} meal={texts.meals[meal.meal]} />
                    </>
                  )
                  const target = { day: day.day, meal, entry, together: view.shown.size > 1 }
                  const grab = onGrab && entry.card !== null ? onGrab : undefined
                  return (
                    <li key={entry.key}>
                      {open ? (
                        <button
                          type="button"
                          data-entry={entryId(day.day, meal.meal, entry.key)}
                          onClick={() => open(target)}
                          onPointerDown={grab && ((event) => grab(target, event))}
                          className={classes(
                            'block w-full rounded-petit text-left focus-visible:shadow-[0_0_0_11px_var(--color-jaune)] focus-visible:outline-4 focus-visible:outline-offset-3 focus-visible:outline-encre',
                            grab && 'select-none [-webkit-touch-callout:none]',
                          )}
                        >
                          {line}
                        </button>
                      ) : (
                        line
                      )}
                    </li>
                  )
                }
                // Une carte proposée arrive à son tour, dans l'ordre où on la mangera ; elle n'est pas encore écrite, et le dit.
                return (
                  <li key={entry.key} data-proposee>
                    <span className="sr-seul">{`${entry.sentence}, ${texts.placement.proposed}`}</span>
                    <Enter rang={arrival}>
                      <Entry entry={entry} meal={texts.meals[meal.meal]} proposed />
                    </Enter>
                  </li>
                )
              })}
            </ul>
            {pickable && (
              <button
                type="button"
                aria-label={texts.meal.moveHere(formatWeekdayNumber(day.day), meal.meal)}
                data-move-target={moveTarget}
                data-over={picking.over === moveTarget ? '' : undefined}
                onClick={() => picking.onPick(day.day, meal)}
                className="absolute inset-0 cursor-pointer rounded-petit border-[length:var(--trait)] border-dashed border-encre bg-jaune/25 data-over:border-solid data-over:bg-jaune/60 focus-visible:shadow-[0_0_0_11px_var(--color-jaune)] focus-visible:outline-4 focus-visible:outline-offset-3 focus-visible:outline-encre"
              >
                {/* Ce qui est prévu reste lisible sous la cible : c'est avec lui que la carte s'échangera. */}
                <span className="pastille absolute -top-3 right-1.5 z-10 bg-jaune px-2 py-0 text-pastille font-extrabold">{texts.meal.moveHereShort}</span>
              </button>
            )}
          </div>
        )
      })}
    </section>
  )
}

function Entry({ entry, meal, proposed = false }: { entry: MealEntry; meal: string; proposed?: boolean }) {
  const people = entry.eaters.length > 0 && (
    <span className="flex -space-x-1.5">
      {entry.eaters.map((person) => (
        <Avatar
          key={person.person_id}
          name={person.first_name}
          letter={person.first_name.charAt(0).toUpperCase()}
          tone={memberTone(person.color_slot)}
          className="size-5 border-2 text-[0.625rem]"
        />
      ))}
    </span>
  )
  if (entry.kind === 'dish') {
    return (
      <span
        aria-hidden="true"
        className={classes(
          'flex min-h-14 flex-wrap items-center gap-2 rounded-petit border-[length:var(--trait)] border-encre py-1.5 pr-1.5 pl-2 shadow-dur-petit wrap-break-word @max-[8rem]:flex-col @max-[8rem]:items-start',
          entry.notNoted ? 'bg-rose-pale' : proposed ? 'bg-jaune-pale' : 'bg-papier',
        )}
      >
        {/* Aucune photo de plat n'est encore servie par l'API : la vignette porte l'initiale du plat, et les initiales de ceux qui le mangent. */}
        <span
          className={classes('relative grid size-10 shrink-0 place-items-center rounded-petit border-2 border-encre font-extrabold', proposed ? 'bg-papier' : 'bg-jaune-pale', people && 'mb-1.5 pb-3')}
        >
          {entry.name.charAt(0).toUpperCase()}
          {people && <span className="absolute -bottom-1.5 -left-1.5">{people}</span>}
        </span>
        {/* Partant de son mot le plus long, le nom passe sous la vignette plutôt que de couper un mot quand la carte est étroite ; seul un mot plus
            large que la carte s'y coupe (`max-w-full`, `min-w-0` : sans eux, le nom garderait la largeur du mot). Le trait d'union, partout dans la
            grille du PC aux colonnes étroites ; sur téléphone, seulement dans un mot long (`Name`) : ailleurs, il rétrécirait le mot le plus long et
            couperait « Lasagnes » à côté de sa vignette. Un nom de plusieurs mots ne reste à côté d'elle que s'il y a 7rem, deux mots courts
            par ligne : dans la demi-colonne du téléphone, il s'y empilait un mot par ligne (« Tarte au / jambon / et / fromage… »). */}
        <span
          className={classes(
            'flex max-w-full grow basis-[min-content] flex-col',
            hasSeveralWords(entry.text) ? 'min-w-[min(100%,7rem)]' : 'min-w-0',
            hasLongWord(entry.text) && 'max-[900px]:basis-full',
          )}
        >
          <span className="flex items-center gap-1 leading-tight font-extrabold">
            <span className="min-w-0 min-[900px]:hyphens-auto">
              <Name text={entry.text} />
            </span>
            {entry.eaten && <Coche className="size-4 shrink-0" />}
          </span>
          {entry.details.map((detail) => (
            <span key={detail} className="text-pastille leading-tight text-gris">
              {detail}
            </span>
          ))}
        </span>
      </span>
    )
  }
  return (
    <span
      aria-hidden="true"
      className={classes(
        'flex min-h-14 flex-wrap items-center gap-1 rounded-petit border-2 border-dashed px-2 py-1.5 text-pastille leading-tight font-bold wrap-break-word hyphens-auto',
        entry.notNoted ? 'border-encre bg-rose-pale text-encre' : 'border-gris text-gris',
      )}
    >
      <span>
        {`${meal}\u202f: ${entry.text}`}
      </span>
      {entry.eaten && <Coche className="size-4 shrink-0" />}
      {people}
      {entry.details.map((detail) => (
        <span key={detail}>· {detail}</span>
      ))}
    </span>
  )
}

/**
 * Un mot de neuf signes ou plus, qui peut ne pas tenir entier dans la carte la plus étroite du téléphone (320 px : « Lasagnes » y tient,
 * « dauphinois » non). Capturé : `split` le garde, aux places impaires.
 */
const LONG_WORD = /(\S{9,})/

const hasLongWord = (text: string) => LONG_WORD.test(text)

const hasSeveralWords = (text: string) => /\S\s+\S/.test(text)

/**
 * Un mot long se coupe avec un trait d'union, et seulement s'il ne tient pas sur une ligne : en bloc dans la ligne (`inline-block`), il passe
 * entier à la ligne suivante quand il y tient, plutôt que d'être coupé en fin de ligne. Le nom qui en porte un prend toute la largeur de la
 * carte, sous la vignette (`hasLongWord`) : sinon, ce mot devenu sécable laisserait le nom étroit à côté d'elle, et s'y couperait.
 */
function Name({ text }: { text: string }) {
  return text.split(LONG_WORD).map((part, index) =>
    index % 2 === 1 ? (
      <span key={index} className="inline-block max-w-full hyphens-auto">
        {part}
      </span>
    ) : (
      part
    ),
  )
}
