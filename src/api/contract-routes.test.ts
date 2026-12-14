// @vitest-environment node
/// <reference types="node" />
// Le front n'appelle que des routes du contrat épinglé (`contrat/openapi.json`, docs/contrat.md). Le client typé le garantit déjà,
// sauf là où on le contourne : un transtypage du client (`as unknown as Client<…>`) vers des types écrits à la main, un `fetch` du
// service worker, une adresse d'image. Cette garde lit donc le texte du code livré, comme la garde d'architecture : chaque chemin
// écrit `/api/v1/…` doit être une route du contrat, avec sa méthode quand l'appel la dit ; un appel du client prend un chemin écrit
// en toutes lettres ; et le client ne se transtype pas. Un `${…}` d'un gabarit tient la place d'un paramètre du contrat, jamais
// d'un segment fixe.
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

type ContractPaths = Record<string, Record<string, unknown>>

const ROOT = process.cwd()
const SRC = resolve(ROOT, 'src')
const CONTRACT_PATHS = (JSON.parse(readFileSync(resolve(ROOT, 'contrat/openapi.json'), 'utf8')) as { paths: ContractPaths }).paths

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const
const CAST = 'transtypage du client'

/**
 * Ce que le code livré fait hors du contrat épinglé, par fichier, avec sa raison : la garde refuse tout le reste, et refuse aussi
 * une exception qui ne sert plus (la route est entrée au contrat, ou le code ne l'appelle plus).
 */
const EXCEPTIONS: ReadonlyArray<{ file: string; outside: readonly string[]; reason: string }> = [
  {
    file: 'api/ressources/budget-advances.ts',
    outside: [CAST],
    reason: 'la route des blocs est au contrat, mais ni les blocs dépense et avance du Budget, ni l’action « rembourser », ni leur réponse',
  },
  {
    file: 'api/ressources/budget-transfer.ts',
    outside: [CAST, '/api/v1/budget/transfers/{}/claims'],
    reason: 'le contrat pose « C’est le tien ? » sur l’opération (`transfer-attributions`), que le budget lu ne donne pas',
  },
  {
    file: 'api/ressources/budget-point.ts',
    outside: [CAST, 'GET /api/v1/budget/reviews/current', '/api/v1/budget/reviews/current', 'POST /api/v1/budget/reviews/{}/decisions', '/api/v1/budget/reviews/{}/decisions'],
    reason: 'le point du mois, rebranché sur le contrat par G9 (#544)',
  },
  { file: 'api/ressources/stock.ts', outside: [CAST], reason: 'la photo du rangement, entrée au contrat, que #537 rebranche sur le client typé' },
]

const CODE = /\.[cm]?[jt]sx?$/i
// Ni les tests ni leurs aides ne sont livrés ; les `.d.ts` sont générés depuis un contrat.
const isShipped = (path: string) => CODE.test(path) && !/\.test\.[cm]?[jt]sx?$/i.test(path) && !path.startsWith('test/') && !path.endsWith('.d.ts')

// Un chemin écrit, entre guillemets simples, doubles ou obliques ; dans un appel du client, sa méthode.
const WRITTEN_PATH = /(['"`])(\/api\/v1\/[^'"`]*)\1/g
const CALL = new RegExp(String.raw`\.(${METHODS.join('|')})\(\s*(['"\`])(\/api\/v1\/[^'"\`]*)\2`, 'g')
const UNWRITTEN_CALL = new RegExp(String.raw`\.(?:${METHODS.join('|')})\(\s*(?![\s'"\`])`)
const CLIENT_CAST = /\b\w*[cC]lient\s+as\s+unknown\s+as\b/

/** La forme commune : un paramètre du contrat (`{id}`) et un `${…}` d'un gabarit deviennent `{}` ; la requête ne compte pas. */
const shape = (path: string) => path.split('?')[0]!.replace(/\$\{[^}]*\}|\{[^}]*\}/g, '{}')
const CONTRACT = new Map(Object.entries(CONTRACT_PATHS).map(([path, operations]) => [shape(path), new Set(Object.keys(operations).map((method) => method.toUpperCase()))]))

