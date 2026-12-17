import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const catalogs = readdirSync(resolve(process.cwd(), 'src/textes'))
  .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
  .map((name) => `src/textes/${name}`)

/** Les morceaux de texte d'un fichier : ses chaînes et les parties fixes de ses gabarits, sans le code ni les commentaires. */
const textsOf = (path: string) => {
  const source = ts.createSourceFile(path, readFileSync(resolve(process.cwd(), path), 'utf8'), ts.ScriptTarget.Latest)
  const texts: string[] = []
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateLiteralToken(node)) texts.push(node.text)
    ts.forEachChild(node, visit)
  }
  visit(source)
  return texts
}

describe('la typographie des textes de l’écran', () => {
  it.each([...catalogs, 'src/notifications/Subjects.tsx'])('%s : une fine insécable avant ? ! : ; % et dans les « », jamais une espace qui laisse le signe seul en début de ligne', (path) => {
    const texts = textsOf(path)
    expect(texts.length).toBeGreaterThan(0)
    expect(texts.filter((text) => / [?!:;»%]|« /.test(text))).toEqual([])
  })

  it.each([...catalogs, 'src/notifications/Subjects.tsx'])('%s : une insécable entre l’heure et son « h » : « (10 h) » ne se coupe pas en deux lignes', (path) => {
    expect(textsOf(path).filter((text) => /\d h\b|\bh \d/.test(text))).toEqual([])
  })
})
