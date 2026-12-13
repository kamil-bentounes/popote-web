import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { COURBES, DUREES, RANG_MAX, variantesEntree, variantesJauge, variantesMaintien, variantesRemplissage, variantesFeuille, variantesTampon, variantesTremblement, dureeSortieFeuille, variantesConfetti, COURBE_CONFETTI, variantesAnneau, variantesFermeture, variantesAgitation, variantesEnvol, variantesChangement, variantesBrique, variantesPoint, RANG_MAX_FRISE, chiffreDescendu, FIN_DU_CHIFFRE, variantesCloche, variantesSecousse } from './mouvement'

const jetons = readFileSync(resolve(process.cwd(), 'src/styles/jetons.css'), 'utf8')
const jeton = (nom: string): string => {
  const valeur = new RegExp(`--${nom}:\\s*([^;]+);`).exec(jetons)?.[1]
  if (valeur === undefined) throw new Error(`jeton --${nom} introuvable dans jetons.css`)
  return valeur.trim()
}
const ms = (valeur: string): number => Number(/^(\d+)ms$/.exec(valeur)?.[1])
const courbe = (valeur: string): number[] => /^cubic-bezier\(([^)]+)\)/.exec(valeur)![1]!.split(',').map(Number)

describe('mouvement : les constantes sont celles des jetons', () => {
  it.each([
    ['entree', 'duree-entree'],
    ['decalageEntree', 'decalage-entree'],
    ['ecran', 'duree-ecran'],
    ['appui', 'duree-appui'],
  ] as const)('DUREES.%s vaut --%s', (cle, nom) => {
    expect(DUREES[cle]).toBe(ms(jeton(nom)))
  })

  it.each([
    ['rebond', 'ease-rebond'],
    ['sortie', 'ease-sortie'],
  ] as const)('COURBES.%s vaut --%s', (cle, nom) => {
    expect([...COURBES[cle]]).toEqual(courbe(jeton(nom)))
  })
})

describe('variantesEntree', () => {
  it('le premier élément (rang 0) n’a aucun retard : il porte le LCP', () => {
    expect(variantesEntree(0, false).transition.delay).toBe(0)
  })

  it('chaque rang retarde de 70 ms (en secondes pour Motion)', () => {
    expect(variantesEntree(2, false).transition.delay).toBe(0.14)
    expect(variantesEntree(3, false).transition.delay).toBe(0.21)
  })

  it('part de l’opacité nulle, monte de 36 px en rapetissé, et arrive à plat avec la courbe rebond', () => {
    const { initial, animate, transition } = variantesEntree(1, false)
    expect(initial).toEqual({ opacity: 0, y: 36, scale: 0.92 })
    expect(animate).toEqual({ opacity: 1, y: 0, scale: 1 })
    expect(transition.duration).toBe(0.55)
    expect(transition.ease).toEqual([0.34, 1.56, 0.64, 1])
  })

  it('au-delà du rang maximal, les éléments arrivent ensemble (l’entrée entière reste sous 1,2 s)', () => {
    const dernier = variantesEntree(RANG_MAX, false).transition.delay
    expect(variantesEntree(RANG_MAX + 25, false).transition.delay).toBe(dernier)
    expect(dernier + DUREES.entree / 1000).toBeLessThan(1.2)
  })

  it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])('refuse le rang %s', (rang) => {
    expect(() => variantesEntree(rang, false)).toThrow(RangeError)
  })

  describe('en mouvement réduit', () => {
    it.each([0, 2, RANG_MAX + 3])('rang %i : ni y, ni scale, ni rotate, seulement l’opacité, en 1 ms et sans retard', (rang) => {
      const { initial, animate, transition } = variantesEntree(rang, true)
      for (const etat of [initial, animate]) {
        expect(Object.keys(etat)).toEqual(['opacity'])
      }
      expect(transition.duration).toBe(0.001)
      expect(transition.delay).toBe(0)
    })
  })
})

