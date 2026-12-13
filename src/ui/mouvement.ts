/*
 * La politique de mouvement de l'appli, écrite une fois (D11 du plan) : les durées et les courbes des jetons, et ce que
 * chaque mouvement devient quand la personne demande moins de mouvement. Des fonctions pures, testées : un composant animé
 * n'invente ni durée, ni courbe, ni règle de mouvement réduit.
 *
 * Pourquoi la règle de mouvement réduit est la nôtre : `MotionConfig reducedMotion` ne coupe que les transformations (`y`,
 * `scale`, `rotate`), jamais l'opacité. Le système veut « plus de rotation ni de saut » mais garde l'apparition, en 1 ms.
 */

import { cubicBezier } from 'motion/react'
import type { Trajectoire } from './confetti'

/** Les durées des jetons de `jetons.css`, en millisecondes. Un test les compare au fichier : un jeton retouché seul échoue. */
export const DUREES = {
  entree: 550, // `--duree-entree` : un élément qui rebondit en place
  decalageEntree: 70, // `--decalage-entree` : l'écart entre deux éléments d'un écran
  ecran: 500, // `--duree-ecran` : un écran ou une feuille qui monte
  appui: 90, // `--duree-appui` : un bouton qui s'enfonce
  jauge: 900, // la transition de `.jauge > i` du système (pas un jeton) : un test la relit dans `composants.css` du système
  remplissage: 600, // l'animation `remplit` du suivi du système (pas un jeton), relue de même
  tremblement: 420, // l'animation `tremble` des cases du code du système (pas un jeton), relue de même
  anneau: 1100, // l'anneau de l'empreinte qui se ferme (spec « Entrer », § 10 ; pas un jeton)
  fermeture: 450, // une ligne qui se referme, un appareil déconnecté (prototype « Entrer » ; pas un jeton)
  agitation: 1800, // l'icône de la tuile mise en avant s'agite une fois toutes les 1,8 s (spec « Aujourd'hui », § 11 ; pas un jeton)
  envol: 1100, // l'enveloppe de l'invitation qui s'envole (spec « Entrer », § 10 ; pas un jeton)
  departFrise: 300, // les briques et le grand chiffre partent 0,3 s après le plan (prototype « Cuisiner », scène `plan` ; pas un jeton)
  envolBrique: 900, // une brique vole de sa recette à sa ligne de la frise (prototype « Cuisiner » ; pas un jeton)
  decalageBrique: 45, // l'écart entre deux briques qui s'envolent (prototype « Cuisiner » ; pas un jeton)
  descenteChiffre: 2800, // le grand chiffre du plan descend (prototype « Cuisiner » ; pas un jeton)
  decompte: 850, // un chiffre du décompte 3, 2, 1 de « C'est parti ! » (prototype « Cuisiner » ; pas un jeton)
  cloche: 420, // un aller-retour de la cloche de l'alarme (prototype « Cuisiner » ; pas un jeton)
  secousse: 210, // un aller-retour de la marmite qui secoue la cloche (prototype « Cuisiner » ; pas un jeton)
  envolBarquette: 600, // une barquette rangée s'envole (prototype « Cuisiner », scène `ranger` ; pas un jeton)
  decalageBarquette: 100, // l'écart entre deux barquettes qui s'envolent (prototype « Cuisiner » ; pas un jeton)
} as const

/** Les courbes des jetons, au format de Motion (quatre nombres d'une Bézier cubique). */
export const COURBES = {
  rebond: [0.34, 1.56, 0.64, 1], // `--ease-rebond`
  sortie: [0.22, 1, 0.36, 1], // `--ease-sortie`
} as const

/** Au-delà de ce rang, les éléments arrivent ensemble : une longue liste ne fait pas attendre sa fin (630 ms de retard au plus). */
export const RANG_MAX = 9

/** Un mouvement réduit apparaît, il ne se déplace pas : l'opacité seule, en 1 ms (le système coupe ses animations à 1 ms aussi). */
const DUREE_REDUITE = 0.001

/** Le voile qu'on relâche se vide en 120 ms : assez pour se voir, trop court pour se confondre avec le remplissage. */
const DUREE_RETOUR_MAINTIEN = 0.12

