import { useCallback, useId, useRef, useState, type FocusEvent, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { nouvelleCle } from '../../api/idempotence'
import type { Seat, Setup } from '../../api/ressources/budget-setup'
import { budgetSetup as texts } from '../../textes/budget-setup'
import { Avatar } from '../../ui/Avatar'
import { Block } from '../../ui/Block'
import { Field } from '../../ui/Field'
import { toneAmong } from '../../ui/memberTone'
import { formatAmount } from '../amount'
import { parseIncome } from './typedAmount'
import { STEP } from './useDraftWrites'
import { send, type DraftWrites } from './send'
import { WriteLine } from './WriteLine'

const NAME_MAX = 30

/**
 * Les revenus nets du foyer (spec du monde Budget, § 5.1) : le sien d'abord, celui de l'autre ensuite, chacun noté en quittant son
 * champ ou d'un « Entrée ». Le revenu de l'autre, quand l'API ne le laisse pas dire, se lit sans s'écrire. Un foyer où l'autre n'a
 * pas encore de place la fait d'abord nommer. Sous chaque champ, une petite ligne dit où en est son écriture ; sous le bloc, celle
 * de l'avancée vers les charges, et l'attente du réseau.
 */
export function Incomes({ setup, writes }: { setup: Setup; writes: DraftWrites }) {
  const headingId = useId()
  const me = setup.places.find((place) => place.is_me)
  const other = setup.places.find((place) => !place.is_me)
  const taken = setup.places.map((place) => place.color_slot)
  const handOff = useFocusHandOff()
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-1">
      <h2 id={headingId} className="sr-seul">
        {texts.incomes.name}
      </h2>
      <Block className="p-0">
        <ul className="grid grid-cols-2 divide-x-[3px] divide-encre">
          {me && <IncomeField seat={me} taken={taken} writes={writes} />}
          {other?.display_name ? (
            <IncomeField seat={other} taken={taken} writes={writes} inputRef={handOff.arrive} />
          ) : (
            <OtherName writes={writes} onKeyDown={handOff.keyDown} onBlur={handOff.blur} />
          )}
        </ul>
      </Block>
      <WriteLine writes={writes} failure={writes.failureOf(STEP)} pending={writes.pending} />
    </section>
  )
}

/**
 * Tab hors du prénom de l'autre : son revenu, le champ suivant, n'existe qu'une fois la place nommée par l'API. Il prend alors le
 * focus (§ 18), sauf si la personne l'a porté ailleurs entre-temps.
 */
function useFocusHandOff() {
  const tabbing = useRef(false)
  // Là où Tab a porté le focus en quittant le prénom ; `null` : rien à passer.
  const landing = useRef<Element | null>(null)
  const keyDown = useCallback((event: KeyboardEvent) => {
    tabbing.current = event.key === 'Tab' && !event.shiftKey
  }, [])
  const blur = useCallback((event: FocusEvent) => {
    landing.current = tabbing.current ? (event.relatedTarget ?? document.body) : null
    tabbing.current = false
  }, [])
  const arrive = useCallback((input: HTMLInputElement | null) => {
    if (input !== null && landing.current !== null && document.activeElement === landing.current) input.focus()
    landing.current = null
  }, [])
  return { keyDown, blur, arrive }
}

