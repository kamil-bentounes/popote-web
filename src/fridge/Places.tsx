import { Link } from '@tanstack/react-router'
import { useId, type ReactNode } from 'react'
import type { ColdPlace, FridgeDish, Product } from '../api/ressources/fridge'
import { fridge as texts, type Place } from '../textes/fridge'
import { classes } from '../ui/classes'
import { dishTags, productQuantity, productText, urgencyTone, urgencyWord } from './phrases'

// La couleur ne fait que confirmer le mot (§ 4.3) : rose pour « à jeter », jaune pour le dernier jour, lilas pour « à sortir ».
const TONE = { discard: 'bg-rose-pale', last_day: 'bg-jaune-pale' } as const
const TAG_TONE = { discard: 'bg-rose-pale', take_out: 'bg-lilas-pale' } as const
const PILL = 'rounded-pastille px-1.5 text-encre box-decoration-clone'

/** Les cartes d'un coin s'ouvrent sur la fiche du plat ; celle qui l'a ouverte reprend le focus quand la fiche se ferme. */
export interface DishOpening {
  /** Le plat dont la fiche s'est ouverte depuis ce coin, s'il y en a un. */
  openedDishId: string | null
  onOpen: (dishId: string) => void
  /** Un produit touché ouvre sa feuille, au-dessus du frigo. */
  onOpenProduct: (product: Product) => void
}

/**
 * Un plat : un lien vers sa fiche, dont un lecteur d'écran lit la phrase (« curry, 4 parts, avant le 13 février, 2 à sortir demain
 * soir ») ; le dessin, une vignette, le nom, les parts, le mot d'urgence et les étiquettes, lui est caché. Sans route d'image, la
 * vignette porte l'initiale.
 */
function DishCard({ dish, today, layout, opening }: { dish: FridgeDish; today: string; layout: 'tile' | 'row'; opening: DishOpening }) {
  // `portions` ne compte que les parts encore bonnes : sans aucune, le plat dit une fois ce qu'il en reste, « 2 parts à jeter ».
  const allToDiscard = dish.portions === 0
  const count = allToDiscard ? texts.card.allToDiscard(dish.to_discard) : texts.card.portions(dish.portions)
  const urgency = allToDiscard ? null : urgencyWord(dish.urgency)
  const tone = urgencyTone(dish.urgency)
  const tags = dishTags(dish, today)
  return (
    <li>
      <Link
        to="/frigo/plat/$dishId"
        params={{ dishId: dish.dish_id }}
        search={true}
        state={{ fromFridge: true }}
        onClick={() => opening.onOpen(dish.dish_id)}
        // Au retour de la fiche, la coque pose le focus sur la carte qui l'a ouverte, et non en haut du contenu.
        data-focus-arrivee={opening.openedDishId === dish.dish_id || undefined}
        className="lien block rounded-champ border-[length:var(--trait-fin)] border-encre bg-papier p-0 text-encre no-underline shadow-[0_4px_0_var(--color-encre)]"
      >
        <span className="sr-seul">{[dish.short_name, count, ...(urgency === null ? [] : [urgency]), ...tags.map((tag) => tag.text)].join(', ')}</span>
        <div aria-hidden="true" className={classes('flex', layout === 'tile' ? 'flex-col' : 'items-center gap-2.5 p-2')}>
          <span
            className={classes(
              'grid shrink-0 place-items-center border-encre bg-jaune-pale font-titre text-titre-m uppercase',
              layout === 'tile' ? 'h-17 rounded-t-[13px] border-b-[length:var(--trait-fin)]' : 'size-17 rounded-[14px] border-[length:var(--trait-fin)]',
            )}
          >
            {dish.short_name.charAt(0)}
          </span>
          <span className={classes('flex min-w-0 flex-col gap-0.5 text-pastille font-extrabold text-gris', layout === 'tile' && 'px-2 pt-1 pb-2')}>
            <span className="font-titre text-tampon text-encre wrap-break-word hyphens-auto first-letter:uppercase">{dish.short_name}</span>
            {/* Une pastille qui passe à la ligne garde ses bords arrondis sur chaque ligne. */}
            {allToDiscard ? (
              <span>
                <span className={classes(PILL, TONE.discard)}>{count}</span>
              </span>
            ) : (
              <>
                <span>{count}</span>
                <span>
                  <span className={classes(tone !== null && `${PILL} ${TONE[tone]}`)}>{urgency}</span>
                </span>
              </>
            )}
            {tags.length > 0 && (
              <span className="flex flex-wrap gap-1">
                {tags.map((tag) => (
                  <span key={tag.kind} className={classes('pastille py-0 text-pastille text-encre', TAG_TONE[tag.kind])}>
                    {tag.text}
                  </span>
                ))}
              </span>
            )}
          </span>
        </div>
      </Link>
    </li>
  )
}

