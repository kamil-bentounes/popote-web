// Que jouent les essais pour cette poussée (docs/ci.md, « Ne jouer que les essais liés ») ?
// - La suite complète (`suite=complete`) : sur main, la nuit, sur une demande de train, et sur une demande qui change la configuration
//   des essais ou des dépendances ; dans le doute, tout joue.
// - Sinon (`suite=ciblee`), `front` ne lance que les tests de Vitest liés aux fichiers changés et le banc ne joue que le téléphone
//   (Chromium) : le PC et l'iPhone (WebKit) sautent.
// - Le banc ne joue aucun projet (`projets=` vide) sur une demande ordinaire qui ne change que la documentation : aucun essai ne la lit.
//
// Usage (étape « Choisir » de ci.yml) : git diff --no-renames --name-only HEAD^1 HEAD | node scripts/selection-du-banc.mjs --event … --title …
// Il écrit les lignes que l'étape ajoute à `$GITHUB_OUTPUT`.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const BENCH_PROJECTS = ['telephone', 'pc', 'iphone']
const TRAIN_TITLE_PREFIX = 'chore(train)'
const isDocumentation = (path) => path.startsWith('docs/') || /^[^/]+\.md$/.test(path)
// Ce que tous les essais lisent : le changer peut casser un essai qu'aucun import ne relie au changement.
const isTestConfiguration = (path) =>
  path.startsWith('.github/') ||
  path.startsWith('contrat/') ||
  ['package.json', 'package-lock.json', 'vite.config.ts', 'playwright.config.ts', 'src/test/setup.ts'].includes(path) ||
  /^tsconfig[^/]*\.json$/.test(path) ||
  path === 'scripts/selection-du-banc.mjs'

/** La suite complète, ou les essais liés aux fichiers changés d'une demande de fusion ordinaire (`projects` : ceux du banc à jouer). */
export function testSelection(event, title, changedPaths) {
  const complete =
    event !== 'pull_request' ||
    title.startsWith(TRAIN_TITLE_PREFIX) ||
    changedPaths.length === 0 ||
    changedPaths.some(isTestConfiguration)
  if (complete) return { projects: BENCH_PROJECTS, suite: 'complete' }
  return { projects: changedPaths.every(isDocumentation) ? [] : ['telephone'], suite: 'ciblee' }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { values } = parseArgs({ options: { event: { type: 'string' }, title: { type: 'string', default: '' } } })
  if (!values.event) {
    console.error('--event est requis')
    process.exit(2)
  }
  const changedPaths = readFileSync(0, 'utf8').split('\n').map((line) => line.trim()).filter(Boolean)
  const { projects, suite } = testSelection(values.event, values.title, changedPaths)
  console.log(`projets=${projects.join(',')}\nsuite=${suite}`)
}
