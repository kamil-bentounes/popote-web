import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { verifieAxe } from '../test/axe'
import { session } from '../textes/session'
import { SessionExpiree } from './SessionExpiree'

describe('SessionExpiree', () => {
  it('dit la phrase dans sa région `status`, la SEULE de l’écran, dite après le montage', () => {
    const { container } = render(<SessionExpiree />)
    expect(screen.getAllByRole('status')).toHaveLength(1)
    expect(screen.getByRole('status')).toHaveTextContent(session.expiree)
    expect(container.querySelectorAll('[role="alert"]')).toHaveLength(0)
  })

  it('dit « Cet appareil a été déconnecté » pour une session fermée ailleurs', () => {
    render(<SessionExpiree raison="fermee" />)
    expect(screen.getByRole('status')).toHaveTextContent(session.fermee)
  })

  it('dit « Ce compte a été supprimé. » quand la réponse de la suppression s’est perdue', () => {
    render(<SessionExpiree raison="supprime" />)
    expect(screen.getByRole('status')).toHaveTextContent('Ce compte a été supprimé.')
  })

  it('rend la région vide au rendu serveur, avant tout effet', async () => {
    const { renderToString } = await import('react-dom/server')
    expect(renderToString(<SessionExpiree />)).toMatch(/<output[^>]*><\/output>/)
  })

  it('pose la marmite inquiète, décorative (sans annonce : la région du texte parle seule)', () => {
    const { container } = render(<SessionExpiree />)
    expect(container.querySelector('.marmite')).toHaveAttribute('data-etat', 'inquiet')
    expect(container.querySelector('.marmite')).toHaveAttribute('aria-hidden', 'true')
  })

  it('passe axe', async () => {
    const { container } = render(<SessionExpiree />)
    expect(await verifieAxe(container)).toEqual([])
  })
})
