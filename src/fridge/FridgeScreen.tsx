import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { useFridge, type Arrival, type FridgeView, type Product } from '../api/ressources/fridge'
import { StrongPhrase } from '../budget/StrongPhrase'
import { fridge as texts, type Place } from '../textes/fridge'
import { Bubble } from '../ui/Bubble'
import { Ground } from '../ui/Ground'
import { Fleche, Plus } from '../ui/icones'
import { Pot } from '../ui/Pot'
import { Screen } from '../ui/Screen'
import { Sun } from '../ui/Sun'
import { parisDay } from '../week/days'
import { Door } from './Door'
import { bubblePhrase, doorWord } from './phrases'
import { FreezerDrawer, FridgeShelves, PantryShelves, type DishOpening } from './Places'
import { panelId, PLACES, PlaceTabs, tabId } from './PlaceTabs'
import { ProductSheet } from './product/ProductSheet'

// Le soleil du frigo est menthe (§ 8) : le système n'a que ses soleils jaune, ciel et rose.
const MINT_SUN = 'bg-[repeating-conic-gradient(var(--color-menthe)_0_12deg,var(--color-menthe-pale)_12deg_24deg)]'

/**
 * Le frigo, en lecture (spec du monde Semaine et Frigo, § 8) : Popote et sa bulle, trois coins en onglets, la porte qui s'ouvre sur
 * le frigo. Tout vient de l'état que rend l'API, jusqu'à la date du jour : l'écran ne compte rien. Avant la réponse, il pose son décor
 * et des formes vides, sans un plat.
 */
export function FridgeScreen({ arrival }: { arrival: Arrival }) {
  const { data: view } = useFridge(arrival)
  const [selected, setSelected] = useState<Place>('fridge')
  // Un plat au frigo et au congélateur a une carte dans chaque coin : seule celle qu'on a touchée reprend le focus.
  const [opened, setOpened] = useState<{ place: Place; dishId: string } | null>(null)
  const [openedProduct, setOpenedProduct] = useState<{ place: Place; product: Product } | null>(null)

  // Le navigateur rend le focus au produit touché. Parti (fini, rangé ailleurs), le focus est perdu, ou resté dans la feuille fermée :
  // il va au même produit relu, sinon à l'onglet du coin.
  const leaveProduct = (place: Place, productId: string) => {
    setOpenedProduct(null)
    const focused = document.activeElement
    if (focused !== null && focused !== document.body && focused.closest('dialog') === null) return
    const panel = document.getElementById(panelId(place))
    const target = panel?.querySelector<HTMLElement>(`[data-product-id="${CSS.escape(productId)}"]`) ?? document.getElementById(tabId(place))
    target?.focus()
  }

  return (
    <Screen className="relative min-h-dvh overflow-hidden">
      <Sun className={MINT_SUN} />
      <Ground className="top-66" />
      <div className="mx-auto w-full max-w-180">
        <header className="relative z-10 flex items-center gap-2 px-4 pt-4">
          <Link to="/" aria-label={texts.backToHome} className="lien grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0 shadow-dur-petit">
            <Fleche className="size-5 rotate-180" />
          </Link>
          <h1 className="sr-seul">{texts.heading}</h1>
          <PlaceTabs selected={selected} onSelect={setSelected} />
          <Link
            to="/frigo/ajouter"
            search={true}
            state={{ fromFridge: true }}
            aria-label={texts.add.open}
            className="lien grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-jaune p-0 shadow-dur-petit"
          >
            <Plus className="size-5" />
          </Link>
        </header>
        <div className="relative z-10 flex min-h-30 items-center gap-2 px-4 pt-2">
          <Pot etat="repos" className="size-24 shrink-0" />
          <Bubble announce className="min-w-0 flex-auto text-texte">
            {view === undefined ? texts.loading : <StrongPhrase phrase={bubblePhrase(view)} />}
          </Bubble>
        </div>
        {/* Les trois coins restent montés, les autres cachés : la porte reste ouverte, et chaque onglet a son panneau. */}
        {PLACES.map((place) => (
          <section
            key={place}
            role="tabpanel"
            id={panelId(place)}
            aria-labelledby={tabId(place)}
            hidden={place !== selected}
            className="relative z-10 px-4 pt-3"
          >
            {view === undefined ? (
              <PlaceSkeleton />
            ) : (
              <PlaceContent
                place={place}
                view={view}
                opening={{
                  openedDishId: opened?.place === place ? opened.dishId : null,
                  onOpen: (dishId) => setOpened({ place, dishId }),
                  onOpenProduct: (product) => setOpenedProduct({ place, product }),
                }}
              />
            )}
          </section>
        ))}
        {openedProduct !== null && (
          <ProductSheet
            key={openedProduct.product.product_id}
            productId={openedProduct.product.product_id}
            label={openedProduct.product.label}
            onLeave={() => leaveProduct(openedProduct.place, openedProduct.product.product_id)}
          />
        )}
        <p className="relative z-10 flex justify-center px-4 py-6">
          <Link to="/semaine" className="bouton bouton--blanc">
            {texts.seeWeek}
          </Link>
        </p>
      </div>
    </Screen>
  )
}

function PlaceContent({ place, view, opening }: { place: Place; view: FridgeView; opening: DishOpening }) {
  const today = parisDay(view.server_now)
  switch (place) {
    case 'fridge': {
      const word = doorWord(view.door)
      return (
        <>
          <p className="sr-seul">{texts.doorSays(word)}</p>
          <div className="relative mx-auto max-w-80 rounded-[30px] border-[length:var(--trait)] border-encre bg-menthe p-3 shadow-dur">
            <FridgeShelves place={view.places.fridge} today={today} opening={opening} />
            <Door word={word} />
          </div>
        </>
      )
    }
    case 'freezer':
      return <FreezerDrawer place={view.places.freezer} today={today} opening={opening} />
    case 'pantry':
      return <PantryShelves products={view.places.pantry.products} onOpenProduct={opening.onOpenProduct} />
  }
}

/** La forme d'un coin, sans rien dedans : rien d'inventé avant que l'API réponde (§ 16). */
function PlaceSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-3">
      <div className="squelette h-40" />
      <div className="squelette h-20" />
    </div>
  )
}
