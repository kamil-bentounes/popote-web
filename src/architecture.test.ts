// @vitest-environment node
/// <reference types="node" />
// La garde d'architecture (§ 8.3 de la spec) : ce que le code livré du front n'a pas le droit de contenir. Elle lit le texte des
// fichiers de `src/`, sans analyseur : une règle franchie dans un commentaire échoue aussi (reformuler le commentaire). Les
// tests (`*.test.*`) et `src/test/` ne sont pas livrés : ils sont hors de la garde. Chaque règle a son leurre plus bas : sans
// lui, une règle dont l'expression ne détecte plus rien resterait verte.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'

type Regle = {
  nom: string
  motif: RegExp
  /** Vrai : la règle ne vaut pas dans `src/api/`, la seule couche qui parle au réseau. */
  horsDeLApi: boolean
  /** Les fichiers (relatifs à `src`) que la règle laisse passer : par chemin exact, jamais par motif. */
  sauf?: readonly string[]
}

// Les règles du réseau n'ont pas cours dans `src/api/` (`client.ts` est le seul fichier qui appelle `fetch` et importe
// `openapi-fetch`) ; toutes les autres valent partout, `src/api/` compris.
const REGLES: readonly Regle[] = [
  // `fetch` : l'appel (`fetch(`, `fetch<T>(`, `fetch /* x */ (`, `fetch\`x\``), le nom passé ou rangé (`.then(fetch)`, `= fetch;`,
  // `{ fetch: f }`) et l'accès par l'objet global (`window.fetch`, `globalThis?.fetch`, `self["fetch"]`). Une phrase qui cite le mot
  // (« Failed to fetch dynamically ») n'en est pas un.
  // Le service worker n'a pas le client généré : ses deux appels passent par `fetch`, l'enregistrement d'un abonnement renouvelé
  // (`sw/push-api.ts`) et la navigation envoyée au réseau quand le navigateur a vidé le précache (`sw/sw.ts`, jamais vers `/api/`).
  { nom: 'fetch', motif: /(?<![\w$-])fetch\s*(?:[(`;,)\]}:<]|\/\*)|\b(?:window|globalThis|self)\s*(?:\?\.|\.|\[)\s*['"]?fetch\b/, horsDeLApi: true, sauf: ['sw/push-api.ts', 'sw/sw.ts'] },
  { nom: 'XMLHttpRequest', motif: /XMLHttpRequest/, horsDeLApi: true },
  { nom: 'WebSocket', motif: /\bWebSocket\b/, horsDeLApi: true },
  { nom: 'EventSource', motif: /\bEventSource\b/, horsDeLApi: true },
  { nom: 'sendBeacon', motif: /\bsendBeacon\b/, horsDeLApi: true },
  { nom: 'openapi-fetch', motif: /openapi-fetch/, horsDeLApi: true },
  { nom: 'VITE_', motif: /\bVITE_/, horsDeLApi: false },
  // La page de confidentialité doit nommer l'hébergeur parmi les sous-traitants : ce fichier de textes est le seul à le pouvoir.
  { nom: 'supabase', motif: /supabase/i, horsDeLApi: false, sauf: ['textes/legal.ts'] },
  { nom: 'dangerouslySetInnerHTML', motif: /dangerouslySetInnerHTML/, horsDeLApi: false },
  { nom: 'innerHTML', motif: /\b(?:innerHTML|outerHTML|insertAdjacentHTML|setHTMLUnsafe|createContextualFragment)\b|\bdocument\s*\.\s*write\s*\(/, horsDeLApi: false },
  { nom: 'eval', motif: /\beval\b/, horsDeLApi: false },
  { nom: 'new Function', motif: /(?<![\w$.])Function\s*\(|\bnew\s+\(?\s*(?:window\.|globalThis\.|self\.)?Function\b/, horsDeLApi: false },
  // `AnimatePresence mode="popLayout"` : `PopChild` de Motion crée un `<style>` à l'exécution, refusé par `style-src 'self'`
  // (lu dans `framer-motion/dist/es/components/AnimatePresence/PopChild.mjs`, 14.12.0).
  { nom: 'popLayout', motif: /popLayout/, horsDeLApi: false },
  // Rien de la personne ne s'écrit dans le navigateur (une saisie en cours, une donnée du foyer : `useSaisieEnCours` compte en mémoire).
  // Seul le nettoyage des jetons de l'ancien front y touche, pour les effacer ; et la cuisine sans réseau (monde Cuisiner, § 19 ; K-C14)
  // garde dans IndexedDB l'écran de cuisine et les gestes en attente d'une session, sur sa liste blanche ; la porte retient qu'une clé
  // d'accès est connue ici (un drapeau, rien de la personne : `entrer/empreinte.ts`), et qu'une session y a été vue ouverte (un drapeau
  // aussi : `etats/session-vue.ts`) ; le suivi des erreurs compte, le temps de l'onglet, les erreurs déjà envoyées (un nombre, rien de
  // l'erreur ni de la personne : `error-tracking/report.ts`) ; l'écran d'erreur, l'heure de son dernier rechargement après un déploiement,
  // pour ne jamais boucler (une date, rien de la personne : `etats/reload-after-deployment.ts`) ; hors ligne, la clé qui retient le
  // rechargement du routeur sur un morceau de code manquant (le message de l'échec, rien de la personne : `etats/hold-router-reload.ts`).
  // La règle n'est pas exhaustive (un nom assemblé à l'exécution lui échappe) : elle attrape l'erreur, la relecture le reste.
  {
    nom: 'stockage du navigateur',
    motif: /\b(?:localStorage|sessionStorage|indexedDB)\b|\bdocument\s*\.\s*cookie\b/,
    horsDeLApi: false,
    sauf: [
      'ancien-front.ts',
      'cooking/kitchen-store.ts',
      'entrer/empreinte.ts',
      'error-tracking/report.ts',
      'etats/hold-router-reload.ts',
      'etats/reload-after-deployment.ts',
      'etats/session-vue.ts',
    ],
  },
]

const EXTENSIONS = /\.[cm]?[jt]sx?$/i
// Fichiers qui ne sont pas du code livré écrit à la main : tests, aides de test, schéma généré du contrat (il cite le fournisseur
// d'authentification dans ses descriptions).
const estHorsGarde = (chemin: string): boolean => /\.test\.[cm]?[jt]sx?$/i.test(chemin) || chemin.startsWith('test/') || chemin === 'api/schema.d.ts'

function fichiersDe(dossier: string): string[] {
  return readdirSync(dossier, { withFileTypes: true }).flatMap((entree) =>
    entree.isDirectory() ? fichiersDe(join(dossier, entree.name)) : [join(dossier, entree.name)],
  )
}

/** Les chemins relatifs à `src` (avec `/`) des fichiers que la garde lit. */
function fichiersGardes(src: string): string[] {
  return fichiersDe(src)
    .map((fichier) => relative(src, fichier).split('\\').join('/'))
    .filter((chemin) => EXTENSIONS.test(chemin) && !estHorsGarde(chemin))
}

/** Les infractions sous `src` (un dossier de la forme du dépôt), au format `chemin : règle`. */
function infractionsDe(src: string): string[] {
  const trouvees: string[] = []
  // Un lien symbolique n'est pas suivi (`Dirent.isDirectory()` est faux pour un dossier lié) : il ferait sortir du code de la
  // garde sans bruit, il est donc refusé.
  for (const entree of readdirSync(src, { withFileTypes: true, recursive: true })) {
    if (entree.isSymbolicLink()) trouvees.push(`${relative(src, join(entree.parentPath, entree.name)).split('\\').join('/')} : lien symbolique`)
  }
  for (const chemin of fichiersGardes(src)) {
    const dansApi = chemin.startsWith('api/')
    const contenu = readFileSync(join(src, chemin), 'utf8')
    for (const regle of REGLES) {
      if (dansApi && regle.horsDeLApi) continue
      if (regle.sauf?.includes(chemin)) continue
      if (regle.motif.test(contenu)) trouvees.push(`${chemin} : ${regle.nom}`)
    }
  }
  return trouvees
}

const DEPENDANCES = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'overrides'] as const

/** Ce que `package.json` ne doit pas contenir : un paquet du fournisseur de l'ancien front, `VITE_` dans un script. */
function infractionsDuPaquet(paquet: unknown): string[] {
  const trouvees: string[] = []
  const objet = (valeur: unknown): Record<string, unknown> =>
    typeof valeur === 'object' && valeur !== null ? (valeur as Record<string, unknown>) : {}
  const racine = objet(paquet)
  for (const section of DEPENDANCES) {
    // Le nom, mais aussi la version : `"x": "npm:@supabase/supabase-js@2"` installe le paquet sous un autre nom ; un `overrides`
    // est un objet imbriqué, d'où la lecture du JSON entier de chaque clé.
    for (const [nom, valeur] of Object.entries(objet(racine[section]))) {
      if (/supabase/i.test(nom) || /supabase/i.test(JSON.stringify(valeur))) trouvees.push(`${section} : ${nom}`)
    }
  }
  for (const [nom, commande] of Object.entries(objet(racine['scripts']))) {
    if (typeof commande === 'string' && /\bVITE_/.test(commande)) trouvees.push(`scripts : ${nom}`)
  }
  return trouvees
}

// --- Le code livré, tel qu'il est ------------------------------------------------------------------------------------------

const SRC = resolve(process.cwd(), 'src')

describe('architecture du code livré', () => {
  it('lit bien le code (la garde ne passe pas au vert faute de fichiers)', () => {
    const lus = fichiersGardes(SRC)
    expect(lus.length).toBeGreaterThan(30)
    expect(lus).toContain('api/client.ts')
    expect(lus).not.toContain('api/client.test.ts')
  })

  it('ne trouve aucune infraction dans src/', () => {
    expect(infractionsDe(SRC)).toEqual([])
  })

  it('ne trouve aucune infraction dans package.json', () => {
    const paquet: unknown = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf8'))
    expect(infractionsDuPaquet(paquet)).toEqual([])
  })
})

// --- Les leurres : chaque règle prouve qu'elle détecte ----------------------------------------------------------------------

const racine = mkdtempSync(join(tmpdir(), 'popote-architecture-'))
afterAll(() => rmSync(racine, { recursive: true, force: true }))

let compteur = 0
/** Un `src` temporaire qui ne contient que les fichiers donnés (chemin relatif à `src`, contenu). */
function faussesSources(fichiers: Record<string, string>): string {
  const src = join(racine, `essai-${compteur++}`, 'src')
  mkdirSync(src, { recursive: true })
  for (const [chemin, contenu] of Object.entries(fichiers)) {
    mkdirSync(dirname(join(src, chemin)), { recursive: true })
    writeFileSync(join(src, chemin), contenu)
  }
  return src
}

const LEURRES: ReadonlyArray<readonly [regle: string, code: string]> = [
  ['fetch', "const r = await fetch('/x')"],
  ['fetch', 'const r = await window.fetch(url)'],
  ['fetch', 'const appeler = globalThis.fetch'],
  ['fetch', 'const appeler = fetch; appeler(url)'],
  ['fetch', 'reponse.then(fetch)'],
  ['fetch', 'const r = await fetch<Corps>(url)'],
  ['fetch', 'const r = await fetch /* x */ (url)'],
  ['fetch', 'const { fetch: appeler } = globalThis'],
  ['fetch', 'const appeler = window["fetch"]'],
  ['fetch', 'const appeler = globalThis?.fetch'],
  ['XMLHttpRequest', 'const requete = new XMLHttpRequest()'],
  ['WebSocket', "const socket = new WebSocket('wss://exemple.fr')"],
  ['WebSocket', "const socket = new window.WebSocket('wss://exemple.fr')"],
  ['WebSocket', 'const Prise = WebSocket'],
  ['EventSource', "const flux = new EventSource('/flux')"],
  ['EventSource', "const flux = new globalThis.EventSource('/flux')"],
  ['sendBeacon', "navigator.sendBeacon('/mesure', corps)"],
  ['openapi-fetch', "import createClient from 'openapi-fetch'"],
  ['openapi-fetch', 'import createClient from "openapi-fetch/dist/index.js"'],
  ['openapi-fetch', 'const m = await import(`openapi-fetch`)'],
  ['VITE_', 'const adresse = import.meta.env.VITE_API'],
  ['VITE_', 'const { VITE_API } = import.meta.env'],
  ['supabase', "import { createClient } from '@supabase/supabase-js'"],
  ['supabase', "const SUPABASE_URL = ''"],
  ['dangerouslySetInnerHTML', 'const a = <p dangerouslySetInnerHTML={{ __html: texte }} />'],
  ['innerHTML', 'element.innerHTML = texte'],
  ['innerHTML', 'element.insertAdjacentHTML("beforeend", texte)'],
  ['innerHTML', 'element.setHTMLUnsafe(texte)'],
  ['innerHTML', 'document.write(texte)'],
  ['eval', 'eval(code)'],
  ['eval', '(0, eval)(code)'],
  ['eval', 'const e = eval'],
  ['new Function', "const f = new Function('return 1')"],
  ['new Function', "const f = Function('return 1')"],
  ['new Function', "const f = new window.Function('return 1')"],
  ['popLayout', 'const a = <AnimatePresence mode="popLayout" />'],
  ['stockage du navigateur', "localStorage.setItem('saisie', texte)"],
  ['stockage du navigateur', "const s = window.sessionStorage"],
  ['stockage du navigateur', "const base = indexedDB.open('saisies')"],
  ['stockage du navigateur', "document.cookie = 'saisie=' + texte"],
]

describe('les leurres de la garde', () => {
  it.each(LEURRES)('la règle « %s » détecte `%s`', (regle, code) => {
    const src = faussesSources({ 'ecran/leurre.tsx': code })
    expect(infractionsDe(src)).toEqual([`ecran/leurre.tsx : ${regle}`])
  })

  it('chaque règle a au moins un leurre', () => {
    expect(new Set(LEURRES.map(([regle]) => regle))).toEqual(new Set(REGLES.map((regle) => regle.nom)))
  })

  it.each(LEURRES.filter(([regle]) => REGLES.find((r) => r.nom === regle)?.horsDeLApi))(
    'la couche API a le droit à la règle réseau « %s » (`%s`)',
    (_regle, code) => {
      expect(infractionsDe(faussesSources({ 'api/client.ts': code }))).toEqual([])
    },
  )

  it.each(LEURRES.filter(([regle]) => REGLES.find((r) => r.nom === regle)?.horsDeLApi === false))(
    'la couche API n’a pas le droit à la règle « %s » (`%s`)',
    (regle, code) => {
      expect(infractionsDe(faussesSources({ 'api/client.ts': code }))).toEqual([`api/client.ts : ${regle}`])
    },
  )

  it('laisse le nettoyage de l’ancien front toucher au stockage, et lui seul', () => {
    expect(infractionsDe(faussesSources({ 'ancien-front.ts': 'localStorage.removeItem(cle)' }))).toEqual([])
    expect(infractionsDe(faussesSources({ 'ecran/ancien-front.ts': 'localStorage.removeItem(cle)' }))).toEqual(['ecran/ancien-front.ts : stockage du navigateur'])
  })

  it('laisse la porte retenir qu’une clé est connue ici, et elle seule', () => {
    expect(infractionsDe(faussesSources({ 'entrer/empreinte.ts': "localStorage.setItem(CLE, '1')" }))).toEqual([])
    expect(infractionsDe(faussesSources({ 'entrer/Porte.tsx': "localStorage.getItem(CLE)" }))).toEqual(['entrer/Porte.tsx : stockage du navigateur'])
  })

  it('laisse la page de confidentialité nommer l’hébergeur, et elle seule', () => {
    expect(infractionsDe(faussesSources({ 'textes/legal.ts': "name: 'Supabase'" }))).toEqual([])
    expect(infractionsDe(faussesSources({ 'legal/legal.ts': "name: 'Supabase'" }))).toEqual(['legal/legal.ts : supabase'])
  })

  it('laisse la cuisine gardée sur l’appareil ouvrir IndexedDB, et elle seule', () => {
    expect(infractionsDe(faussesSources({ 'cooking/kitchen-store.ts': "indexedDB.open('popote-cuisine', 1)" }))).toEqual([])
    expect(infractionsDe(faussesSources({ 'cooking/kept-kitchen.ts': "indexedDB.open('popote-cuisine', 1)" }))).toEqual(['cooking/kept-kitchen.ts : stockage du navigateur'])
  })

  it('laisse l’enregistrement d’un abonnement par le service worker appeler `fetch`, et lui seul', () => {
    expect(infractionsDe(faussesSources({ 'sw/push-api.ts': "await fetch('/api/v1/me/push-subscriptions')" }))).toEqual([])
    expect(infractionsDe(faussesSources({ 'sw/push.ts': "await fetch('/x')", 'ecran/push-api.ts': "await fetch('/x')" })).sort()).toEqual([
      'ecran/push-api.ts : fetch',
      'sw/push.ts : fetch',
    ])
    expect(infractionsDe(faussesSources({ 'sw/push-api.ts': 'const s = new WebSocket(url)' }))).toEqual(['sw/push-api.ts : WebSocket'])
  })

  it('lit tous les sous-dossiers et les extensions .ts, .js et .mjs', () => {
    const src = faussesSources({ 'a/b/c/profond.ts': 'eval(x)', 'ancien.js': 'eval(x)', 'outil.mjs': 'eval(x)' })
    expect(infractionsDe(src).sort()).toEqual(['a/b/c/profond.ts : eval', 'ancien.js : eval', 'outil.mjs : eval'])
  })

  it('lit aussi .mts, .cts et les extensions en majuscules, et refuse un lien symbolique', () => {
    const src = faussesSources({ 'a.mts': 'eval(x)', 'b.cts': 'eval(x)', 'C.TSX': 'eval(x)' })
    mkdirSync(join(racine, `ext-${compteur}`))
    writeFileSync(join(racine, `ext-${compteur}`, 'cache.ts'), 'eval(x)')
    symlinkSync(join(racine, `ext-${compteur}`), join(src, 'lien'), 'dir')
    expect(infractionsDe(src).sort()).toEqual(['C.TSX : eval', 'a.mts : eval', 'b.cts : eval', 'lien : lien symbolique'])
  })

  it('laisse passer un test, une aide de test et le schéma généré, qui ne sont pas livrés', () => {
    const src = faussesSources({
      'ecran/Ecran.test.tsx': "fetch('/x'); eval(x)",
      'ecran/Ecran.test.ts': "fetch('/x')",
      'test/setup.ts': 'eval(x)',
      'api/schema.d.ts': '// Supabase Auth',
    })
    expect(infractionsDe(src)).toEqual([])
  })

  it('ne confond pas un appel proche avec un `fetch` (fetchQuery, prefetch, un fichier qui n’est pas du code)', () => {
    const src = faussesSources({
      'ecran/Propre.tsx': "queryClient.fetchQuery(options); prefetch('/x'); const nom = 'fetchez'; const m = 'Failed to fetch dynamically imported module'",
      'ecran/note.md': 'fetch(',
    })
    expect(infractionsDe(src)).toEqual([])
  })

  it('refuse un test dont le nom ne se termine pas par `.test.` (un fichier d’aide nommé comme un test ne passe pas la garde par erreur)', () => {
    expect(infractionsDe(faussesSources({ 'ecran/aide-test.ts': 'eval(x)', 'ecran/testeur.ts': 'eval(x)' })).sort()).toEqual([
      'ecran/aide-test.ts : eval',
      'ecran/testeur.ts : eval',
    ])
  })
})

describe('les leurres de package.json', () => {
  it.each(DEPENDANCES)('refuse un paquet du fournisseur dans « %s »', (section) => {
    expect(infractionsDuPaquet({ [section]: { '@supabase/supabase-js': '2.0.0' } })).toEqual([`${section} : @supabase/supabase-js`])
  })

  it('refuse `VITE_` dans un script', () => {
    expect(infractionsDuPaquet({ scripts: { build: 'VITE_API=https://x.exemple.fr vite build' } })).toEqual(['scripts : build'])
  })

  it('refuse le paquet caché sous un autre nom (`npm:`) et dans `overrides`', () => {
    expect(infractionsDuPaquet({ dependencies: { client: 'npm:@supabase/supabase-js@2' } })).toEqual(['dependencies : client'])
    expect(infractionsDuPaquet({ overrides: { react: { '@supabase/supabase-js': '2' } } })).toEqual(['overrides : react'])
  })

  it('laisse passer un paquet et un script ordinaires, et un fichier mal formé', () => {
    expect(infractionsDuPaquet({ dependencies: { react: '19.0.0' }, scripts: { build: 'vite build' } })).toEqual([])
    expect(infractionsDuPaquet(null)).toEqual([])
    expect(infractionsDuPaquet({ scripts: { build: 3 } })).toEqual([])
  })
})
