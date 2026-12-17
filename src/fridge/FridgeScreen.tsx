import { Link } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { useFridge, type Arrival, type FridgeView, type Product } from '../api/ressources/fridge'
import { StrongPhrase } from '../budget/StrongPhrase'
import { fridge as texts, type Place } from '../textes/fridge'
import { Bubble } from '../ui/Bubble'
import { Ground } from '../ui/Ground'
import { Fleche, Plus } from '../ui/icones'
import { Pot } from '../ui/Pot'
import { Screen } from '../ui/Screen'
import { Sun } from '../ui/Sun'
import { useWideScreen } from '../ui/useWideScreen'
import { classes } from '../ui/classes'
import { parisDay } from '../week/days'
import { BubbleActions, BubbleCatchUp, type CatchUpTarget } from './BubbleActions'
import { Door } from './Door'
import { bubblePhrase, doorWord, gesturePhrase } from './phrases'
import { FreezerDrawer, FridgeShelves, PantryShelves, type DishOpening } from './Places'
import { panelId, PlaceName, PLACES, PlaceTabs, tabId } from './PlaceTabs'
import { ProductSheet } from './product/ProductSheet'
import { useBubbleGesture } from './useBubbleGesture'
import { useReader } from './useReader'

// Le soleil du frigo est menthe (§ 8) : le système n'a que ses soleils jaune, ciel et rose.
const MINT_SUN = 'bg-[repeating-conic-gradient(var(--color-menthe)_0_12deg,var(--color-menthe-pale)_12deg_24deg)]'

const columnHeadingId = (place: Place) => `place-heading-${place}`

type Opener = { kind: 'dish'; place: Place; dishId: string } | { kind: 'add' }

/**
 * Le frigo (spec du monde Semaine et Frigo, § 8) : Popote, sa bulle et ses boutons, trois coins en onglets, la porte qui s'ouvre sur
 * le frigo ; sur PC, les trois coins ouverts côte à côte, chacun sous son titre (§ 12). Tout vient de l'état que rend l'API, jusqu'à
 * la date du jour : l'écran ne compte rien. Avant la réponse, il pose son décor et des formes vides, sans un plat.
 */
