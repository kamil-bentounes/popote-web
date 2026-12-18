import { Link } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import type { ProposedAssignment } from '../../api/ressources/placement'
import type { Week } from '../../api/ressources/week'
import type { FreezeFree } from '../../fridge/dish/useGestureChoice'
import { fridge } from '../../textes/fridge'
import { week as texts } from '../../textes/week'
import { ABOVE_POPOTE, LEFT_OF_POPOTE } from '../../today/popote-clearance'
import { Button } from '../../ui/Button'
import { replacementOf } from '../taken/replacement'
import type { PartTaken } from '../taken/usePartTaken'
import { proposalNotes, type ProposalNote } from './phrases'
import { hasChoices, type Placement, type PlacementFailure } from './usePlacement'

const LINE_TEXTS = {
  checking: texts.write.checking,
  uncertain: texts.write.uncertain,
  unverified: texts.write.uncertain,
  refused: texts.write.refused,
} satisfies Record<PlacementFailure['status'], string>

/** Sous la bulle, ce que la proposition dit en plus, et la ligne de l'écriture, toujours posée pour que chaque changement s'annonce. */
export function PlacementNotes({ placement }: { placement: Placement }) {
  const { step } = placement
  const proposal = step.kind === 'proposing' || step.kind === 'empty' ? step.proposal : null
  const notes = proposal === null ? [] : proposalNotes(proposal)
  return (
    <div className="relative z-10 flex flex-col gap-2 px-4 pt-2">
      {notes.length > 0 && (
        <ul data-notes className="bloc flex flex-col gap-1 px-3 py-2 text-note">
          {notes.map((note) => (
            <Note key={note.text} note={note} assignments={proposal?.assignments ?? []} />
          ))}
        </ul>
      )}
      <WriteLine placement={placement} />
    </div>
  )
}

/** « Non » laisse la phrase seule : le bouton touché s'en va, le focus reste sur la note. */
function Note({ note, assignments }: { note: ProposalNote; assignments: readonly ProposedAssignment[] }) {
  const [declined, setDeclined] = useState(false)
  const item = useRef<HTMLLIElement>(null)
  const freeze = declined ? null : note.freeze
  return (
    <li ref={item} tabIndex={-1} className="outline-none">
      <span>{freeze === null ? note.text : `${note.text} ${texts.placement.freezeQuestion(freeze.count)}`}</span>
      {freeze !== null && (
        <span className="mt-1 mb-1 flex flex-wrap gap-2">
          <FreezeLink
            dishId={freeze.dish.dish_id}
            count={freeze.count}
            toCheck={freeze.freezable === 'check'}
            size="petit"
            freezeFree={{
              wontLast: {
                dueOn: freeze.due_on,
                count: freeze.count,
                placed: assignments.filter((assignment) => assignment.dish.dish_id === freeze.dish.dish_id).map((assignment) => assignment.portion_id),
              },
            }}
          />
          <Button
            variant="blanc"
            size="petit"
            onClick={() => {
              setDeclined(true)
              item.current?.focus()
            }}
          >
            {texts.placement.dontFreeze}
          </Button>
        </span>
      )}
    </li>
  )
}

type FreezeLinkProps = { dishId: string; count: number; toCheck: boolean; size: 'normal' | 'petit'; freezeFree: FreezeFree }

/**
 * « Congèle-les » : la fiche du plat congèle, après avoir dit ce qu'elle fait (§ 9) ; rien ne s'écrit d'ici. « à vérifier » passe sous le
 * verbe : à côté, dans un demi-bouton de téléphone, les deux se coupaient et se lisaient « Congèle- à vérifier les ».
 */
function FreezeLink({ dishId, count, toCheck, size, freezeFree }: FreezeLinkProps) {
  const look = size === 'petit' ? 'bouton bouton--blanc bouton--petit' : 'bouton bouton--blanc'
  return (
    <Link to="/frigo/plat/$dishId" params={{ dishId }} state={{ freezeFree }} className={toCheck ? `${look} flex-col gap-0` : look}>
      {texts.placement.freezeThem(count)}
      {/* La fiche s'ouvre sur « Combien ? », passé ses gestes : ce que « Congeler » y dirait se dit ici. */}
      {toCheck && (
        <>
          {' '}
          <span className="text-note text-gris">{fridge.toCheck}</span>
        </>
      )}
    </Link>
  )
}

