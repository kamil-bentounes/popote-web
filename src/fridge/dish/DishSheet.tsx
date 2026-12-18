import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { ErreurApi } from '../../api/erreurs'
import { dishOptions, type DishDetail, type DishPortion } from '../../api/ressources/dish'
import { foyerOptions, type MembreDuFoyer } from '../../api/ressources/foyer'
import { fridgeOptions, type Arrival, type FridgeView } from '../../api/ressources/fridge'
import { fridge } from '../../textes/fridge'
import { classes } from '../../ui/classes'
import { Flocon } from '../../ui/icones'
import { Sheet } from '../../ui/Sheet'
import { formatDayMonth, formatWeekdayIn, formatWeekdayNumber, parisDay } from '../../week/days'
import { momentIn } from '../../week/meal/phrases'
import { DishGestures } from './DishGestures'
import { useDishGesture, type Landing } from './useDishGesture'
import { useGestureChoice, type FreezeFree } from './useGestureChoice'

const texts = fridge.dish
const wholeNumber = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })
const whole = (value: number) => wholeNumber.format(value)

// La couleur ne fait que confirmer le mot (§ 4.3) : rose pour « à jeter », lilas pour « sortie », ciel pour le congélateur.
const TOKEN_TONE = { fridge: 'bg-papier', freezer: 'bg-ciel-clair', taken_out: 'bg-lilas-pale', to_discard: 'bg-rose-pale' } as const

interface DishSheetProps {
  dishId: string
  /** L'arrivée du frigo sous la fiche : sa lecture, déjà faite, donne le jour. */
  arrival: Arrival
  /** Ouverte par « Congèle-les » de la semaine : elle commence à « Combien ? », sur les parts libres que la bulle compte. */
  freezeFree: FreezeFree | null
  /** La fiche est fermée et redescendue : la route rend sa place au frigo. */
  onLeave: () => void
}

/**
 * La fiche d'un plat (spec du monde Semaine et Frigo, § 9) : son nom, ses dates, un jeton par part, et les gestes que ses parts permettent.
 * Un jeton dit pour qui la part est dressée : sans le foyer, la fiche ne montre aucun jeton plutôt qu'un jeton sans son prénom.
 */
export function DishSheet({ dishId, arrival, freezeFree, onLeave }: DishSheetProps) {
  const [open, setOpen] = useState(true)
  // Lu d'avance (le lien survolé l'a préchargé), le contenu monte avec la feuille et pose son focus avant `showModal()`, qui le
  // reprendrait : la feuille le rend là où il s'était posé.
  const landedRef = useRef<HTMLElement>(null)
  // Les parts sont focalisables (`tabIndex` -1) pour qu'un geste y pose le focus : sans titre focalisable avant elles, `showModal()`
  // poserait le focus sur la première et la lecture commencerait au milieu de la fiche.
  const titleRef = useRef<HTMLHeadingElement>(null)
  const dish = useQuery(dishOptions(dishId))
  const household = useQuery(foyerOptions)
  const fridgeRead = useQuery({ ...fridgeOptions(arrival), select: (view) => parisDay(view.server_now) })
  const today = fridgeRead.data
  // Le nom de la carte touchée titre la fiche tant qu'elle n'est pas lue.
  const { data: shortName } = useQuery({ ...fridgeOptions(arrival), select: (view) => shortNameOf(view, dishId) })
  // Une relecture en panne garde ce qui est déjà lu ; seule une 404 dit que le plat est parti (mangé, jeté par l'autre).
  const gone = dish.error instanceof ErreurApi && dish.error.status === 404
  const unread = (dish.data === undefined && dish.isError) || (household.data === undefined && household.isError)
  // Hors ligne, une lecture attend le réseau : la fiche le dit plutôt que de montrer sa forme vide sans fin.
  const waiting = [dish, household, fridgeRead].some((read) => read.data === undefined && read.fetchStatus === 'paused')

  const retry = () => {
    if (dish.isError) void dish.refetch()
    if (household.isError) void household.refetch()
  }

  return (
    <Sheet open={open} onClose={() => setOpen(false)} afterClose={onLeave} initialFocus={landedRef} titleRef={titleRef} title={dish.data?.dish.label ?? shortName ?? texts.untitled}>
      {gone ? (
        <p className="text-texte">{texts.gone}</p>
      ) : unread ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-texte">{texts.unread}</p>
          <button type="button" className="bouton bouton--blanc" onClick={retry}>
            {texts.retry}
          </button>
        </div>
      ) : waiting ? (
        <p className="text-texte">{texts.offline}</p>
      ) : dish.data === undefined || household.data === undefined || today === undefined ? (
        <DishSkeleton />
      ) : (
        <DishContent detail={dish.data} members={household.data.members} today={today} freezeFree={freezeFree} landedRef={landedRef} />
      )}
      <button type="button" className="bouton bouton--blanc mt-4 w-full" onClick={() => setOpen(false)}>
        {texts.close}
      </button>
    </Sheet>
  )
}