const enSecondes = (millisecondes: number): number => millisecondes / 1000

type Courbe = readonly [number, number, number, number]

export interface MouvementEntree {
  initial: { opacity: number; y?: number; scale?: number }
  animate: { opacity: number; y?: number; scale?: number }
  transition: { duration: number; delay: number; ease?: Courbe }
}

/**
 * L'entrée d'un élément d'écran : il monte en rebondissant, `rang` × 70 ms après le premier, qui n'attend pas (un élément qui
 * part de l'opacité nulle retarde le LCP : le rang 0 est celui qui porte le plus gros contenu).
 */
export function variantesEntree(rang: number, reduit: boolean): MouvementEntree {
  if (!Number.isInteger(rang) || rang < 0) throw new RangeError(`rang d'entrée invalide : ${rang}`)
  if (reduit) {
    return { initial: { opacity: 0 }, animate: { opacity: 1 }, transition: { duration: DUREE_REDUITE, delay: 0 } }
  }
  return {
    initial: { opacity: 0, y: 36, scale: 0.92 },
    animate: { opacity: 1, y: 0, scale: 1 },
    transition: {
      duration: enSecondes(DUREES.entree),
      // Le produit se fait en millisecondes entières : 3 × 0,07 vaudrait 0,21000000000000002.
      delay: enSecondes(Math.min(rang, RANG_MAX) * DUREES.decalageEntree),
      ease: COURBES.rebond,
    },
  }
}

export interface MouvementTampon {
  initial: { opacity?: number; rotate?: number; scale?: number }
  animate: { opacity?: number; rotate?: number; scale?: number }
  transition: { duration: number; ease?: Courbe }
}

/**
 * L'arrivée d'un tampon : il vient du néant (échelle nulle), penché à -40 degrés, et se pose à 8 degrés en rebondissant (les
 * `@keyframes tampon` du système, que ceci remplace). Il se pose sans autre retard : c'est le geste qui le déclenche, non un
 * rang d'écran. En mouvement réduit il apparaît seulement ; son inclinaison de repos (8 degrés) est celle de `.tampon`, qui n'est
 * pas un mouvement.
 */
export function variantesTampon(reduit: boolean): MouvementTampon {
  if (reduit) return { initial: { opacity: 0 }, animate: { opacity: 1 }, transition: { duration: DUREE_REDUITE } }
  return {
    initial: { rotate: -40, scale: 0 },
    animate: { rotate: 8, scale: 1 },
    transition: { duration: enSecondes(DUREES.entree), ease: COURBES.rebond },
  }
}

export interface MouvementJauge {
  initial: { '--part': string }
  animate: { '--part': string }
  transition: { duration: number; ease?: Courbe }
}

/**
 * Le remplissage d'une jauge : `--part` va de 0 à la part demandée en 0,9 s avec la courbe rebond (la transition de `width` du
 * système, que ceci remplace : Motion sait dire quand elle finit, et c'est alors que les rayures s'arrêtent). `part` est déjà bornée
 * (`borneLaPart`). En mouvement réduit la part est posée en 1 ms, sans courbe qui déborde.
 */
export function variantesJauge(part: number, reduit: boolean): MouvementJauge {
  const initial = { '--part': '0%' }
  const animate = { '--part': `${part}%` }
  if (reduit) return { initial, animate, transition: { duration: DUREE_REDUITE } }
  return { initial, animate, transition: { duration: enSecondes(DUREES.jauge), ease: COURBES.rebond } }
}

export interface MouvementRemplissage {
  initial: { width: string }
  animate: { width: string }
  transition: { duration: number; ease?: Courbe }
}

/** Une étape de suivi qui se remplit, de 0 à 100 % en 0,6 s (les `@keyframes remplit` du système, que ceci remplace). */
export function variantesRemplissage(reduit: boolean): MouvementRemplissage {
  const initial = { width: '0%' }
  const animate = { width: '100%' }
  if (reduit) return { initial, animate, transition: { duration: DUREE_REDUITE } }
  return { initial, animate, transition: { duration: enSecondes(DUREES.remplissage), ease: COURBES.sortie } }
}

