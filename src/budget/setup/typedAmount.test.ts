import { describe, expect, it } from 'vitest'
import { chargeAmountError, parseCharge, parseIncome, withDecimalComma } from './typedAmount'

describe('parseIncome : un revenu net par mois, en euros entiers, de 0 à 99 999 € (spec du monde Budget, § 5.1 ; l’API, `RevenuDit`)', () => {
  it.each([
    ['2600', 260_000],
    ['2 600', 260_000],
    ['2\u00a0600\u00a0€', 260_000],
    ['2\u202f600 €', 260_000],
    [' 1400€ ', 140_000],
    ['0', 0],
    ['99999', 9_999_900],
    ['2 134,00', 213_400],
    ['1 400,0 €', 140_000],
    ['99 999,00', 9_999_900],
  ])('lit « %s » en %i centimes', (text, cents) => {
    expect(parseIncome(text)).toBe(cents)
  })

  it.each(['', '   ', '€', '100000', '-5', '99999,01', '2 600,50', '2134,56', '1 400,5 €', '0,01', '2600,505', ',5', '2600,', '2.600', '12a', 'deux mille', '1e3', '0x10', '2 6 0 0 0 0'])('refuse « %s »', (text) => {
    expect(parseIncome(text)).toBeNull()
  })
})

describe('parseCharge : le montant d’une charge, de 0,01 à 99 999 € (§ 5.2 ; l’API, `ChargeDite`)', () => {
  it.each([
    ['0,01', 1],
    ['60', 6_000],
    ['62,50', 6_250],
    ['60\u00a0€', 6_000],
    ['99\u202f999', 9_999_900],
  ])('lit « %s » en %i centimes', (text, cents) => {
    expect(parseCharge(text)).toBe(cents)
  })

  it.each(['0', '0,00', '-5', '100 000', '99 999,01', 'soixante', '12,345', ''])('refuse « %s »', (text) => {
    expect(parseCharge(text)).toBeNull()
  })
})

describe('withDecimalComma : un montant de charge tapé avec un point pour les centimes, réécrit avec la virgule', () => {
  it.each([
    ['78.40', '78,40'],
    [' 78.4 ', '78,4'],
    ['1 200.50 €', '1 200,50 €'],
  ])('« %s » se lit « %s »', (text, fixed) => {
    expect(withDecimalComma(text)).toBe(fixed)
    expect(parseCharge(fixed)).not.toBeNull()
  })

  // « 2.600 » : 2,60 € ou 2 600 € selon l'habitude, le point n'y est pas lu ; une virgule n'aiderait pas un montant hors bornes.
  it.each(['2.600', '78,40', '78', '0.00', '100000.50', '78.40.1', '.40', ''])('rien pour « %s »', (text) => {
    expect(withDecimalComma(text)).toBeNull()
  })
})

describe('chargeAmountError : ce que dit le champ d’un montant de charge refusé', () => {
  it.each([
    ['78.40', 'Écris les centimes après une virgule\u202f: 78,40.'],
    ['1150,005', 'Deux chiffres après la virgule, au plus.'],
    ['1 150,0050 €', 'Deux chiffres après la virgule, au plus.'],
    // Le point n'est pas lu (« 1.150 » serait aussi 1 150 €), et des centimes en trop ne sauvent pas un montant hors bornes.
    ['1150.005', 'Un montant de 0,01 à 99 999 €.'],
    ['0,001', 'Un montant de 0,01 à 99 999 €.'],
    ['100000,005', 'Un montant de 0,01 à 99 999 €.'],
    ['douze', 'Un montant de 0,01 à 99 999 €.'],
  ])('« %s » : %s', (text, error) => {
    expect(chargeAmountError(text)).toBe(error)
  })
})