const shortNameOf = (view: FridgeView, dishId: string) =>
  [...view.places.fridge.dishes, ...view.places.freezer.dishes].find((dish) => dish.dish_id === dishId)?.short_name ?? null

const selectorOf = (landing: Landing) =>
  landing.on === 'token' ? `[data-portion-id="${CSS.escape(landing.portionId)}"]` : landing.on === 'gesture' ? `[data-gesture="${landing.button}"]` : `[data-landing="${landing.on}"]`

interface DishContentProps {
  detail: DishDetail
  members: readonly MembreDuFoyer[]
  today: string
  freezeFree: FreezeFree | null
  /** Le dernier élément où le focus s'est posé dans la fiche. */
  landedRef: RefObject<HTMLElement | null>
}

function DishContent({ detail, members, today, freezeFree, landedRef }: DishContentProps) {
  const { dish, portions } = detail
  const root = useRef<HTMLDivElement>(null)
  const choice = useGestureChoice(detail, freezeFree)
  // La fiche relue se rend après la phrase (le cache prévient ses lecteurs plus tard) : le focus attend que sa cible soit là. Ouverte
  // sur « Combien ? », il y va comme après le toucher d'un geste.
  const [landing, land] = useState<Landing | null>(choice.choice === null ? null : { on: 'heading' })
  useEffect(() => {
    if (landing === null) return
    const target = root.current?.querySelector<HTMLElement>(selectorOf(landing))
    if (target === null || target === undefined) return
    target.focus()
    landedRef.current = target
    land(null)
  }, [landing, portions, landedRef])
  const writing = useDishGesture(dish.dish_id, { today, members, land, closeChoice: choice.close })
  // Les parts arrivent les plus pressées d'abord : la première encore bonne dit jusqu'à quand le plat se mange.
  const firstGood = portions.find((portion) => portion.state !== 'to_discard')
  return (
    <div ref={root} className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        {/* Sans route d'image, la vignette porte l'initiale, comme la carte du frigo. */}
        <span aria-hidden="true" className="grid size-14 shrink-0 place-items-center rounded-[14px] border-[length:var(--trait-fin)] border-encre bg-jaune-pale font-titre text-titre-m uppercase">
          {dish.short_name.charAt(0)}
        </span>
        <div data-dish-dates className="flex flex-col text-note font-extrabold text-gris">
          {dish.cooked_on !== null && <p>{dish.bought ? texts.bought(formatDayMonth(dish.cooked_on), portions.length) : texts.cooked(formatWeekdayNumber(dish.cooked_on), portions.length)}</p>}
          {firstGood !== undefined && (
            <p className="text-encre">
              {firstGood.state === 'freezer' ? texts.eatBeforeDate(formatDayMonth(firstGood.due_on)) : texts.eatBefore(formatWeekdayIn(today, firstGood.due_on))}
            </p>
          )}
        </div>
      </div>
      {portions.length > 0 && (
        <ul aria-label={texts.portions} className="flex flex-wrap gap-2">
          {portions.map((portion) => (
            <PortionToken
              key={portion.portion_id}
              portion={portion}
              member={members.find((member) => member.id === portion.for_person_id)}
              mealOwner={members.find((member) => !member.is_me && member.id === portion.planned_on?.person_id)?.first_name ?? null}
              today={today}
              choosing={choice.isEligible(portion) ? { pressed: choice.isChosen(portion), toggle: () => choice.toggle(portion) } : null}
            />
          ))}
        </ul>
      )}
      <DishGestures detail={detail} members={members} today={today} choice={choice} writing={writing} land={land} />
    </div>
  )
}

