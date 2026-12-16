import { getRouteApi, Link } from '@tanstack/react-router'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { isTarget } from '../api/ressources/cooking'
import { StrongPhrase } from '../budget/StrongPhrase'
import { phraseDErreur } from '../etats/phrase-erreur'
import { cooking as texts } from '../textes/cooking'
import { Bubble } from '../ui/Bubble'
import { Button } from '../ui/Button'
import { classes } from '../ui/classes'
import { Field } from '../ui/Field'
import { Ground } from '../ui/Ground'
import { Fleche } from '../ui/icones'
import { Pot } from '../ui/Pot'
import { Screen } from '../ui/Screen'
import { Sun } from '../ui/Sun'
import { useSessionCreation, type CreationOutcome } from './useSessionCreation'

const route = getRouteApi('/_connecte/cuisiner/nouvelle')

const PILLS: readonly number[] = [6, 8, 10, 12, 14]
// Provisoire : Popote proposera les parts de la semaine (§ 6.1) quand l'API les rendra ; d'ici là, 10.
const SUGGESTED = 10

const BACK =
  'lien grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0 shadow-dur-petit'

/** Des chiffres seulement (« 2,5 », « 1e1 » ou « 0x10 » ne sont pas des parts), de 1 à 40. */
function readTarget(typed: string): number | null {
  const digits = typed.trim()
  if (!/^\d+$/.test(digits)) return null
  const target = Number(digits)
  return isTarget(target) ? target : null
}

/**
 * « Combien de parts ? » (spec du monde Cuisiner, § 6.1) : des parts d'avance, d'autres d'un appui, « Autre » pour en écrire. « Je
 * choisis » ouvre la session et mène à son menu. Venue de « J'en ouvre un autre » à l'entrée du monde, la question du menu déjà
 * ouvert est déjà répondue ; sinon l'API la pose si un menu s'est ouvert entre-temps. Venue de « C'est parti » chez Popote, les parts
 * dites sont choisies d'avance, et la session s'ouvre pour le jour dit.
 */
export function NewSessionScreen() {
  const { another = false, jour = null, parts = SUGGESTED } = route.useSearch()
  const creation = useSessionCreation(jour)
  const [choice, setChoice] = useState<number | 'other'>(PILLS.includes(parts) ? parts : 'other')
  const [typed, setTyped] = useState(PILLS.includes(parts) ? '' : String(parts))
  const [tried, setTried] = useState(false)
  // Le dernier chemin demandé : un menu déjà ouvert se reprend par lui.
  const [proposing, setProposing] = useState(false)
  const otherField = useRef<HTMLInputElement>(null)
  const resume = useRef<HTMLAnchorElement>(null)
  const target = choice === 'other' ? readTarget(typed) : choice
  const said = saying(creation.outcome, target)

  // « Propose-moi » ou « Je choisis », touché, laisse place à la question du menu déjà ouvert : le focus perdu avec lui va à
  // « Je le reprends » ; posé ailleurs entre-temps, il y reste.
  const menuOpen = creation.outcome?.kind === 'menu_open'
  useEffect(() => {
    if (menuOpen && (document.activeElement === null || document.activeElement === document.body)) resume.current?.focus()
  }, [menuOpen])

  // « Autre » ouvre son champ et y met le focus : au clavier, ce qu'on tape ensuite y va.
  const pick = (next: number | 'other') => {
    flushSync(() => {
      setChoice(next)
      setTried(false)
    })
    if (next === 'other') otherField.current?.focus()
  }
  const open = (reuse: boolean, propose: boolean) => {
    if (target === null) {
      setTried(true)
      return otherField.current?.focus()
    }
    setProposing(propose)
    creation.create(target, reuse, propose)
  }

  return (
    <Screen className="relative min-h-dvh overflow-clip">
      <Sun />
      <Ground className="top-66" />
      <div className="relative z-10 mx-auto flex w-full max-w-180 flex-col gap-3 px-4 pt-4 pb-8">
        <header className="flex items-center gap-2">
          <Link to="/cuisiner" aria-label={texts.backToWorld} className={BACK}>
            <Fleche className="size-5 rotate-180" />
          </Link>
          <h1 className="pastille h-11 bg-papier px-3.25 text-texte shadow-dur-petit">{texts.newSession}</h1>
        </header>
        <div className="flex min-h-30 items-center gap-2">
          <Pot etat={creation.outcome?.kind === 'failed' ? 'inquiet' : 'repos'} className="size-24 shrink-0" />
          <Bubble className="min-w-0 flex-auto text-texte">
            <StrongPhrase phrase={texts.target.ask} />
          </Bubble>
        </div>
        <fieldset className="flex flex-wrap gap-2 pt-14">
          <legend className="sr-seul">{texts.target.label}</legend>
          {PILLS.map((count) => (
            <Pill key={count} on={choice === count} onClick={() => pick(count)}>
              {count}
            </Pill>
          ))}
          <Pill on={choice === 'other'} onClick={() => pick('other')}>
            {texts.target.other}
          </Pill>
        </fieldset>
        {/* Entrée dans le champ le vérifie : les parts dites, ou l'erreur, sans attendre « Je choisis ». */}
        {choice === 'other' && (
          <form
            noValidate
            onSubmit={(event) => {
              event.preventDefault()
              setTried(true)
            }}
          >
            <Field
              ref={otherField}
              label={texts.target.otherLabel}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              erreur={tried && target === null ? texts.target.outOfBounds : undefined}
            />
          </form>
        )}
        {/* Toujours montée, cachée tant qu'elle n'a rien à dire : une région annoncée doit exister avant son texte. */}
        <Bubble announce className={classes('text-texte', said === null && 'sr-seul')}>
          {said}
        </Bubble>
        {/* Une clé par bouton : celui qu'on a touché ne devient pas « J'en ouvre un autre » sous le doigt, sous le focus. */}
        {creation.outcome?.kind === 'menu_open' ? (
          <>
            <Link
              key="resume"
              ref={resume}
              to="/cuisiner/session/$id/menu"
              params={{ id: creation.outcome.id }}
              search={proposing ? { propose: true } : {}}
              className="bouton"
            >
              {texts.menuOpen.resume}
            </Link>
            <Button key="another" variant="blanc" busy={creation.busy} onClick={() => open(false, proposing)}>
              {texts.menuOpen.another}
            </Button>
          </>
        ) : (
          <>
            <Button key="propose" variant="blanc" busy={creation.busy} onClick={() => open(!another, true)}>
              {texts.target.propose}
            </Button>
            <Button key="choose" busy={creation.busy} onClick={() => open(!another, false)}>
              {texts.target.choose}
            </Button>
          </>
        )}
      </div>
    </Screen>
  )
}

function Pill({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Button variant={on ? 'jaune' : 'blanc'} size="petit" aria-pressed={on} onClick={onClick}>
      {children}
    </Button>
  )
}

function saying(outcome: CreationOutcome | null, target: number | null): ReactNode {
  if (outcome?.kind === 'failed') return phraseDErreur(outcome.error).phrase
  if (outcome?.kind === 'past_day') return texts.target.pastDay
  if (outcome?.kind === 'menu_open')
    return (
      <>
        <strong>{texts.menuOpen.title}</strong> {texts.menuOpen.question}
      </>
    )
  return target === null ? null : <StrongPhrase phrase={texts.target.chosen(target)} />
}