/**
 * Un produit : un bouton qui ouvre sa feuille, et que le frigo retrouve par `data-product-id` quand elle se ferme. Sur une étiquette
 * de hauteur fixe (`fixedHeight`, le placard et ses planches), la quantité a sa ligne et le nom, coupé à ce qui reste, lui cède la place.
 */
function ProductLabel({ product, className, onOpen, fixedHeight = false }: { product: Product; className: string; onOpen: (product: Product) => void; fixedHeight?: boolean }) {
  const text = productText(product)
  const quantity = productQuantity(product)
  return (
    <li className="flex">
      <button type="button" data-product-id={product.product_id} className={classes('flex min-h-(--cible) min-w-(--cible) cursor-pointer items-center text-left text-encre focus-visible:outline-4 focus-visible:outline-offset-3 focus-visible:outline-encre', className)} onClick={() => onOpen(product)}>
        <span className="sr-seul">{product.to_check ? `${text}, ${texts.toCheck}` : text}</span>
        {/* Un mot plus long que l'étiquette se coupe plutôt que d'en sortir. */}
        <span aria-hidden="true" className={classes('flex min-w-0 gap-1 wrap-anywhere', fixedHeight ? 'flex-col items-start' : 'flex-wrap items-center')}>
          <span className={classes(fixedHeight && (product.to_check ? 'line-clamp-1' : 'line-clamp-2'))}>{product.label}</span>
          {quantity !== null && <span>{quantity}</span>}
          {product.to_check && <span className="pastille bg-jaune-pale py-0 text-pastille">{texts.toCheck}</span>}
        </span>
      </button>
    </li>
  )
}

/** Une étagère et son titre, qui nomme sa liste. */
function Shelf({ title, className, children }: { title: string; className?: string; children: ReactNode }) {
  const id = useId()
  return (
    <section className="flex flex-col gap-1.5">
      <h2 id={id} className="font-titre text-texte">
        {title}
      </h2>
      <ul aria-labelledby={id} className={className}>
        {children}
      </ul>
    </section>
  )
}

/** « **Rien au congélateur.** » : un coin vide le dit (§ 8). */
function EmptyPlace({ place }: { place: Place }) {
  return (
    <p className="py-6 text-center text-texte">
      <strong>{texts.emptyPlace[place]}</strong>
    </p>
  )
}

/** Le frigo ouvert (capture 34) : les plats en vignettes, une clayette de verre, les produits en étiquettes, puis le bac. */
export function FridgeShelves({ place, today, opening }: { place: ColdPlace; today: string; opening: DishOpening }) {
  const empty = place.dishes.length === 0 && place.products.length === 0
  return (
    <div className="flex flex-col gap-2 rounded-[22px] border-[length:var(--trait-fin)] border-encre bg-[radial-gradient(ellipse_at_50%_-8%,var(--color-papier),var(--color-creme)_48%,var(--color-jaune-pale))] p-3">
      {empty ? (
        <EmptyPlace place="fridge" />
      ) : (
        <>
          {place.dishes.length > 0 && (
            <Shelf title={texts.dishes} className="grid grid-cols-2 gap-2.5">
              {place.dishes.map((dish) => (
                <DishCard key={dish.dish_id} dish={dish} today={today} layout="tile" opening={opening} />
              ))}
            </Shelf>
          )}
          {place.dishes.length > 0 && place.products.length > 0 && <Glass />}
          {place.products.length > 0 && (
            <Shelf title={texts.products} className="flex flex-wrap gap-1.5">
              {place.products.map((product) => (
                <ProductLabel
                  key={product.product_id}
                  product={product}
                  onOpen={opening.onOpenProduct}
                  className="rounded-[10px] border-[length:var(--trait-fin)] border-encre bg-papier px-2 py-1 text-note font-extrabold shadow-[0_2px_0_var(--color-encre)]"
                />
              ))}
            </Shelf>
          )}
        </>
      )}
      <Glass />
      <div aria-hidden="true" className="relative h-14 rounded-[14px] border-[length:var(--trait-fin)] border-encre bg-menthe-pale">
        <span className="absolute top-2.5 left-1/2 h-2.5 w-18 -translate-x-1/2 rounded-full border-[length:var(--trait-fin)] border-encre bg-papier" />
      </div>
    </div>
  )
}