function IncomeField({
  seat,
  taken,
  writes,
  inputRef,
}: {
  seat: Seat
  taken: readonly (number | null)[]
  writes: DraftWrites
  inputRef?: (input: HTMLInputElement | null) => void
}) {
  const name = seat.display_name
  const saved = seat.income?.amount_cents ?? null
  // `null` : le champ montre le revenu du brouillon. Sinon, ce que la personne tape, gardé tant qu'il n'est pas noté.
  const [typed, setTyped] = useState<string | null>(null)
  const [invalid, setInvalid] = useState(false)
  // Le brouillon change (l'écriture est notée, ou l'écran recharge un brouillon périmé) : le champ reprend sa valeur.
  const [shownFrom, setShownFrom] = useState({ saved, reloads: writes.reloads })
  if (shownFrom.saved !== saved || shownFrom.reloads !== writes.reloads) {
    setShownFrom({ saved, reloads: writes.reloads })
    setTyped(null)
    setInvalid(false)
  }

  // « Entrée » sur un revenu déjà noté vaut « c'est bon » : il fait avancer un brouillon complet. Quitter le champ, non.
  const save = (confirm: boolean) => {
    if (typed !== null) {
      const cents = parseIncome(typed)
      setInvalid(cents === null)
      if (cents === null) return
      if (cents !== saved) return send(writes, { kind: 'income', seatId: seat.id, cents }, confirm)
      setTyped(null)
    }
    if (confirm) writes.advance()
  }
  const failure = writes.failureOf({ kind: 'income', seatId: seat.id })

  return (
    <Column
      avatar={<Avatar name={name ?? texts.incomes.you} letter={(name ?? texts.incomes.you).charAt(0).toUpperCase()} tone={toneAmong(seat.color_slot, taken)} className={AVATAR} />}
      onSubmit={() => save(true)}
      line={<WriteLine writes={writes} failure={failure} />}
    >
      <Field
        ref={inputRef}
        label={name === null ? texts.incomes.youEarn : texts.incomes.earns(name)}
        autoComplete="off"
        inputMode="decimal"
        placeholder={texts.incomes.unknown}
        value={typed ?? (saved === null ? '' : formatAmount(saved))}
        readOnly={!seat.income_editable}
        aide={seat.income_editable || name === null || saved !== null ? undefined : texts.incomes.theirsToSay(name)}
        onChange={(event) => setTyped(event.target.value)}
        onBlur={() => save(false)}
        erreur={invalid || failure?.status === 'invalid' ? texts.incomes.invalid : undefined}
      />
    </Column>
  )
}

/** La place de l'autre, à nommer : il n'a pas encore rejoint le foyer, ou sa place est restée vide après un départ. */
function OtherName({ writes, onKeyDown, onBlur }: { writes: DraftWrites; onKeyDown: (event: KeyboardEvent) => void; onBlur: (event: FocusEvent) => void }) {
  const [typed, setTyped] = useState('')
  const [invalid, setInvalid] = useState(false)
  const save = (confirm: boolean) => {
    const name = typed.normalize('NFC').trim()
    if (!confirm && name === '') return
    const valid = name !== '' && [...name].length <= NAME_MAX
    setInvalid(!valid)
    // Un identifiant neuf à chaque nom : l'API renomme la place encore vide plutôt que d'en poser une seconde.
    if (valid) send(writes, { kind: 'seat', id: crypto.randomUUID(), name, key: nouvelleCle() }, confirm)
  }
  const failure = writes.failureOf({ kind: 'seat' })
  return (
    <Column avatar={<Avatar free className={AVATAR} />} onSubmit={() => save(true)} line={<WriteLine writes={writes} failure={failure} />}>
      <Field
        label={texts.incomes.otherName}
        autoComplete="off"
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        onKeyDown={onKeyDown}
        onBlur={(event) => {
          onBlur(event)
          save(false)
        }}
        erreur={invalid || failure?.status === 'invalid' ? texts.incomes.otherNameInvalid : undefined}
      />
    </Column>
  )
}

// Aligné sur le champ, sous son libellé.
const AVATAR = 'mt-7 size-9.5 shrink-0 rounded-[13px] text-champ shadow-none'

// La ligne d'écriture court sous l'avatar aussi : « Réessayer » n'y tiendrait pas à côté, dans une demi-largeur de téléphone.
function Column({ avatar, onSubmit, line, children }: { avatar: ReactNode; onSubmit: () => void; line: ReactNode; children: ReactNode }) {
  const submit = (event: FormEvent) => {
    event.preventDefault()
    onSubmit()
  }
  return (
    <li className="flex min-w-0 flex-col px-2.5 py-2">
      <div className="flex items-start gap-2">
        {avatar}
        <form noValidate onSubmit={submit} className="min-w-0 flex-auto">
          {children}
        </form>
      </div>
      {line}
    </li>
  )
}
