// @vitest-environment node
/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Les mots du monde Cuisiner sont ceux de sa spec (§ 4.1) : session, part, barquette, recette, étape, minuteur, cuisinier.
const FORBIDDEN = /(?<![\p{L}])(?:cycles?|portions?|hôtes?|convives?)(?![\p{L}])/iu
const WORLD_TEXTS = ['recipes.ts', 'cooking.ts', 'shopping.ts']

describe('les mots du monde Cuisiner', () => {
  it.each(WORLD_TEXTS)('textes/%s n’emploie ni « cycle », ni « portion », ni « hôte », ni « convive »', (file) => {
    expect(readFileSync(new URL(`../textes/${file}`, import.meta.url), 'utf8')).not.toMatch(FORBIDDEN)
  })

  it('le motif attrape chaque mot interdit, au singulier, au pluriel et en majuscule, mais pas un mot qui le contient', () => {
    for (const word of ['cycle', 'Portions', 'HÔTE', 'convives']) expect(`deux ${word} ici`).toMatch(FORBIDDEN)
    for (const word of ['hôtel', 'proportion', 'recycler']) expect(`un ${word}`).not.toMatch(FORBIDDEN)
  })
})