export interface MouvementTremblement {
  initial: { x: number }
  animate: { x: number | number[] }
  transition: { duration: number; times?: number[]; ease?: 'easeInOut' }
}

/**
 * Les cases d'un code faux tremblent une fois : 10 px à gauche, à droite, à gauche, à droite, puis au repos, en 0,42 s (les `@keyframes tremble` du
 * système, que ceci remplace). Un code qui n'est pas faux reste en place, et en mouvement réduit le faux ne bouge pas : la croix et le message le
 * disent, ce n'est donc jamais le mouvement seul qui porte le sens.
 */
export function variantesTremblement(faux: boolean, reduit: boolean): MouvementTremblement {
  const initial = { x: 0 }
  if (!faux || reduit) return { initial, animate: { x: 0 }, transition: { duration: DUREE_REDUITE } }
  return {
    initial,
    animate: { x: [0, -10, 10, -10, 10, 0] },
    transition: { duration: enSecondes(DUREES.tremblement), times: [0, 0.2, 0.4, 0.6, 0.8, 1], ease: 'easeInOut' },
  }
}

export interface MouvementFermeture {
  exit: { opacity: number; height?: number; paddingTop?: number; paddingBottom?: number }
  transition: { duration: number; ease?: Courbe }
}

/** Une ligne qui se referme (un appareil déconnecté) : elle se replie et s'efface, puis la liste se resserre. Réduite, elle s'efface seulement. */
export function variantesFermeture(reduit: boolean): MouvementFermeture {
  if (reduit) return { exit: { opacity: 0 }, transition: { duration: DUREE_REDUITE } }
  return { exit: { opacity: 0, height: 0, paddingTop: 0, paddingBottom: 0 }, transition: { duration: enSecondes(DUREES.fermeture), ease: COURBES.sortie } }
}

export interface MouvementFeuille {
  animate: { y: string } | { x: string }
  transition: { duration: number; ease?: Courbe }
}

/**
 * La feuille monte de 105 % à 0 (les `@keyframes monte` du système, que ceci remplace) et redescend de même : la sortie se joue avant que le `<dialog>` se ferme.
 * En panneau (`cote`), elle glisse de même depuis la droite. Réduite, elle se pose et se retire sans glisser.
 */
export function variantesFeuille(visible: boolean, reduit: boolean, cote = false): MouvementFeuille {
  const ecart = visible ? '0%' : '105%'
  const animate = cote ? { x: ecart } : { y: ecart }
  if (reduit) return { animate, transition: { duration: DUREE_REDUITE } }
  return { animate, transition: { duration: enSecondes(DUREES.ecran), ease: COURBES.sortie } }
}

/** Combien de temps la feuille reste ouverte pendant qu'elle redescend, en ms : celui de son glissement, aucun s'il n'y en a pas. */
export function dureeSortieFeuille(reduit: boolean): number {
  return reduit ? 0 : DUREES.ecran
}

export type PhaseMaintien = 'repos' | 'tenu' | 'abouti'

export interface MouvementMaintien {
  initial: { width: string }
  animate: { width: string }
  transition: { duration: number; ease?: 'linear'; reduceMotion?: boolean }
}

/**
 * Le voile du bouton à maintenir : il se remplit de 0 à 100 % en `dureeMs` exactement et en ligne droite (la transition de `width` du système,
 * que ceci remplace), de sorte qu'il montre le temps qui reste. Relâché, il se vide vite ; abouti, il reste plein. Contrairement aux autres
 * mouvements, le remplissage n'est PAS réduit : c'est la jauge du geste (sans elle, rien ne dit combien tenir encore), il ne déplace rien et le
 * système ne le coupe pas non plus ; seul le retour à vide devient instantané.
 */
export function variantesMaintien(phase: PhaseMaintien, dureeMs: number, reduit: boolean): MouvementMaintien {
  const initial = { width: '0%' }
  // `reduceMotion: false` : sous `MotionConfig reducedMotion="always"` Motion pose d'un coup toute valeur de position (`width` en est une), ce qui viderait la jauge du geste.
  if (phase === 'tenu') return { initial, animate: { width: '100%' }, transition: { duration: enSecondes(dureeMs), ease: 'linear', reduceMotion: false } }
  if (phase === 'abouti') return { initial, animate: { width: '100%' }, transition: { duration: DUREE_REDUITE } }
  return { initial, animate: { width: '0%' }, transition: { duration: reduit ? DUREE_REDUITE : DUREE_RETOUR_MAINTIEN } }
}

