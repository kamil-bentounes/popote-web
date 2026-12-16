// Le banc joue-t-il pour cette poussée (scripts/selection-du-banc.mjs, docs/ci.md) ?
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { benchShouldRun } from './selection-du-banc.mjs'

const DOCUMENTATION_ONLY = ['docs/ci.md', 'docs/superpowers/plans/2026-12-16-un-plan.md', 'README.md', 'AGENTS.md']

describe('la sélection du banc', () => {
  it('joue le banc sur un envoi sur main, quoi qu’il change', () => {
    expect(benchShouldRun('push', '', DOCUMENTATION_ONLY)).toBe(true)
  })

  it('saute le banc d’une demande de fusion qui ne change que la documentation', () => {
    expect(benchShouldRun('pull_request', 'docs(ci): les mesures', DOCUMENTATION_ONLY)).toBe(false)
  })

  it.each([
    'src/pages/Settings.tsx',
    'e2e/banc.base.spec.ts',
    'src/textes/aide.md',
    'e2e/LISEZMOI.md',
    'package-lock.json',
    'playwright.config.ts',
    '.github/workflows/ci.yml',
    'public/robots.txt',
  ])('joue le banc quand la demande change aussi %s', (path) => {
    expect(benchShouldRun('pull_request', 'docs(ci): les mesures', [...DOCUMENTATION_ONLY, path])).toBe(true)
  })

  it('joue le banc d’un train, même s’il ne change que la documentation', () => {
    expect(benchShouldRun('pull_request', 'chore(train): docs', DOCUMENTATION_ONLY)).toBe(true)
  })

  it('joue le banc quand la liste des changements est vide', () => {
    expect(benchShouldRun('pull_request', 'docs(ci): les mesures', [])).toBe(true)
  })

  it('lit les chemins sur son entrée et écrit « banc=true » ou « banc=false »', () => {
    const script = fileURLToPath(new URL('./selection-du-banc.mjs', import.meta.url))
    const run = (input) => spawnSync(process.execPath, [script, '--event', 'pull_request', '--title', 'docs: x'], { input, encoding: 'utf8' })
    expect(run('docs/ci.md\n\nREADME.md\n').stdout).toBe('banc=false\n')
    expect(run('docs/ci.md\nsrc/main.tsx\n').stdout).toBe('banc=true\n')
  })
})
