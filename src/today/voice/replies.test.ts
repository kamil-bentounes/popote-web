import { describe, expect, it } from 'vitest'
import { today as texts } from '../../textes/today'
import { heardAnswer, spokenText } from './replies'

describe('heardAnswer', () => {
  it.each(['oui', 'Oui.', 'OUI !', 'Valide', 'valide.', 'C’est bon', "c'est bon !", '  Oui  '])('« %s » valide', (text) => {
    expect(heardAnswer(text)).toBe('yes')
  })

  it.each(['Non.', 'non', 'Change', 'change !'])('« %s » rouvre l’écoute pour corriger', (text) => {
    expect(heardAnswer(text)).toBe('no')
  })

  it.each(['ouais', 'oui mais sans le yaourt', 'bon', 'non, change le yaourt', 'c’est bon pour moi', 'validé ?', ''])('« %s » ne répond pas à la question', (text) => {
    expect(heardAnswer(text)).toBeNull()
  })
})

describe('spokenText', () => {
  it('dit la réponse telle qu’elle s’écrit, sans ses marques de gras', () => {
    expect(
      spokenText([
        { t: 'txt', v: 'Lasagnes, yaourt, et les chips que j’estime à ' },
        { t: 'gras', v: '160 kcal' },
        { t: 'txt', v: '. Je valide ?' },
      ]),
    ).toBe('Lasagnes, yaourt, et les chips que j’estime à 160 kcal. Je valide ?')
  })

  it.each(['Il te reste 12,50 € cette semaine.', 'Il te reste 12 euros.', 'Le loyer : 1 200\u202f€.', 'Ça fait un euro de plus.', 'Il te reste 40 EUR.'])(
    'ne dit jamais un montant d’argent : « %s » devient « Je te l’affiche. »',
    (text) => {
      expect(spokenText([{ t: 'txt', v: text }])).toBe(texts.voice.shown)
    },
  )

  it('dit les grammes, les calories et les heures', () => {
    expect(spokenText([{ t: 'txt', v: 'Tu es à 1 980 kcal et 111 g de protéines, à 19 h.' }])).toBe('Tu es à 1 980 kcal et 111 g de protéines, à 19 h.')
  })
})
