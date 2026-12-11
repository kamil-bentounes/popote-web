import { useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { budgetOptions } from '../../api/ressources/budget'
import { useAdvances } from '../../api/ressources/budget-advances'
import { toSortOptions, useToSort, useValidated, type Operation } from '../../api/ressources/budget-operations'
import { advances as advanceTexts } from '../../textes/budget-advances'
import { operations as texts } from '../../textes/budget-operations'
import { Block } from '../../ui/Block'
import { Bubble } from '../../ui/Bubble'
import { Button } from '../../ui/Button'
import { Confetti } from '../../ui/Confetti'
import { Fleche } from '../../ui/icones'
import { Ground } from '../../ui/Ground'
import { Pot } from '../../ui/Pot'
import { Screen } from '../../ui/Screen'
import { Sun } from '../../ui/Sun'
import { useMouvementReduit } from '../../ui/useMouvementReduit'
import { AdvanceLine } from '../advances/AdvanceLine'
import { StrongPhrase } from '../StrongPhrase'
import { bubblePhrase, toSay, type Said } from './labels'
import { OperationRow } from './OperationRow'
import { useLabelWrites } from './useLabelWrites'
import { useValidation } from './useValidation'
import { WriteLine } from './WriteLine'

/** Le temps de voir les coches et les confettis avant le retour à l'écran Budget ; aucun en mouvement réduit. */
const CELEBRATION_MS = 1200

/**
 * L'écran « À ranger » (spec du monde Budget, § 8) : les opérations du soir, chacune avec l'étiquette que Popote a trouvée ; on
 * corrige ce qui est faux, on dit ce qu'elle ne devine pas, puis « Tout valider ». Plus bas, les dernières opérations validées du
 * mois, qu'on corrige encore tant que le point du mois n'est pas validé. L'écran ne calcule rien : l'API range, il montre.
 */
export function OperationsScreen() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const reduced = useMouvementReduit()
  const { data: list } = useToSort()
  const [said, setSaid] = useState<Said>({ kind: 'look' })
  const [celebrated, setCelebrated] = useState<readonly Operation[] | null>(null)
  const [confetti, setConfetti] = useState({
    count: 0,
    origin: { x: 0, y: 0 },
  })
  const bottomRef = useRef<HTMLButtonElement>(null)

  const writes = useLabelWrites((before, change, write) => {
    if (write.list !== 'to_sort') {
      if (change.retained_rule) setSaid({ kind: 'understood', operation: change.operation })
      return
    }
    const after = queryClient.getQueryData(toSortOptions.queryKey)
    if (before?.label === null && after && toSay(after) === 0) setSaid({ kind: 'ready' })
    else if (change.retained_rule) setSaid({ kind: 'understood', operation: change.operation })
  })

  const celebrate = async () => {
    setCelebrated(list?.household ?? [])
    const button = bottomRef.current
    setConfetti(({ count }) => ({
      count: count + 1,
      origin: {
        x: button ? button.offsetLeft + button.offsetWidth / 2 : 0,
        y: button?.offsetTop ?? 0,
      },
    }))
    const pause = new Promise((resolve) => setTimeout(resolve, reduced ? 0 : CELEBRATION_MS))
    // Les postes montent avec ce qui vient d'être rangé : l'état du budget est relu avant le retour.
    await Promise.all([queryClient.fetchQuery({ ...budgetOptions, staleTime: 0 }).catch(() => undefined), pause])
    await navigate({ to: '/budget', state: { sorted: true } })
    queryClient.removeQueries({ queryKey: ['budget', 'operations'] })
  }
  const validation = useValidation(() => void celebrate())

  const operations = celebrated ?? list?.household ?? []
  const remaining = list ? toSay(list) : 0

  return (
    <Screen className="relative min-h-dvh overflow-hidden">
      <Sun />
      <Ground className="top-54" />
      <header className="relative z-10 flex items-center gap-2 px-4 pt-4">
        <Link
          to="/budget"
          aria-label={texts.backToBudget}
          className="lien grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0 shadow-dur-petit"
        >
          <Fleche className="size-5 rotate-180" />
        </Link>
        <h1 className="pastille h-11 bg-papier px-3.25 text-texte shadow-dur-petit">{texts.heading}</h1>
        {list && operations.length > 0 && (
          <p className="pastille grid size-11 place-items-center bg-jaune p-0 text-texte font-extrabold shadow-dur-petit">
            {operations.length}
            <span className="sr-seul"> {texts.countUnit(operations.length)}</span>
          </p>
        )}
      </header>
      <div className="relative z-10 flex min-h-30 items-center gap-2 px-4 pt-2">
        <Pot etat="repos" className="size-24 shrink-0" />
        <Bubble announce className="min-w-0 flex-auto text-texte">
          {list === undefined ? texts.loading : <StrongPhrase phrase={bubblePhrase(list, said)} />}
        </Bubble>
      </div>
      <div className="relative z-10 flex flex-col gap-2.75 px-4 pt-3 pb-6">
        {list === undefined ? (
          <div aria-hidden="true" className="squelette h-64" />
        ) : (
          <ToSort
            operations={operations}
            celebrated={celebrated !== null}
            writes={writes}
            onOpen={(operation) => operation.label === null && setSaid({ kind: 'question', operation })}
          />
        )}
        {list && list.pending_at_bank > 0 && <p className="text-pastille texte-doux">{texts.pendingAtBank(list.pending_at_bank)}</p>}
        {list && (
          <WriteLine
            name="validation"
            pending={validation.pending}
            failure={validation.failure?.status}
            onRetry={() => validation.retry()}
            onVerify={() => validation.verify()}
          />
        )}
        {list && operations.length > 0 && (
          <Button
            ref={bottomRef}
            variant={remaining > 0 ? 'blanc' : 'principal'}
            pause={remaining > 0 || celebrated !== null}
            busy={validation.busy}
            onClick={() => validation.validate(list.household)}
          >
            {remaining > 0 ? texts.stillToSay(remaining) : texts.validateAll}
          </Button>
        )}
        {list && celebrated === null && <Latest writes={writes} />}
        {/* Le jet part du bouton : son origine se mesure dans cette colonne, le parent positionné du calque. */}
        <Confetti declencheur={confetti.count} origine={confetti.origin} />
      </div>
    </Screen>
  )
}

