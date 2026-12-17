// Que jouent les essais pour cette poussée (scripts/selection-du-banc.mjs, docs/ci.md) ?
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { testSelection } from './selection-du-banc.mjs'

const DOCUMENTATION_ONLY = ['docs/ci.md', 'docs/superpowers/plans/2026-12-16-un-plan.md', 'README.md', 'AGENTS.md']
const ALL_PROJECTS = ['telephone', 'pc', 'iphone']
const COMPLETE = { projects: ALL_PROJECTS, suite: 'complete' }
const TARGETED = { projects: ['telephone'], suite: 'ciblee' }

describe('la sélection des essais', () => {
  it.each(['push', 'schedule', 'workflow_dispatch'])('joue tout sur un événement %s, quoi qu’il change', (event) => {
    expect(testSelection(event, '', DOCUMENTATION_ONLY)).toEqual(COMPLETE)
  })

  it('saute le banc d’une demande de fusion qui ne change que la documentation', () => {
    expect(testSelection('pull_request', 'docs(ci): les mesures', DOCUMENTATION_ONLY)).toEqual({ projects: [], suite: 'ciblee' })
  })

  it.each(['src/pages/Settings.tsx', 'e2e/banc.base.spec.ts', 'src/textes/aide.md', 'e2e/LISEZMOI.md', 'public/robots.txt', 'relais/serveur.ts'])(
    'ne joue que les essais liés, sous le téléphone seul, quand une demande ordinaire change %s',
    (path) => {
      expect(testSelection('pull_request', 'fix(reglages): un libellé', [...DOCUMENTATION_ONLY, path])).toEqual(TARGETED)
    },
  )

  it.each([
    '.github/workflows/ci.yml',
    'package.json',
    'package-lock.json',
    'vite.config.ts',
    'tsconfig.app.json',
    'playwright.config.ts',
    'src/test/setup.ts',
    'contrat/openapi.json',
    'contrat/AMONT',
    'scripts/selection-du-banc.mjs',
  ])('joue tout quand une demande ordinaire change la configuration %s', (path) => {
    expect(testSelection('pull_request', 'fix(reglages): un libellé', ['src/pages/Settings.tsx', path])).toEqual(COMPLETE)
  })

  it('joue tout sur un train, même s’il ne change que la documentation', () => {
    expect(testSelection('pull_request', 'chore(train): docs', DOCUMENTATION_ONLY)).toEqual(COMPLETE)
  })

  it('joue tout quand la liste des changements est vide', () => {
    expect(testSelection('pull_request', 'fix(reglages): un libellé', [])).toEqual(COMPLETE)
  })

  it('lit les chemins sur son entrée et écrit les lignes de `$GITHUB_OUTPUT`', () => {
    const script = fileURLToPath(new URL('./selection-du-banc.mjs', import.meta.url))
    const run = (input) => spawnSync(process.execPath, [script, '--event', 'pull_request', '--title', 'docs: x'], { input, encoding: 'utf8' })
    expect(run('docs/ci.md\n\nREADME.md\n').stdout).toBe('projets=\nsuite=ciblee\n')
    expect(run('docs/ci.md\nsrc/main.tsx\n').stdout).toBe('projets=telephone\nsuite=ciblee\n')
    expect(run('src/main.tsx\npackage.json\n').stdout).toBe('projets=telephone,pc,iphone\nsuite=complete\n')
  })
})
