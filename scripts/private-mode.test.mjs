// En dépôt privé, la CI et les crons s'allègent d'eux-mêmes ; en dépôt public, rien ne change (docs/ci.md, « Le dépôt en
// privé »). Tout se décide à l'exécution par `github.event.repository.private`, présent dans la charge de chaque événement,
// `schedule` et `workflow_dispatch` compris. Ces essais évaluent les `if:`, les noms et les `env:` comme GitHub, pour chaque
// événement, dans les deux visibilités, et jouent les scripts des étapes tels qu'ils sont écrits.
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { condition, interpolate } from './actions-expressions.mjs'

const read = (file) => readFileSync(new URL(`../.github/workflows/${file}`, import.meta.url), 'utf8')
const SHA = 'abcdef0123456789abcdef0123456789abcdef01'
const NIGHTLY = '47 1 * * *'
const DAILY_END_TO_END = '41 5 * * *'
const WEEKLY_END_TO_END = '41 5 * * 1'

/** Les jobs d'un workflow, lus dans le texte (pas de dépendance de plus) : clé, `name:`, `if:` et `needs:` d'une ligne. */
function jobs(file) {
  const source = read(file)
  const body = source.slice(source.search(/^jobs:$/m))
  const starts = [...body.matchAll(/^ {2}([a-z][a-z-]*):$/gm)]
  return starts.map((match, index) => {
    const text = body.slice(match.index, starts[index + 1]?.index)
    const field = (name) => new RegExp(`^ {4}${name}: (.+)$`, 'm').exec(text)?.[1]
    const needs = field('needs')
    return { key: match[1], text, name: field('name'), if: field('if'), needs: needs ? needs.slice(1, -1).split(',').map((need) => need.trim()) : [] }
  })
}

const job = (file, key) => jobs(file).find((candidate) => candidate.key === key)

