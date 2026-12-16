// Garde de la structure de la CI : le déploiement de l'essai ne doit jamais partir sur un contrôle rouge, ni un brouillon
// (CI légère, docs/ci.md) passer pour vérifié.
// Lecture textuelle du YAML (pas de dépendance de plus) : on isole chaque job par son nom, et on JOUE le
// script de `resultat` tel qu'il est écrit dans le fichier.
import { spawn, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const lis = (nom) => readFileSync(new URL(`../.github/workflows/${nom}`, import.meta.url), 'utf8')
const ci = lis('ci.yml')
const amont = lis('contrat-amont.yml')
const quotidien = lis('contrat-quotidien.yml')
const prod = lis('deploie-prod.yml')

function job(nom, source = ci) {
  const debut = source.search(new RegExp(`^  ${nom}:$`, 'm'))
  expect(debut, `le job « ${nom} » existe`).toBeGreaterThanOrEqual(0)
  const suite = source.slice(debut + 1).search(/^  [a-z][a-z-]*:$/m)
  return suite < 0 ? source.slice(debut) : source.slice(debut, debut + 1 + suite)
}

const needs = (texte) => /^ {4}needs: \[([^\]]*)\]$/m.exec(texte)?.[1].split(',').map((n) => n.trim())
const conditionDuJob = (texte) => /^ {4}if: (.*)$/m.exec(texte)?.[1]
const brouillon = 'github.event.pull_request.draft'

