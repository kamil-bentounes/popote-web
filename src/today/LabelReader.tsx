import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { ErreurApi, estRefus, TropDeDemandes } from '../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import { assistantLimitOptions, readLabel, type LabelReading } from '../api/ressources/assistant'
import { foodsOptions, learnFood, type NewFood } from '../api/ressources/foods'
import { delaiDeReprise, optionsEcriture } from '../api/reprises'
import { StrongPhrase } from '../budget/StrongPhrase'
import { dureeLisible } from '../etats/duree-lisible'
import type { Phrase } from '../textes/budget'
import { today as texts } from '../textes/today'
import { Button } from '../ui/Button'
import { Field } from '../ui/Field'
import { focusOnMount } from '../ui/focusOnMount'
import { fitPhoto } from './label-photo'
import { NumberField } from './NumberField'

const words = texts.popote.recap.label

// Le recto et le verso d'un même emballage, et une photo de près du tableau : l'API n'en lit pas plus.
const MAX_PHOTOS = 3
const PHOTO_TYPES = 'image/jpeg,image/png,image/webp'
const UNREADABLE_CODES: ReadonlySet<string> = new Set(['lecture_illisible', 'etiquette_illisible'])

type Stage = { kind: 'idle' } | { kind: 'reading' } | { kind: 'read'; reading: LabelReading } | { kind: 'failed'; phrase: Phrase }

/** Une photo que le navigateur ne sait pas réduire au poids que l'API lit. */
class UnreadablePhoto extends Error {}

interface LabelReaderProps {
  /** Le nom de la ligne : le produit est appris sous ce nom, celui que la personne dit, pour que Popote le reconnaisse ensuite. */
  food: string
  /** Popote demande les valeurs : « Les dire » est proposé d'emblée. */
  asksValues: boolean
  /** Le récapitulatif écrit : rien ne part en même temps. */
  paused: boolean
  onSay: () => void
  onLearned: () => void
}

/**
 * « Photo de l'étiquette » (spec § 5.4, § 5.6, § 8) : une à trois photos, lues par l'API ; les valeurs lues restent modifiables, et
 * « Enregistrer » apprend le produit au foyer. Ce que l'étiquette dit (son nom, son unité) n'est qu'une donnée, affichée comme du
 * texte et jamais suivie : le produit garde le nom de la ligne.
 */
export function LabelReader({ food, asksValues, paused, onSay, onLearned }: LabelReaderProps) {
  const queryClient = useQueryClient()
  const picker = useRef<HTMLInputElement>(null)
  const [stage, setStage] = useState<Stage>({ kind: 'idle' })
  // Reprises depuis les valeurs lues : leur « Reprendre la photo » part avec elles, le focus va au bouton qui le remplace.
  const [retaken, setRetaken] = useState(false)

  const reading = useMutation<LabelReading, Error, File[]>({
    mutationFn: async (photos) => {
      const fitted = await Promise.all(
        photos.map((photo) =>
          fitPhoto(photo).catch((cause: unknown) => {
            throw new UnreadablePhoto('photo trop lourde, que le navigateur ne sait pas réduire', { cause })
          }),
        ),
      )
      return readLabel(fitted)
    },
    onSuccess: (read) => setStage({ kind: 'read', reading: read }),
    onError: (error) => {
      if (error instanceof ErreurApi && (error.code === 'popote_au_repos' || error.code === 'limite_assistant')) {
        void queryClient.invalidateQueries({ queryKey: assistantLimitOptions.queryKey })
      }
      setStage({ kind: 'failed', phrase: readingFailure(error) })
    },
  })

  function picked(event: ChangeEvent<HTMLInputElement>) {
    const photos = [...(event.target.files ?? [])]
    // Vidé, le même fichier choisi de nouveau se relit.
    event.target.value = ''
    if (photos.length === 0) return
    setRetaken(stage.kind === 'read')
    if (photos.length > MAX_PHOTOS) {
      setStage({ kind: 'failed', phrase: words.tooMany })
      return
    }
    setStage({ kind: 'reading' })
    reading.mutate(photos)
  }

  const choose = () => picker.current?.click()
  const busy = stage.kind === 'reading'

  return (
    <div className="mt-1.5 flex flex-col gap-2">
      <input ref={picker} type="file" accept={PHOTO_TYPES} multiple tabIndex={-1} aria-hidden className="sr-seul" onChange={picked} />
      {stage.kind === 'read' ? (
        <ReadValues key={JSON.stringify(stage.reading)} food={food} reading={stage.reading} paused={paused} saveText={words.save} onRetake={choose} onLearned={onLearned} />
      ) : (
        <>
          <output className="block empty:hidden">
            {stage.kind === 'reading' && words.reading}
            {stage.kind === 'failed' && <StrongPhrase phrase={stage.phrase} />}
          </output>
          <span className="flex flex-wrap gap-2">
            <Button ref={retaken ? focusOnMount : undefined} size="petit" variant="blanc" busy={busy} pause={paused} onClick={choose}>
              {stage.kind === 'failed' ? words.retake : words.take}
            </Button>
            {(asksValues || stage.kind === 'failed') && (
              <Button size="petit" variant="blanc" pause={paused || busy} onClick={onSay}>
                {words.say}
              </Button>
            )}
          </span>
        </>
      )}
    </div>
  )
}

function readingFailure(error: Error): Phrase {
  if (error instanceof UnreadablePhoto) return words.unreadable
  if (error instanceof TropDeDemandes && error.code === 'trop_de_requetes') return words.tooFast(dureeLisible(error.retryApresS))
  if (error instanceof ErreurApi && (error.code === 'popote_au_repos' || error.code === 'limite_assistant')) return words.resting
  if (error instanceof ErreurApi && (error.status === 413 || error.status === 415 || UNREADABLE_CODES.has(error.code ?? ''))) return words.unreadable
  return words.failed
}