describe('variantesTampon', () => {
  it('part invisible (échelle nulle), penché de -40 degrés, et arrive à 8 degrés, à l’échelle, en 550 ms avec la courbe rebond', () => {
    const { initial, animate, transition } = variantesTampon(false)
    expect(initial).toEqual({ rotate: -40, scale: 0 })
    expect(animate).toEqual({ rotate: 8, scale: 1 })
    expect(transition.duration).toBe(0.55)
    expect(transition.ease).toEqual([0.34, 1.56, 0.64, 1])
  })

  it('arrive avec la même durée que l’entrée d’écran (jeton --duree-entree)', () => {
    expect(variantesTampon(false).transition.duration).toBe(variantesEntree(0, false).transition.duration)
  })

  it('en mouvement réduit : ni rotate, ni scale, seulement l’opacité, en 1 ms', () => {
    const { initial, animate, transition } = variantesTampon(true)
    for (const etat of [initial, animate]) expect(Object.keys(etat)).toEqual(['opacity'])
    expect(initial.opacity).toBe(0)
    expect(animate.opacity).toBe(1)
    expect(transition.duration).toBe(0.001)
  })
})

describe('mouvement : les durées de la jauge et du suivi sont celles du système', () => {
  // Ces deux durées ne sont pas des jetons : elles sont écrites dans les règles de `composants.css` du système (la transition de
  // `.jauge > i`, l'animation `remplit`), que le portage a retirées au profit de Motion.
  const systeme = readFileSync(resolve(process.cwd(), '.design/systeme/composants.css'), 'utf8')

  it('DUREES.jauge vaut la transition de `.jauge > i` (0,9 s) et sa courbe est le rebond', () => {
    expect(systeme).toMatch(/\.jauge > i \{[^}]*transition: width 0\.9s var\(--ease-rebond\)/)
    expect(DUREES.jauge).toBe(900)
  })

  it('DUREES.remplissage vaut l’animation `remplit` du suivi (0,6 s), à la courbe de sortie', () => {
    expect(systeme).toMatch(/animation: remplit 0\.6s var\(--ease-sortie\)/)
    expect(DUREES.remplissage).toBe(600)
  })

  it('DUREES.tremblement vaut l’animation `tremble` des cases (0,42 s), de 10 px de part et d’autre', () => {
    expect(systeme).toMatch(/\.cases\[data-etat="faux"\] \{ animation: tremble 0\.42s; \}/)
    expect(systeme).toMatch(/@keyframes tremble \{ 0%, 100% \{ transform: translateX\(0\); \} 20%, 60% \{ transform: translateX\(-10px\); \} 40%, 80% \{ transform: translateX\(10px\); \} \}/)
    expect(DUREES.tremblement).toBe(420)
  })
})

describe('variantesTremblement', () => {
  it('une fois, 10 px à gauche puis à droite, aux cinquièmes de 0,42 s des images clés du système', () => {
    const { initial, animate, transition } = variantesTremblement(true, false)
    expect(initial).toEqual({ x: 0 })
    expect(animate).toEqual({ x: [0, -10, 10, -10, 10, 0] })
    expect(transition.duration).toBe(0.42)
    expect(transition.times).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1])
  })

  it('une saisie ou un code juste ne tremble pas : la case reste à sa place', () => {
    const { initial, animate } = variantesTremblement(false, false)
    expect(initial).toEqual({ x: 0 })
    expect(animate).toEqual({ x: 0 })
  })

  it('en mouvement réduit, un faux code ne bouge pas non plus (le message le dit)', () => {
    const { animate, transition } = variantesTremblement(true, true)
    expect(animate).toEqual({ x: 0 })
    expect(transition.duration).toBe(0.001)
  })
})

