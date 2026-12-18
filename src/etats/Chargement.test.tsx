import { onlineManager } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { verifieAxe } from '../test/axe'
import { etats } from '../textes/etats'
import { Chargement } from './Chargement'

describe('Chargement', () => {
  afterEach(() => onlineManager.setOnline(true))

  it('a une région `status` avec le texte « Un instant… », dite après le montage (une région montée avec son texte n’est pas annoncée de façon fiable)', async () => {
    const { container } = render(<Chargement />)
    const region = screen.getByRole('status')
    expect(region).toHaveTextContent(etats.chargement)
    expect(container.querySelectorAll('[role="status"], output')).toHaveLength(1)
  })

  // Une page rouverte sans réseau attend sa lecture sans fin : « Un instant… » mentirait (verif-monde-recettes, tour 10).
  it('hors ligne, dit que la page s’ouvrira au retour du réseau, et « Un instant… » quand il revient', () => {
    onlineManager.setOnline(false)
    const { container } = render(<Chargement />)
    expect(screen.getByRole('status')).toHaveTextContent('J’ouvrirai la page quand le réseau revient.')
    expect(container.querySelector('p')).toHaveTextContent('J’ouvrirai la page quand le réseau revient.')
    act(() => onlineManager.setOnline(true))
    expect(screen.getByRole('status')).toHaveTextContent(etats.chargement)
  })

  it('rend la région vide au rendu serveur, avant tout effet', async () => {
    const { renderToString } = await import('react-dom/server')
    const html = renderToString(<Chargement />)
    expect(html).toMatch(/<output[^>]*><\/output>/)
  })

  it('montre des squelettes cachés des lecteurs d’écran, sans animation en ligne', () => {
    const { container } = render(<Chargement />)
    const squelettes = container.querySelectorAll('.squelette')
    expect(squelettes.length).toBeGreaterThanOrEqual(3)
    for (const squelette of squelettes) {
      expect(squelette).toHaveAttribute('aria-hidden', 'true')
      expect((squelette as HTMLElement).getAttribute('style')).toBeNull()
    }
  })

  it('le texte visible est caché des lecteurs d’écran : la région le dit déjà', () => {
    const { container } = render(<Chargement />)
    const visible = [...container.querySelectorAll('p')].find((p) => p.textContent === etats.chargement)
    expect(visible).toHaveAttribute('aria-hidden', 'true')
  })

  it('n’a aucune violation axe', async () => {
    const { container } = render(<Chargement />)
    expect(await verifieAxe(container)).toEqual([])
  })
})
