import { Link } from '@tanstack/react-router'
import { cooking as texts } from '../textes/cooking'
import { classes } from '../ui/classes'
import { stagesOf, type StagedState, type StageView } from './places'

const STAGE = 'titre grid h-10 min-w-0 flex-1 place-items-center rounded-petit border-[length:var(--trait)] border-encre px-1 text-pastille text-encre'
const TONE: Record<StageView['status'], string> = {
  current: 'bg-jaune shadow-dur-petit',
  done: 'bg-menthe-pale',
  upcoming: 'bg-papier',
}

/**
 * Les quatre étapes du haut d'une session (§ 3) : celle en cours en jaune, une faite en vert, et leur état dit en texte (jamais la
 * couleur seule). Une étape faite se touche pour y revenir tant que la cuisine n'a pas commencé. Quand la ligne est trop étroite pour
 * « Rangement » (un petit écran, le texte agrandi), elles passent sur deux rangs : la largeur se mesure en rem, qui suit le texte.
 */
export function SessionStages({ id, state }: { id: string; state: StagedState }) {
  return (
    <nav aria-label={texts.stages} className="@container min-w-0 flex-auto">
      {/* oxlint-disable-next-line jsx-a11y/no-redundant-roles -- WebKit retire la sémantique d'une liste sans puces : le rôle la garde */}
      <ol role="list" className="grid grid-cols-2 gap-1.5 @min-[20rem]:grid-cols-4">
        {stagesOf(state).map((view) => (
          <li key={view.stage} className="flex min-w-0">
            <StageItem id={id} view={view} />
          </li>
        ))}
      </ol>
    </nav>
  )
}

function StageItem({ id, view: { stage, status, back } }: { id: string; view: StageView }) {
  const content = (
    <>
      {texts.stage[stage]}
      {status !== 'current' && <span className="sr-seul">{` (${texts.stageStatus[status]})`}</span>}
    </>
  )
  const style = classes(STAGE, TONE[status])
  if (back === 'menu')
    return (
      <Link to="/cuisiner/session/$id/menu" params={{ id }} className={classes(style, 'no-underline')}>
        {content}
      </Link>
    )
  if (back === 'courses')
    return (
      <Link to="/courses" className={classes(style, 'no-underline')}>
        {content}
      </Link>
    )
  return (
    <span aria-current={status === 'current' ? 'step' : undefined} className={style}>
      {content}
    </span>
  )
}