/** Le voile posé à une part donnée, sans mouvement : l'état « tenu » que le banc montre figé. */
export function variantesMaintienFige(part: number): MouvementMaintien {
  const largeur = { width: `${part}%` }
  return { initial: largeur, animate: largeur, transition: { duration: DUREE_REDUITE } }
}

export interface MouvementAnneau {
  initial: { pathLength: number }
  animate: { pathLength: number }
  transition: { duration: number; ease?: 'easeInOut' }
}

/**
 * L'anneau de l'empreinte se ferme en 1,1 s pendant que la personne pose son doigt (spec « Entrer », § 4.3 et § 10). Il ne déplace rien,
 * mais il bouge : en mouvement réduit il est fermé d'un coup, et le bouton « Pose ton doigt… » dit seul l'attente.
 */
export function variantesAnneau(reduit: boolean): MouvementAnneau {
  const initial = { pathLength: 0 }
  const animate = { pathLength: 1 }
  if (reduit) return { initial, animate, transition: { duration: DUREE_REDUITE } }
  return { initial, animate, transition: { duration: enSecondes(DUREES.anneau), ease: 'easeInOut' } }
}

export interface MouvementChangement {
  initial: { scale: number } | false
  animate: { scale: number }
  transition: { duration: number; ease: Courbe }
}

/**
 * Une phrase de tuile qui change rebondit de 90 % à 100 %, en 500 ms, à la courbe rebond (spec « Aujourd'hui », § 11). À sa première
 * apparition, elle est déjà en place ; en mouvement réduit, elle change sans rebondir.
 */
export function variantesChangement(changee: boolean, reduit: boolean): MouvementChangement {
  return {
    initial: changee && !reduit ? { scale: 0.9 } : false,
    animate: { scale: 1 },
    transition: { duration: enSecondes(DUREES.ecran), ease: COURBES.rebond },
  }
}

export interface MouvementAgitation {
  animate: { rotate: number | number[]; scale: number | number[] }
  transition: { duration: number; delay: number; repeat: number; repeatDelay: number; ease?: Courbe }
}

// Trois passages, le dernier fini à 4,15 s : un mouvement qui démarre seul doit s'arrêter avant 5 s (WCAG 2.2.2), d'où une fin plutôt
// que la boucle sans fin du prototype.
const PASSAGES_AGITATION = 3

/**
 * L'icône de la tuile mise en avant : elle penche de −9° puis 7° en grossissant de 12 %, une fois toutes les 1,8 s (spec « Aujourd'hui »,
 * § 11), le temps d'une entrée et à sa courbe. En mouvement réduit, elle ne s'agite pas : sa couleur et sa tuile vive la distinguent.
 */
export function variantesAgitation(reduit: boolean): MouvementAgitation {
  if (reduit) return { animate: { rotate: 0, scale: 1 }, transition: { duration: DUREE_REDUITE, delay: 0, repeat: 0, repeatDelay: 0 } }
  const duration = enSecondes(DUREES.entree)
  return {
    animate: { rotate: [0, -9, 7, 0], scale: [1, 1.12, 1.12, 1] },
    transition: { duration, delay: 0, repeat: PASSAGES_AGITATION - 1, repeatDelay: enSecondes(DUREES.agitation) - duration, ease: COURBES.rebond },
  }
}

export interface MouvementPoint {
  animate: { y: number | number[] }
  transition: { duration: number; delay: number; repeat: number }
}

// Le dernier point retombe à 4,54 s : comme l'agitation, un mouvement qui démarre seul s'arrête avant 5 s (WCAG 2.2.2).
const PASSAGES_POINT = 8

