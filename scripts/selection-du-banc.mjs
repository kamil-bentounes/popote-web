// Le banc joue-t-il pour cette poussée ? Sur une demande de fusion qui ne change que la documentation (`docs/`, les `.md` de la
// racine), non : aucun essai ne la lit. Un envoi sur main et une demande de train jouent toujours tout (docs/ci.md).
//
// Usage (job `selection` de ci.yml) : git diff --no-renames --name-only HEAD^1 HEAD | node scripts/selection-du-banc.mjs --event … --title …
// Il écrit `banc=true` ou `banc=false`, la ligne que le job ajoute à `$GITHUB_OUTPUT`.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const TRAIN_TITLE_PREFIX = 'chore(train)'
const isDocumentation = (path) => path.startsWith('docs/') || /^[^/]+\.md$/.test(path)

/** Vrai sauf pour une demande de fusion, hors train, dont chaque fichier changé est de la documentation. */
export function benchShouldRun(event, title, changedPaths) {
  if (event !== 'pull_request' || title.startsWith(TRAIN_TITLE_PREFIX) || changedPaths.length === 0) return true
  return !changedPaths.every(isDocumentation)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { values } = parseArgs({ options: { event: { type: 'string' }, title: { type: 'string', default: '' } } })
  if (!values.event) {
    console.error('--event est requis')
    process.exit(2)
  }
  const changedPaths = readFileSync(0, 'utf8').split('\n').map((line) => line.trim()).filter(Boolean)
  console.log(`banc=${benchShouldRun(values.event, values.title, changedPaths)}`)
}