describe('variantesJauge', () => {
  it('part de zéro et arrive à la part demandée, en 0,9 s avec la courbe rebond', () => {
    const { initial, animate, transition } = variantesJauge(64, false)
    expect(initial).toEqual({ '--part': '0%' })
    expect(animate).toEqual({ '--part': '64%' })
    expect(transition.duration).toBe(0.9)
    expect(transition.ease).toEqual([0.34, 1.56, 0.64, 1])
  })

  it('en mouvement réduit : la part est posée en 1 ms, sans courbe qui déborde', () => {
    const { animate, transition } = variantesJauge(64, true)
    expect(animate).toEqual({ '--part': '64%' })
    expect(transition.duration).toBe(0.001)
    expect(transition.ease).toBeUndefined()
  })
})

describe('variantesRemplissage', () => {
  it('remplit l’étape de 0 à 100 % en 0,6 s avec la courbe de sortie', () => {
    const { initial, animate, transition } = variantesRemplissage(false)
    expect(initial).toEqual({ width: '0%' })
    expect(animate).toEqual({ width: '100%' })
    expect(transition.duration).toBe(0.6)
    expect(transition.ease).toEqual([0.22, 1, 0.36, 1])
  })

  it('en mouvement réduit : l’étape est pleine en 1 ms', () => {
    expect(variantesRemplissage(true).transition.duration).toBe(0.001)
  })
})

describe('variantesAnneau', () => {
  it('l’anneau se ferme, de rien au cercle entier, en 1,1 s (spec « Entrer », § 10)', () => {
    const { initial, animate, transition } = variantesAnneau(false)
    expect(initial).toEqual({ pathLength: 0 })
    expect(animate).toEqual({ pathLength: 1 })
    expect(transition).toEqual({ duration: 1.1, ease: 'easeInOut' })
  })

  it('en mouvement réduit : fermé en 1 ms', () => {
    expect(variantesAnneau(true)).toEqual({ initial: { pathLength: 0 }, animate: { pathLength: 1 }, transition: { duration: 0.001 } })
  })
})

describe('variantesFermeture', () => {
  it('la ligne se replie jusqu’à rien et s’efface, en 0,45 s à la courbe de sortie (prototype « Entrer »)', () => {
    expect(variantesFermeture(false)).toEqual({ exit: { opacity: 0, height: 0, paddingTop: 0, paddingBottom: 0 }, transition: { duration: 0.45, ease: COURBES.sortie } })
  })

  it('en mouvement réduit : elle s’efface en 1 ms, sans se replier', () => {
    expect(variantesFermeture(true)).toEqual({ exit: { opacity: 0 }, transition: { duration: 0.001 } })
  })
})

describe('variantesMaintien', () => {
  it('au repos le voile est vide ; tenu, il se remplit en `dureeMs` exactement, en ligne droite : il montre le temps qui reste', () => {
    expect(variantesMaintien('repos', 2000, false).animate).toEqual({ width: '0%' })
    const { initial, animate, transition } = variantesMaintien('tenu', 2000, false)
    expect(initial).toEqual({ width: '0%' })
    expect(animate).toEqual({ width: '100%' })
    expect(transition.duration).toBe(2)
    expect(transition.ease).toBe('linear')
  })

  it('la durée suit `dureeMs` (en secondes pour Motion)', () => {
    expect(variantesMaintien('tenu', 500, false).transition.duration).toBe(0.5)
  })

  it('relâché, le voile se vide vite ; abouti, il reste plein', () => {
    expect(variantesMaintien('repos', 2000, false).transition.duration).toBe(0.12)
    const abouti = variantesMaintien('abouti', 2000, false)
    expect(abouti.animate).toEqual({ width: '100%' })
    expect(abouti.transition.duration).toBe(0.001)
  })

  it('le mouvement réduit garde le remplissage : c’est la jauge du geste, pas un décor ; seul le retour est instantané', () => {
    expect(variantesMaintien('tenu', 2000, true).transition.duration).toBe(2)
    // Sans cela Motion pose `width` d'un coup sous `reducedMotion="always"` (c'est une valeur de position) : constaté dans Chromium.
    expect(variantesMaintien('tenu', 2000, true).transition.reduceMotion).toBe(false)
    expect(variantesMaintien('repos', 2000, true).transition.duration).toBe(0.001)
  })
})

