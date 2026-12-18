// Évalue les expressions `${{ … }}` de GitHub Actions, pour juger un workflow sans GitHub (scripts/private-mode.test.mjs).
// Seule la part de la grammaire que nos workflows emploient : littéraux, chemins (`github.event.x`, `inputs.y`), `!`, `==`,
// `!=`, `&&`, `||`, parenthèses et fonctions d'état. Les règles sont celles de GitHub : `&&` et `||` rendent un de leurs
// opérandes, `==` compare deux chaînes sans tenir compte de la casse, une propriété absente vaut `null`. Une construction
// inconnue lève : un test ne juge jamais une expression qu'il aurait mal lue.

const TOKEN = /\s*(?:('(?:[^']|'')*')|(\d+(?:\.\d+)?)|(&&|\|\||==|!=|[!().])|([A-Za-z_][A-Za-z0-9_-]*))/y
const INTERPOLATION = /\$\{\{(.*?)\}\}/gs
const STATUS_FUNCTIONS = ['always', 'success', 'failure', 'cancelled']
const LITERALS = { true: true, false: false, null: null }

function tokens(expression) {
  const found = []
  const end = expression.trimEnd().length
  TOKEN.lastIndex = 0
  while (TOKEN.lastIndex < end) {
    const position = TOKEN.lastIndex
    const match = TOKEN.exec(expression)
    if (!match) throw new Error(`expression non reconnue à la position ${position} : ${expression}`)
    const [, string, number, operator, name] = match
    if (string !== undefined) found.push({ kind: 'string', text: string })
    else if (number !== undefined) found.push({ kind: 'number', text: number })
    else if (operator !== undefined) found.push({ kind: 'operator', text: operator })
    else found.push({ kind: 'name', text: name })
  }
  return found
}

export function truthy(value) {
  if (typeof value === 'number') return value !== 0 && !Number.isNaN(value)
  return value !== null && value !== undefined && value !== false && value !== ''
}

function equal(left, right) {
  if (typeof left === 'string' && typeof right === 'string') return left.toLowerCase() === right.toLowerCase()
  if (typeof left === typeof right) return left === right
  const number = (value) => (value === null || value === undefined || value === '' ? 0 : Number(value))
  return number(left) === number(right)
}

function evaluate(expression, context, dependenciesSucceeded = true) {
  const list = tokens(expression)
  const statuses = { always: true, success: dependenciesSucceeded, failure: !dependenciesSucceeded, cancelled: false }
  let position = 0
  const peek = () => list[position]
  const isOperator = (text) => peek()?.kind === 'operator' && peek().text === text
  const take = (expected) => {
    const token = peek()
    if (!token || (expected !== undefined && token.text !== expected)) throw new Error(`attendu ${expected ?? 'un jeton'} : ${expression}`)
    position += 1
    return token
  }
  const primary = () => {
    const { kind, text } = take()
    if (kind === 'string') return text.slice(1, -1).replaceAll("''", "'")
    if (kind === 'number') return Number(text)
    if (text === '(') {
      const inner = or()
      take(')')
      return inner
    }
    if (kind !== 'name') throw new Error(`jeton inattendu : ${text}`)
    if (text in LITERALS) return LITERALS[text]
    if (isOperator('(')) {
      take()
      take(')')
      if (!STATUS_FUNCTIONS.includes(text)) throw new Error(`fonction non prise en charge : ${text}`)
      return statuses[text]
    }
    let value = context[text] ?? null
    while (isOperator('.')) {
      take()
      const key = take().text
      value = value !== null && typeof value === 'object' ? (value[key] ?? null) : null
    }
    return value
  }
  const unary = () => {
    if (isOperator('!')) {
      take()
      return !truthy(unary())
    }
    return primary()
  }
  const comparison = () => {
    let value = unary()
    while (isOperator('==') || isOperator('!=')) {
      const { text } = take()
      const same = equal(value, unary())
      value = text === '==' ? same : !same
    }
    return value
  }
  const and = () => {
    let value = comparison()
    while (isOperator('&&')) {
      take()
      const right = comparison()
      value = truthy(value) ? right : value
    }
    return value
  }
  const or = () => {
    let value = and()
    while (isOperator('||')) {
      take()
      const right = and()
      value = truthy(value) ? value : right
    }
    return value
  }
  const value = or()
  if (position < list.length) throw new Error(`reste inattendu : ${expression}`)
  return value
}

/** Un champ du workflow : sa valeur s'il n'est qu'une expression, sinon son texte, chacune remplacée. */
export function interpolate(field, context) {
  if (typeof field !== 'string') return field
  const whole = /^\$\{\{(.*)\}\}$/s.exec(field.trim())
  if (whole && !whole[1].includes('}}')) return evaluate(whole[1], context)
  return field.replace(INTERPOLATION, (_, expression) => {
    const value = evaluate(expression, context)
    return value === null ? '' : String(value)
  })
}

/** Un `if:` de job ou d'étape : sans fonction d'état, GitHub y ajoute `success() &&`. */
export function condition(field, context, dependenciesSucceeded = true) {
  if (field === undefined || field === null) return dependenciesSucceeded
  const text = String(field).trim()
  const whole = /^\$\{\{(.*)\}\}$/s.exec(text)
  const expression = whole ? whole[1] : text
  const value = truthy(evaluate(expression, context, dependenciesSucceeded))
  const usesStatus = tokens(expression).some(({ kind, text: name }) => kind === 'name' && STATUS_FUNCTIONS.includes(name))
  return usesStatus ? value : dependenciesSucceeded && value
}
