import { useQuery, useSuspenseInfiniteQuery, useSuspenseQuery } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { allHabitsOptions } from '../../api/ressources/all-habits'
import { factsOptions } from '../../api/ressources/assistant-facts'
import { isKnownGenre, rememberedGenreOptions, rememberedOptions, type RememberedGenre, type RememberedItem } from '../../api/ressources/remembered'
import { useAnnonce } from '../../etats/useAnnonce'
import { composants } from '../../textes/composants'
import { settings } from '../../textes/settings'
import { shopping } from '../../textes/shopping'
import { ABOVE_POPOTE } from '../../today/popote-clearance'
import { Bubble } from '../../ui/Bubble'
import { Button } from '../../ui/Button'
import { Croix } from '../../ui/icones'
import { Pot } from '../../ui/Pot'
import { Screen } from '../../ui/Screen'
import { SUBJECT_SCREEN } from '../SettingsSubject'
import { AboutYou, FactList } from './AboutYou'
import { useAboutYouWriter } from './useAboutYouWriter'
import { lineKey, useForgetting, type ForgetRequest, type Line } from './useForgetting'

const textes = settings.remembered

// L'API rend les rayons par leur code. Un rayon qu'elle aurait ajouté depuis cette version de l'écran n'a pas de nom ici : il est tu
// plutôt que dit par son code.
const AISLE_NAMES: ReadonlyMap<string, string> = new Map(Object.entries(shopping.aisles))

// Les choses retenues sont écrites par le foyer (un nom de produit, un magasin) : du texte, jamais du HTML.
function lineOf(item: RememberedItem): string {
  switch (item.genre) {
    case 'unit_weight':
      return textes.unitWeight(item.food_name, item.unit, item.grams)
    // Le mot sous sa forme comparable, la seule que l'API garde : « creme » plutôt que « crème ».
    case 'ingredient_word':
      return textes.ingredientWord(item.term, item.food_name)
    case 'aisle_order':
      return textes.aisleOrder(
        item.store_name,
        item.aisles.flatMap((aisle) => AISLE_NAMES.get(aisle) ?? []),
      )
    case 'step_duration':
      return textes.stepDurations
  }
}

type Forgetting = ReturnType<typeof useForgetting>

/**
 * « Ce que j'ai retenu » (spec § 7) : ce que Popote a appris de vous, genre par genre, chaque ligne avec sa croix, et les faits du foyer ;
 * puis « De toi », ce qu'il sait de la personne seule. Les faits et les habitudes se lisent sans retenir l'écran.
 */
export function RememberedScreen() {
  const { data: summary } = useSuspenseQuery(rememberedOptions)
  const facts = useQuery(factsOptions)
  const habits = useQuery(allHabitsOptions)
  const forgetting = useForgetting()
  const writer = useAboutYouWriter()
  const [said, setSaid] = useState('')
  const { title, refusal, offer, undo, undoing, undoButton } = forgetting
  const announcement = useAnnonce(forgetting.spoken)
  const aboutYouAnnouncement = useAnnonce(said)
  const householdId = useId()
  const genres = summary.genres.filter((one): one is typeof one & { genre: RememberedGenre } => isKnownGenre(one.genre))
  const householdFacts = facts.data?.filter((fact) => fact.scope === 'foyer') ?? []
  const fromYouAll = genres.length > 0 || householdFacts.length > 0
  const nothingAboutYou = facts.data?.length === 0 && habits.data?.length === 0

  return (
    <Screen className={SUBJECT_SCREEN}>
      <h1 ref={title} tabIndex={-1} className="titre text-titre-m">
        {textes.title}
      </h1>
      <div className="flex items-center gap-2">
        <Pot etat="repos" className="size-21 shrink-0" />
        <Bubble className="min-w-0 flex-auto text-texte">
          {fromYouAll ? (
            <>
              <strong>{textes.intro.strong}</strong> {textes.intro.after}
            </>
          ) : nothingAboutYou ? (
            <strong>{textes.nothing}</strong>
          ) : (
            <>
              <strong>{textes.aboutYou.intro.strong}</strong> {textes.aboutYou.intro.after}
            </>
          )}
        </Bubble>
      </div>
      {fromYouAll && (
        <section aria-labelledby={householdId} className="flex flex-col gap-4">
          <h2 id={householdId} className="titre text-titre-s">
            {textes.household}
          </h2>
          {genres.map(({ genre, can_forget_all: canForgetAll }) =>
            genre === 'step_duration' ? (
              <StepDurationsLine key={genre} forgetting={forgetting} />
            ) : (
              <GenreLines key={genre} genre={genre} canForgetAll={canForgetAll} forgetting={forgetting} />
            ),
          )}
          <FactList title={textes.aboutYou.householdFacts} facts={householdFacts} fallback={title} writer={writer} announce={setSaid} />
        </section>
      )}
      <AboutYou facts={facts} habits={habits} withIntro={fromYouAll} writer={writer} announce={setSaid} />
      {/* Au-dessus de la barre de Popote : sur une longue liste, « Annuler » reste sous les yeux. */}
      <div className={`sticky ${ABOVE_POPOTE} flex flex-col gap-2 empty:hidden`}>
        {refusal !== null && (
          <p role="alert" className="bloc px-3 py-2.5 text-note text-erreur">
            {refusal}
          </p>
        )}
        {offer && (
          <div className="bloc flex items-center justify-between gap-2 px-3 py-2">
            <p>
              <strong>{textes.forgotten.strong}</strong> {textes.forgotten.after}
            </p>
            <Button ref={undoButton} variant="blanc" size="petit" busy={undoing} onClick={undo}>
              {composants.annuler}
            </Button>
          </div>
        )}
      </div>
      <output className="sr-seul">{announcement}</output>
      <output className="sr-seul">{aboutYouAnnouncement}</output>
    </Screen>
  )
}