/**
 * Un des trois points de Popote qui cherche (spec « Aujourd'hui », § 11) : il saute de 6 px et retombe, le temps d'une entrée,
 * `rang` × 70 ms après le précédent. En mouvement réduit, il ne bouge pas : les points et la marmite disent seuls l'attente.
 */
export function variantesPoint(rang: number, reduit: boolean): MouvementPoint {
  if (reduit) return { animate: { y: 0 }, transition: { duration: DUREE_REDUITE, delay: 0, repeat: 0 } }
  return {
    animate: { y: [0, -6, 0] },
    transition: { duration: enSecondes(DUREES.entree), delay: enSecondes(rang * DUREES.decalageEntree), repeat: PASSAGES_POINT - 1 },
  }
}

export interface MouvementCloche {
  animate: { rotate: number | number[] }
  transition: { duration: number; repeat: number; ease?: 'easeInOut' }
}

export interface MouvementSecousse {
  animate: { x: number | number[] }
  transition: { duration: number; repeat: number; ease?: 'easeInOut' }
}

// La cloche balance 2,9 s et la marmite secoue 0,8 s, comme au prototype, mais sans la boucle sans fin de sa cloche : un mouvement qui
// démarre seul doit s'arrêter avant 5 s (WCAG 2.2.2). Le rappel de chaque minute les relance.
const PASSAGES_CLOCHE = 7
const PASSAGES_SECOUSSE = 4

/** La cloche de l'alarme balance de −22° à 22° autour de son anneau (§ 11.3) ; en mouvement réduit, elle ne bouge pas. */
export function variantesCloche(reduit: boolean): MouvementCloche {
  if (reduit) return { animate: { rotate: 0 }, transition: { duration: DUREE_REDUITE, repeat: 0 } }
  return {
    animate: { rotate: [0, -22, 22, 0] },
    transition: { duration: enSecondes(DUREES.cloche), repeat: PASSAGES_CLOCHE - 1, ease: 'easeInOut' },
  }
}

/** La marmite qui secoue la cloche bouge de 6 px de chaque côté ; en mouvement réduit, elle reste en place. */
export function variantesSecousse(reduit: boolean): MouvementSecousse {
  if (reduit) return { animate: { x: 0 }, transition: { duration: DUREE_REDUITE, repeat: 0 } }
  return {
    animate: { x: [0, -6, 6, 0] },
    transition: { duration: enSecondes(DUREES.secousse), repeat: PASSAGES_SECOUSSE - 1, ease: 'easeInOut' },
  }
}

export interface MouvementEnvol {
  initial: { x: number; y: number; rotate: number; scale: number }
  animate: { x: number; y: number; rotate: number; scale: number }
  transition: { duration: number; ease: 'easeIn' }
}

/**
 * L'enveloppe de l'invitation monte du bas de l'écran et sort en haut à droite (le prototype : 730 px de haut, 240 de côté). Elle part la
 * feuille fermée : le prototype la fait voler par-dessus la feuille qui descend, mais un `<dialog>` modal couvre tout le reste de la page.
 * Pas de variante réduite : en mouvement réduit l'enveloppe ne part pas, le texte dit l'envoi.
 */
export function variantesEnvol(): MouvementEnvol {
  return {
    initial: { x: 0, y: 0, rotate: 0, scale: 1.2 },
    animate: { x: 240, y: -730, rotate: 30, scale: 0.5 },
    transition: { duration: enSecondes(DUREES.envol), ease: 'easeIn' },
  }
}

export interface MouvementBarquette {
  initial: { y: number; rotate: number; scale: number; opacity: number }
  animate: { y: number; rotate: number; scale: number; opacity: number }
  transition: { duration: number; delay: number; ease: 'easeIn' }
}

/**
 * Une barquette rangée par « Tout ranger » monte en tournant, une de chaque côté tour à tour, et s'efface (le prototype : 40 degrés,
 * le tiers de sa taille) ; au-delà de `RANG_MAX`, elles partent ensemble. Pas de variante réduite : en mouvement réduit les barquettes
 * ne partent pas, le tampon dit « Rangé ».
 */
