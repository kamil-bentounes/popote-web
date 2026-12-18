import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import { CONFIRM, dressingOptions, weighDish, WEIGHT_G, type DressedRecipe, type DressingChange } from '../api/ressources/cooking-dressing'
import type { MembreDuFoyer } from '../api/ressources/foyer'
import { delaiDeReprise, optionsEcriture } from '../api/reprises'
import { StrongPhrase } from '../budget/StrongPhrase'
import { formatQuantity } from '../recipes/format'
import { kitchen } from '../textes/kitchen'
import { plan as planTexts } from '../textes/plan'
import { recipes as recipeTexts } from '../textes/recipes'
import { Block } from '../ui/Block'
import { Button } from '../ui/Button'
import { Field } from '../ui/Field'
import { useFocusFirstInvalid } from '../ui/useFocusFirstInvalid'
import { DressingSplitSheet } from './DressingSplitSheet'
import { memberName } from './phrases'

const texts = kitchen.dressing
const grams = (weight: number) => formatQuantity(weight, 'g')
// Un nombre entier de grammes ; les milliers se séparent d'une espace, simple, insécable ou fine, comme l'appli
// les écrit elle-même (« de 1 à 50 000 »).
const WHOLE_GRAMS = /^(?:\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d+)$/

/** Ce que la bulle dit après un geste sur une carte : le plat pesé, le dressage changé par l'autre, ou l'écriture qui n'est pas partie. */
export type DressingEvent = 'weighed' | 'outdated' | 'failed'

interface DressingCardProps {
  id: string
  recipe: DressedRecipe
  /** La version du dressage lu, sur laquelle part un changement. */
  version: number
  /** Le foyer, dans son ordre ; vide tant qu'il ne s'est pas lu. */
  members: readonly MembreDuFoyer[]
  /** Un changement du dressage est en route : un autre, sur la même version, serait refusé. */
  changing: boolean
  onChange: (change: DressingChange, version: number) => void
  onEvent: (event: DressingEvent) => void
}

/**
 * Une recette cuite (§ 12.1) : ses barquettes, ce que chacun y met et le poids de chacune, estimé ou pesé. Les poids de chacun sont
 * l'exception assumée de cet écran ; l'objectif qui les fait n'y paraît jamais, « selon vos objectifs » en est la seule mention.
 */
export function DressingCard({ id, recipe, version, members, changing, onChange, onEvent }: DressingCardProps) {
  const heading = useId()
  const [weighing, setWeighing] = useState(false)
  const [splitting, setSplitting] = useState(false)
  // Chaque ouverture de la feuille repart du partage lu.
  const [round, setRound] = useState(0)
  const weighButton = useRef<HTMLButtonElement>(null)
  const { containers, diagnosis, complement } = recipe
  const title = recipe.title ?? recipeTexts.untitled
  const change = members.length > 1 ? texts.changeSplit : texts.changeCount

  const nameOf = (personId: string) => {
    const member = members.find((candidate) => candidate.id === personId)
    return member === undefined ? planTexts.timeline.someone : memberName(member)
  }
  const shares = recipe.shares.flatMap(({ person_id, grams: weights }) =>
    weights.length > 0 ? [texts.share(nameOf(person_id), weightsOf(weights))] : [],
  )
  // Des valeurs inconnues ont leur propre ligne (`valuesUnknown`) : elles ne disent pas « parts égales » deux fois. Un partage posé à la
  // main non plus : « parts égales » se lirait comme le partage, que les comptes de chacun disent déjà.
  const basis = recipe.by_goals ? [texts.byGoals] : recipe.values_unknown || recipe.split !== null ? [] : [texts.equalShares]
  const labels = [...basis, recipe.weighed_g === null ? texts.estimated : texts.weighed]

  return (
    <Block as="section" aria-labelledby={heading} className="flex flex-col gap-3 px-5 py-4 text-texte">
      <h2 id={heading} className="titre text-titre-s">
        {texts.card(title, containers)}
      </h2>
      <p>{shares.length > 0 ? [...shares, ...labels].join(' · ') : texts.toWeigh}</p>
      {recipe.values_unknown && <p>{recipe.split === null ? texts.valuesUnknown : texts.valuesUnknownSplit}</p>}
      {diagnosis !== null && (
        <div className="flex flex-wrap items-center gap-2.5">
          <p>
            <StrongPhrase
              phrase={
                diagnosis.kind === 'light' ? texts.light(diagnosis.proposed_count, containers) : texts.heavy(diagnosis.proposed_count)
              }
            />
          </p>
          <Button
            size="petit"
            variant="blanc"
            busy={changing}
            onClick={() => onChange({ recipe_id: recipe.recipe_id, containers: diagnosis.proposed_count, split: null }, version)}
          >
            {texts.yes}
          </Button>
        </div>
      )}
      {complement !== null && <p>{texts.complement(grams(complement.grams))}</p>}
      {weighing && (
        <DishWeighing
          id={id}
          recipeId={recipe.recipe_id}
          title={title}
          onWeighed={() => {
            setWeighing(false)
            weighButton.current?.focus()
            onEvent('weighed')
          }}
          onFailed={() => onEvent('failed')}
        />
      )}
      <div className="flex flex-wrap gap-2.5">
        <Button
          ref={weighButton}
          size="petit"
          variant="blanc"
          aria-label={texts.ofDish(texts.weigh, title)}
          aria-expanded={weighing}
          onClick={() => setWeighing(!weighing)}
        >
          {texts.weigh}
        </Button>
        {members.length > 0 && (
          <Button
            size="petit"
            variant="blanc"
            busy={changing}
            aria-label={texts.ofDish(change, title)}
            onClick={() => {
              setRound(round + 1)
              setSplitting(true)
            }}
          >
            {change}
          </Button>
        )}
      </div>
      <DressingSplitSheet
        key={round}
        open={splitting}
        onClose={() => setSplitting(false)}
        recipe={recipe}
        version={version}
        members={members}
        onChange={(change, openedOn) => {
          setSplitting(false)
          onChange(change, openedOn)
        }}
      />
    </Block>
  )
}