/** La ligne suivante, sinon la précédente, sinon le titre : là où va le focus quand la ligne `index` s'en va. */
function neighbourOf(genre: RememberedGenre, items: readonly RememberedItem[], index: number): Line {
  const neighbour = items[index + 1] ?? items[index - 1]
  return neighbour === undefined ? null : { genre, itemId: neighbour.id }
}

/** Les lignes d'un genre, chacune avec sa croix, et « Tout oublier » quand l'API le permet. */
function GenreLines({ genre, canForgetAll, forgetting }: { genre: Exclude<RememberedGenre, 'step_duration'>; canForgetAll: boolean; forgetting: Forgetting }) {
  const headingId = useId()
  const { data, hasNextPage, isFetchingNextPage, fetchNextPage } = useSuspenseInfiniteQuery(rememberedGenreOptions(genre))
  const items = data.pages.flatMap((page) => page.items)
  const genreTitle = textes.genres[genre]
  const inFlight = forgetting.forgetting
  const forgettingAll = inFlight?.genre === genre && inFlight.itemId === null
  const held = inFlight !== undefined || forgetting.undoing
  const first = items[0]

  const forget = (request: Pick<ForgetRequest, 'itemId' | 'focusAfter' | 'focusOnUndo'>) => forgetting.forget({ genre, ...request })

  return (
    <div className="bloc flex flex-col gap-2 px-3 pt-2.5 pb-3">
      <div className="flex items-center justify-between gap-2">
        <h3 id={headingId} className="titre text-titre-s">
          {genreTitle}
        </h3>
        {canForgetAll && first !== undefined && (
          <Button
            variant="blanc"
            size="petit"
            aria-label={textes.forgetAllOf(genreTitle)}
            busy={forgettingAll}
            pause={held && !forgettingAll}
            onClick={() => forget({ itemId: null, focusAfter: null, focusOnUndo: { genre, itemId: first.id } })}
          >
            {textes.forgetAll}
          </Button>
        )}
      </div>
      <ul aria-labelledby={headingId} className="flex flex-col gap-1.5">
        {items.map((item, index) => {
          const line = lineOf(item)
          const busy = inFlight?.genre === genre && (inFlight.itemId === item.id || inFlight.itemId === null)
          return (
            <li key={item.id} className="flex items-center justify-between gap-2">
              <span className="min-w-0 break-words">{line}</span>
              <Button
                ref={forgetting.crossRef(lineKey(genre, item.id))}
                variant="blanc"
                size="petit"
                aria-label={textes.forget(line)}
                busy={busy}
                pause={held && !busy}
                className="size-11.5 shrink-0 p-0"
                onClick={() => forget({ itemId: item.id, focusAfter: neighbourOf(genre, items, index), focusOnUndo: { genre, itemId: item.id } })}
              >
                <Croix />
              </Button>
            </li>
          )
        })}
      </ul>
      {hasNextPage && (
        <Button variant="blanc" size="petit" className="self-start" busy={isFetchingNextPage} onClick={() => void fetchNextPage()}>
          {textes.more}
        </Button>
      )}
    </div>
  )
}

/** Les durées des gestes : une seule ligne, « Vos durées en cuisine », qui s'oublie d'un coup. */
function StepDurationsLine({ forgetting }: { forgetting: Forgetting }) {
  const { data } = useSuspenseInfiniteQuery(rememberedGenreOptions('step_duration'))
  const inFlight = forgetting.forgetting
  const held = inFlight !== undefined || forgetting.undoing
  return (
    <ul className="bloc flex flex-col px-3 py-2">
      {data.pages
        .flatMap((page) => page.items)
        .map((item) => {
          const busy = inFlight?.genre === 'step_duration'
          return (
            <li key={item.id} className="flex items-center justify-between gap-2">
              <span className="min-w-0 break-words">{textes.stepDurations}</span>
              <Button
                ref={forgetting.crossRef(lineKey('step_duration', item.id))}
                variant="blanc"
                size="petit"
                aria-label={textes.forgetAllOf(textes.stepDurations)}
                busy={busy}
                pause={held && !busy}
                onClick={() =>
                  forgetting.forget({ genre: 'step_duration', itemId: item.id, focusAfter: null, focusOnUndo: { genre: 'step_duration', itemId: item.id } })
                }
              >
                {textes.forgetAll}
              </Button>
            </li>
          )
        })}
    </ul>
  )
}
