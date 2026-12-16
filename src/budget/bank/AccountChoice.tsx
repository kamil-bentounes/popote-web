import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState, type RefObject } from 'react'
import { ErreurApi, ErreurReseau } from '../../api/erreurs'
import { budgetOptions } from '../../api/ressources/budget'
import { bankConnectionsOptions, chooseAccounts, fetchFreshBankConnections, type BankConnection } from '../../api/ressources/budget-bank'
import { useEnLigne } from '../../etats/reseau'
import { budgetBank } from '../../textes/budget-bank'
import { Block } from '../../ui/Block'
import { Button } from '../../ui/Button'
import { LinkButton } from '../../ui/LinkButton'
import { nameOf } from '../phrases'
import { StrongPhrase } from '../StrongPhrase'
import { BankLayout, headingOf, StepTitle, type Purpose } from './BankLayout'
import { readingTargetOf, type ReadingTarget } from './readingTarget'

/** La connexion que l'API dit choisie, en lecture ou déjà lue : ce que « Vérifier » cherche après un choix resté sans réponse. */
const isChosen = (connection: BankConnection | undefined): connection is BankConnection =>
  connection !== undefined && connection.state !== 'choosing_account' && connection.accounts.some((account) => account.chosen)

// Renouveler ou reprendre le joint garde son titre et son geste jusqu'au choix du compte (§ 11.2, § 11.4).
const jointTexts = (purpose: Purpose) => ({
  heading: headingOf('joint', purpose),
  bubble: budgetBank.accounts.bubble,
  stepTitle: budgetBank.accounts.stepTitle,
  connect: () => (purpose === 'new' ? budgetBank.accounts.connect : budgetBank.renewal[purpose].connect),
  confirm: (partner: string) => budgetBank.accounts.confirm(partner),
  yes: () => budgetBank.accounts.yes,
})
const personalTexts = (purpose: Purpose) => ({ ...budgetBank.personalAccounts, heading: headingOf('personal', purpose) })

/**
 * L'étape 5 : les comptes rendus par la banque, par leurs quatre derniers chiffres. Aucun n'est coché d'avance, le bouton attend un
 * choix, puis la personne confirme (« Léa verra toutes les opérations de ce compte. »). Un seul compte joint ; un ou plusieurs
 * comptes perso (§ 11.6). Les comptes non choisis ne sont ni lus ni gardés : l'API les efface au choix.
 */
