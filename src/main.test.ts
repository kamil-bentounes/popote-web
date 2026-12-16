// @vitest-environment node
/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// `main.tsx` démarre l'appli au chargement du module : on ne peut pas l'importer. L'ordre de ses lignes est ce qui compte, on lit le texte.
// Sans ses commentaires : un `reveil.demarre()` cité dans un commentaire ne démarre rien.
const source = readFileSync(resolve(process.cwd(), 'src/main.tsx'), 'utf8').replace(/\/\/.*$/gm, '')
const rang = (motif: string) => source.indexOf(motif)

describe('main.tsx', () => {
  it('démarre la machine du réveil avant de créer le routeur et avant le premier rendu', () => {
    const demarrage = rang('reveil.demarre()')
    expect(demarrage).toBeGreaterThan(-1)
    // La garde de session lance sa requête dans `router.load()`, avant que React ne monte un effet : une machine démarrée
    // plus tard (dans un `useEffect`, par exemple) la manquerait, et l'écran ne s'ouvrirait jamais sur la première requête.
    expect(demarrage).toBeLessThan(rang('creeRouteur('))
    expect(demarrage).toBeLessThan(rang('createRoot('))
  })

  it('donne au client le vrai état du réseau avant la première requête : une appli ouverte hors ligne ne se croit pas en ligne', () => {
    const demarrage = rang('demarreReseau()')
    expect(demarrage).toBeGreaterThan(-1)
    expect(demarrage).toBeLessThan(rang('creeRouteur('))
  })

  it('écoute l’expiration de la session dès que le routeur existe, avant le premier rendu', () => {
    const ecoute = rang('suitLaSession(')
    expect(ecoute).toBeGreaterThan(rang('creeRouteur('))
    expect(ecoute).toBeLessThan(rang('createRoot('))
  })

  it('écoute la fin du foyer dès que le routeur existe, avant le premier rendu', () => {
    const ecoute = rang('suitLeFoyer(')
    expect(ecoute).toBeGreaterThan(rang('creeRouteur('))
    expect(ecoute).toBeLessThan(rang('createRoot('))
  })

  it('garde les dernières erreurs dès le démarrage : un signalement ouvert depuis un écran d’erreur les joint', () => {
    // L'écran de signalement se charge à la demande : abonné à son import, il manquerait l'erreur qui y a mené.
    const ecoute = rang('recentErrors.listen(evenements)')
    expect(ecoute).toBeGreaterThan(-1)
    expect(ecoute).toBeLessThan(rang('creeRouteur('))
  })

  it('suit la prise de main d’un nouveau service worker dès le démarrage, avant le routeur et le premier rendu', () => {
    // Plus tard, la prise de main pourrait avoir eu lieu avant l'écoute : la page resterait sur l'ancienne version sans le savoir.
    const suivi = rang('watchTakeover(serviceWorkerContainer())')
    expect(suivi).toBeGreaterThan(-1)
    expect(suivi).toBeLessThan(rang('creeRouteur('))
    expect(suivi).toBeLessThan(rang('createRoot('))
  })

  it('enveloppe tout le reste du filet de dernier recours : les fournisseurs et le routeur sont DEDANS', () => {
    const filet = rang('<FiletDeDernierRecours>')
    expect(filet).toBeGreaterThan(-1)
    expect(filet).toBeGreaterThan(rang('<StrictMode>'))
    for (const dedans of ['<QueryClientProvider', '<MotionProvider', '<RouterProvider', '<MiseAJour']) {
      expect(rang(dedans), `${dedans} dans le filet`).toBeGreaterThan(filet)
      expect(rang(dedans)).toBeLessThan(rang('</FiletDeDernierRecours>'))
    }
  })
})