/** « 2 × 310 g », « 255 g » ; « 266 g + 268 g », « 10 × 36 g + 29 × 35 g » quand le gramme de reste rend des barquettes inégales. */
function weightsOf(weights: readonly number[]): string {
  const counts = new Map<number, number>()
  for (const weight of weights) counts.set(weight, (counts.get(weight) ?? 0) + 1)
  return [...counts].map(([weight, count]) => texts.same(count, grams(weight))).join(' + ')
}

interface DishWeighingProps {
  id: string
  recipeId: string
  title: string
  onWeighed: () => void
  onFailed: () => void
}

/**
 * « Peser le plat » : le plat entier, cuit, sans son récipient. Un poids loin de l'estimation (moins de la moitié, plus du double) se
 * confirme avant d'être posé : une tare oubliée ou un zéro de trop changerait toutes les barquettes.
 */
function DishWeighing({ id, recipeId, title, onWeighed, onFailed }: DishWeighingProps) {
  const queryClient = useQueryClient()
  const [typed, setTyped] = useState('')
  const [invalid, setInvalid] = useState(false)
  const [unlikely, setUnlikely] = useState<number | null>(null)
  const field = useRef<HTMLInputElement>(null)
  const question = useRef<HTMLParagraphElement>(null)
  const { form, refused } = useFocusFirstInvalid<HTMLFormElement>()
  // La clé d'une pesée qui n'est pas partie resservira à la même pesée : l'API ne la pose qu'une fois.
  const sent = useRef<{ body: string; key: CleIdempotence } | null>(null)

  useEffect(() => field.current?.focus(), [])
  useEffect(() => {
    if (unlikely !== null) question.current?.focus()
  }, [unlikely])

  const weigh = useMutation({
    ...optionsEcriture(({ cle, weight, confirmed }: { cle: CleIdempotence; weight: number; confirmed: boolean }) =>
      weighDish(id, recipeId, weight, confirmed, cle),
    ),
    retryDelay: delaiDeReprise,
    onSuccess: async (answer, { weight }) => {
      if (answer === CONFIRM) return setUnlikely(weight)
      await queryClient.invalidateQueries({ queryKey: dressingOptions(id).queryKey })
      onWeighed()
    },
    onError: onFailed,
  })

  const send = (weight: number, confirmed: boolean) => {
    const body = JSON.stringify({ weight, confirmed })
    if (sent.current?.body !== body) sent.current = { body, key: nouvelleCle() }
    weigh.mutate({ cle: sent.current.key, weight, confirmed })
  }
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const written = typed.trim()
    const weight = Number(written.replace(/\D/g, ''))
    if (!WHOLE_GRAMS.test(written) || weight < WEIGHT_G.min || weight > WEIGHT_G.max) {
      setInvalid(true)
      return refused()
    }
    setInvalid(false)
    send(weight, false)
  }

  return (
    <form ref={form} noValidate onSubmit={submit} className="flex flex-col gap-3">
      <Field
        ref={field}
        label={texts.weight(title)}
        aide={texts.weightHelp}
        autoComplete="off"
        inputMode="numeric"
        value={typed}
        erreur={invalid ? texts.weightBounds(formatQuantity(WEIGHT_G.max, null)) : undefined}
        onChange={(event) => {
          setTyped(event.target.value)
          setUnlikely(null)
        }}
      />
      {unlikely === null ? (
        <Button type="submit" busy={weigh.isPending}>
          {texts.send}
        </Button>
      ) : (
        <div className="flex flex-wrap items-center gap-2.5">
          <p ref={question} tabIndex={-1}>
            <StrongPhrase phrase={texts.unlikely(grams(unlikely))} />
          </p>
          <Button variant="jaune" busy={weigh.isPending} onClick={() => send(unlikely, true)}>
            {texts.yes}
          </Button>
          <Button
            variant="blanc"
            onClick={() => {
              setUnlikely(null)
              field.current?.focus()
            }}
          >
            {texts.correct}
          </Button>
        </div>
      )}
    </form>
  )
}
