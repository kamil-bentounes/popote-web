import { useRef, useState } from 'react'
import type { Proposal, ShoppingLine } from '../api/ressources/shopping'
import { StrongPhrase } from '../budget/StrongPhrase'
import { shopping as texts } from '../textes/shopping'
import { Button } from '../ui/Button'
import { Sheet } from '../ui/Sheet'
import { useBackCloses } from '../ui/useBackCloses'
import { SEARCH_FAILED, type Replacement } from './useShoppingWrites'
import { writtenQuantities } from './written'

interface NotFoundSheetProps {
  line: ShoppingLine
  open: boolean
  onClose: () => void
  afterClose: () => void
  /** Demande un remplaçant sûr : la réponse ; `SEARCH_FAILED`, la feuille le dit et reste ; rien, elle se ferme et la bulle dit pourquoi. */
  findReplacement: () => Promise<Replacement | typeof SEARCH_FAILED | null>
  onAccept: (proposal: Proposal) => void
  onLater: () => void
  onWithout: () => void
}

/**
 * « Pas d'épinards ? » (§ 9.4) : remplacer, repasser, ou faire sans. « Remplacer » garde la feuille ouverte le temps de la réponse, puis
 * dit le remplaçant (et, si la ligne en a au placard, que ce qu'on a y reste), ou qu'il n'y en a pas de sûr ; les deux autres choix restent.
 * Une recherche ratée le dit, et « Remplacer » reste pour la reposer. Les boutons de la réponse remplacent celui qui avait le focus : le
 * premier le prend.
 */
export function NotFoundSheet({ line, open, onClose, afterClose, findReplacement, onAccept, onLater, onWithout }: NotFoundSheetProps) {
  useBackCloses('notFound', open, onClose)
  const [searching, setSearching] = useState(false)
  const [answer, setAnswer] = useState<Replacement | null>(null)
  const [failed, setFailed] = useState(false)
  // La question en cours : une réponse arrivée après la fermeture (« Je repasserai » pendant la recherche) ne s'affiche pas à la suivante.
  const asked = useRef(0)
  const then = (gesture: () => void) => () => {
    onClose()
    gesture()
  }
  const replace = async () => {
    const question = ++asked.current
    setSearching(true)
    setFailed(false)
    const found = await findReplacement()
    if (question !== asked.current) return
    setSearching(false)
    if (found === null) onClose()
    else if (found === SEARCH_FAILED) setFailed(true)
    else setAnswer(found)
  }
  const proposal = answer?.proposal ?? null

  return (
    <Sheet
      open={open}
      onClose={onClose}
      afterClose={() => {
        asked.current += 1
        setSearching(false)
        setAnswer(null)
        setFailed(false)
        afterClose()
      }}
      title={texts.notFound.title(line.name)}
    >
      <output className="block text-texte empty:hidden mb-5">{failed && <StrongPhrase phrase={texts.notFound.searchFailed} />}</output>
      {answer !== null && (
        <div className="mb-5 flex flex-col gap-2 text-texte">
          {proposal === null ? (
            <p>{texts.notFound.noProposal}</p>
          ) : (
            <p>
              <strong>{proposal.name}</strong>
              {texts.notFound.proposal(writtenQuantities(proposal.quantities))}
              {(line.at_home.length > 0 || line.at_home_unknown) &&
                ` ${texts.notFound.keptAtHome(line.at_home.length > 0 ? writtenQuantities(line.at_home) : null)}`}
            </p>
          )}
          {proposal !== null && !answer.allergiesKnown && (
            <p className="text-note">
              <StrongPhrase phrase={texts.notFound.allergiesUnknown} />
            </p>
          )}
        </div>
      )}
      <div key={answer === null ? 'question' : 'answer'} className="flex flex-col gap-3">
        {answer === null ? (
          <Button busy={searching} onClick={() => void replace()}>
            {texts.notFound.replace}
          </Button>
        ) : (
          proposal !== null && (
            // oxlint-disable-next-line jsx-a11y/no-autofocus -- la réponse remplace le bouton touché : le focus reste dans la feuille
            <Button autoFocus onClick={then(() => onAccept(proposal))}>
              {texts.notFound.accept}
            </Button>
          )
        )}
        {/* oxlint-disable-next-line jsx-a11y/no-autofocus -- sans remplaçant, la réponse remplace le bouton touché */}
        <Button variant="blanc" autoFocus={answer !== null && proposal === null} onClick={then(onLater)}>
          {texts.notFound.later}
        </Button>
        <Button variant="danger" onClick={then(onWithout)}>
          {texts.notFound.without}
        </Button>
      </div>
    </Sheet>
  )
}
