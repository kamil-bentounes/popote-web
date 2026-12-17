// @vitest-environment node
/// <reference types="node" />
// Structure du CSS porté : ce que la couche, la base et le mouvement réduit doivent garantir, lu avec un vrai
// analyseur (postcss). Vitest ne traite pas le CSS : on lit les fichiers.
import { compile } from '@tailwindcss/node'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss, { type AtRule, type Root } from 'postcss'
import { describe, expect, it } from 'vitest'

const lis = (nom: string) => readFileSync(resolve(process.cwd(), 'src/styles', nom), 'utf8')
// Les expressions régulières lisent le CSS SANS ses commentaires : une règle laissée dans un commentaire n'en est pas une.
const lisSansCommentaires = (nom: string) => lis(nom).replace(/\/\*[\s\S]*?\*\//g, '')
const composants = postcss.parse(lis('composants.css'))
const base = postcss.parse(lis('base.css'))

const ECHAPPE = (texte: string) => texte.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const estCouche = (noeud: { type: string }, nom: string): noeud is AtRule => noeud.type === 'atrule' && (noeud as AtRule).name === 'layer' && (noeud as AtRule).params === nom
const estKeyframes = (noeud: { type: string }): boolean => noeud.type === 'atrule' && (noeud as AtRule).name === 'keyframes'
const regles = (racine: Root) => {
  const selecteurs: string[] = []
  racine.walkRules((regle) => void selecteurs.push(regle.selector))
  return selecteurs
}

describe('composants.css', () => {
  it('ne garde aucun sélecteur `.jeu *` (le preflight de Tailwind pose déjà box-sizing)', () => {
    expect(regles(composants).filter((s) => s.includes('.jeu'))).toEqual([])
  })

  it('met toutes les règles dans `@layer components` : hors couche, seuls les @keyframes (et les commentaires) restent', () => {
    const horsCouche = composants.nodes.filter((n) => n.type !== 'comment' && !estCouche(n, 'components') && !estKeyframes(n))
    expect(horsCouche.map((n) => n.toString().slice(0, 60))).toEqual([])
  })

  it('garde ses @keyframes hors de la couche (une animation se nomme au niveau 0)', () => {
    const couche = composants.nodes.find((n): n is AtRule => estCouche(n, 'components'))
    let dedans = 0
    couche?.walkAtRules('keyframes', () => void (dedans += 1))
    let dehors = 0
    for (const n of composants.nodes) if (estKeyframes(n)) dehors += 1
    expect({ dedans, dehors: dehors > 0 }).toEqual({ dedans: 0, dehors: true })
  })

  it('ne redéclare aucun @font-face : ils sont dans polices.css', () => {
    let faces = 0
    composants.walkAtRules('font-face', () => void (faces += 1))
    expect(faces).toBe(0)
  })

  it('n’écrit aucune couleur en dur : tout vient des jetons', () => {
    const enDur: string[] = []
    composants.walkDecls((decl) => {
      if (/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/.test(decl.value)) enDur.push(`${decl.prop}: ${decl.value}`)
    })
    expect(enDur).toEqual([])
  })

  const AVEC_ANNEAU = ['.bouton:focus-visible', '.champ input:focus-visible', '.lien:focus-visible', '.cases-champ > input:focus-visible + .cases', '.avatar:focus-visible']

  it.each(AVEC_ANNEAU)('donne l’anneau d’encre de 4 px à %s (le même que partout : 3:1 sur tous nos fonds)', (selecteur) => {
    const trouvees: string[] = []
    composants.walkRules((r) => {
      if (r.selectors.includes(selecteur)) trouvees.push(r.toString())
    })
    expect(trouvees.join('\n')).toMatch(/outline:\s*4px solid var\(--color-encre\)/)
  })

  it.each(AVEC_ANNEAU)('cerne %s de jaune : une ombre de 11 px', (selecteur) => {
    expect(lis('composants.css')).toMatch(new RegExp(`${ECHAPPE(selecteur)}\\s*\\{[^}]*0 0 0 11px var\\(--color-jaune\\)`))
  })

  it('garde le halo jaune du bouton en pause : sa règle (0,3,0) bat celle du focus (0,2,0), qui le lui poserait', () => {
    const selecteur = '.bouton[aria-disabled="true"]:not([aria-busy="true"]):focus-visible'
    expect(lis('composants.css')).toMatch(new RegExp(`${ECHAPPE(selecteur)}\\s*\\{[^}]*0 0 0 11px var\\(--color-jaune\\)`))
  })

  it('coupe, sous prefers-reduced-motion, chaque mouvement continu : soleil, jauge, marmite', () => {
    const coupes: string[] = []
    composants.walkAtRules('media', (media) => {
      if (/prefers-reduced-motion:\s*reduce/.test(media.params)) media.walkRules((r) => void coupes.push(...r.selectors))
    })
    const attendus = ['.soleil', '.jauge > i', '.marmite svg', '.marmite .yeux']
    expect(attendus.filter((attendu) => !coupes.includes(attendu))).toEqual([])
  })

  it('les rayures de la jauge ne défilent que sous `[data-anime]` : la barre au repos n’a aucune animation (WCAG 2.2.2)', () => {
    const declarations = (selecteur: string) => {
      const trouvees: string[] = []
      composants.walkRules((r) => {
        // Les règles de la couche seulement : sous `prefers-reduced-motion`, `.jauge > i` figure dans la liste de ce qu'on coupe.
        if (r.parent?.type === 'atrule' && (r.parent as AtRule).name === 'layer' && r.selectors.includes(selecteur)) r.walkDecls((d) => void trouvees.push(`${d.prop}: ${d.value}`))
      })
      return trouvees.join('; ')
    }
    expect(declarations('.jauge > i')).not.toMatch(/animation/)
    expect(declarations('.jauge > i[data-anime]')).toMatch(/animation:\s*defile 1\.4s linear infinite/)
  })

  it('le squelette de chargement pulse moins de 5 s en tout (WCAG 2.2.2) et jamais sous `prefers-reduced-motion`', () => {
    const regle = /\.squelette \{[^}]*animation:\s*pulse-squelette ([\d.]+)s [\w-]+ (\d+|infinite) alternate/.exec(lis('composants.css'))
    expect(regle, 'la règle du squelette').not.toBeNull()
    expect(regle![2], 'un nombre de répétitions fini').not.toBe('infinite')
    expect(Number(regle![1]) * Number(regle![2])).toBeLessThan(5)
    // `alternate` : un nombre impair de pulsations finit sur `to`, à pleine opacité ; un nombre pair laisserait le squelette terne.
    expect(Number(regle![2]) % 2, 'un nombre impair de pulsations').toBe(1)
    const coupes: string[] = []
    composants.walkAtRules('media', (media) => {
      if (/prefers-reduced-motion:\s*reduce/.test(media.params)) media.walkRules((r) => void coupes.push(...r.selectors))
    })
    expect(coupes).toContain('.squelette')
  })

  it('les sept états de la marmite existent', () => {
    const texte = lis('composants.css')
    for (const etat of ['sommeil', 'ecoute', 'reflexion', 'parole', 'joie', 'inquiet']) expect(texte).toContain(`[data-etat="${etat}"]`)
  })
})

describe('ajouts.css : les composants que le système n’a pas encore', () => {
  const ajouts = postcss.parse(lis('ajouts.css'))

  it('met toutes ses règles dans `@layer components`, comme le portage', () => {
    expect(ajouts.nodes.filter((n) => n.type !== 'comment' && !estCouche(n, 'components')).map((n) => n.toString().slice(0, 60))).toEqual([])
  })

  it('n’écrit aucune couleur en dur et ne redéfinit aucune règle du portage', () => {
    const enDur: string[] = []
    ajouts.walkDecls((decl) => {
      if (/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/.test(decl.value)) enDur.push(`${decl.prop}: ${decl.value}`)
    })
    expect(enDur).toEqual([])
    const duPortage = new Set(regles(composants))
    expect(regles(ajouts).filter((s) => duPortage.has(s))).toEqual([])
  })

  it.each(['.interrupteur:focus-visible', '.curseur-valeur input:focus-visible', '.curseur-glissiere > input:focus-visible', '.carte-reglage:focus-visible', '.liens-reglages a:focus-visible', '.pastille:focus-visible'])(
    'donne à %s l’anneau du système : encre de 4 px cernée de jaune',
    (selecteur) => {
      expect(lisSansCommentaires('ajouts.css')).toMatch(new RegExp(`${ECHAPPE(selecteur)}\\s*\\{[^}]*outline:\\s*4px solid var\\(--color-encre\\)[^}]*0 0 0 11px var\\(--color-jaune\\)`))
    },
  )

  it('coupe sous prefers-reduced-motion la course de la bille de l’interrupteur et l’enfoncement d’une carte des réglages', () => {
    const coupes: string[] = []
    ajouts.walkAtRules('media', (media) => {
      if (/prefers-reduced-motion:\s*reduce/.test(media.params)) media.walkDecls('transition', (d) => void coupes.push(`${(d.parent as { selector: string }).selector}: ${d.value}${d.important ? ' !important' : ''}`))
    })
    expect(coupes).toEqual(['.interrupteur::before, .carte-reglage: none !important'])
  })
})

// Le portage est le CSS du système, aux écarts près. On aplatit les deux fichiers (couche transparente, commentaires ignorés) en
// une liste de règles normalisées, et on compare règle à règle, dans l'ordre : une règle perdue, modifiée ou déplacée échoue.
function aplatis(racine: Root): string[] {
  const lignes: string[] = []
  const normalise = (texte: string) => texte.replace(/\s+/g, ' ').trim()
  const declarations = (noeud: { nodes?: Array<{ type: string; prop?: string; value?: string; important?: boolean }> }) =>
    (noeud.nodes ?? []).flatMap((n) => (n.type === 'decl' ? [`${n.prop}: ${normalise(n.value ?? '')}${n.important ? ' !important' : ''}`] : [])).join('; ')
  const visite = (noeud: Root | AtRule, contexte: string) => {
    for (const enfant of noeud.nodes ?? []) {
      if (enfant.type === 'rule') lignes.push(`${contexte}${normalise(enfant.selector)} { ${declarations(enfant)} }`)
      else if (enfant.type === 'atrule') {
        const nom = enfant.name
        if (nom === 'layer') visite(enfant, contexte)
        else if (nom === 'media') visite(enfant, `${contexte}@media ${normalise(enfant.params)} :: `)
        else if (nom === 'keyframes') lignes.push(`@keyframes ${enfant.params} { ${(enfant.nodes ?? []).map((k) => (k.type === 'rule' ? `${normalise(k.selector)} { ${declarations(k)} }` : '')).join(' ')} }`)
        else if (nom === 'font-face') lignes.push(`@font-face { ${declarations(enfant)} }`)
      }
    }
  }
  visite(racine, '')
  return lignes
}

describe('composants.css est le CSS du système, aux écarts près', () => {
  const systeme = aplatis(postcss.parse(readFileSync(resolve(process.cwd(), '.design/systeme/composants.css'), 'utf8')))
  const notre = aplatis(composants)

  // Les écarts, tous marqués « écart au système » dans composants.css. Chacun est exact : un écart périmé échoue.
  const RETRAITS = [
    ...systeme.filter((l) => l.startsWith('@font-face')), // dans polices.css
    '.jeu { background: var(--color-creme); color: var(--color-encre); font-family: var(--font-texte); font-weight: 700; font-size: var(--text-texte); line-height: 1.35 }', // devient html et body (base.css) : la taille sur body, pas sur html, pour que `rem` reste 16 px
    '.jeu *, .jeu *::before, .jeu *::after { box-sizing: border-box }', // doublon du preflight
    // L'entrée d'écran passe par Motion (`Enter`, `mouvement.ts`) : la règle CSS et ses images clés n'existent plus (D11 : pas d'animation en double).
    '.entre { animation: entre var(--duree-entree) var(--ease-rebond) both; animation-delay: calc(var(--rang, 0) * var(--decalage-entree)) }',
    '@keyframes entre { from { opacity: 0; transform: translateY(36px) scale(0.92) } to { opacity: 1; transform: none } }',
    // L'arrivée du tampon passe par Motion aussi (`Stamp`, `variantesTampon`) : ses images clés n'existent plus.
    '@keyframes tampon { from { transform: rotate(-40deg) scale(0) } to { transform: rotate(8deg) scale(1) } }',
    // Le remplissage d'une étape de suivi passe par Motion aussi (`Steps`, `variantesRemplissage`) : un vrai élément, plus un `::after` animé.
    '.suivi div[data-fait] i::after { content: ""; display: block; height: 100%; background: var(--color-menthe); animation: remplit 0.6s var(--ease-sortie) both }',
    '@keyframes remplit { from { width: 0 } to { width: 100% } }',
    // Le voile du bouton à maintenir passe par Motion aussi (`HoldButton`, `variantesMaintien`) : il se remplit en `durationMs` exactement, et c'est lui qui dit quand il finit.
    '.maintenir[data-tenu] > .voile { width: 100%; transition: width 2s linear }',
    // Le tremblement des cases d'un code faux passe par Motion aussi (`CodeCells`, `variantesTremblement`) : la règle et ses images clés n'existent plus.
    // La feuille est un `<dialog>` que `Sheet` monte par Motion (`variantesFeuille`, la sortie jouée avant `close()`) : `animation: monte`, ses images clés, et la coupure
    // sous `prefers-reduced-motion` (la durée de 1 ms de l'animation, de `.entre`, `.tampon` et du suivi : tous partis) n'existent plus.
    '@keyframes monte { from { transform: translateY(105%) } to { transform: translateY(0) } }',
    '@media (prefers-reduced-motion: reduce) :: .entre, .tampon, .feuille, .suivi div[data-fait] i::after { animation-duration: 1ms !important; animation-delay: 0ms !important }',
    '.cases[data-etat="faux"] { animation: tremble 0.42s }',
    '@keyframes tremble { 0%, 100% { transform: translateX(0) } 20%, 60% { transform: translateX(-10px) } 40%, 80% { transform: translateX(10px) } }',
  ]
  const AJOUTS = [
    // Le halo du focus d'un champ ou des cases du code déborde sur leur libellé et leur note : ces textes passent devant lui.
    '.champ > label, .champ > small, .cases-code > label, .cases-message { position: relative; z-index: 1 }',
    // La jauge (F13) : ses rayures ne défilent que le temps du remplissage (`data-anime`, posé par `Gauge`), et le remplissage est Motion.
    '.jauge > i[data-anime] { animation: defile 1.4s linear infinite }',
    // Le dépassement de l'objectif (« Aujourd'hui », § 4.4) : la jauge pleine se hachure de rouge, comme `.rail i.trop` du prototype.
    '.jauge--trop > i { background-image: repeating-linear-gradient(-55deg, var(--color-erreur) 0 10px, var(--color-tomate) 10px 20px) }',
    // Le suivi (F13) : le remplissage d'une étape est un élément, et une étape faite montre une coche (jamais la couleur seule).
    // L'étape manquée du suivi (une invitation échue) : le système n'a que des étapes faites ou à venir.
    '.suivi > li[data-manquee] { color: var(--color-erreur) }',
    '.suivi > li[data-manquee] i { background-image: repeating-linear-gradient(-55deg, var(--color-tomate-pale) 0 6px, var(--color-papier) 6px 12px) }',
    '.suivi .suivi-remplit { display: block; height: 100%; background: var(--color-menthe) }',
    '.suivi .icone { display: inline-block; width: 14px; height: 14px; margin-right: 4px; vertical-align: -2px }',
    // Les signes SVG (F13), qui remplacent les glyphes ✕ ✓ → : couleur et taille viennent du contexte.
    '.icone { flex: none; width: 1em; height: 1em; fill: none; stroke: currentColor; stroke-width: 3; stroke-linecap: round; stroke-linejoin: round }',
    '.avatar:focus-visible { outline: 4px solid var(--color-encre); outline-offset: 3px }',
    // La feuille (F15) : un `<dialog>` posé en bas, dont la marge intérieure est celle de `.feuille-corps`, et dont le fond est `::backdrop`.
    '.feuille { box-sizing: border-box; width: 100%; max-width: 560px; max-height: 90dvh; margin: auto auto 0; overflow-y: auto; overscroll-behavior: contain; border: var(--trait) solid var(--color-encre); border-bottom: 0; background: var(--color-papier); color: var(--color-encre) }',
    '.feuille-corps { padding: 22px 18px calc(30px + env(safe-area-inset-bottom)) }',
    '.feuille::backdrop { background: var(--color-voile) }',
    // Le code (F11) : un champ réel frère des cases, transparent par-dessus, et la voix de l'état (coche ou croix, message) ; le focus du champ cerne les cases.
    '.cases-code > label { display: block; margin: 0 0 6px 4px; font-size: var(--text-libelle) }',
    '.cases-champ { position: relative }',
    '.cases-champ > input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; padding: 0; border: 0; opacity: 0; font-size: var(--text-case) }',
    '.cases-champ > .cases { pointer-events: none }',
    '.cases-message { display: block; margin: 8px 0 0 4px; font-size: var(--text-note); color: var(--color-gris) }',
    '.cases-message:empty { margin: 0 }',
    '.cases-message[data-etat="faux"] { color: var(--color-erreur) }',
    '.cases-message .icone { display: inline-block; margin-right: 6px; vertical-align: -2px }',
    '.cases-champ > input:focus-visible + .cases { outline: 4px solid var(--color-encre); outline-offset: 3px; border-radius: var(--radius-champ); box-shadow: 0 0 0 11px var(--color-jaune) }',
    '.avatar:focus-visible { box-shadow: var(--shadow-dur-petit), 0 0 0 11px var(--color-jaune) }',
    '.avatar--libre:focus-visible { box-shadow: 0 0 0 11px var(--color-jaune) }',
    // `pause` (F9, le compte à rebours de F20) : le système n'a que `:disabled`, qui retire le bouton du clavier. Un bouton
    // `aria-disabled` reste focalisable et prend l'aspect du désactivé ; occupé (`aria-busy`) garde le sien, avec son rond.
    '.bouton[aria-disabled="true"]:not([aria-busy="true"]) { background: var(--color-lilas-pale); color: var(--color-gris); box-shadow: var(--shadow-enfonce); transform: translateY(var(--enfoncement)); cursor: not-allowed }',
    '.bouton[aria-disabled="true"]:not([aria-busy="true"]):focus-visible { box-shadow: var(--shadow-enfonce), 0 0 0 11px var(--color-jaune) }', // la règle précédente (0,3,0) battrait l'anneau de `.bouton:focus-visible`
    // La marmite (F17) : le système colore son SVG par `style="…"`, que la CSP refuse ; le dessin pose des classes qui lisent les mêmes jetons.
    '.marmite .m-trait-encre { stroke: var(--color-encre) }',
    '.marmite .m-trait-gris { stroke: var(--color-gris) }',
    '.marmite .m-trait-papier { stroke: var(--color-papier) }',
    '.marmite .m-fond-encre { fill: var(--color-encre) }',
    '.marmite .m-fond-tomate { fill: var(--color-tomate) }',
    '.marmite .m-fond-papier { fill: var(--color-papier) }',
    '.marmite .m-fond-rose { fill: var(--color-rose) }',
    '.marmite .m-fond-jaune { fill: var(--color-jaune) }',
    '.marmite .m-fond-ciel { fill: var(--color-ciel) }',
    '.marmite .zzz { font-family: var(--font-titre) }',
    // Les confettis (F16) : un calque décoratif qui rogne le jet, et la couleur de chaque particule par classe sur un jeton (le système la posait par `style.background`).
    '.confetti-calque { position: absolute; inset: 0; overflow: hidden; pointer-events: none }',
    '.confetti--0 { background: var(--color-tomate) }',
    '.confetti--1 { background: var(--color-jaune) }',
    '.confetti--2 { background: var(--color-menthe) }',
    '.confetti--3 { background: var(--color-ciel) }',
    '.confetti--4 { background: var(--color-rose) }',
    // Le squelette d'un chargement (F19) : un bloc aux couleurs du filet, qui pulse 5 fois seulement et jamais sous `prefers-reduced-motion`.
    '.squelette { border-radius: var(--radius-petit); background: var(--color-filet); animation: pulse-squelette 0.9s ease-in-out 5 alternate both }',
    '@media (prefers-reduced-motion: reduce) :: .squelette { animation: none }',
  ]
  // Les @keyframes que le système n'a pas (hors couche, donc d'ordre libre).
  const ANIMATIONS_AJOUTEES = ['@keyframes pulse-squelette { from { opacity: 0.55 } to { opacity: 1 } }']
  // [avant, après] : lignes du système modifiées. `pulse` se nomme `pulse-ondes` : Tailwind a son propre @keyframes `pulse`, qui
  // écrase le nôtre au build ; la transition de la marmite et des boutons est coupée `!important` pour qu'un utilitaire ne la rende pas.
  const MODIFICATIONS: Array<[string, string]> = [
    ['@keyframes pulse { from { opacity: 0.45 } to { opacity: 1 } }', '@keyframes pulse-ondes { from { opacity: 0.45 } to { opacity: 1 } }'],
    ['.marmite[data-etat="ecoute"] .ondes { opacity: 1; animation: pulse 0.7s ease-in-out infinite alternate }', '.marmite[data-etat="ecoute"] .ondes { opacity: 1; animation: pulse-ondes 0.7s ease-in-out infinite alternate }'],
    // Le libellé du champ est un vrai `<label for>` (F9) : le `<label>` n'enveloppe plus le champ ni son aide : le nom du champ est son libellé seul (revue 11).
    ['.champ > span { display: block; margin: 0 0 6px 4px; font-size: var(--text-libelle) }', '.champ > label { display: block; margin: 0 0 6px 4px; font-size: var(--text-libelle) }'],
    // `.tampon` n'a plus d'animation CSS (voir RETRAITS) : son mouvement réduit est celui de `variantesTampon`. Son inclinaison de repos (8 degrés) reste.
    ['.tampon { display: inline-block; padding: 5px 12px; border: var(--trait) solid var(--color-encre); border-radius: var(--radius-tampon); background: var(--color-tomate); color: var(--color-encre); font-family: var(--font-titre); font-size: var(--text-tampon); transform: rotate(8deg); animation: tampon var(--duree-entree) var(--ease-rebond) both }', '.tampon { display: inline-block; padding: 5px 12px; border: var(--trait) solid var(--color-encre); border-radius: var(--radius-tampon); background: var(--color-tomate); color: var(--color-encre); font-family: var(--font-titre); font-size: var(--text-tampon); transform: rotate(8deg) }'],
    // La jauge (F13) : plus d'animation continue ni de transition de `width` sur la barre elle-même ; `Gauge` joue le remplissage (Motion) et pose `data-anime` (voir AJOUTS).
    ['.jauge > i { display: block; height: 100%; width: var(--part, 0%); border-right: 3px solid var(--color-encre); background: repeating-linear-gradient(-55deg, var(--color-tomate) 0 10px, var(--color-tomate-clair) 10px 20px); background-size: 200% 100%; animation: defile 1.4s linear infinite; transition: width 0.9s var(--ease-rebond) }', '.jauge > i { display: block; height: 100%; width: var(--part, 0%); border-right: 3px solid var(--color-encre); background: repeating-linear-gradient(-55deg, var(--color-tomate) 0 10px, var(--color-tomate-clair) 10px 20px); background-size: 200% 100% }'],
    // Le suivi (F13) : une `<ol>` de `<li>` (le nombre d'étapes se lit), remise à zéro comme une liste ; les colonnes suivent le nombre d'étapes, non « 3 ».
    ['.suivi { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px }', '.suivi { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 8px; list-style: none; padding: 0; margin: 0 }'],
    ['.suivi > div { text-align: center; font-size: var(--text-pastille); color: var(--color-gris) }', '.suivi > li { text-align: center; font-size: var(--text-pastille); color: var(--color-gris) }'],
    ['.suivi > div[data-fait] { color: var(--color-encre) }', '.suivi > li[data-fait] { color: var(--color-encre) }'],
    // La bulle coupe un mot sans espace (un nom long), avec un trait d'union comme les cartes : sinon elle déborde de l'écran.
    ['.bulle { position: relative; display: inline-block; padding: 11px 14px; border: var(--trait) solid var(--color-encre); border-radius: var(--radius-bouton); background: var(--color-papier); box-shadow: var(--shadow-dur-petit) }', '.bulle { position: relative; display: inline-block; overflow-wrap: anywhere; hyphens: auto; padding: 11px 14px; border: var(--trait) solid var(--color-encre); border-radius: var(--radius-bouton); background: var(--color-papier); box-shadow: var(--shadow-dur-petit) }'],
    // L'avatar garde l'encre : dans une carte en tirets (le repas d'un absent), il prendrait le gris du texte autour.
    ['.avatar { width: 86px; height: 86px; display: grid; place-items: center; border-radius: 50%; border: var(--trait) solid var(--color-encre); box-shadow: var(--shadow-dur-petit); background: var(--color-jaune); font-family: var(--font-titre); font-size: var(--text-titre-l) }', '.avatar { width: 86px; height: 86px; display: grid; place-items: center; border-radius: 50%; border: var(--trait) solid var(--color-encre); box-shadow: var(--shadow-dur-petit); background: var(--color-jaune); color: var(--color-encre); font-family: var(--font-titre); font-size: var(--text-titre-l) }'],
    // La feuille (F15) : plus d'animation CSS, plus de marge intérieure sur le `<dialog>` lui-même (voir AJOUTS).
    ['.feuille { border-radius: var(--radius-feuille) var(--radius-feuille) 0 0; padding: 22px 18px 30px; animation: monte var(--duree-ecran) var(--ease-sortie) both }', '.feuille { border-radius: var(--radius-feuille) var(--radius-feuille) 0 0; padding: 0 }'],
    // Le tremblement n'est plus une animation CSS (voir RETRAITS) : il n'a plus à être coupé ici ; `variantesTremblement` ne bouge pas en mouvement réduit.
    ['@media (prefers-reduced-motion: reduce) :: .soleil, .jauge > i, .cases[data-etat="faux"], .marmite svg, .marmite .yeux, .marmite .couvercle, .marmite .vapeur, .marmite .zzz, .marmite .ondes, .marmite .bouche-ouverte { animation: none !important }', '@media (prefers-reduced-motion: reduce) :: .soleil, .jauge > i, .marmite svg, .marmite .yeux, .marmite .couvercle, .marmite .vapeur, .marmite .zzz, .marmite .ondes, .marmite .bouche-ouverte { animation: none !important }'],
    // Un libellé sur deux lignes garde de l'air au-dessus et au-dessous : sans jeu vertical, il touchait les traits du bouton.
    ['.bouton { display: inline-flex; align-items: center; justify-content: center; gap: 9px; width: 100%; min-height: 60px; padding: 0 20px; border: var(--trait) solid var(--color-encre); border-radius: var(--radius-bouton); background: var(--color-menthe); color: var(--color-encre); font-family: var(--font-titre); font-size: var(--text-bouton); font-weight: 600; cursor: pointer; box-shadow: var(--shadow-dur), var(--inset-shadow-reflet); transition: transform var(--duree-appui), box-shadow var(--duree-appui) }', '.bouton { display: inline-flex; align-items: center; justify-content: center; gap: 9px; width: 100%; min-height: 60px; padding: 8px 20px; border: var(--trait) solid var(--color-encre); border-radius: var(--radius-bouton); background: var(--color-menthe); color: var(--color-encre); font-family: var(--font-titre); font-size: var(--text-bouton); font-weight: 600; cursor: pointer; box-shadow: var(--shadow-dur), var(--inset-shadow-reflet); transition: transform var(--duree-appui), box-shadow var(--duree-appui) }'],
    ['.bouton--petit { width: auto; min-height: 46px; padding: 0 15px; border-radius: var(--radius-petit); font-size: var(--text-texte); box-shadow: var(--shadow-dur-petit) }', '.bouton--petit { width: auto; min-height: 46px; padding: 6px 15px; border-radius: var(--radius-petit); font-size: var(--text-texte); box-shadow: var(--shadow-dur-petit) }'],
    ['@media (prefers-reduced-motion: reduce) :: .bouton, .jauge > i { transition: none }', '@media (prefers-reduced-motion: reduce) :: .bouton, .jauge > i { transition: none !important }'],
  ]

  const estAnimation = (ligne: string) => ligne.startsWith('@keyframes ')
  const transforme = (lignes: string[]) => lignes.filter((l) => !RETRAITS.includes(l)).map((l) => MODIFICATIONS.find(([avant]) => avant === l)?.[1] ?? l)

  it('garde les règles du système, dans le même ordre, aux écarts nommés près', () => {
    const attendu = transforme(systeme).filter((l) => !estAnimation(l))
    const sansAjouts = notre.filter((l) => !AJOUTS.includes(l) && !estAnimation(l))
    expect(sansAjouts).toEqual(attendu)
  })

  it('garde les @keyframes du système, au contenu près : ils sortent de la couche, donc d’ordre libre', () => {
    const attendu = [...transforme(systeme).filter(estAnimation), ...ANIMATIONS_AJOUTEES].sort()
    expect(notre.filter(estAnimation).sort()).toEqual(attendu)
  })

  it('chaque écart de la liste existe vraiment (aucun écart périmé)', () => {
    for (const retrait of RETRAITS) expect(systeme).toContain(retrait)
    for (const [avant, apres] of MODIFICATIONS) {
      expect(systeme).toContain(avant)
      expect(notre).toContain(apres)
    }
    for (const ajout of [...AJOUTS, ...ANIMATIONS_AJOUTEES]) expect(notre).toContain(ajout)
  })
})

describe('les @keyframes du build', () => {
  it('sont uniques et ceux de composants.css : aucun nom de Tailwind (`pulse`, `spin`, `ping`, `bounce`) n’en écrase un', async () => {
    const base = resolve(process.cwd(), 'src/styles')
    const compilateur = await compile(lis('index.css'), { base, onDependency: () => undefined })
    const compile_ = postcss.parse(compilateur.build([]))
    const vus = new Map<string, string[]>()
    compile_.walkAtRules('keyframes', (k) => {
      const corps = (k.nodes ?? []).map((n) => n.toString().replace(/\s+/g, ' ')).join(' ')
      vus.set(k.params, [...(vus.get(k.params) ?? []), corps])
    })
    const doublons = [...vus].filter(([, versions]) => versions.length > 1).map(([nom]) => nom)
    expect(doublons).toEqual([])
    const nos: string[] = []
    composants.walkAtRules('keyframes', (k) => void nos.push(k.params))
    expect(nos.filter((nom) => !vus.has(nom))).toEqual([])
    for (const nom of ['pulse', 'spin', 'ping', 'bounce']) expect(nos).not.toContain(nom)
  })

  it('le preflight de Tailwind ferme `[hidden]` malgré le `display` des composants', async () => {
    const base = resolve(process.cwd(), 'src/styles')
    const compilateur = await compile(lis('index.css'), { base, onDependency: () => undefined })
    expect(compilateur.build([])).toMatch(/\[hidden\]:where\(:not\(\[hidden="?until-found"?\]\)\)\s*\{\s*display:\s*none\s*!important/)
  })
})

describe('base.css', () => {
  it('range toutes ses règles dans `@layer base`', () => {
    const hors = base.nodes.filter((n) => n.type !== 'comment' && !estCouche(n, 'base'))
    expect(hors.map((n) => n.toString().slice(0, 60))).toEqual([])
  })

  it('pose sur html le fond crème, l’encre et la police du texte, et sur body la taille du texte (ce qu’était `.jeu`)', () => {
    const texte = lisSansCommentaires('base.css')
    expect(texte).toMatch(/html\s*\{[^}]*background:\s*var\(--color-creme\)/)
    expect(texte).toMatch(/html\s*\{[^}]*color-scheme:\s*light/)
    expect(texte).toMatch(/html\s*\{[^}]*-webkit-text-size-adjust:\s*100%/)
    expect(texte).toMatch(/html\s*\{[^}]*font-family:\s*var\(--font-texte\)/)
    expect(texte).toMatch(/(?:^|\n)\s*body\s*\{[^}]*font-size:\s*var\(--text-texte\)/)
  })

  it('ne donne aucune taille de police à la racine : `rem` reste 16 px, comme dans le système, où `.jeu` n’est pas `html`', () => {
    const racines: string[] = []
    for (const nom of ['base.css', 'composants.css', 'jetons.css', 'polices.css', 'index.css']) {
      postcss.parse(lis(nom)).walkRules((regle) => {
        const vise = regle.selectors.some((s) => /^(?:html|:root)(?![\w-])/.test(s.trim()))
        if (!vise) return
        regle.walkDecls(/^font(?:-size)?$/, (decl) => void racines.push(`${nom} ${regle.selector} { ${decl.prop}: ${decl.value} }`))
      })
    }
    expect(racines).toEqual([])
  })

  it('pose sur body la hauteur et la zone sûre des téléphones', () => {
    const texte = lisSansCommentaires('base.css')
    expect(texte).toMatch(/body\s*\{[^}]*min-height:\s*100dvh/)
    for (const cote of ['top', 'right', 'bottom', 'left']) expect(texte).toContain(`env(safe-area-inset-${cote})`)
  })

  it('ne redouble pas `[hidden]` : le preflight de Tailwind le pose déjà (et respecte `hidden=until-found`)', () => {
    expect(lisSansCommentaires('base.css')).not.toContain('[hidden]')
  })

  it('met le lien d’évitement au-dessus de tout élément positionné (un soleil de 700 px le cacherait), sans rogner son halo', () => {
    const texte = lisSansCommentaires('base.css')
    expect(texte).toMatch(/\.evitement\s*\{[^}]*z-index:\s*(?:[1-9]\d{2,})/)
    expect(texte).toMatch(/\.evitement:focus-visible\s*\{[^}]*top:\s*1rem/)
    expect(texte).toMatch(/\.evitement:focus-visible\s*\{[^}]*outline:\s*4px solid var\(--color-encre\)/)
  })

  it('ôte l’anneau d’un conteneur focalisé par programme : un conteneur n’est pas un contrôle', () => {
    expect(lisSansCommentaires('base.css')).toMatch(/main\[tabindex="-1"\]:focus\s*\{\s*outline:\s*none/)
  })

  it('ne redouble pas le mouvement réduit du système', () => {
    expect(lis('base.css')).not.toContain('prefers-reduced-motion')
  })

  // WebKit sur iPhone peint la case vide d'une case à cocher ou d'un bouton radio natif en gris clair, rgb(205, 205, 205) : 1,59:1
  // sur le papier, quel que soit `accent-color`. La base les dessine elle-même, au contour encre (WCAG 1.4.11).
  describe('les cases à cocher et les boutons radio natifs', () => {
    const declarations = (selecteur: string, media?: string) => {
      const trouvees: Record<string, string> = {}
      base.walkRules((regle) => {
        const parent = regle.parent?.type === 'atrule' && (regle.parent as AtRule).name === 'media' ? (regle.parent as AtRule).params : undefined
        if (parent === media && regle.selectors.includes(selecteur)) regle.walkDecls((decl) => void (trouvees[decl.prop] = decl.value))
      })
      return trouvees
    }

    it.each(['checkbox', 'radio'])('%s : sans l’apparence du navigateur, contour encre sur le papier', (type) => {
      expect(declarations(`input[type="${type}"]`)).toMatchObject({
        appearance: 'none',
        border: 'var(--trait-fin) solid var(--color-encre)',
        background: 'var(--color-papier)',
      })
    })

    it('cochée, la case se remplit d’encre et porte une coche papier', () => {
      expect(declarations('input[type="checkbox"]:checked')).toMatchObject({ background: 'var(--color-encre)' })
      expect(declarations('input[type="checkbox"]:checked::before')).toMatchObject({ content: '""', background: 'var(--color-papier)' })
      expect(declarations('input[type="checkbox"]:checked::before')['clip-path']).toMatch(/^polygon\(/)
    })

    it('coché, le bouton radio porte un point d’encre', () => {
      expect(declarations('input[type="radio"]:checked').background).toMatch(/^radial-gradient\(.*var\(--color-encre\).*var\(--color-papier\)/)
    })

    it.each(['checkbox', 'radio'])('%s : l’anneau de focus du système', (type) => {
      expect(declarations(`input[type="${type}"]:focus-visible`)).toMatchObject({
        outline: '4px solid var(--color-encre)',
        'outline-offset': '3px',
        'box-shadow': '0 0 0 11px var(--color-jaune)',
      })
    })

    it.each(['checkbox', 'radio'])('%s : en couleurs forcées, rendu au navigateur (les fonds y sont remplacés : la coche disparaîtrait)', (type) => {
      expect(declarations(`input[type="${type}"]`, '(forced-colors: active)')).toEqual({ appearance: 'auto' })
    })
  })
})

describe('index.css compilé par Tailwind', () => {
  const base = resolve(process.cwd(), 'src/styles')
  it('range les composants SOUS les utilitaires : `bouton p-2` laisse `p-2` ajuster le bouton', async () => {
    const compilateur = await compile(lis('index.css'), { base, onDependency: () => undefined })
    const css = compilateur.build(['p-2'])
    // C'est la déclaration d'ordre des couches qui décide, pas l'ordre des blocs dans le fichier.
    expect(css).toMatch(/@layer theme,\s*base,\s*components,\s*utilities;/)
    // Le contenu du bloc `@layer nom { ... }`, accolades appariées.
    const couche = (nom: string) => {
      const debut = css.indexOf(`@layer ${nom} {`)
      if (debut < 0) return ''
      let profondeur = 0
      for (let i = css.indexOf('{', debut); i < css.length; i += 1) {
        if (css[i] === '{') profondeur += 1
        else if (css[i] === '}' && (profondeur -= 1) === 0) return css.slice(debut, i + 1)
      }
      return ''
    }
    expect(couche('components')).toContain('.bouton')
    expect(couche('components')).not.toContain('.p-2')
    expect(couche('utilities')).toContain('.p-2')
    expect(couche('utilities')).not.toContain('.bouton')
  })

  it('offre `.sr-seul` parmi les utilitaires : posé sur un composant (une `.bulle` qui se tait), il masque sa boîte sans la laisser dans le flux', async () => {
    const compilateur = await compile(lis('index.css'), { base, onDependency: () => undefined })
    const css = postcss.parse(compilateur.build(['sr-seul']))
    const declarations: string[] = []
    css.walkRules('.sr-seul', (regle) => {
      if (regle.parent?.type === 'atrule' && estCouche(regle.parent, 'utilities')) regle.walkDecls((decl) => void declarations.push(`${decl.prop}: ${decl.value}`))
    })
    expect(declarations).toEqual(expect.arrayContaining(['position: absolute', 'width: 1px', 'height: 1px', 'padding: 0', 'overflow: hidden', 'border: 0']))
  })
})