export function variantesBarquette(rang: number): MouvementBarquette {
  return {
    initial: { y: 0, rotate: 0, scale: 1, opacity: 1 },
    animate: { y: -120, rotate: rang % 2 === 0 ? -40 : 40, scale: 0.3, opacity: 0 },
    transition: {
      duration: enSecondes(DUREES.envolBarquette),
      delay: enSecondes(Math.min(rang, RANG_MAX) * DUREES.decalageBarquette),
      ease: 'easeIn',
    },
  }
}

/** La courbe des confettis, celle du script de démonstration de `reference.html` (`cubic-bezier(.2,.6,.4,1)`) : ce n'est pas un jeton. */
export const COURBE_CONFETTI = [0.2, 0.6, 0.4, 1] as const

export interface MouvementConfetti {
  initial: { x: number; y: number; rotate: number; opacity: number }
  animate: { x: number; y: number; rotate: number; opacity: number }
  transition: { duration: number; ease: Courbe }
}

/**
 * Le vol d'une particule : de l'origine à sa place, en tournant, en s'effaçant (le script de la référence, que ceci remplace). Il n'y a pas de
 * variante réduite : un mouvement réduit ne lance aucun confetti (`Confetti` ne rend rien), la fête est alors la joie de la marmite et le texte.
 */
export function variantesConfetti(particule: Pick<Trajectoire, 'dx' | 'dy' | 'rotation' | 'duree'>): MouvementConfetti {
  return {
    initial: { x: 0, y: 0, rotate: 0, opacity: 1 },
    animate: { x: particule.dx, y: particule.dy, rotate: particule.rotation, opacity: 0 },
    transition: { duration: particule.duree, ease: COURBE_CONFETTI },
  }
}

/** Au-delà de ce rang, les briques de la frise partent ensemble : la plus grande frise est posée en 3 s (WCAG 2.2.2 veut moins de 5 s). */
export const RANG_MAX_FRISE = 40

/** La place d'une brique de la frise : sa ligne (`top`) et son début (`left`), en unités CSS. Un type, non une interface : Motion veut un objet indexable. */
export type PlaceDeBrique = { top: string; left: string }

export interface MouvementBrique {
  initial: PlaceDeBrique | false
  animate: PlaceDeBrique
  transition: { duration: number; delay: number; ease: Courbe }
}

/**
 * Une brique du plan s'envole de sa place dans sa recette (`depart`) vers sa place dans la frise (`arrivee`), `rang` × 45 ms après la
 * première (le prototype « Cuisiner »). `top` et `left` ne sont pas des transformations : `MotionConfig reducedMotion` ne les coupe
 * pas, d'où la règle ici. En mouvement réduit, la frise est posée d'un coup.
 */
export function variantesBrique(depart: PlaceDeBrique, arrivee: PlaceDeBrique, rang: number, reduit: boolean): MouvementBrique {
  if (!Number.isInteger(rang) || rang < 0) throw new RangeError(`rang de brique invalide : ${rang}`)
  if (reduit) return { initial: false, animate: arrivee, transition: { duration: DUREE_REDUITE, delay: 0, ease: COURBES.sortie } }
  return {
    initial: depart,
    animate: arrivee,
    transition: {
      duration: enSecondes(DUREES.envolBrique),
      delay: enSecondes(DUREES.departFrise + Math.min(rang, RANG_MAX_FRISE) * DUREES.decalageBrique),
      ease: COURBES.sortie,
    },
  }
}

const courbeDeSortie = cubicBezier(...COURBES.sortie)

/**
 * Le grand chiffre du plan, `ecouleMs` après son apparition : il part du temps « l'une après l'autre » (`depart`, en minutes) avec les
 * briques et descend au temps du plan (`arrivee`) en 2,8 s, à la courbe de sortie ; il ne montre que des minutes entières.
 */
export function chiffreDescendu(depart: number, arrivee: number, ecouleMs: number): number {
  const avancee = Math.min(Math.max((ecouleMs - DUREES.departFrise) / DUREES.descenteChiffre, 0), 1)
  return Math.round(depart + (arrivee - depart) * courbeDeSortie(avancee))
}

/** Quand le grand chiffre a fini de descendre, en ms après son apparition. */
export const FIN_DU_CHIFFRE = DUREES.departFrise + DUREES.descenteChiffre