function Glass() {
  return <span aria-hidden="true" className="block h-2.5 rounded-full border-[length:var(--trait-fin)] border-encre bg-[linear-gradient(var(--color-papier),var(--color-lilas-pale))]" />
}

// Le givre du tiroir : des festons blancs en haut et en bas, dessinés par des dégradés (prototype `.givre`).
const FROST = 'bg-[radial-gradient(circle_at_11px_0,var(--color-papier)_0_10px,transparent_10.5px)] bg-size-[22px_24px] bg-repeat-x'

/** Le congélateur (capture 35) : un tiroir givré, son nom sur la façade, une carte par plat. */
export function FreezerDrawer({ place, today, opening }: { place: ColdPlace; today: string; opening: DishOpening }) {
  return (
    <div className="relative overflow-hidden rounded-bloc border-[length:var(--trait)] border-encre bg-lilas-pale shadow-dur">
      <p aria-hidden="true" className="flex h-12 items-center justify-center border-b-[length:var(--trait)] border-encre bg-ciel-clair font-titre text-titre-s">
        {texts.place.freezer}
      </p>
      <div aria-hidden="true" className={classes('h-6', FROST)} />
      <div className="flex flex-col gap-2.5 px-3 pb-8">
        {place.dishes.length === 0 && place.products.length === 0 ? (
          <EmptyPlace place="freezer" />
        ) : (
          <>
            {place.dishes.length > 0 && (
              <Shelf title={texts.dishes} className="flex flex-col gap-2.5">
                {place.dishes.map((dish) => (
                  <DishCard key={dish.dish_id} dish={dish} today={today} layout="row" opening={opening} />
                ))}
              </Shelf>
            )}
            {place.products.length > 0 && (
              <Shelf title={texts.products} className="flex flex-wrap gap-1.5">
                {place.products.map((product) => (
                  <ProductLabel
                    key={product.product_id}
                    product={product}
                    onOpen={opening.onOpenProduct}
                    className="rounded-[10px] border-[length:var(--trait-fin)] border-encre bg-papier px-2 py-1 text-note font-extrabold shadow-[0_2px_0_var(--color-encre)]"
                  />
                ))}
              </Shelf>
            )}
          </>
        )}
      </div>
      <div aria-hidden="true" className={classes('absolute inset-x-0 bottom-0 h-6 rotate-180', FROST)} />
    </div>
  )
}

// Les planches du placard : sous chaque rangée d'étiquettes (5,5 rem, puis 1,5 rem d'écart), une planche bordée d'encre.
const PLANKS =
  'bg-[repeating-linear-gradient(180deg,transparent_0_5.75rem,var(--color-encre)_5.75rem_6rem,var(--color-jaune-pale)_6rem_6.75rem,var(--color-encre)_6.75rem_7rem)]'

// Trois colonnes d'étiquettes au plus, chacune assez large pour « 5 tranches » : c'est la largeur du placard qui compte, et non
// celle de l'écran (sur PC, le placard n'est qu'une des trois colonnes du frigo).
const PANTRY_COLUMNS = 'grid-cols-[repeat(auto-fill,minmax(max(min(7rem,100%),calc((100%_-_1.5rem)/3)),1fr))]'

/** Le placard (capture 36) : des planches de bois clair, une étiquette par produit, penchées tour à tour. */
export function PantryShelves({ products, onOpenProduct }: { products: readonly Product[]; onOpenProduct: (product: Product) => void }) {
  return (
    <div className="rounded-bloc border-[length:var(--trait)] border-encre bg-creme p-4 shadow-dur">
      {products.length === 0 ? (
        <EmptyPlace place="pantry" />
      ) : (
        <Shelf title={texts.products} className={classes('mt-3 grid gap-x-3 gap-y-6 pb-6', PANTRY_COLUMNS, PLANKS)}>
          {products.map((product, index) => (
            <ProductLabel
              key={product.product_id}
              product={product}
              onOpen={onOpenProduct}
              fixedHeight
              className={classes(
                'relative h-22 w-full rounded-[12px] border-[length:var(--trait-fin)] border-encre bg-papier px-2.5 pt-3.5 font-titre text-tampon leading-tight shadow-[0_4px_0_var(--color-encre)]',
                "before:absolute before:-top-2.5 before:left-1/2 before:h-4 before:w-11 before:-translate-x-1/2 before:rounded-[3px] before:border-2 before:border-encre before:bg-jaune/85 before:content-['']",
                index % 2 === 0 ? '-rotate-2' : 'rotate-2',
              )}
            />
          ))}
        </Shelf>
      )}
    </div>
  )
}