/**
 * Les choix de la bulle, côte à côte, au-dessus de la barre « Parle-moi » : la part que l'autre a mangée (§ 5, priorité 1), le placement
 * à chaque étape (§ 5.1) et le « Oui » des repas pas notés (§ 5.3).
 */
export function PlacementChoices({ week, placement, partTaken, onCatchUp }: { week: Week; placement: Placement; partTaken: PartTaken; onCatchUp: () => void }) {
  const { step, busy } = placement
  const { bubble } = week
  if (!hasChoices(step, week)) return null
  const replacement = bubble.kind === 'part_taken' ? replacementOf(week, bubble) : null
  return (
    <div className={`fixed inset-x-3.5 ${ABOVE_POPOTE} ${LEFT_OF_POPOTE} z-20 mx-auto flex max-w-140 gap-2.5 *:flex-1`}>
      {step.kind === 'idle' &&
        bubble.kind === 'part_taken' &&
        (replacement === null ? (
          <Button busy={partTaken.busy} onClick={() => partTaken.read(bubble, bubble.lost_meals[0]?.day ?? null)}>
            {texts.bubble.look}
          </Button>
        ) : (
          <>
            <Button busy={partTaken.busy} onClick={() => partTaken.accept(week, replacement)}>
              {texts.eatMore.yes}
            </Button>
            <Button variant="blanc" busy={partTaken.busy} onClick={() => partTaken.read(bubble, null)}>
              {texts.eatMore.later}
            </Button>
          </>
        ))}
      {step.kind === 'idle' && bubble.kind === 'fresh_portions' && (
        <>
          <Button busy={busy} onClick={() => placement.place(null)}>
            {texts.placement.placeThem(bubble.count)}
          </Button>
          <Button variant="blanc" busy={busy} onClick={() => placement.answer('manual', week.fresh.cursor)}>
            {texts.placement.myself}
          </Button>
        </>
      )}
      {step.kind === 'idle' && bubble.kind === 'unplaced_portions' && (
        <>
          <Button busy={busy} onClick={() => placement.place(bubble.dish_id)}>
            {texts.placement.placeThese(bubble.count)}
          </Button>
          {bubble.freezable !== 'no' && (
            <FreezeLink dishId={bubble.dish_id} count={bubble.count} toCheck={bubble.freezable === 'check'} size="normal" freezeFree={{ wontLast: null }} />
          )}
        </>
      )}
      {step.kind === 'idle' && bubble.kind === 'uncaught_meals' && (
        <Button aria-haspopup="dialog" onClick={onCatchUp}>
          {texts.catchUp.open}
        </Button>
      )}
      {step.kind === 'unread' && <Button onClick={() => placement.place(step.dishId)}>{texts.write.retry}</Button>}
      {step.kind === 'proposing' && (
        <>
          <Button busy={busy} onClick={placement.accept}>
            {texts.placement.fits}
          </Button>
          <Button variant="blanc" busy={busy} onClick={() => placement.answer('adjust', step.proposal.fresh_cursor)}>
            {texts.placement.change}
          </Button>
        </>
      )}
      {step.kind === 'empty' && (
        <Button busy={busy} onClick={() => placement.answer('manual', step.proposal.fresh_cursor)}>
          {texts.placement.understood}
        </Button>
      )}
    </div>
  )
}

function WriteLine({ placement }: { placement: Placement }) {
  // Hors ligne, l'attente du réseau passe avant tout le reste : rejouer n'y changerait rien.
  const shown = placement.pending ? null : placement.failure
  const status = shown?.status
  const line = useRef<HTMLDivElement>(null)
  // Le bouton touché s'en va le temps de l'essai : le focus attend sur la ligne, qui dit la suite.
  const again = (write: (failed: PlacementFailure) => void, failed: PlacementFailure) => {
    line.current?.focus()
    write(failed)
  }
  return (
    <div ref={line} tabIndex={-1} data-ecriture className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 outline-none">
      <output className="text-note">{placement.pending ? texts.write.pending : status && LINE_TEXTS[status]}</output>
      {shown && (status === 'uncertain' || status === 'refused') && (
        <Button variant="jaune" size="petit" onClick={() => again(placement.retry, shown)}>
          {texts.write.retry}
        </Button>
      )}
      {shown && status === 'unverified' && (
        <Button variant="jaune" size="petit" onClick={() => again(placement.verify, shown)}>
          {texts.write.verify}
        </Button>
      )}
    </div>
  )
}
