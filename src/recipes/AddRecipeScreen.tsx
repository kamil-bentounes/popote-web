import { getRouteApi, Link, useRouter } from '@tanstack/react-router'
import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { TEXT_MAX, URL_MAX } from '../api/ressources/recipe-drafts'
import { addRecipe as texts, type Said } from '../textes/recipe-drafts'
import { SoonMark } from '../today/SoonMark'
import { usePopoteResting } from '../today/usePopoteView'
import { Bubble } from '../ui/Bubble'
import { Button } from '../ui/Button'
import { classes } from '../ui/classes'
import { Field } from '../ui/Field'
import { Fleche } from '../ui/icones'
import { LinkButton } from '../ui/LinkButton'
import { Pot } from '../ui/Pot'
import { Screen } from '../ui/Screen'
import { Sheet } from '../ui/Sheet'
import { Sun } from '../ui/Sun'
import { leaveSheet, useBackCloses } from '../ui/useBackCloses'
import { Dictation, NOTHING_DICTATED, type Dictated } from './Dictation'
import { RecipePhotos } from './RecipePhotos'
import { readableAddress, textRefusal, useManualDraft, useRecipeReading, type ReadingRequest } from './useRecipeReading'

const route = getRouteApi('/_connecte/recettes/ajouter')

const TILE =
  'relative flex h-28 items-end rounded-bloc border-[length:var(--trait)] border-encre px-3.5 py-3 text-left text-encre shadow-dur ' +
  'aria-disabled:opacity-60 disabled:opacity-60'

type Opened = 'text' | 'photo' | 'link' | 'dictation' | null

/**
 * « Ajouter une recette » (spec du monde Cuisiner, § 8.1) : coller un texte, prendre des photos, donner une page ou dicter, ce que
 * l'API lit dans un brouillon ; ou « L'écrire moi-même », sans modèle ni quota. Ce qui est collé, photographié ou dicté reste dans sa
 * feuille après un échec : le redonner rejoue la même lecture. « Invente-moi une recette » mène à l'invention.
 */