interface PortionTokenProps {
  portion: DishPortion
  member: MembreDuFoyer | undefined
  /** Le prénom de l'autre membre dont le repas prévoit la part : deux parts prévues au même repas pour deux membres se distinguent. */
  mealOwner: string | null
  today: string
  /** « Combien ? » est ouvert et le geste peut prendre cette part : le jeton se touche pour la prendre ou la laisser. */
  choosing: { pressed: boolean; toggle: () => void } | null
}

/**
 * Un jeton : un lecteur d'écran lit sa phrase ; le dessin (l'initiale et le poids, les valeurs en petit, puis l'état s'il n'est pas « au
 * frigo », un flocon pour le congélateur) lui est caché. Une part dressée pour un ancien membre se lit comme une part pour tous. Après un
 * geste, le focus peut s'y poser (`tabIndex` -1, hors de l'ordre de tabulation).
 */
function PortionToken({ portion, member, mealOwner, today, choosing }: PortionTokenProps) {
  // Une part achetée sans poids n'en dit pas.
  const grams = portion.grams === null ? null : texts.grams(whole(portion.grams))
  const state = portion.state === 'fridge' ? null : texts.state[portion.state]
  const planned = portion.planned_on === null ? null : texts.planned(momentIn(today, portion.planned_on.day, portion.planned_on.meal), mealOwner)
  const forWhom = member === undefined ? texts.forAnyone : member.first_name === null ? texts.forUnnamed : texts.forMember(member.first_name)
  const values = portion.values_unknown ? [texts.unknownValues] : [texts.kcal(whole(portion.kcal)), texts.protein(whole(portion.protein_g))]
  const spoken = [forWhom, grams, ...values, state, planned]
  // Le flocon dit « au congélateur » sur le dessin : seuls « sortie » et « à jeter » s'y écrivent.
  const written = [portion.state === 'freezer' ? null : state, planned].filter((word) => word !== null)
  const content = (
    <>
      <span className="sr-seul">{spoken.filter((part) => part !== null).join(', ')}</span>
      <span aria-hidden="true" className="flex flex-col">
        <span className="flex items-center gap-1 font-titre text-tampon">
          {member?.first_name && `${member.first_name.charAt(0)} `}
          {grams}
          {portion.state === 'freezer' && <Flocon className="size-4" />}
        </span>{' '}
        <span className="text-pastille font-bold">{portion.values_unknown ? texts.unknownValues : texts.values(whole(portion.kcal), whole(portion.protein_g))}</span>
        {written.map((word) => (
          <span key={word} className="text-pastille font-extrabold">
            {` ${word}`}
          </span>
        ))}
      </span>
    </>
  )
  return (
    <li
      data-portion-id={portion.portion_id}
      tabIndex={-1}
      className={classes(
        'rounded-champ border-[length:var(--trait-fin)] border-encre shadow-dur-petit',
        TOKEN_TONE[portion.state],
        choosing?.pressed && 'ring-4 ring-jaune',
      )}
    >
      {choosing === null ? (
        <span className="block px-3 py-1.5">{content}</span>
      ) : (
        <button type="button" aria-pressed={choosing.pressed} className="block rounded-champ px-3 py-1.5 text-left" onClick={choosing.toggle}>
          {content}
        </button>
      )}
    </li>
  )
}

/** La forme de la fiche, sans rien dedans : rien d'inventé avant que l'API réponde (§ 16). */
function DishSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-3">
      <div className="squelette h-14" />
      <div className="squelette h-12" />
    </div>
  )
}