export function FridgeScreen({ arrival }: { arrival: Arrival }) {
  const { data: view } = useFridge(arrival)
  const wide = useWideScreen()
  const [selected, setSelected] = useState<Place>('fridge')
  // Ce qui a ouvert la dernière feuille à adresse (la fiche d'un plat, Ajouter) : la coque lui rend le focus au retour sur le frigo.
  // Un plat au frigo et au congélateur a une carte dans chaque coin : seule celle qu'on a touchée le reprend.
  const [opener, setOpener] = useState<Opener | null>(null)
  const [openedProduct, setOpenedProduct] = useState<{ place: Place; product: Product } | null>(null)
  const [catchUp, setCatchUp] = useState<{ target: CatchUpTarget; open: boolean } | null>(null)
  const bubble = useRef<HTMLParagraphElement>(null)
  const gesture = useBubbleGesture(() => bubble.current?.focus())
  const today = view === undefined ? null : parisDay(view.server_now)
  const reader = useReader(view?.bubble)

  // Le navigateur rend le focus au produit touché. Parti (fini, rangé ailleurs), le focus est perdu, ou resté dans la feuille fermée :
  // il va au même produit relu, sinon à l'onglet du coin (sur PC, à son titre).
  const leaveProduct = (place: Place, productId: string) => {
    setOpenedProduct(null)
    const focused = document.activeElement
    if (focused !== null && focused !== document.body && focused.closest('dialog') === null) return
    const panel = document.getElementById(panelId(place))
    const target =
      panel?.querySelector<HTMLElement>(`[data-product-id="${CSS.escape(productId)}"]`) ?? document.getElementById(wide ? columnHeadingId(place) : tabId(place))
    target?.focus()
  }

  return (
    <Screen className="relative min-h-dvh overflow-clip">
      <Sun className={MINT_SUN} />
      <Ground className="top-66" />
      <div className="mx-auto w-full max-w-180 min-[900px]:max-w-300">
        <header className="relative z-10 flex items-center gap-2 px-4 pt-4">
          <Link to="/" aria-label={texts.backToHome} className="lien grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0 shadow-dur-petit">
            <Fleche className="size-5 rotate-180" />
          </Link>
          <h1 className="sr-seul">{texts.heading}</h1>
          <Link
            to="/frigo/ajouter"
            search={true}
            state={{ fromFridge: true }}
            onClick={() => setOpener({ kind: 'add' })}
            data-focus-arrivee={opener?.kind === 'add' || undefined}
            aria-label={texts.add.open}
            className="lien ml-auto grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-jaune p-0 shadow-dur-petit"
          >
            <Plus className="size-5" />
          </Link>
        </header>
        {/* Sur leur propre ligne : entre le retour et le « + », « Congélateur » ne tiendrait pas sur un téléphone. */}
        {!wide && (
          <div className="relative z-10 px-4 pt-2">
            <PlaceTabs selected={selected} onSelect={setSelected} />
          </div>
        )}
        <div className="relative z-10 flex min-h-30 items-center gap-2 px-4 pt-2">
          <Pot etat="repos" className="size-24 shrink-0" />
          <div className="min-w-0 flex-auto">
            <Bubble ref={bubble} announce tabIndex={-1} className="text-texte">
              {view === undefined || today === null ? texts.loading : <StrongPhrase phrase={gesturePhrase(gesture, today) ?? bubblePhrase(view, reader)} />}
            </Bubble>
            {view !== undefined && today !== null && (
              <BubbleActions bubble={view.bubble} today={today} gesture={gesture} onCatchUp={(target) => setCatchUp({ target, open: true })} />
            )}
          </div>
        </div>
        {/* Les trois coins restent montés, les autres cachés : la porte reste ouverte, et chaque onglet a son panneau. Sur PC, sans
            onglets, chaque coin est une région nommée par son titre ; d'une forme à l'autre, rien ne se remonte. */}
        <div className={classes('relative z-10 px-4 pt-3', wide && 'grid grid-cols-3 items-start gap-3')}>
          {PLACES.map((place) => (
            <section
              key={place}
              id={panelId(place)}
              {...(wide ? { 'aria-labelledby': columnHeadingId(place) } : { role: 'tabpanel', 'aria-labelledby': tabId(place), hidden: place !== selected })}
              className="min-w-0"
            >
              {wide && (
                <h2 id={columnHeadingId(place)} tabIndex={-1} className="pastille mb-3 h-11.5 gap-1.5 bg-papier px-4 text-bouton font-extrabold shadow-dur-petit">
                  <PlaceName place={place} />
                </h2>
              )}
              {view === undefined ? (
                <PlaceSkeleton />
              ) : (
                <PlaceContent
                  place={place}
                  view={view}
                  opening={{
                    openedDishId: opener?.kind === 'dish' && opener.place === place ? opener.dishId : null,
                    onOpen: (dishId) => setOpener({ kind: 'dish', place, dishId }),
                    onOpenProduct: (product) => setOpenedProduct({ place, product }),
                  }}
                />
              )}
            </section>
          ))}
        </div>
        {openedProduct !== null && (
          <ProductSheet
            key={openedProduct.product.product_id}
            productId={openedProduct.product.product_id}
            label={openedProduct.product.label}
            onLeave={() => leaveProduct(openedProduct.place, openedProduct.product.product_id)}
          />
        )}
        {catchUp !== null && (
          <BubbleCatchUp
            target={catchUp.target}
            open={catchUp.open}
            onClose={() => setCatchUp({ ...catchUp, open: false })}
            // Noté, la bulle a changé et son « Oui » est parti : le focus va à la bulle, qui dit la suite.
            afterClose={() => {
              setCatchUp(null)
              bubble.current?.focus()
            }}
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