describe('variantesFeuille', () => {
  it('monte de 105 % à 0 en 500 ms avec la courbe de sortie (la règle `.feuille` et `@keyframes monte` du système)', () => {
    const { animate, transition } = variantesFeuille(true, false)
    expect(animate).toEqual({ y: '0%' })
    expect(transition.duration).toBe(0.5)
    expect(transition.ease).toEqual([0.22, 1, 0.36, 1])
  })

  it('redescend à 105 % avec la même durée et la même courbe', () => {
    const { animate, transition } = variantesFeuille(false, false)
    expect(animate).toEqual({ y: '105%' })
    expect(transition.duration).toBe(variantesFeuille(true, false).transition.duration)
    expect(transition.ease).toEqual([0.22, 1, 0.36, 1])
  })

  it('en panneau, elle glisse de côté, de 105 % à droite à 0, avec la même durée et la même courbe', () => {
    expect(variantesFeuille(true, false, true)).toEqual({ ...variantesFeuille(true, false), animate: { x: '0%' } })
    expect(variantesFeuille(false, false, true)).toEqual({ ...variantesFeuille(false, false), animate: { x: '105%' } })
  })

  it('en mouvement réduit elle se pose et se retire en 1 ms, sans glisser', () => {
    for (const visible of [true, false]) {
      const { transition } = variantesFeuille(visible, true)
      expect(transition.duration).toBe(0.001)
      expect(transition.ease).toBeUndefined()
    }
  })
})

describe('dureeSortieFeuille', () => {
  it('attend la fin du glissement avant de fermer : la durée de l’écran, 500 ms', () => {
    expect(dureeSortieFeuille(false)).toBe(DUREES.ecran)
  })

  it('en mouvement réduit il n’y a rien à attendre', () => {
    expect(dureeSortieFeuille(true)).toBe(0)
  })
})

describe('variantesConfetti', () => {
  const particule = { couleur: 2, dx: 120, dy: 150, rotation: -300, duree: 1.7 }

  it('la particule part de l’origine, entière, et finit à sa place, tournée et disparue (le script de la référence)', () => {
    const { initial, animate, transition } = variantesConfetti(particule)
    expect(initial).toEqual({ x: 0, y: 0, rotate: 0, opacity: 1 })
    expect(animate).toEqual({ x: 120, y: 150, rotate: -300, opacity: 0 })
    expect(transition.duration).toBe(1.7)
    expect([...transition.ease]).toEqual([0.2, 0.6, 0.4, 1])
  })

  it('la courbe est celle de la référence : le script de démonstration écrit `cubic-bezier(.2,.6,.4,1)`', () => {
    const systeme = readFileSync(resolve(process.cwd(), '.design/systeme/reference.html'), 'utf8')
    expect(systeme).toContain("easing: 'cubic-bezier(.2,.6,.4,1)'")
    expect([...COURBE_CONFETTI]).toEqual([0.2, 0.6, 0.4, 1])
  })
})

describe('variantesChangement', () => {
  it('une phrase qui change rebondit de 90 % à 100 %, en 500 ms (jeton --duree-ecran) avec la courbe rebond', () => {
    const { initial, animate, transition } = variantesChangement(true, false)
    expect(initial).toEqual({ scale: 0.9 })
    expect(animate).toEqual({ scale: 1 })
    expect(transition.duration).toBe(DUREES.ecran / 1000)
    expect(transition.ease).toEqual(COURBES.rebond)
  })

  it('à sa première apparition, la phrase est déjà en place : seule une phrase qui change rebondit', () => {
    expect(variantesChangement(false, false).initial).toBe(false)
  })

  it('en mouvement réduit, elle change sans rebondir', () => {
    expect(variantesChangement(true, true).initial).toBe(false)
  })
})