export function AccountChoice({ connection, purpose, onChosen }: { connection: BankConnection; purpose: Purpose; onChosen: (target: ReadingTarget) => void }) {
  const personal = connection.account_use === 'personal'
  const texts = personal ? personalTexts(purpose) : jointTexts(purpose)
  const queryClient = useQueryClient()
  const online = useEnLigne()
  // Le prénom de l'autre, pour la confirmation : l'état du budget le donne (B1). Sans lui, « L'autre ».
  const { data: budget } = useQuery(budgetOptions)
  const opener = useRef<HTMLButtonElement>(null)
  const confirmation = useRef<HTMLFieldSetElement>(null)
  const yes = useRef<HTMLButtonElement>(null)
  const [selected, setSelected] = useState<readonly string[]>([])
  const [confirming, setConfirming] = useState(false)
  const [stale, setStale] = useState(false)
  const [picked, setPicked] = useState(false)
  const [checking, setChecking] = useState(false)
  const [checkedNotSaved, setCheckedNotSaved] = useState(false)

  const choose = useMutation({
    mutationFn: (accountIds: readonly string[]) => chooseAccounts(connection, accountIds),
    onSuccess: (updated) => {
      queryClient.setQueryData(bankConnectionsOptions.queryKey, (old) => old && { ...old, items: old.items.map((item) => (item.id === updated.id ? updated : item)) })
      onChosen(readingTargetOf(updated))
    },
    onError: (error) => {
      // Le compte ou la connexion a changé depuis la lecture (déjà branché par l'autre, version dépassée) : relire, sans rien réécrire.
      if (error instanceof ErreurApi && (error.status === 409 || error.status === 412)) {
        setStale(true)
        setSelected([])
        setConfirming(false)
        void queryClient.invalidateQueries({ queryKey: bankConnectionsOptions.queryKey })
      }
    },
  })

  useEffect(() => {
    if (confirming) confirmation.current?.focus()
  }, [confirming])

  const pick = (accountId: string) => {
    setSelected((current) => (!personal ? [accountId] : current.includes(accountId) ? current.filter((id) => id !== accountId) : [...current, accountId]))
    setConfirming(false)
    setStale(false)
    setPicked(true)
  }

  const send = () => {
    if (selected.length === 0) return
    setCheckedNotSaved(false)
    choose.mutate(selected)
  }

  // Sans réponse, l'écriture est peut-être passée : on relit la connexion plutôt que de réécrire à l'aveugle.
  const check = async () => {
    setChecking(true)
    try {
      const fresh = await fetchFreshBankConnections(queryClient)
      const written = fresh.items.find((item) => item.id === connection.id)
      if (isChosen(written)) onChosen(readingTargetOf(written))
      else setCheckedNotSaved(true)
    } catch {
      // La relecture échoue aussi : l'écriture reste incertaine, « Vérifier » reste là.
    } finally {
      setChecking(false)
    }
  }

  const ask = texts.bubble(connection.accounts.length)
  const unsure = choose.error instanceof ErreurReseau && !checkedNotSaved
  const notSaved = checkedNotSaved || (choose.isError && !(choose.error instanceof ErreurReseau) && !stale)
  return (
    <BankLayout bubble={stale ? { strong: budgetBank.write.stale, after: ask.after } : ask} heading={texts.heading}>
      {/* Le retour de la banque arrive sur le titre (§ 18) ; une liste relue (409, 412) l'y ramène. */}
      <StepTitle focus={stale || !picked}>{texts.stepTitle}</StepTitle>
      <Block className="px-3.5 py-1.5">
        <fieldset>
          <legend className="sr-seul">{texts.stepTitle}</legend>
          {connection.accounts.map((account) => (
            <label key={account.id} className="flex min-h-12 items-center gap-3 border-t-[2.5px] border-filet py-2 text-libelle titre first-of-type:border-t-0">
              <input
                type={personal ? 'checkbox' : 'radio'}
                name={`compte-${connection.id}`}
                value={account.id}
                checked={selected.includes(account.id)}
                onChange={() => pick(account.id)}
                className="size-6 shrink-0 accent-encre"
              />
              {budgetBank.accounts.endsWith(account.last4)}
            </label>
          ))}
        </fieldset>
      </Block>
      <Button ref={opener} pause={selected.length === 0} onClick={() => setConfirming(true)}>
        {texts.connect(selected.length)}
      </Button>
      {confirming && (
        // En bloc, jamais en flex : sous WebKit, la légende d'un `fieldset` en flex perd son `float` et se pose sur la bordure.
        <fieldset ref={confirmation} tabIndex={-1} className="bloc px-3.5 py-3">
          <legend className="float-left mb-2.5 w-full text-texte">
            <StrongPhrase phrase={texts.confirm(nameOf(budget?.partner), selected.length)} />
          </legend>
          <div className="clear-both flex flex-col gap-2.5">
            <div className="flex gap-2">
              <Button ref={yes} className="flex-1" size="petit" busy={choose.isPending || checking} onClick={send}>
                {texts.yes(selected.length)}
              </Button>
              <Button
                className="flex-1"
                size="petit"
                variant="blanc"
                onClick={() => {
                  opener.current?.focus()
                  setConfirming(false)
                }}
              >
                {budgetBank.accounts.no}
              </Button>
            </div>
            <WriteLine waiting={choose.isPending && !online} checking={checking} unsure={unsure} notSaved={notSaved} onCheck={() => void check()} onRetry={send} fallback={yes} />
          </div>
        </fieldset>
      )}
    </BankLayout>
  )
}

/**
 * Où en est l'écriture du choix (états communs, § 18) : en attente du réseau, vérifiée, incertaine ou pas notée. Pas une région
 * annoncée (la bulle est la seule de l'écran) : le focus va au geste qui suit, « Vérifier » ou « Réessayer », que la ligne décrit ;
 * le geste parti, il revient au bouton qui confirme.
 */
function WriteLine(props: { waiting: boolean; checking: boolean; unsure: boolean; notSaved: boolean; onCheck: () => void; onRetry: () => void; fallback: RefObject<HTMLButtonElement | null> }) {
  const { waiting, checking, unsure, notSaved, onCheck, onRetry, fallback } = props
  const lineId = useId()
  const action = useRef<HTMLButtonElement>(null)
  const kind = checking ? 'checking' : waiting ? 'waiting' : unsure ? 'unsure' : notSaved ? 'notSaved' : null
  const gesture = kind === 'unsure' || kind === 'checking' ? 'check' : kind === 'notSaved' ? 'retry' : null
  useEffect(() => {
    if (gesture !== null) action.current?.focus()
    else if (document.activeElement === document.body) fallback.current?.focus()
  }, [gesture, fallback])
  if (kind === null) return null
  const text = { checking: budgetBank.write.checking, waiting: budgetBank.write.waiting, unsure: budgetBank.write.unsure, notSaved: budgetBank.write.notSaved }[kind]
  return (
    <p className="flex flex-wrap items-baseline gap-2 px-1 text-note">
      <span id={lineId}>{text}</span>
      {gesture === 'check' && (
        <LinkButton ref={action} aria-describedby={lineId} aria-disabled={checking || undefined} onClick={checking ? undefined : onCheck}>
          {budgetBank.write.check}
        </LinkButton>
      )}
      {gesture === 'retry' && (
        <LinkButton ref={action} aria-describedby={lineId} onClick={onRetry}>
          {budgetBank.retry}
        </LinkButton>
      )}
    </p>
  )
}