export function AddRecipeScreen() {
  const navigate = route.useNavigate()
  const router = useRouter()
  const toDraft = (id: string) =>
    void leaveSheet(router, 'addRecipe').then(() => navigate({ to: '/recettes/brouillon/$id', params: { id } }))
  const resting = usePopoteResting()
  const reading = useRecipeReading(toDraft, resting)
  const manual = useManualDraft(toDraft)
  const [opened, setOpened] = useState<Opened>(null)
  const [text, setText] = useState('')
  const [address, setAddress] = useState('')
  const [dictated, setDictated] = useState<Dictated>(NOTHING_DICTATED)
  const [photos, setPhotos] = useState<readonly Blob[]>([])
  const [given, setGiven] = useState<ReadingRequest['kind'] | null>(null)
  // Une seule entrée pour les quatre feuilles : « Coller un texte » ouvert depuis la dictée la remplace sans en ajouter.
  useBackCloses('addRecipe', opened !== null, () => setOpened(null))

  const read = (request: ReadingRequest) => {
    setOpened(null)
    setGiven(request.kind)
    reading.read(request)
  }
  // Une page qui publie sa recette se lit sans modèle : au repos, « Un lien » reste ouvert.
  const closed = (sheet: Exclude<Opened, null>) => reading.busy || (resting && sheet !== 'link')
  const open = (sheet: Exclude<Opened, null>) => {
    if (closed(sheet)) return
    // L'échec d'une autre façon de donner sa recette ne dit rien de celle qu'on ouvre : la bulle reprend son accueil.
    if (given !== sheet) reading.forget()
    setOpened(sheet)
  }
  const popote: Said | string = reading.busy
    ? texts.reading
    : (reading.failure ?? (manual.failure ?? (resting ? texts.resting : texts.hello)))

  return (
    <Screen className="relative min-h-dvh overflow-clip">
      <Sun variant="ciel" />
      <div className="relative z-10 mx-auto flex w-full max-w-200 flex-col gap-4 px-4 pt-4 pb-32">
        <header className="flex items-center gap-2">
          <Link
            to="/recettes"
            aria-label={texts.back}
            className="lien grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0 shadow-dur-petit"
          >
            <Fleche className="size-5 rotate-180" />
          </Link>
          <h1 className="pastille h-11 bg-papier px-3.25 text-texte shadow-dur-petit">{texts.heading}</h1>
        </header>
        <div className="flex min-h-30 items-center gap-2">
          <Pot etat={reading.busy ? 'reflexion' : reading.failure !== null || manual.failure !== null ? 'inquiet' : resting ? 'sommeil' : 'repos'} className="size-24 shrink-0" />
          <Bubble announce className="min-w-0 flex-auto text-texte">
            {typeof popote === 'string' ? (
              popote
            ) : (
              <>
                <strong>{popote.strong}</strong>
                {popote.after}
              </>
            )}
          </Bubble>
        </div>
        {/* Des photos que Popote n'a pas lues se reprennent dans leur feuille, où elles attendent (§ 8.1). */}
        {reading.failure !== null && given === 'photo' && !resting && (
          <Button variant="blanc" className="self-start" onClick={() => open('photo')}>
            {texts.again}
          </Button>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Tile tone="bg-jaune-pale" off={closed('text')} onClick={() => open('text')}>
            {texts.tiles.text}
          </Tile>
          <Tile tone="bg-menthe-pale" off={closed('photo')} onClick={() => open('photo')}>
            {texts.tiles.photo}
          </Tile>
          <Tile tone="bg-lilas-pale" off={closed('link')} onClick={() => open('link')}>
            {texts.tiles.link}
          </Tile>
          <Tile tone="bg-rose-pale" off={closed('dictation')} onClick={() => open('dictation')}>
            {texts.tiles.dictation}
          </Tile>
        </div>
        {/* Au repos, Popote n'invente plus : seule « L'écrire moi-même » reste, mise en avant. */}
        {resting ? (
          <Button busy={manual.busy} onClick={manual.open}>
            {texts.manual}
          </Button>
        ) : (
          <>
            <Link to="/recettes/inventer" className="bouton bouton--blanc">
              {texts.invent}
            </Link>
            <LinkButton className="self-center" aria-disabled={manual.busy || undefined} onClick={manual.open}>
              {texts.manual}
            </LinkButton>
          </>
        )}
      </div>

      <Sheet open={opened === 'text'} onClose={() => setOpened(null)} title={texts.text.title}>
        <TextForm text={text} change={setText} read={(pasted) => read({ kind: 'text', text: pasted })} />
      </Sheet>
      <Sheet open={opened === 'photo'} onClose={() => setOpened(null)} title={texts.photo.title}>
        <RecipePhotos photos={photos} change={setPhotos} read={(pages) => read({ kind: 'photo', photos: pages })} />
      </Sheet>
      <Sheet open={opened === 'link'} onClose={() => setOpened(null)} title={texts.link.title}>
        <LinkForm address={address} resting={resting} change={setAddress} read={(url) => read({ kind: 'link', url })} />
      </Sheet>
      <Sheet open={opened === 'dictation'} onClose={() => setOpened(null)} title={texts.dictation.title}>
        <Dictation
          dictated={dictated}
          change={setDictated}
          done={(text) => read({ kind: 'dictation', text })}
          paste={() => open('text')}
        />
      </Sheet>
    </Screen>
  )
}

interface TileProps {
  tone: string
  children: ReactNode
  off?: boolean
  soon?: boolean
  onClick?: () => void
}

/**
 * Un chemin pour donner sa recette. Pendant une lecture, ou quand Popote se repose, il reste focalisable mais n'ouvre rien ; pas
 * encore construit, il est grisé.
 */
function Tile({ tone, children, off = false, soon = false, onClick }: TileProps) {
  return (
    <button type="button" className={classes(TILE, tone)} disabled={soon} aria-disabled={off || undefined} onClick={onClick}>
      <span className="titre text-titre-s leading-tight">{children}</span>
      {soon && <SoonMark />}
    </button>
  )
}

function TextForm({ text, change, read }: { text: string; change: (text: string) => void; read: (text: string) => void }) {
  const fieldId = useId()
  const [error, setError] = useState<string | null>(null)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const refusal = textRefusal(text)
    if (refusal === null) read(text)
    else setError(refusal)
  }
  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-3">
      <div className="champ" data-erreur={error === null ? undefined : ''}>
        <label htmlFor={fieldId}>{texts.text.label}</label>
        <textarea
          id={fieldId}
          value={text}
          // Une marge au-delà de la borne : un texte trop long se dit, plutôt que d'être coupé sans un mot au collage.
          maxLength={TEXT_MAX * 2}
          onChange={(event) => {
            change(event.target.value)
            setError(null)
          }}
          aria-invalid={error === null ? undefined : true}
          aria-describedby={`${fieldId}-message`}
        />
        <small key={error === null ? 'aide' : 'erreur'} id={`${fieldId}-message`} role={error === null ? undefined : 'alert'}>
          {error ?? texts.text.help}
        </small>
      </div>
      <Button type="submit">{texts.text.read}</Button>
    </form>
  )
}

function LinkForm({
  address,
  resting,
  change,
  read,
}: {
  address: string
  resting: boolean
  change: (address: string) => void
  read: (url: string) => void
}) {
  const [refused, setRefused] = useState(false)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const readable = readableAddress(address)
    if (readable === null) setRefused(true)
    else read(readable)
  }
  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-3">
      <Field
        label={texts.link.label}
        type="url"
        inputMode="url"
        autoComplete="url"
        maxLength={URL_MAX * 2}
        placeholder="https://"
        value={address}
        erreur={refused ? texts.link.refused(resting) : undefined}
        onChange={(event) => {
          change(event.target.value)
          setRefused(false)
        }}
      />
      <Button type="submit">{texts.link.read}</Button>
    </form>
  )
}
