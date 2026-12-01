import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { verifieAxe } from '../test/axe'
import { CadreEtat } from './CadreEtat'

describe('CadreEtat', () => {
  it.each(['inquiet', 'sommeil'] as const)('pose la marmite « %s » au-dessus d’un bloc qui porte les enfants', (etat) => {
    const { container } = render(
      <CadreEtat marmite={etat}>
        <p>Une phrase</p>
      </CadreEtat>,
    )
    expect(container.querySelector('.marmite')).toHaveAttribute('data-etat', etat)
    expect(screen.getByText('Une phrase').closest('.bloc')).not.toBeNull()
  })

  it('garde la marmite décorative : ni nom, ni région annoncée', () => {
    const { container } = render(<CadreEtat marmite="inquiet">Texte</CadreEtat>)
    expect(container.querySelector('.marmite')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.queryAllByRole('status')).toHaveLength(0)
  })

  it('porte la classe de mise en page de l’appelant et passe axe', async () => {
    const { container } = render(<CadreEtat marmite="inquiet" className="h-full">Texte</CadreEtat>)
    expect(container.firstElementChild).toHaveClass('h-full')
    expect(await verifieAxe(container)).toEqual([])
  })
})
