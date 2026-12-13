import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { ErreurApi } from '../../api/erreurs'
import { dishOptions, type DishDetail, type DishPortion } from '../../api/ressources/dish'
import { foyerOptions, type MembreDuFoyer } from '../../api/ressources/foyer'
import { fridgeOptions, type Arrival } from '../../api/ressources/fridge'
import { fridge } from '../../textes/fridge'
import { classes } from '../../ui/classes'
import { Flocon } from '../../ui/icones'
import { Sheet } from '../../ui/Sheet'
import { formatDayMonth, formatWeekdayIn, formatWeekdayNumber, parisDay } from '../../week/days'

const texts = fridge.dish
const wholeNumber = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })
const whole = (value: number) => wholeNumber.format(value)

// La couleur ne fait que confirmer le mot (§ 4.3) : rose pour « à jeter », lilas pour « sortie », ciel pour le congélateur.
const TOKEN_TONE = { fridge: 'bg-papier', freezer: 'bg-ciel-clair', taken_out: 'bg-lilas-pale', to_discard: 'bg-rose-pale' } as const

interface DishSheetProps {
  dishId: string
  /** L'arrivée du frigo sous la fiche : sa lecture, déjà faite, donne le jour. */
  arrival: Arrival
  /** La fiche est fermée et redescendue : la route rend sa place au frigo. */
  onLeave: () => void
}

/**
 * La fiche d'un plat (spec du monde Semaine et Frigo, § 9), en lecture : son nom, ses dates, un jeton par part. Un jeton dit pour qui la
 * part est dressée : sans le foyer, la fiche ne montre aucun jeton plutôt qu'un jeton sans son prénom.
 */
export function DishSheet({ dishId, arrival, onLeave }: DishSheetProps) {
  const [open, setOpen] = useState(true)
  const dish = useQuery(dishOptions(dishId))
  const household = useQuery(foyerOptions)
  const { data: today } = useQuery({ ...fridgeOptions(arrival), select: (view) => parisDay(view.server_now) })
  // Une relecture en panne garde ce qui est déjà lu ; seule une 404 dit que le plat est parti (mangé, jeté par l'autre).
  const gone = dish.error instanceof ErreurApi && dish.error.status === 404
  const unread = (dish.data === undefined && dish.isError) || (household.data === undefined && household.isError)

  const retry = () => {
    if (dish.isError) void dish.refetch()
    if (household.isError) void household.refetch()
  }

  return (
    <Sheet open={open} onClose={() => setOpen(false)} afterClose={onLeave} title={dish.data?.dish.label ?? texts.untitled}>
      {gone ? (
        <p className="text-texte">{texts.gone}</p>
      ) : unread ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-texte">{texts.unread}</p>
          <button type="button" className="bouton bouton--blanc" onClick={retry}>
            {texts.retry}
          </button>
        </div>
      ) : dish.data === undefined || household.data === undefined || today === undefined ? (
        <DishSkeleton />
      ) : (
        <DishContent detail={dish.data} members={household.data.members} today={today} />
      )}
      <button type="button" className="bouton bouton--blanc mt-4 w-full" onClick={() => setOpen(false)}>
        {texts.close}
      </button>
    </Sheet>
  )
}

function DishContent({ detail, members, today }: { detail: DishDetail; members: readonly MembreDuFoyer[]; today: string }) {
  const { dish, portions } = detail
  // Les parts arrivent les plus pressées d'abord : la première encore bonne dit jusqu'à quand le plat se mange.
  const firstGood = portions.find((portion) => portion.state !== 'to_discard')
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        {/* Sans route d'image, la vignette porte l'initiale, comme la carte du frigo. */}
        <span aria-hidden="true" className="grid size-14 shrink-0 place-items-center rounded-[14px] border-[length:var(--trait-fin)] border-encre bg-jaune-pale font-titre text-titre-m uppercase">
          {dish.short_name.charAt(0)}
        </span>
        <div data-dish-dates className="flex flex-col text-note font-extrabold text-gris">
          {dish.cooked_on !== null && <p>{dish.bought ? texts.bought(formatDayMonth(dish.cooked_on)) : texts.cooked(formatWeekdayNumber(dish.cooked_on))}</p>}
          {firstGood !== undefined && (
            <p className="text-encre">
              {firstGood.state === 'freezer' ? texts.eatBeforeDate(formatDayMonth(firstGood.due_on)) : texts.eatBefore(formatWeekdayIn(today, firstGood.due_on))}
            </p>
          )}
        </div>
      </div>
      <ul aria-label={texts.portions} className="flex flex-wrap gap-2">
        {portions.map((portion) => (
          <PortionToken key={portion.portion_id} portion={portion} member={members.find((member) => member.id === portion.for_person_id)} today={today} />
        ))}
      </ul>
    </div>
  )
}

/**
 * Un jeton : un lecteur d'écran lit sa phrase ; le dessin (l'initiale et le poids, les valeurs en petit, puis l'état s'il n'est pas « au
 * frigo », un flocon pour le congélateur) lui est caché. Une part dressée pour un ancien membre se lit comme une part pour tous.
 */
function PortionToken({ portion, member, today }: { portion: DishPortion; member: MembreDuFoyer | undefined; today: string }) {
  const grams = texts.grams(whole(portion.grams))
  const state = portion.state === 'fridge' ? null : texts.state[portion.state]
  const planned = portion.planned_on === null ? null : texts.planned(fridge.mealOn(formatWeekdayIn(today, portion.planned_on.day), portion.planned_on.meal))
  const forWhom = member === undefined ? texts.forAnyone : member.first_name === null ? texts.forUnnamed : texts.forMember(member.first_name)
  const spoken = [forWhom, grams, texts.kcal(whole(portion.kcal)), texts.protein(whole(portion.protein_g)), state, planned]
  // Le flocon dit « au congélateur » sur le dessin : seuls « sortie » et « à jeter » s'y écrivent.
  const written = [portion.state === 'freezer' ? null : state, planned].filter((word) => word !== null)
  return (
    <li className={classes('rounded-champ border-[length:var(--trait-fin)] border-encre px-3 py-1.5 shadow-dur-petit', TOKEN_TONE[portion.state])}>
      <span className="sr-seul">{spoken.filter((part) => part !== null).join(', ')}</span>
      <span aria-hidden="true" className="flex flex-col">
        <span className="flex items-center gap-1 font-titre text-tampon">
          {member?.first_name && `${member.first_name.charAt(0)} `}
          {grams}
          {portion.state === 'freezer' && <Flocon className="size-4" />}
        </span>{' '}
        <span className="text-pastille font-bold">{texts.values(whole(portion.kcal), whole(portion.protein_g))}</span>
        {written.map((word) => (
          <span key={word} className="text-pastille font-extrabold">
            {` ${word}`}
          </span>
        ))}
      </span>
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
