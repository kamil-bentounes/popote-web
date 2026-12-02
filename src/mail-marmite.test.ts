import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Les mails de l'API (`<origine>/mails/marmite.png`) chargent cette image : même adresse pour tous, sans paramètre.
describe('l’image des mails', () => {
  const octets = readFileSync('public/mails/marmite.png')

  it('est un PNG de 240 × 240 pixels', () => {
    expect(octets.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
    expect(octets.readUInt32BE(16)).toBe(240)
    expect(octets.readUInt32BE(20)).toBe(240)
  })

  it('reste légère : un mail ne pèse pas', () => {
    expect(octets.length).toBeLessThan(20_000)
  })
})
