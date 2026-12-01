import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Ce fichier n'est pas dans `relais/` : le `tsconfig` du relais n'a que les types des Workers, et lire un fichier demande ceux de Node.
describe('wrangler.jsonc : la configuration qui part en ligne', () => {
  // JSONC : seuls des commentaires de ligne entiers.
  const config = JSON.parse(
    readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8')
      .split('\n')
      .filter((ligne) => !ligne.trim().startsWith('//'))
      .join('\n'),
  )

  it('applique la CSP (enforce) : une violation est refusée, non plus seulement notée', () => {
    expect(config.vars.CSP_MODE).toBe('enforce')
  })

  it('porte exactement la politique de la spec, `object-src \'none\'` compris', () => {
    expect(config.vars.CSP).toBe(
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; upgrade-insecure-requests",
    )
  })
})