/** Ce que `source` appelle hors du contrat, au format `MÉTHODE chemin` (le chemin seul quand la méthode n'est pas écrite à côté). */
function routesOutsideContract(source: string): string[] {
  const found = new Set<string>()
  for (const [, method, , path] of source.matchAll(CALL)) {
    const route = shape(path!)
    if (!CONTRACT.get(route)?.has(method!)) found.add(`${method} ${route}`)
  }
  // Les appels du client sont lus : le reste du texte donne les chemins écrits ailleurs (un `fetch`, une adresse d'image).
  for (const [, , path] of source.replace(CALL, '').matchAll(WRITTEN_PATH)) {
    const route = shape(path!)
    if (!CONTRACT.has(route)) found.add(route)
  }
  if (UNWRITTEN_CALL.test(source)) found.add('chemin non écrit')
  if (CLIENT_CAST.test(source)) found.add(CAST)
  return [...found]
}

function files(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? files(join(folder, entry.name)) : [join(folder, entry.name)]))
}

/** Le texte de chaque fichier livré, par chemin relatif à `src`. */
const SHIPPED = files(SRC)
  .map((file) => relative(SRC, file).split('\\').join('/'))
  .filter(isShipped)
  .map((file) => ({ file, source: readFileSync(join(SRC, file), 'utf8') }))

describe('les routes du code livré', () => {
  it('sont toutes au contrat épinglé, sauf les exceptions écrites, et chaque exception sert encore', () => {
    const outside = SHIPPED.flatMap(({ file, source }) => routesOutsideContract(source).map((route) => `${file} : ${route}`))
    expect(outside.sort()).toEqual(EXCEPTIONS.flatMap(({ file, outside }) => outside.map((route) => `${file} : ${route}`)).sort())
  })

  it('lit bien le code (la garde ne passe pas au vert faute de chemins)', () => {
    expect(SHIPPED.map(({ file }) => file)).toContain('api/ressources/week.ts')
    expect(SHIPPED.flatMap(({ source }) => [...source.matchAll(WRITTEN_PATH)]).length).toBeGreaterThan(150)
  })
})

describe('les leurres de la garde', () => {
  it.each([
    ["client.GET('/api/v1/me/week', { signal })", []],
    ['client.GET("/api/v1/me/week")', []],
    ["client.PATCH(\n  '/api/v1/me/passkeys/{id}', {})", []],
    ['const url = `/api/v1/images/${encodeURIComponent(id)}`', []],
    ["lit(client.GET('/api/v1/me/week?depuis=lundi'))", []],
    ["client.POST('/api/v1/threads/{thread_id}/blocks/{block_id}/modifications')", []],
  ] as const)('laisse passer une route du contrat : %s', (source, expected) => {
    expect(routesOutsideContract(source)).toEqual(expected)
  })

  it.each([
    ["client.GET('/api/v1/budget/reviews/current')", ['GET /api/v1/budget/reviews/current']],
    ["client.DELETE('/api/v1/me/week')", ['DELETE /api/v1/me/week']],
    ['postMissing(`/api/v1/budget/transfers/${id}/${action}`)', ['/api/v1/budget/transfers/{}/{}']],
    ["await fetch('/api/v1/me/abonnements')", ['/api/v1/me/abonnements']],
    ['const url = `/api/v1/images/${id}/vignette`', ['/api/v1/images/{}/vignette']],
    ['client.POST(path, { body })', ['chemin non écrit']],
    ['api.GET(\n  route)', ['chemin non écrit']],
    ['const api = client as unknown as Client<MissingPaths>', [CAST]],
    ['const post = (photoClient as unknown as { POST: Route }).POST', [CAST]],
  ] as const)('refuse ce qui sort du contrat : %s', (source, expected) => {
    expect(routesOutsideContract(source)).toEqual(expected)
  })
})
