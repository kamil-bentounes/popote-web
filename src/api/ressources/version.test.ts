import { QueryClient } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { frontVersionOptions } from './version'

const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
afterEach(() => serveur.resetHandlers())
afterAll(() => serveur.close())

const URL_VERSION = 'http://localhost:3000/version.json'
const lis = () => new QueryClient({ defaultOptions: { queries: { retry: false } } }).fetchQuery(frontVersionOptions)

describe('la version du front', () => {
  it('est celle que le build a écrite dans `version.json`', async () => {
    serveur.use(http.get(URL_VERSION, () => HttpResponse.json({ version: '2026.11.15-b24b2d1' })))
    expect(await lis()).toBe('2026.11.15-b24b2d1')
  })

  it.each([
    ['une réponse en échec', () => new HttpResponse(null, { status: 404 })],
    ['un corps qui n’est pas du JSON', () => new HttpResponse('<html>', { headers: { 'Content-Type': 'text/html' } })],
    ['un objet sans version', () => HttpResponse.json({})],
    ['une version d’une autre forme', () => HttpResponse.json({ version: '<b>1.0</b>' })],
  ])('est inconnue (`null`) sur %s, jamais un texte reçu tel quel', async (_cas, reponse) => {
    serveur.use(http.get(URL_VERSION, reponse))
    expect(await lis()).toBeNull()
  })
})