describe('la structure de ci.yml', () => {
  it('fait dépendre le déploiement de l’essai du seul job agrégé « resultat », et seulement après un envoi sur main', () => {
    const deploie = job('deploie-essai')
    expect(needs(deploie)).toEqual(['resultat'])
    expect(deploie).toContain("if: github.event_name == 'push' && github.ref == 'refs/heads/main'")
  })

  it('compte front, banc et secrets dans « resultat », qui s’exécute même si l’un d’eux échoue', () => {
    const resultat = job('resultat')
    expect(needs(resultat)?.sort()).toEqual(['banc', 'front', 'secrets'])
    expect(conditionDuJob(resultat)).toMatch(/^\$\{\{ always\(\) && /)
  })

  it('exige dans « front » le client à jour ET la copie conforme à AMONT', () => {
    const front = job('front')
    expect(front).toContain('run: npm run contrat:verifie')
    expect(front).toContain('run: node scripts/sync-contrat.mjs --verifie')
  })

  it('laisse « contrat-amont » hors de « resultat », mais strict hors demande de fusion', () => {
    expect(needs(job('resultat'))).not.toContain('contrat-amont')
    expect(job('contrat-amont')).toContain("strict: ${{ github.event_name != 'pull_request' }}")
  })
})

describe('la CI légère d’un brouillon', () => {
  it('rejoue la CI au passage en prêt', () => {
    expect(ci).toMatch(/^ {2}pull_request:\n(?: {4}#.*\n)* {4}types: \[opened, synchronize, reopened, ready_for_review\]$/m)
  })

  it('joue « front » et « secrets », les contrôles requis, sur un brouillon', () => {
    expect(conditionDuJob(job('front'))).toBeUndefined()
    expect(conditionDuJob(job('secrets'))).toBeUndefined()
  })

  it.each(['banc', 'contrat-amont', 'resultat'])('saute « %s » sur un brouillon', (nom) => {
    expect(conditionDuJob(job(nom))).toContain(`!${brouillon}`)
  })

  // Un job sauté compte comme réussi pour la règle de branche : sous son vrai nom, un brouillon passerait pour vérifié.
  it.each(['banc', 'resultat'])('donne un autre nom à « %s » quand un brouillon le saute', (nom) => {
    expect(job(nom)).toContain(`    name: \${{ ${brouillon} && '${nom} (au passage en prêt)' || '${nom}' }}\n`)
  })

  it('ne mesure les budgets Lighthouse que sur la CI complète, et sur le build contrôlé par la garde', () => {
    const front = job('front')
    const lighthouse = /^ {6}- name: .*Lighthouse.*\n((?: {8}.*\n)+)/m.exec(front)
    expect(lighthouse?.[1]).toContain(`if: \${{ !${brouillon} }}`)
    expect(lighthouse?.[1]).toContain('run: npx lhci autorun')
    expect(front.indexOf('run: npx lhci autorun')).toBeGreaterThan(front.indexOf('run: bash scripts/garde-du-build.sh dist'))
  })
})

describe('le workflow contrat-amont.yml', () => {
  it('ne rend l’étape d’amont tolérante que si le mode n’est pas strict', () => {
    expect(amont).toContain('continue-on-error: ${{ !inputs.strict }}')
  })

  it('vérifie la somme d’oasdiff avant d’extraire l’archive', () => {
    expect(amont.indexOf('sha256sum --check --strict')).toBeGreaterThan(0)
    expect(amont.indexOf('sha256sum --check --strict')).toBeLessThan(amont.indexOf('tar -xzf'))
  })
})

describe('le contrôle quotidien', () => {
  it('se déclenche chaque jour, à la main aussi, en mode strict', () => {
    expect(quotidien).toMatch(/schedule:\s*\n\s*- cron: "\d+ \d+ \* \* \*"/)
    expect(quotidien).toContain('workflow_dispatch:')
    expect(quotidien).toContain('strict: true')
  })
})

describe('le script du job « resultat », joué tel qu’il est écrit', () => {
  const script = /name: Tous les contrôles ont réussi\n(?:.*\n)*? {8}run: \|\n((?: {10}.*\n)+)/.exec(job('resultat'))?.[1]
    .split('\n')
    .map((ligne) => ligne.slice(10))
    .join('\n')

  const joue = (resultats) => spawnSync('bash', ['-e', '-c', script ?? 'exit 99'], { env: { PATH: process.env.PATH, RESULTATS: resultats }, encoding: 'utf8' })

  it('existe', () => {
    expect(script).toContain('RESULTATS')
  })

  it('réussit quand tout a réussi', () => {
    expect(joue('success success success').status).toBe(0)
  })

  it.each(['success failure success', 'success skipped success', 'cancelled success success'])(
    'échoue sur « %s » : un échec, un saut ou une annulation n’est pas un succès',
    (resultats) => {
      expect(joue(resultats).status).toBe(1)
    },
  )
})

describe('le script du job « banc », joué tel qu’il est écrit', () => {
  const script = scriptDeLEtape(job('banc'), 'Chaque part du banc a réussi')
  const joue = (selection, banc, parts) => spawnSync('bash', ['-e', '-c', script ?? 'exit 99'], {
    env: { PATH: process.env.PATH, SELECTION: selection, JOUE: banc, PARTS: parts },
    encoding: 'utf8',
  })

  it('réussit quand chaque part a réussi', () => {
    expect(joue('success', 'true', 'success').status).toBe(0)
  })

  it('réussit quand la sélection a sauté le banc d’une demande qui ne change que la documentation', () => {
    expect(joue('success', 'false', 'skipped').status).toBe(0)
  })

  it.each([
    ['success', 'true', 'skipped'],
    ['failure', '', 'skipped'],
    ['cancelled', '', 'skipped'],
    ['success', 'true', 'failure'],
    ['success', 'false', 'failure'],
  ])('échoue quand la sélection vaut « %s » (banc=%s) et les parts « %s »', (selection, banc, parts) => {
    expect(joue(selection, banc, parts).status).toBe(1)
  })
})

/** Le script `run: |` de l'étape `nom` du texte d'un job, sans son retrait. */
function scriptDeLEtape(texte, nom) {
  const nomEchappe = nom.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`- name: ${nomEchappe}\\n(?:.*\\n)*? {8}run: \\|\\n((?: {10}.*\\n)+)`)
    .exec(texte)?.[1]
    .split('\n')
    .map((ligne) => ligne.slice(10))
    .join('\n')
}

describe('le workflow deploie-prod.yml', () => {
  it('ne part qu’à la main : jamais sur un envoi, une demande de fusion ni un horaire', () => {
    expect(prod).toMatch(/^on:\n {2}workflow_dispatch:\n(?! )/m)
    expect(prod).not.toMatch(/^ {2}(push|pull_request|pull_request_target|schedule|workflow_run):/m)
  })

  it('ne demande la relecture de l’environnement prod qu’après la vérification du commit', () => {
    const deploie = job('deploie-prod', prod)
    expect(needs(deploie)).toEqual(['verifie'])
    expect(deploie).toMatch(/^ {4}environment:\n {6}name: prod\n/m)
    expect(job('verifie', prod)).not.toContain('environment:')
  })

  it('n’annule jamais un déploiement en cours', () => {
    expect(prod).toMatch(/^concurrency:\n {2}group: deploie-prod\n {2}cancel-in-progress: false$/m)
  })

  it('rejoue la garde du build, déploie le Worker de prod avec l’adresse posée, puis joue la fumée de la prod', () => {
    const deploie = job('deploie-prod', prod)
    const garde = deploie.indexOf('run: bash scripts/garde-du-build.sh dist')
    const deploiement = deploie.indexOf('run: npx wrangler deploy --env prod --var "API_ORIGIN:$API_ORIGIN"')
    const fumee = deploie.indexOf('run: bash scripts/fumee-essai.sh')
    expect(garde).toBeGreaterThan(deploie.indexOf('run: npm run build'))
    expect(deploiement).toBeGreaterThan(garde)
    expect(fumee).toBeGreaterThan(deploiement)
    expect(deploie.slice(fumee)).toContain('BASE_URL: https://notre-popote.fr\n')
    expect(deploie.slice(fumee)).toContain('ENVIRONNEMENT: prod\n')
  })
})

describe('l’adresse de l’API de prod, vérifiée avant le build', () => {
  const script = scriptDeLEtape(job('deploie-prod', prod), "L'adresse de l'API de prod est posée")
  const joue = (origine) =>
    spawnSync('bash', ['-eo', 'pipefail', '-c', script ?? 'exit 99'], {
      cwd: new URL('..', import.meta.url), // l'étape relit l'adresse de l'essai dans `wrangler.jsonc`
      env: { PATH: process.env.PATH, API_ORIGIN: origine },
      encoding: 'utf8',
    })

  it('accepte l’origine https d’un conteneur', () => {
    expect(joue('https://popoteprod0a1b2c3d-api.functions.fnc.fr-par.scw.cloud').status).toBe(0)
  })

  it.each([
    ['vide (la variable de l’environnement prod n’est pas posée)', ''],
    ['en http', 'http://popoteprod0a1b2c3d-api.functions.fnc.fr-par.scw.cloud'],
    ['avec un chemin', 'https://popoteprod0a1b2c3d-api.functions.fnc.fr-par.scw.cloud/api'],
    ['avec une option de plus pour wrangler', 'https://popoteprod.example --var CSP:x'],
    ['celle de l’essai', /"API_ORIGIN": "([^"]+)"/.exec(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'))?.[1] ?? ''],
  ])('refuse une adresse %s', (_cas, origine) => {
    const r = joue(origine)
    expect(r.status).toBe(1)
    expect(r.stdout).toContain('::error::')
  })
})

describe('la vérification du commit, jouée contre une fausse API de GitHub', () => {
  const script = scriptDeLEtape(job('verifie', prod), 'Le commit est sur main et sa CI est verte')
  const SHA = '0123456789abcdef0123456789abcdef01234567'
  let serveur
  let reponse
  let requetes

  beforeEach(async () => {
    requetes = []
    reponse = { statut: 200, corps: { check_runs: [{ conclusion: 'success' }] } }
    serveur = createServer((requete, sortie) => {
      requetes.push({ url: requete.url, autorisation: requete.headers.authorization })
      sortie.writeHead(reponse.statut, { 'Content-Type': 'application/json' }).end(JSON.stringify(reponse.corps))
    })
    await new Promise((fin) => serveur.listen(0, '127.0.0.1', fin))
  })
  afterEach(() => serveur.close())

  // Asynchrone : un `spawnSync` bloquerait la boucle d'événements de la fausse API.
  function joue(ref = 'refs/heads/main') {
    const { port } = serveur.address()
    const env = {
      PATH: process.env.PATH,
      GITHUB_REF: ref,
      GITHUB_SHA: SHA,
      GITHUB_REPOSITORY: 'proprietaire/popote-web',
      GITHUB_API_URL: `http://127.0.0.1:${port}`,
      GITHUB_TOKEN: 'jeton-de-test',
    }
    return new Promise((fin) => {
      const enfant = spawn('bash', ['-eo', 'pipefail', '-c', script ?? 'exit 99'], { env })
      let stdout = ''
      enfant.stdout.on('data', (morceau) => (stdout += morceau))
      enfant.on('close', (status) => fin({ status, stdout }))
    })
  }

  it('laisse partir un commit de main dont « resultat » est vert, lu avec le jeton du run', async () => {
    const r = await joue()
    expect(r.status).toBe(0)
    expect(requetes).toEqual([
      { url: `/repos/proprietaire/popote-web/commits/${SHA}/check-runs?check_name=resultat&filter=latest`, autorisation: 'Bearer jeton-de-test' },
    ])
  })

  it('arrête une demande qui ne part pas de main, sans rien demander à GitHub', async () => {
    const r = await joue('refs/heads/une-branche')
    expect(r.status).toBe(1)
    expect(r.stdout).toContain('::error::')
    expect(requetes).toEqual([])
  })

  it.each([
    ['« resultat » est rouge', { check_runs: [{ conclusion: 'failure' }] }],
    ['« resultat » tourne encore', { check_runs: [{ conclusion: null }] }],
    ['« resultat » manque', { check_runs: [] }],
    ['l’une des deux exécutions de « resultat » est rouge', { check_runs: [{ conclusion: 'success' }, { conclusion: 'failure' }] }],
  ])('arrête le déploiement quand %s', async (_cas, corps) => {
    reponse.corps = corps
    const r = await joue()
    expect(r.status).toBe(1)
    expect(r.stdout).toContain('::error::')
  })

  it('arrête le déploiement quand GitHub ne répond pas', async () => {
    reponse = { statut: 500, corps: {} }
    expect((await joue()).status).not.toBe(0)
  })
})