describe('variantesPoint', () => {
  const fin = ({ transition }: ReturnType<typeof variantesPoint>) => transition.delay + (transition.repeat + 1) * transition.duration

  it('chaque point saute de 6 px et retombe, avec la durée d’une entrée, l’un après l’autre', () => {
    expect(variantesPoint(0, false).animate.y).toEqual([0, -6, 0])
    expect(variantesPoint(0, false).transition.duration).toBe(DUREES.entree / 1000)
    expect([0, 1, 2].map((rang) => variantesPoint(rang, false).transition.delay)).toEqual([0, 0.07, 0.14])
  })

  it('s’arrête avant 5 s, même le dernier point (WCAG 2.2.2) : Popote qui cherche encore garde sa marmite', () => {
    expect(fin(variantesPoint(2, false))).toBeLessThan(5)
    expect(fin(variantesPoint(2, false))).toBeGreaterThan(4)
  })

  it('en mouvement réduit, les points ne bougent pas', () => {
    expect(variantesPoint(1, true)).toEqual({ animate: { y: 0 }, transition: { duration: 0.001, delay: 0, repeat: 0 } })
  })
})

describe('variantesAgitation', () => {
  // La fin du dernier mouvement, en secondes : le retard, puis chaque passage et la pause qui le suit, sauf la dernière.
  const fin = ({ transition }: ReturnType<typeof variantesAgitation>) =>
    transition.delay + (transition.repeat + 1) * transition.duration + transition.repeat * transition.repeatDelay

  it('l’icône penche de −9° puis 7° en grossissant de 12 %, puis revient à plat', () => {
    const { animate } = variantesAgitation(false)
    expect(animate.rotate).toEqual([0, -9, 7, 0])
    expect(animate.scale).toEqual([1, 1.12, 1.12, 1])
  })

  it('une fois toutes les 1,8 s (spec « Aujourd’hui », § 11), avec la durée et la courbe d’une entrée', () => {
    const { transition } = variantesAgitation(false)
    expect(transition.duration).toBe(DUREES.entree / 1000)
    expect(transition.ease).toEqual(COURBES.rebond)
    expect(transition.duration + transition.repeatDelay).toBeCloseTo(DUREES.agitation / 1000)
  })

  it('s’arrête avant 5 s : un mouvement qui démarre seul et dure plus longtemps devrait pouvoir s’arrêter (WCAG 2.2.2)', () => {
    const agitation = variantesAgitation(false)
    expect(agitation.transition.repeat).toBeGreaterThan(0)
    expect(fin(agitation)).toBeLessThan(5)
  })

  it('en mouvement réduit, l’icône ne s’agite pas', () => {
    const { animate } = variantesAgitation(true)
    expect(animate).toEqual({ rotate: 0, scale: 1 })
    })
  })

describe('variantesCloche et variantesSecousse : l’alarme (§ 11.3)', () => {
  const fin = ({ transition }: { transition: { duration: number; repeat: number } }) => (transition.repeat + 1) * transition.duration

  it('la cloche balance de −22° à 22° autour de son anneau, puis revient droite (prototype « Cuisiner », scène de l’alarme)', () => {
    const { animate, transition } = variantesCloche(false)
    expect(animate.rotate).toEqual([0, -22, 22, 0])
    expect(transition.duration).toBe(DUREES.cloche / 1000)
  })

  it('la marmite secoue de 6 px de chaque côté, puis revient en place', () => {
    const { animate, transition } = variantesSecousse(false)
    expect(animate.x).toEqual([0, -6, 6, 0])
    expect(transition.duration).toBe(DUREES.secousse / 1000)
  })

  it('l’une et l’autre s’arrêtent avant 5 s (WCAG 2.2.2) : le rappel de chaque minute les relance', () => {
    for (const mouvement of [variantesCloche(false), variantesSecousse(false)]) {
      expect(mouvement.transition.repeat).toBeGreaterThan(0)
      expect(fin(mouvement)).toBeLessThan(5)
    }
  })

  it('en mouvement réduit, ni la cloche ni la marmite ne bougent : le plein écran jaune et le son suffisent', () => {
    expect(variantesCloche(true).animate).toEqual({ rotate: 0 })
    expect(variantesSecousse(true).animate).toEqual({ x: 0 })
  })
})

