// La version du front, écrite à la construction dans `version.json` (spec « Foyer et réglages », § 10.1 et § 11) : « À propos » la
// montre, un signalement la joint. Jamais une variable `VITE_*` : le fichier est lu par la page comme une ressource, et le service
// worker le précache avec le reste, si bien que la version lue est celle des scripts qui tournent.
import { execFileSync } from 'node:child_process'
import type { Plugin } from 'vite'

// La forme que l'API admet pour `app_version` d'un signalement.
const FORME = /^[0-9A-Za-z._+-]{1,30}$/

/** Le jour et le commit construits : `2026.11.15-b24b2d1`. Le jour est celui du commit, pas du build : deux builds du même commit sont la même version. */
const depuisGit = () => execFileSync('git', ['log', '-1', '--format=%cd-%h', '--date=format:%Y.%m.%d'], { encoding: 'utf8' })

export function versionDuFront(lis: () => string = depuisGit): Plugin {
  const version = lis().trim()
  if (!FORME.test(version)) throw new Error(`version du front illisible : ${JSON.stringify(version)}`)
  const source = JSON.stringify({ version })
  return {
    name: 'version-du-front',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source })
    },
    configureServer(serveur) {
      serveur.middlewares.use('/version.json', (_requete, reponse) => {
        reponse.setHeader('Content-Type', 'application/json')
        reponse.end(source)
      })
    },
  }
}
