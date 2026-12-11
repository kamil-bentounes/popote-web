import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState, type RefObject } from 'react'
import { ErreurApi, ErreurReseau } from '../../api/erreurs'
import { budgetOptions } from '../../api/ressources/budget'
import { bankConnectionsOptions, chooseJointAccount, type BankConnection } from '../../api/ressources/budget-bank'
import { useEnLigne } from '../../etats/reseau'
import { budgetBank as texts } from '../../textes/budget-bank'
import { Block } from '../../ui/Block'
import { Button } from '../../ui/Button'
import { LinkButton } from '../../ui/LinkButton'
import { nameOf } from '../phrases'
import { StrongPhrase } from '../StrongPhrase'
import { BankLayout, StepTitle } from './BankLayout'
import type { ReadingTarget } from './FirstReading'

/** Le compte que l'API dit choisi et en lecture (ou déjà lu) : ce que « Vérifier » cherche après un choix resté sans réponse. */
const chosenIn = (connection: BankConnection | undefined): string | null =>
  connection !== undefined && connection.state !== 'choosing_account' ? (connection.accounts.find((account) => account.chosen)?.id ?? null) : null

/**
 * L'étape 5 : les comptes rendus par la banque, par leurs quatre derniers chiffres. Aucun n'est coché d'avance, le bouton attend un
 * choix, puis la personne confirme (« Léa verra toutes les opérations de ce compte. »). Les comptes non choisis ne sont ni lus ni
 * gardés : l'API les efface au choix.
 */
export function AccountChoice({ connection, onChosen }: { connection: BankConnection; onChosen: (target: ReadingTarget) => void }) {
  const queryClient = useQueryClient()
  const online = useEnLigne()
  // Le prénom de l'autre, pour la confirmation : l'état du budget le donne (B1). Sans lui, « L'autre ».
  const { data: budget } = useQuery(budgetOptions)
  const opener = useRef<HTMLButtonElement>(null)
  const confirmation = useRef<HTMLFieldSetElement>(null)
  const yes = useRef<HTMLButtonElement>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [stale, setStale] = useState(false)
  const [checking, setChecking] = useState(false)
  const [checkedNotSaved, setCheckedNotSaved] = useState(false)

  const choose = useMutation({
    mutationFn: (accountId: string) => chooseJointAccount(connection, accountId),
    onSuccess: (updated, accountId) => {
      queryClient.setQueryData(bankConnectionsOptions.queryKey, (old) => old && { ...old, items: old.items.map((item) => (item.id === updated.id ? updated : item)) })
      onChosen({ connectionId: updated.id, accountId })
    },
    onError: (error) => {
      // Le compte ou la connexion a changé depuis la lecture (déjà branché par l'autre, version dépassée) : relire, sans rien réécrire.
      if (error instanceof ErreurApi && (error.status === 409 || error.status === 412)) {
        setStale(true)
        setSelected(null)
        setConfirming(false)
        void queryClient.invalidateQueries({ queryKey: bankConnectionsOptions.queryKey })
      }
    },
  })

  useEffect(() => {
    if (confirming) confirmation.current?.focus()
  }, [confirming])

  const send = () => {
    if (selected === null) return
    setCheckedNotSaved(false)
    choose.mutate(selected)
  }

  // Sans réponse, l'écriture est peut-être passée : on relit la connexion plutôt que de réécrire à l'aveugle.
  const check = async () => {
    setChecking(true)
    try {
      const fresh = await queryClient.fetchQuery({ ...bankConnectionsOptions, staleTime: 0 })
      const accountId = chosenIn(fresh.items.find((item) => item.id === connection.id))
      if (accountId !== null) onChosen({ connectionId: connection.id, accountId })
      else setCheckedNotSaved(true)
    } catch {
      // La relecture échoue aussi : l'écriture reste incertaine, « Vérifier » reste là.
    } finally {
      setChecking(false)
    }
  }

  const ask = texts.accounts.bubble(connection.accounts.length)
  const unsure = choose.error instanceof ErreurReseau && !checkedNotSaved
  const notSaved = checkedNotSaved || (choose.isError && !(choose.error instanceof ErreurReseau) && !stale)
  return (
    <BankLayout bubble={stale ? { strong: texts.write.stale, after: ask.after } : ask}>
      <StepTitle focus={stale}>{texts.accounts.stepTitle}</StepTitle>
      <Block className="px-3.5 py-1.5">
        <fieldset>
          <legend className="sr-seul">{texts.accounts.stepTitle}</legend>
          {connection.accounts.map((account) => (
            <label key={account.id} className="flex min-h-12 items-center gap-3 border-t-[2.5px] border-filet py-2 text-libelle titre first-of-type:border-t-0">
              <input
                type="radio"
                name={`compte-${connection.id}`}
                value={account.id}
                checked={selected === account.id}
                onChange={() => {
                  setSelected(account.id)
                  setConfirming(false)
                  setStale(false)
                }}
                className="size-6 shrink-0 accent-encre"
              />
              {texts.accounts.endsWith(account.last4)}
            </label>
          ))}
        </fieldset>
      </Block>
      <Button ref={opener} pause={selected === null} onClick={() => setConfirming(true)}>
        {texts.accounts.connect}
      </Button>
      {confirming && (
        <fieldset ref={confirmation} tabIndex={-1} className="bloc flex flex-col gap-2.5 px-3.5 py-3">
          <legend className="float-left mb-2.5 text-texte">
            <StrongPhrase phrase={texts.accounts.confirm(nameOf(budget?.partner))} />
          </legend>
          <div className="flex gap-2">
            <Button ref={yes} className="flex-1" size="petit" busy={choose.isPending || checking} onClick={send}>
              {texts.accounts.yes}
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
              {texts.accounts.no}
            </Button>
          </div>
          <WriteLine waiting={choose.isPending && !online} checking={checking} unsure={unsure} notSaved={notSaved} onCheck={() => void check()} onRetry={send} fallback={yes} />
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
  const text = { checking: texts.write.checking, waiting: texts.write.waiting, unsure: texts.write.unsure, notSaved: texts.write.notSaved }[kind]
  return (
    <p className="flex flex-wrap items-baseline gap-2 px-1 text-note">
      <span id={lineId}>{text}</span>
      {gesture === 'check' && (
        <LinkButton ref={action} aria-describedby={lineId} aria-disabled={checking || undefined} onClick={checking ? undefined : onCheck}>
          {texts.write.check}
        </LinkButton>
      )}
      {gesture === 'retry' && (
        <LinkButton ref={action} aria-describedby={lineId} onClick={onRetry}>
          {texts.retry}
        </LinkButton>
      )}
    </p>
  )
}
