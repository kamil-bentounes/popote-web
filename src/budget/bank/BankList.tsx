import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { banksOptions, type BankProposal } from '../../api/ressources/budget-bank'
import { phraseDErreur } from '../../etats/phrase-erreur'
import { budgetBank as texts } from '../../textes/budget-bank'
import { Block } from '../../ui/Block'
import { classes } from '../../ui/classes'
import { Field } from '../../ui/Field'
import { LinkButton } from '../../ui/LinkButton'

interface Labels {
  search: string
  listName: string
  none: (query: string) => string
}

const SETTLE_MS = 250

/** La valeur, une fois que la personne a cessé de taper : une recherche par mot, pas une par lettre. */
function useSettled(value: string): string {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), SETTLE_MS)
    return () => clearTimeout(timer)
  }, [value])
  return settled
}

/** « CM » pour « Crédit Mutuel », « LB » pour « La Banque Postale » : les initiales des deux premiers mots à majuscule. */
function initials(name: string): string {
  const words = name.split(/[\s'’-]+/).filter((word) => /^\p{Lu}/u.test(word))
  const letters = (words.length > 0 ? words : [name]).slice(0, 2).map((word) => word.charAt(0))
  return letters.join('').normalize('NFD').replace(/\p{M}/gu, '').toUpperCase()
}

/**
 * Une recherche et la liste des banques (ou des caisses d'un groupe) que rend l'API : l'écran n'en garde aucune copie. Toucher une
 * banque la choisit. `returnTo` : la banque choisie avant « Étape d'avant » ; le focus y revient si la liste la montre, sinon il
 * reste au titre de l'étape.
 */
export function BankList({
  group,
  labels,
  returnTo,
  onPick,
}: {
  group: string | null
  labels: Labels
  returnTo?: string
  onPick: (bank: BankProposal) => void
}) {
  const [typed, setTyped] = useState('')
  const query = useSettled(typed.trim())
  const [all, setAll] = useState(false)
  const banks = useInfiniteQuery({ ...banksOptions({ query, group, all }), placeholderData: keepPreviousData })
  const items = banks.data?.pages.flatMap((page) => page.items) ?? []
  const common = !all && query === '' && group === null
  // Pas une région annoncée (la bulle est la seule de l'écran) : la description du champ, que le lecteur d'écran lit au champ.
  const none = !banks.isPending && !banks.isError && items.length === 0 && query !== '' ? labels.none(query) : undefined
  // Une panne passagère se réessaie ; une banque que le serveur n'a pas encore branchée, non : chercher ne servirait à rien non plus.
  const failure = banks.isError && items.length === 0 ? phraseDErreur(banks.error) : null
  const closed = failure !== null && !failure.rejouable
  const list = useRef<HTMLUListElement>(null)
  // « Toutes les banques », le dernier « Plus de banques » et « Réessayer » partent avec leur geste : la liste relue, le focus va à
  // la banque de cette place plutôt que de tomber sur la page. Un geste qui reste (une page de plus, une panne de plus) le garde.
  // L'effet suit la réponse (les banques, ou la panne) : la lecture peut aller et revenir sans qu'un rendu la voie en cours.
  const focusAt = useRef<number | null>(null)
  useEffect(() => {
    const index = focusAt.current
    if (index === null || banks.isFetching) return
    focusAt.current = null
    if (document.activeElement !== document.body) return
    const buttons = list.current?.querySelectorAll('button')
    if (buttons !== undefined) buttons[Math.min(index, buttons.length - 1)]?.focus()
  }, [banks.data, banks.error, banks.isFetching])
  // Une fois la liste lue (souvent déjà en cache) ; pas après, quand la personne cherche ou parcourt.
  const loaded = !banks.isPending
  useEffect(() => {
    if (!loaded || returnTo === undefined || document.activeElement instanceof HTMLInputElement) return
    const buttons = [...(list.current?.querySelectorAll('button') ?? [])]
    buttons.find((button) => button.dataset.bank === returnTo)?.focus()
  }, [loaded, returnTo])
  const focusAfter = (index: number, gesture: () => void) => () => {
    focusAt.current = index
    gesture()
  }
  return (
    <>
      {!closed && (
        <Field type="search" label={labels.search} aide={none} autoComplete="off" enterKeyHint="search" value={typed} onChange={(event) => setTyped(event.target.value)} />
      )}
      <Block className={classes('px-3.5 py-1.5', none !== undefined && 'hidden')}>
        {banks.isPending ? (
          <div aria-hidden="true" className="squelette my-1.5 h-40" />
        ) : failure !== null ? (
          <div className="flex flex-col items-start gap-1.5 py-1.5">
            <p role="alert" className="text-texte">
              {failure.rejouable ? texts.unavailable : failure.phrase}
            </p>
            {failure.rejouable && <LinkButton onClick={focusAfter(0, () => void banks.refetch())}>{texts.retry}</LinkButton>}
          </div>
        ) : items.length === 0 ? null : (
          <ul ref={list} aria-label={labels.listName}>
            {items.map((bank) => (
              <li key={`${bank.country}-${bank.name}`} className="border-t-[2.5px] border-filet first:border-t-0">
                <button type="button" data-bank={bank.name} onClick={() => onPick(bank)} className="flex min-h-12 w-full items-center gap-3 py-2 text-left text-libelle titre">
                  <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-lilas-pale text-pastille">
                    {initials(bank.name)}
                  </span>
                  <span>{bank.name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {common && !banks.isError && (
          <button type="button" onClick={focusAfter(0, () => setAll(true))} className="flex min-h-12 w-full items-center gap-3 border-t-[2.5px] border-filet py-2 text-left text-libelle titre">
            <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-lilas-pale text-pastille">
              …
            </span>
            <span>{texts.bank.all}</span>
          </button>
        )}
        {!common && banks.hasNextPage && (
          <LinkButton className="my-1.5" onClick={focusAfter(items.length, () => void banks.fetchNextPage())} aria-busy={banks.isFetchingNextPage || undefined}>
            {texts.bank.more}
          </LinkButton>
        )}
      </Block>
    </>
  )
}
