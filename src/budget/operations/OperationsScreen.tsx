import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useId, useRef, useState } from 'react'
import { budgetOptions, isJointConnected } from '../../api/ressources/budget'
import { useAdvances } from '../../api/ressources/budget-advances'
import { toSortOptions, useToSort, useValidated, type Operation, type OperationList } from '../../api/ressources/budget-operations'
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
import { asksToAdd, bubblePhrase, isEmpty, toSay, understood, type Said } from './labels'
import { OperationRow } from './OperationRow'
import { useLabelWrites } from './useLabelWrites'
import { useSuggestionTurn } from './useSuggestionTurn'
import { useValidation } from './useValidation'
import { WriteLine } from './WriteLine'

/** Le temps de voir les coches et les confettis avant le retour à l'écran Budget ; aucun en mouvement réduit. */
const CELEBRATION_MS = 1200

/**
 * L'écran « À ranger » (spec du monde Budget, § 8) : les opérations du soir, chacune avec l'étiquette que Popote a trouvée ; on
 * corrige ce qui est faux, on dit ce qu'elle ne devine pas, puis « Tout valider ». Le compte joint d'abord, puis « Mon compte », mon
 * compte perso (§ 8.1) ; « Tout valider » vaut pour les deux. Plus bas, les dernières opérations validées du mois ouvert, qu'on
 * corrige encore tant que le point du mois n'est pas validé. L'écran ne calcule rien : l'API range, il montre. `arrived` : l'opération
 * dont on arrive (une étiquette de l'écran Budget ou de « Mon compte »), ses choix ouverts.
 */