interface Draft {
  kcal: string
  protein: string
  portion: string
}

const shown = (value: number | null) => (value === null ? '' : String(value))
// L'API garde les valeurs d'un produit au dixième.
const tenth = (text: string) => Math.round(Number(text) * 10) / 10

/** Le produit tel que l'API l'apprend, sans son identifiant : deux envois du même contenu sont le même produit. */
export type LearnedFood = Omit<NewFood, 'id'>

interface ReadValuesProps {
  /** Le nom sous lequel le produit s'apprend ; `null` : la personne l'écrit, à partir du nom lu, qui n'est qu'une donnée. */
  food: string | null
  reading: LabelReading
  /** Un autre envoi est en cours (le récapitulatif écrit) : rien ne part en même temps. */
  paused: boolean
  /** Le bouton qui apprend le produit : « Enregistrer » dans un récapitulatif, « Garder » au frigo. */
  saveText: string
  onRetake: () => void
  onLearned: (food: LearnedFood) => void
}

/** Les valeurs lues sur l'étiquette, à relire et corriger ; le bouton apprend le produit au foyer, une seule fois par contenu. */
export function ReadValues({ food, reading, paused, saveText, onRetake, onLearned }: ReadValuesProps) {
  const queryClient = useQueryClient()
  const [name, setName] = useState(reading.name ?? '')
  const [nameMissing, setNameMissing] = useState(false)
  const [draft, setDraft] = useState<Draft>({ kcal: shown(reading.kcal), protein: shown(reading.protein_g), portion: shown(reading.portion_g) })
  const [notice, setNotice] = useState<Phrase | null>(null)
  const attempt = useRef<{ content: string; food: NewFood; cle: CleIdempotence } | null>(null)
  const first = useRef<HTMLInputElement>(null)
  const nameField = useRef<HTMLInputElement>(null)
  // Le nom qui s'écrit ne renomme pas les champs à chaque lettre : ils disent « ce produit ».
  const labelled = food ?? words.thisProduct
  const per = words.per(reading.basis, reading.unit)
  const perPortion = words.per('per_portion', reading.unit)
  // Le poids d'une portion se dit pour des valeurs par portion ; imprimé à côté de valeurs aux 100 g, il compte l'aliment à l'unité.
  const weighed = reading.basis === 'per_portion' || reading.portion_g !== null

  useEffect(() => (food === null ? nameField : first).current?.focus(), [food])

  const learned = (content: LearnedFood) => {
    void queryClient.invalidateQueries({ queryKey: foodsOptions.queryKey })
    onLearned(content)
  }

  const learning = useMutation({
    ...optionsEcriture(learnFood),
    retryDelay: delaiDeReprise,
    onSuccess: (_, { food: content }) => learned(content),
    onError: (error, { food: content }) => {
      // Appris entre-temps sous ce nom, par l'autre membre : le produit du foyer est celui-là.
      if (estRefus(error, 409, 'aliment_existe')) learned(content)
      else setNotice(error instanceof ErreurApi && error.status === 422 ? words.implausible : words.failed)
    },
  })

  function save(event: FormEvent) {
    event.preventDefault()
    if (learning.isPending) return
    const learnedName = food ?? name.trim()
    setNameMissing(learnedName === '')
    if (learnedName === '') {
      nameField.current?.focus()
      return
    }
    const portion = weighed && draft.portion !== '' ? tenth(draft.portion) : null
    const content: LearnedFood = {
      name: learnedName,
      basis: reading.basis,
      kcal: tenth(draft.kcal),
      protein_g: tenth(draft.protein),
      source: 'label',
      portion_g: portion,
      unit: portion === null ? null : reading.unit,
    }
    const key = JSON.stringify(content)
    // Le même contenu rejoue le même envoi, avec sa clé ; un contenu changé est un autre produit.
    if (attempt.current?.content !== key) attempt.current = { content: key, food: { id: crypto.randomUUID(), ...content }, cle: nouvelleCle() }
    setNotice(null)
    learning.mutate({ food: attempt.current.food, cle: attempt.current.cle })
  }

  const update = (change: Partial<Draft>) => setDraft((current) => ({ ...current, ...change }))

  return (
    <form onSubmit={save} className="flex flex-col gap-2">
      <span>
        <StrongPhrase phrase={words.read(reading.kcal, reading.protein_g, per)} />
      </span>
      {food === null && (
        <Field
          ref={nameField}
          label={words.name}
          autoComplete="off"
          maxLength={80}
          value={name}
          erreur={nameMissing ? words.nameMissing : undefined}
          onChange={(event) => setName(event.target.value)}
        />
      )}
      <span className="flex flex-wrap items-center gap-2">
        <NumberField ref={first} label={words.kcal(labelled, per)} unit="kcal" value={draft.kcal} min="0" required onChange={(kcal) => update({ kcal })} />
        <NumberField label={words.protein(labelled, per)} unit="g prot." value={draft.protein} min="0" required onChange={(protein) => update({ protein })} />
        {weighed && (
          <NumberField label={words.portion(labelled, perPortion)} unit="g" value={draft.portion} min="1" max="5000" required={reading.basis === 'per_portion'} onChange={(portion) => update({ portion })} />
        )}
      </span>
      <output className="block empty:hidden">{notice !== null && <StrongPhrase phrase={notice} />}</output>
      <span className="flex flex-wrap gap-2">
        <Button type="submit" size="petit" busy={learning.isPending} pause={paused}>
          {saveText}
        </Button>
        <Button size="petit" variant="blanc" pause={paused || learning.isPending} onClick={onRetake}>
          {words.retake}
        </Button>
      </span>
    </form>
  )
}