/** Une étape d'un job, par son nom : son `if:`, ses `env:` d'une ligne et son script `run: |` sans retrait. */
function step(jobText, name) {
  const start = jobText.indexOf(`      - name: ${name}\n`)
  expect(start, `l'étape « ${name} » existe`).toBeGreaterThanOrEqual(0)
  const rest = jobText.slice(start + 1)
  const text = rest.slice(0, rest.search(/^ {6}- /m) + 1 || undefined)
  const environment = /^ {8}env:\n((?: {10}.*\n)+)/m.exec(text)?.[1] ?? ''
  return {
    if: /^ {8}if: (.+)$/m.exec(text)?.[1],
    env: Object.fromEntries([...environment.matchAll(/^ {10}([A-Z_]+): (.+?)(?: # .*)?$/gm)].map(([, key, value]) => [key, value])),
    script: /^ {8}run: \|\n((?: {10}.*\n)+)/m.exec(text)?.[1].replace(/^ {10}/gm, ''),
  }
}

function context(event, { isPrivate, draft, schedule, inputs = {}, secrets = {}, variables = {}, actor = 'kamil-bentounes' }) {
  const payload = { repository: { private: isPrivate } }
  if (draft !== undefined) payload.pull_request = { draft }
  if (schedule !== undefined) payload.schedule = schedule
  return {
    github: {
      event_name: event,
      ref: event === 'pull_request' ? 'refs/pull/1/merge' : 'refs/heads/main',
      event: payload,
      token: 'jeton-du-run',
      repository_owner: 'kamil-bentounes',
      triggering_actor: actor,
    },
    inputs,
    secrets,
    vars: variables,
  }
}

const events = (isPrivate) => ({
  draft: context('pull_request', { isPrivate, draft: true }),
  ready: context('pull_request', { isPrivate, draft: false }),
  main: context('push', { isPrivate }),
  nightly: context('schedule', { isPrivate, schedule: NIGHTLY }),
})

/** Les jobs qui partent, avec le nom qu'ils portent ; un job dont une dépendance est sautée l'est aussi. */
function startedJobs(file, eventContext) {
  const started = new Map()
  for (const candidate of jobs(file)) {
    const dependenciesSucceeded = candidate.needs.every((need) => started.has(need))
    if (condition(candidate.if, eventContext, dependenciesSucceeded)) started.set(candidate.key, interpolate(candidate.name ?? candidate.key, eventContext))
  }
  return started
}

const COMPLETE = ['front', 'banc-part', 'banc', 'secrets', 'contrat-amont', 'resultat']

describe('ci.yml', () => {
  it.each([
    ['draft', ['front', 'secrets'], ['secrets']],
    ['ready', COMPLETE, ['front', 'secrets', 'contrat-amont', 'resultat']],
    ['main', [...COMPLETE, 'deploie-essai'], [...COMPLETE, 'deploie-essai']],
    ['nightly', COMPLETE, []],
  ])('sur « %s », joue %j en public et %j en privé', (event, inPublic, inPrivate) => {
    expect([...startedJobs('ci.yml', events(false)[event]).keys()].sort()).toEqual([...inPublic].sort())
    expect([...startedJobs('ci.yml', events(true)[event]).keys()].sort()).toEqual([...inPrivate].sort())
  })

  // Sauté sous son nom, un contrôle compte comme réussi ; sur un brouillon privé, `front` attend le passage en prêt.
  it('donne un autre nom à « front » sur un brouillon privé, et seulement là', () => {
    const name = job('ci.yml', 'front').name
    expect(interpolate(name, events(true).draft)).toBe('front (au passage en prêt)')
    expect(interpolate(name, events(true).ready)).toBe('front')
    expect(interpolate(name, events(false).draft)).toBe('front')
  })

  describe('le script de « resultat », joué tel qu’il est écrit', () => {
    // `join(needs.*.result, ' ')` se calcule ici : l'évaluateur ne connaît ni `join` ni `*`.
    const play = (eventContext, { front = 'success', banc = 'success', secrets = 'success' }) => {
      const resultat = step(job('ci.yml', 'resultat').text, 'Tous les contrôles ont réussi')
      const needs = { front: { result: front }, banc: { result: banc }, secrets: { result: secrets } }
      const withNeeds = { ...eventContext, needs }
      const environment = Object.fromEntries(
        Object.entries(resultat.env).map(([key, value]) => [
          key,
          key === 'RESULTATS' ? Object.values(needs).map(({ result }) => result).join(' ') : String(interpolate(value, withNeeds) ?? ''),
        ]),
      )
      return spawnSync('bash', ['-e', '-c', resultat.script ?? 'exit 99'], { env: { PATH: process.env.PATH, ...environment }, encoding: 'utf8' })
    }

    it('admet le banc sauté d’une demande prête en privé', () => {
      expect(play(events(true).ready, { banc: 'skipped' }).status).toBe(0)
    })

    it.each([
      ['une demande prête publique', events(false).ready],
      ['un envoi sur main en privé', events(true).main],
    ])('refuse le banc sauté sur %s', (_case, eventContext) => {
      expect(play(eventContext, { banc: 'skipped' }).status).toBe(1)
    })

    it('refuse en privé un autre contrôle sauté, ou un banc en échec', () => {
      expect(play(events(true).ready, { front: 'skipped', banc: 'skipped' }).status).toBe(1)
      expect(play(events(true).ready, { front: 'skipped' }).status).toBe(1)
      expect(play(events(true).ready, { banc: 'failure' }).status).toBe(1)
    })

    it('accepte une CI complète partout', () => {
      for (const eventContext of [events(true).ready, events(false).ready, events(true).main]) expect(play(eventContext, {}).status).toBe(0)
    })
  })

  it('garde les artefacts un jour en privé, sept en public', () => {
    for (const file of ['ci.yml', 'bout-en-bout.yml']) {
      const retentions = [...read(file).matchAll(/^ +retention-days: (.+?)(?: # .*)?$/gm)].map(([, value]) => value)
      expect(retentions.length).toBeGreaterThan(0)
      for (const retention of retentions) {
        expect(interpolate(retention, events(true).main)).toBe(1)
        expect(interpolate(retention, events(false).main)).toBe(7)
      }
    }
  })
})

describe('codeql.yml', () => {
  it.each(['main', 'nightly'])('n’analyse rien en privé sur « %s »', (event) => {
    expect([...startedJobs('codeql.yml', events(false)[event]).keys()]).toEqual(['analyse'])
    expect(startedJobs('codeql.yml', events(true)[event]).size).toBe(0)
  })
})

describe('bout-en-bout.yml', () => {
  const schedules = [...read('bout-en-bout.yml').matchAll(/^ {4}- cron: "([^"]+)"/gm)].map(([, cron]) => cron)

  it('a un horaire quotidien et un hebdomadaire', () => {
    expect(schedules).toEqual([DAILY_END_TO_END, WEEKLY_END_TO_END])
  })

  // Le lundi, l'horaire hebdomadaire tombe à la même minute que le quotidien : en public, il ne joue pas deux fois.
  it.each([
    ['chaque matin', true, context('schedule', { isPrivate: false, schedule: DAILY_END_TO_END })],
    ['le lundi', false, context('schedule', { isPrivate: false, schedule: WEEKLY_END_TO_END })],
    ['sur main', true, context('push', { isPrivate: false })],
    ['à la main', true, context('workflow_dispatch', { isPrivate: false })],
  ])('en public, l’horaire « %s » joue : %s', (_case, expected, eventContext) => {
    expect(startedJobs('bout-en-bout.yml', eventContext).has('bout-en-bout')).toBe(expected)
  })

  it.each([
    ['chaque matin', false, context('schedule', { isPrivate: true, schedule: DAILY_END_TO_END })],
    ['le lundi', true, context('schedule', { isPrivate: true, schedule: WEEKLY_END_TO_END })],
    ['sur main', false, context('push', { isPrivate: true })],
    ['à la main', true, context('workflow_dispatch', { isPrivate: true })],
  ])('en privé, l’horaire « %s » joue : %s', (_case, expected, eventContext) => {
    expect(startedJobs('bout-en-bout.yml', eventContext).has('bout-en-bout')).toBe(expected)
  })

  it('lit popote-api avec le jeton de lecture en privé, avec celui du run en public', () => {
    const checkout = /repository: kamil-bentounes\/popote-api\n(?: {10}.*\n)*? {10}token: (.+)\n/.exec(job('bout-en-bout.yml', 'bout-en-bout').text)?.[1]
    const secrets = { POPOTE_API_READ_TOKEN: 'jeton-de-lecture' }
    expect(interpolate(checkout, context('push', { isPrivate: true, secrets }))).toBe('jeton-de-lecture')
    expect(interpolate(checkout, context('push', { isPrivate: false, secrets }))).toBe('jeton-du-run')
  })
})

describe('le jeton de lecture de popote-api, seulement en privé', () => {
  const secrets = { POPOTE_API_READ_TOKEN: 'jeton-de-lecture' }

  it.each([
    ['ci.yml', 'front', 'La copie est celle du commit de AMONT, et AMONT est sur main'],
    ['contrat-amont.yml', 'contrat-amont', "La rupture d'amont"],
  ])('%s, étape « %s / %s »', (file, key, name) => {
    const value = step(job(file, key).text, name).env.POPOTE_API_READ_TOKEN
    expect(interpolate(value, context('push', { isPrivate: true, secrets }))).toBe('jeton-de-lecture')
    expect(interpolate(value, context('push', { isPrivate: false, secrets }))).toBe('')
  })

  // Un workflow appelé ne reçoit que les secrets qu'on lui passe.
  it.each([
    ['ci.yml', 'contrat-amont'],
    ['contrat-quotidien.yml', 'contrat-amont'],
  ])('%s passe le jeton au job « %s »', (file, key) => {
    expect(job(file, key).text).toMatch(/^ {4}secrets:\n {6}POPOTE_API_READ_TOKEN: \$\{\{ secrets\.POPOTE_API_READ_TOKEN \}\}$/m)
    expect(read('contrat-amont.yml')).toMatch(/^ {4}secrets:\n {6}POPOTE_API_READ_TOKEN:\n(?: {8}.*\n)*? {8}required: false$/m)
  })
})

describe('les secrets des déploiements, préfixés en privé', () => {
  const secrets = {
    CLOUDFLARE_API_TOKEN: 'jeton-de-l-environnement',
    ESSAI_CLOUDFLARE_API_TOKEN: 'jeton-essai-du-depot',
    PROD_CLOUDFLARE_API_TOKEN: 'jeton-prod-du-depot',
  }
  const variables = { API_ORIGIN: 'https://environnement.invalide', PROD_API_ORIGIN: 'https://depot.invalide' }

  it.each([
    ['ci.yml', 'deploie-essai', 'jeton-essai-du-depot'],
    ['deploie-prod.yml', 'deploie-prod', 'jeton-prod-du-depot'],
  ])('%s, job « %s »', (file, key, inPrivate) => {
    const value = step(job(file, key).text, 'Déployer le Worker').env.CLOUDFLARE_API_TOKEN
    expect(interpolate(value, context('workflow_dispatch', { isPrivate: true, secrets }))).toBe(inPrivate)
    expect(interpolate(value, context('workflow_dispatch', { isPrivate: false, secrets }))).toBe('jeton-de-l-environnement')
  })

  it.each(["L'adresse de l'API de prod est posée", 'Déployer le Worker'])('deploie-prod.yml, « %s » lit l’adresse de la prod', (name) => {
    const value = step(job('deploie-prod.yml', 'deploie-prod').text, name).env.API_ORIGIN
    expect(interpolate(value, context('workflow_dispatch', { isPrivate: true, variables }))).toBe('https://depot.invalide')
    expect(interpolate(value, context('workflow_dispatch', { isPrivate: false, variables }))).toBe('https://environnement.invalide')
  })
})

// L'environnement `prod` et sa relecture obligatoire n'existent pas dans un dépôt privé gratuit : son remplaçant.
describe('la relecture du propriétaire avant la prod, en privé', () => {
  const review = () => step(job('deploie-prod.yml', 'verifie').text, 'La relecture du propriétaire (dépôt privé)')
  const play = (eventContext) => {
    const { env, script } = review()
    const environment = Object.fromEntries(Object.entries(env).map(([key, value]) => [key, String(interpolate(value, eventContext) ?? '')]))
    return spawnSync('bash', ['-e', '-c', script ?? 'exit 99'], {
      env: { PATH: process.env.PATH, GITHUB_SHA: SHA, ...environment },
      encoding: 'utf8',
    })
  }

  it('ne joue qu’en privé, avant le déploiement', () => {
    expect(condition(review().if, context('workflow_dispatch', { isPrivate: true }))).toBe(true)
    expect(condition(review().if, context('workflow_dispatch', { isPrivate: false }))).toBe(false)
    expect(job('deploie-prod.yml', 'deploie-prod').needs).toEqual(['verifie'])
  })

  it('demande le début du commit à retaper', () => {
    expect(read('deploie-prod.yml')).toMatch(/^ {6}confirmation:\n(?: {8}.*\n)*? {8}type: string\n/m)
  })

  it('laisse partir le propriétaire qui a retapé le début du commit', () => {
    expect(play(context('workflow_dispatch', { isPrivate: true, inputs: { confirmation: SHA.slice(0, 7) } })).status).toBe(0)
  })

  it.each([
    ['lancé par un autre', { actor: 'un-collaborateur', inputs: { confirmation: SHA.slice(0, 7) } }],
    ['sans confirmation', { inputs: {} }],
    ['avec un autre commit', { inputs: { confirmation: 'fedcba9' } }],
    ['avec le début du commit en majuscules', { inputs: { confirmation: SHA.slice(0, 7).toUpperCase() } }],
  ])('refuse un déploiement %s', (_case, options) => {
    const result = play(context('workflow_dispatch', { isPrivate: true, ...options }))
    expect(result.status).toBe(1)
    expect(result.stdout).toContain('::error::')
  })
})

describe('contrat-amont.sh, quand popote-api est privée', () => {
  let directory
  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'amont-prive-'))
    mkdirSync(join(directory, 'bin'))
    mkdirSync(join(directory, 'contrat'))
    writeFileSync(join(directory, 'contrat/openapi.json'), '{}\n')
    // Le faux curl note ses arguments et le contenu de chaque fichier d'en-têtes ; il rend le SHA, ou écrit le contrat.
    writeFileSync(
      join(directory, 'bin/curl'),
      `#!/usr/bin/env bash
echo "curl $*" >> "$JOURNAL"
sortie=
while [ $# -gt 0 ]; do
  case "$1" in
    --header) [[ "$2" == @* ]] && echo "en-têtes : $(cat "\${2#@}")" >> "$JOURNAL"; shift ;;
    --output) sortie=$2; shift ;;
  esac
  shift
done
if [ -n "$sortie" ]; then echo '{}' > "$sortie"; else echo "${SHA}"; fi
`,
    )
    chmodSync(join(directory, 'bin/curl'), 0o755)
  })
  afterEach(() => rmSync(directory, { recursive: true, force: true }))

  it('lit le SHA de main puis le contrat par l’API, avec le jeton dans un fichier d’en-têtes', () => {
    const journal = join(directory, 'journal')
    const result = spawnSync('bash', [fileURLToPath(new URL('./contrat-amont.sh', import.meta.url))], {
      cwd: directory,
      encoding: 'utf8',
      env: { PATH: `${join(directory, 'bin')}:${process.env.PATH}`, JOURNAL: journal, POPOTE_API_READ_TOKEN: 'jeton-de-lecture', OASDIFF: 'oasdiff-absent' },
    })
    // Le téléchargement a réussi : seul le binaire oasdiff, absent ici, manque à la comparaison.
    expect(result.stderr).toContain('oasdiff est introuvable')
    const calls = readFileSync(journal, 'utf8')
    expect(calls).toContain('https://api.github.com/repos/kamil-bentounes/popote-api/commits/main')
    expect(calls).toContain(`https://api.github.com/repos/kamil-bentounes/popote-api/contents/openapi.json?ref=${SHA}`)
    expect(calls).not.toContain('raw.githubusercontent.com')
    expect(calls).not.toMatch(/^curl .*jeton-de-lecture/m)
    expect(calls.match(/^en-têtes : Authorization: Bearer jeton-de-lecture$/gm)).toHaveLength(2)
  })
})