describe('variantesEnvol', () => {
  it('l’enveloppe part du bas vers le haut à droite en tournant de 30 degrés et en rapetissant, en 1,1 s (spec « Entrer », § 10 ; prototype)', () => {
    const { initial, animate, transition } = variantesEnvol()
    expect(initial).toEqual({ x: 0, y: 0, rotate: 0, scale: 1.2 })
    expect(animate).toEqual({ x: 240, y: -730, rotate: 30, scale: 0.5 })
    expect(transition).toEqual({ duration: DUREES.envol / 1000, ease: 'easeIn' })
    expect(DUREES.envol).toBe(1100)
  })
})

describe('variantesBrique', () => {
  const depart = { top: '3rem', left: '25%' }
  const arrivee = { top: '9rem', left: '40%' }

  it('la brique vole de sa recette à sa ligne en 0,9 s, 0,3 s après le plan puis 45 ms par rang (prototype « Cuisiner »)', () => {
    const { initial, animate, transition } = variantesBrique(depart, arrivee, 3, false)
    expect(initial).toEqual(depart)
    expect(animate).toEqual(arrivee)
    expect(transition).toEqual({ duration: 0.9, delay: 0.435, ease: COURBES.sortie })
  })

  it('au-delà du rang maximal, les briques partent ensemble : la plus grande frise est posée avant 5 s (WCAG 2.2.2)', () => {
    const derniere = variantesBrique(depart, arrivee, RANG_MAX_FRISE, false).transition
    expect(variantesBrique(depart, arrivee, RANG_MAX_FRISE + 60, false).transition.delay).toBe(derniere.delay)
    expect(derniere.delay + derniere.duration).toBeLessThan(5)
  })

  it('en mouvement réduit, la brique est à sa place dans la frise dès le début', () => {
    const { initial, animate, transition } = variantesBrique(depart, arrivee, 3, true)
    expect(initial).toBe(false)
    expect(animate).toEqual(arrivee)
    expect(transition.duration).toBe(0.001)
    expect(transition.delay).toBe(0)
  })

  it.each([-1, 0.5, Number.NaN])('refuse le rang %s', (rang) => {
    expect(() => variantesBrique(depart, arrivee, rang, false)).toThrow(RangeError)
  })
})

describe('chiffreDescendu', () => {
  it('reste au temps « l’une après l’autre » tant que les briques ne sont pas parties', () => {
    expect(chiffreDescendu(185, 110, 0)).toBe(185)
    expect(chiffreDescendu(185, 110, DUREES.departFrise)).toBe(185)
  })

  it('descend sans jamais remonter, en minutes entières, jusqu’au temps du plan', () => {
    const suite = Array.from({ length: 41 }, (_, pas) => chiffreDescendu(185, 110, (pas * FIN_DU_CHIFFRE) / 40))
    expect(suite.every(Number.isInteger)).toBe(true)
    expect(suite).toEqual(suite.toSorted((one, other) => other - one))
    expect(suite.at(-1)).toBe(110)
  })

  it('est au temps du plan à la fin de la descente, en 3,1 s, et y reste', () => {
    expect(FIN_DU_CHIFFRE).toBe(3100)
    expect(chiffreDescendu(185, 110, FIN_DU_CHIFFRE)).toBe(110)
    expect(chiffreDescendu(185, 110, FIN_DU_CHIFFRE + 5000)).toBe(110)
  })
})
