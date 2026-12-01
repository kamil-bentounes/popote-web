import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// La passerelle depuis l'ancien service worker (F23+1 : retirer) tient en deux endroits qui doivent rester d'accord : la configuration du build,
// qui fait prendre la main au service worker, et la garde du build, qui l'exige. L'un sans l'autre fait échouer la CI : on le dit ici clairement.
const config = readFileSync(new URL('../vite.config.ts', import.meta.url), 'utf8')
const garde = readFileSync(new URL('./garde-du-build.sh', import.meta.url), 'utf8')

describe('la passerelle depuis l’ancien service worker', () => {
  it('est posée dans la configuration ET exigée par la garde, ou retirée des deux', () => {
    const dansLaConfig = /const PASSERELLE_ANCIEN_SW = true/.test(config)
    const dansLaGarde = /verifie-pwa\.mjs[^\n]*--passerelle/.test(garde)
    expect({ dansLaConfig, dansLaGarde }).toEqual({ dansLaConfig: dansLaGarde, dansLaGarde })
  })

  it("est annoncée comme transitoire tant qu'elle est posée (la ligne à retirer est repérable) ; ce test se supprime avec elle", () => {
    if (!/const PASSERELLE_ANCIEN_SW = true/.test(config)) return
    expect(config).toContain('F23+1 : retirer')
    expect(garde).toContain('F23+1 : retirer')
  })
})