function ToSort({
  operations,
  celebrated,
  writes,
  onOpen,
}: {
  operations: readonly Operation[]
  celebrated: boolean
  writes: ReturnType<typeof useLabelWrites>
  onOpen: (operation: Operation) => void
}) {
  return (
    <Block className={operations.length === 0 ? 'hidden' : 'px-3.5 py-px'}>
      <ul aria-label={texts.listHeading}>
        {operations.map((operation) => (
          <OperationRow key={operation.id} operation={operation} list="to_sort" writes={writes} celebrated={celebrated} onOpen={onOpen} />
        ))}
      </ul>
    </Block>
  )
}

/**
 * Les dernières opérations validées du mois (B14), et les dépenses à la main et avances du mois, qui s'y annulent (§ 9) : une lecture
 * ratée ne cache que sa partie.
 */
function Latest({ writes }: { writes: ReturnType<typeof useLabelWrites> }) {
  const { data } = useValidated()
  const { data: advanceList } = useAdvances()
  // Compter les annulations, et non s'en souvenir : chacune rend le focus au message, la ligne et son bouton étant partis.
  const [cancellations, setCancellations] = useState(0)
  const said = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (cancellations > 0) said.current?.focus()
  }, [cancellations])
  const operations = data?.household ?? []
  const entries = advanceList?.advances ?? []
  if (operations.length === 0 && entries.length === 0 && cancellations === 0) return null
  return (
    <section aria-label={texts.latestHeading} className="mt-3 flex flex-col gap-2">
      <h2 className="text-libelle">{texts.latestHeading}</h2>
      <output className="block text-note">
        {cancellations > 0 && (
          <span ref={said} tabIndex={-1} className="block">
            <StrongPhrase phrase={advanceTexts.cancel.done} />
          </span>
        )}
      </output>
      <Block className={operations.length === 0 && entries.length === 0 ? 'hidden' : 'px-3.5 py-px'}>
        <ul>
          {entries.map((entry) => (
            <AdvanceLine key={entry.id} entry={entry} onCancelled={() => setCancellations((count) => count + 1)} />
          ))}
          {operations.map((operation) => (
            <OperationRow key={operation.id} operation={operation} list="validated" writes={writes} />
          ))}
        </ul>
      </Block>
    </section>
  )
}
