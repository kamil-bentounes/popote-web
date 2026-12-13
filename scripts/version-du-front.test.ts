import type { Connect, Plugin, ViteDevServer } from 'vite'
import { describe, expect, it } from 'vitest'
import { versionDuFront } from './version-du-front.ts'

/** Ce que le plugin émet dans le build, appelé comme Rollup l'appelle : seul `emitFile` sert. */
function emis(plugin: Plugin) {
  const fichiers: unknown[] = []
  const generateBundle = plugin.generateBundle as (this: { emitFile: (fichier: unknown) => void }) => void
  generateBundle.call({ emitFile: (fichier) => fichiers.push(fichier) })
  return fichiers
}

describe('versionDuFront', () => {
  it('écrit `version.json` dans le build : la date et le commit de ce qui est construit', () => {
    const plugin = versionDuFront(() => '2026.11.15-b24b2d1\n')
    expect(emis(plugin)).toEqual([{ type: 'asset', fileName: 'version.json', source: '{"version":"2026.11.15-b24b2d1"}' }])
  })

  it('refuse une version que l’API refuserait dans un signalement, plutôt que de la livrer', () => {
    expect(() => versionDuFront(() => '2026.11.15 b24b2d1')).toThrow(/version/)
    expect(() => versionDuFront(() => '')).toThrow(/version/)
    expect(() => versionDuFront(() => 'x'.repeat(31))).toThrow(/version/)
  })

  it('la sert aussi au serveur de développement, sous la même adresse', () => {
    const plugin = versionDuFront(() => '2026.11.15-b24b2d1')
    const routes = new Map<string, Connect.NextHandleFunction>()
    const serveur = { middlewares: { use: (chemin: string, gestionnaire: Connect.NextHandleFunction) => routes.set(chemin, gestionnaire) } }
    ;(plugin.configureServer as (serveur: ViteDevServer) => void)(serveur as unknown as ViteDevServer)
    const entetes = new Map<string, string>()
    let corps: unknown
    const reponse = { setHeader: (nom: string, valeur: string) => entetes.set(nom, valeur), end: (texte: unknown) => (corps = texte) }
    let suivant = false
    routes.get('/version.json')?.({} as Connect.IncomingMessage, reponse as never, () => (suivant = true))
    expect(corps).toBe('{"version":"2026.11.15-b24b2d1"}')
    expect(entetes.get('Content-Type')).toBe('application/json')
    expect(suivant).toBe(false)
  })
})
