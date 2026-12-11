import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// La passerelle depuis l'ancien service worker (F23+1 : retirer) tient en deux endroits qui doivent rester d'accord : le service worker,
// qui prend la main seul, et la garde du build, qui l'exige. L'un sans l'autre fait échouer la CI : on le dit ici clairement.
const serviceWorker = readFileSync(new URL('../src/sw/sw.ts', import.meta.url), 'utf8')
const garde = readFileSync(new URL('./garde-du-build.sh', import.meta.url), 'utf8')
const posee = /^void self\.skipWaiting\(\)\nclientsClaim\(\)$/m

describe('la passerelle depuis l’ancien service worker', () => {
  it('est posée dans le service worker ET exigée par la garde, ou retirée des deux', () => {
    const dansLeServiceWorker = posee.test(serviceWorker)
    const dansLaGarde = /verifie-pwa\.mjs[^\n]*--passerelle/.test(garde)
    expect({ dansLeServiceWorker, dansLaGarde }).toEqual({ dansLeServiceWorker: dansLaGarde, dansLaGarde })
  })

  it("est annoncée comme transitoire tant qu'elle est posée (les lignes à retirer sont repérables) ; ce test se supprime avec elle", () => {
    if (!posee.test(serviceWorker)) return
    expect(serviceWorker).toContain('F23+1 : retirer')
    expect(garde).toContain('F23+1 : retirer')
  })
})