export function OperationsScreen({ arrived }: { arrived?: string }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const reduced = useMouvementReduit()
  const { data: list } = useToSort()
  // Une panne de l'état du budget ne prend pas l'écran : elle ne cache que « en attente chez ta banque », les validées, et que le
  // compte joint n'est pas branché.
  const { data: budget, isPending: budgetPending } = useQuery(budgetOptions)
  // Arrivé d'une étiquette « À toi de dire », c'est elle que Popote demande, pas la première de la liste.
  const [said, setSaid] = useState<Said>(arrived === undefined ? { kind: 'look' } : { kind: 'question', operationId: arrived })
  // La liste validée, gardée le temps de la fête : la relecture qui suit la viderait sous les coches.
  const [celebrated, setCelebrated] = useState<OperationList | null>(null)
  const [confetti, setConfetti] = useState({
    count: 0,
    origin: { x: 0, y: 0 },
  })
  const bottomRef = useRef<HTMLButtonElement>(null)
  const bubbleRef = useRef<HTMLParagraphElement>(null)
  const myAccountId = useId()
  const ask = (operation: Operation) => operation.label === null && setSaid({ kind: 'question', operationId: operation.id })
  // La ligne de l'opération rangée s'en va : le focus passe à la bulle, qui dit la charge ajoutée ou l'avance notée.
  const say = (next: Said) => {
    setSaid(next)
    bubbleRef.current?.focus()
  }

  const writes = useLabelWrites(budget?.month, (before, change, write) => {
    const after = queryClient.getQueryData(toSortOptions.queryKey)
    const lastAnswered = write.list === 'to_sort' && before?.label === null && after !== undefined && toSay(after) === 0
    const learned = understood(change)
    if (lastAnswered) setSaid({ kind: 'ready' })
    else if (learned) setSaid(learned)
    // Rangée sans règle retenue, l'opération demandée n'est plus une question : la bulle revient à la liste.
    else setSaid((current) => (current.kind === 'question' && current.operationId === change.operation.id ? { kind: 'look' } : current))
  })

  const celebrate = async () => {
    setCelebrated(list ?? null)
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

  const { household = [], personal = [] } = celebrated ?? list ?? {}
  const count = household.length + personal.length
  const remaining = list ? toSay(list) : 0
  const pendingAtBank = budget?.to_sort.pending_at_bank ?? 0
  const jointConnected = budget === undefined || isJointConnected(budget.bank)
  // Une liste vide se dit d'après le compte joint : la bulle attend son état plutôt que d'annoncer une phrase puis une autre.
  const reading = list === undefined || (isEmpty(list) && budgetPending)
  const suggested = useSuggestionTurn(celebrated === null ? personal.filter(asksToAdd) : [])

  return (
    <Screen className="relative min-h-dvh overflow-clip">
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
        {list && count > 0 && (
          <p className="pastille grid size-11 place-items-center bg-jaune p-0 text-texte font-extrabold shadow-dur-petit">
            {count}
            <span className="sr-seul"> {texts.countUnit(count)}</span>
          </p>
        )}
      </header>
      <div className="relative z-10 flex min-h-30 items-center gap-2 px-4 pt-2">
        <Pot etat="repos" className="size-24 shrink-0" />
        <Bubble ref={bubbleRef} tabIndex={-1} announce className="min-w-0 flex-auto text-texte">
          {reading ? texts.loading : <StrongPhrase phrase={bubblePhrase(list, said, jointConnected)} />}
        </Bubble>
      </div>
      <div className="relative z-10 flex flex-col gap-2.75 px-4 pt-3 pb-6">
        {list === undefined ? (
          <div aria-hidden="true" className="squelette h-64" />
        ) : (
          <>
            <ToSort
              name={texts.listHeading}
              operations={household}
              month={budget?.month}
              celebrated={celebrated !== null}
              writes={writes}
              arrived={arrived}
              onOpen={ask}
              onSay={say}
            />
            {personal.length > 0 && (
              <section aria-labelledby={myAccountId} className="mt-3 flex flex-col gap-2">
                <h2 id={myAccountId} className="text-libelle">
                  {texts.myAccount}
                </h2>
                <ToSort
                  name={texts.myAccountList}
                  operations={personal}
                  month={budget?.month}
                  celebrated={celebrated !== null}
                  writes={writes}
                  arrived={arrived}
                  suggested={suggested}
                  onOpen={ask}
                  onSay={say}
                />
              </section>
            )}
          </>
        )}
        {list && isEmpty(list) && !jointConnected && (
          <Link to="/budget/banque" className="lien self-start">
            {texts.connectJoint}
          </Link>
        )}
        {list && pendingAtBank > 0 && <p className="text-pastille texte-doux">{texts.pendingAtBank(pendingAtBank)}</p>}
        {list && (
          <WriteLine
            name="validation"
            pending={validation.pending}
            failure={validation.failure?.status}
            onRetry={() => validation.retry()}
            onVerify={() => validation.verify()}
          />
        )}
        {list && count > 0 && (
          <Button
            ref={bottomRef}
            variant={remaining > 0 ? 'blanc' : 'principal'}
            pause={remaining > 0 || celebrated !== null}
            busy={validation.busy}
            onClick={() => validation.validate([...list.household, ...list.personal])}
          >
            {remaining > 0 ? texts.stillToSay(remaining) : texts.validateAll}
          </Button>
        )}
        {list && celebrated === null && budget && (
          <Latest month={budget.month} writes={writes} arrived={arrived} suggesting={suggested === undefined} onSay={say} />
        )}
        {/* Le jet part du bouton : son origine se mesure dans cette colonne, le parent positionné du calque. */}
        <Confetti declencheur={confetti.count} origine={confetti.origin} />
      </div>
    </Screen>
  )
}

function ToSort({
  name,
  operations,
  month,
  celebrated,
  writes,
  arrived,
  suggested,
  onOpen,
  onSay,
}: {
  name: string
  operations: readonly Operation[]
  month: string | undefined
  celebrated: boolean
  writes: ReturnType<typeof useLabelWrites>
  arrived: string | undefined
  suggested?: string
  onOpen: (operation: Operation) => void
  onSay: (said: Said) => void
}) {
  return (
    <Block className={operations.length === 0 ? 'hidden' : 'px-3.5 py-px'}>
      <ul aria-label={name}>
        {operations.map((operation) => (
          <OperationRow
            key={operation.id}
            operation={operation}
            list="to_sort"
            month={month}
            writes={writes}
            celebrated={celebrated}
            arrived={operation.id === arrived}
            suggests={operation.id === suggested}
            onOpen={onOpen}
            onSay={onSay}
          />
        ))}
      </ul>
    </Block>
  )
}

/**
 * Les dernières opérations validées du mois (B14), et les dépenses à la main et avances du mois, qui s'y annulent (§ 9) : une lecture
 * ratée ne cache que sa partie. Celles de mon compte perso suivent, sous « Mon compte », et se corrigent de même (§ 8.1) ; un « Pas
 * prévu » validé sans réponse à « Je l'ajoute à tes charges ? » y retrouve la question, quand la liste à ranger n'en pose plus
 * (`suggesting`).
 */
function Latest({
  month,
  writes,
  arrived,
  suggesting,
  onSay,
}: {
  month: string
  writes: ReturnType<typeof useLabelWrites>
  arrived: string | undefined
  suggesting: boolean
  onSay: (said: Said) => void
}) {
  const { data } = useValidated(month)
  const myAccountId = useId()
  const { data: advanceList } = useAdvances()
  // Compter les annulations, et non s'en souvenir : chacune rend le focus au message, la ligne et son bouton étant partis.
  const [cancellations, setCancellations] = useState(0)
  const said = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (cancellations > 0) said.current?.focus()
  }, [cancellations])
  const operations = data?.household ?? []
  const mine = data?.personal ?? []
  const entries = advanceList?.advances ?? []
  const suggested = useSuggestionTurn(suggesting ? mine.filter(asksToAdd) : [])
  const row = (operation: Operation) => (
    <OperationRow
      key={operation.id}
      operation={operation}
      list="validated"
      month={month}
      writes={writes}
      arrived={operation.id === arrived}
      suggests={operation.id === suggested}
      onSay={onSay}
    />
  )
  if (operations.length === 0 && mine.length === 0 && entries.length === 0 && cancellations === 0) return null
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
            <AdvanceLine key={entry.id} entry={entry} month={month} onCancelled={() => setCancellations((count) => count + 1)} />
          ))}
          {operations.map(row)}
        </ul>
      </Block>
      {mine.length > 0 && (
        <section aria-labelledby={myAccountId} className="mt-1 flex flex-col gap-2">
          <h3 id={myAccountId} className="text-libelle">
            {texts.myAccount}
          </h3>
          <Block className="px-3.5 py-px">
            <ul>{mine.map(row)}</ul>
          </Block>
        </section>
      )}
    </section>
  )
}
