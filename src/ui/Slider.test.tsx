import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createRef } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { verifieAxe } from '../test/axe'
import { Slider, type SliderField, type SliderProps } from './Slider'

// La typographie française sépare les milliers d'une espace fine insécable.
const thin = '\u202f'

const energy = (props: Partial<SliderProps> = {}) => {
  const onChange = vi.fn<(value: number) => void>()
  const view = render(
    <Slider
      name="Énergie"
      hint="par jour"
      unit="kcal"
      spokenUnit="kilocalories par jour"
      value={2200}
      min={1200}
      max={4000}
      step={50}
      outOfRangeMessage="Entre 1 200 et 4 000 kcal."
      onChange={onChange}
      {...props}
    />,
  )
  return { ...view, onChange, slider: screen.getByRole('slider', { name: 'Énergie' }), field: screen.getByRole('textbox', { name: 'Énergie kcal' }) }
}

describe('Slider', () => {
  it('est un curseur nommé qui lit sa valeur et ses bornes : « Énergie, 2 200 kilocalories par jour »', () => {
    const { slider } = energy()
    expect(slider).toHaveAttribute('aria-valuetext', `2${thin}200 kilocalories par jour`)
    expect(slider).toHaveAttribute('min', '1200')
    expect(slider).toHaveAttribute('max', '4000')
    expect(slider).toHaveAttribute('step', '50')
    expect(slider).toHaveValue('2200')
    expect(screen.getByText('par jour')).toBeInTheDocument()
  })

  it('remplit la piste jusqu’à la poignée (`--part`, de 0 à 1, que le CSS lit)', () => {
    const { slider } = energy()
    expect(slider.parentElement!.style.getPropertyValue('--part')).toBe(String((2200 - 1200) / (4000 - 1200)))
  })

  it.each([
    [900, '0'],
    [4500, '1'],
  ])('une valeur reçue hors bornes (%i) ne fait pas déborder la piste', (value, part) => {
    const { slider } = energy({ value })
    expect(slider.parentElement!.style.getPropertyValue('--part')).toBe(part)
  })

  it('la poignée déplacée rend la nouvelle valeur', () => {
    const { slider, onChange } = energy()
    fireEvent.change(slider, { target: { value: '2250' } })
    expect(onChange).toHaveBeenCalledExactlyOnceWith(2250)
  })

  it('montre la valeur reçue dans le champ, et la suit quand elle change', () => {
    const { field, rerender, onChange } = energy()
    expect(field).toHaveValue(`2${thin}200`)
    rerender(
      <Slider name="Énergie" unit="kcal" spokenUnit="kilocalories par jour" value={1900} min={1200} max={4000} step={50} outOfRangeMessage="Entre 1 200 et 4 000 kcal." onChange={onChange} />,
    )
    expect(field).toHaveValue(`1${thin}900`)
  })

  describe('le champ pour taper', () => {
    it.each([
      ['1900{Enter}', 1900],
      ['1 900{Enter}', 1900],
      ['1925{Enter}', 1950],
      ['4000{Enter}', 4000],
      // Un nombre à virgule dans les bornes est une valeur comme une autre, pas une erreur : il est ramené au pas, lui aussi.
      ['1 850,7{Enter}', 1850],
      ['2200.5{Enter}', 2200],
    ])('« %s » donne %i (ramené au pas le plus proche)', async (typed, expected) => {
      const user = userEvent.setup()
      const { field, onChange } = energy()
      await user.clear(field)
      await user.type(field, typed)
      expect(onChange).toHaveBeenCalledExactlyOnceWith(expected)
    })

    it('quitter le champ valide aussi ce qui est tapé', async () => {
      const user = userEvent.setup()
      const { field, onChange } = energy()
      await user.clear(field)
      await user.type(field, '3000')
      await user.tab()
      expect(onChange).toHaveBeenCalledExactlyOnceWith(3000)
    })

    it.each(['1150', '4050', 'beaucoup', '-1300', '1199,9', '2,2,0'])('« %s » est refusé avec les bornes, sans rien changer : le champ garde la saisie', async (typed) => {
      const user = userEvent.setup()
      const { field, onChange } = energy()
      await user.clear(field)
      await user.type(field, `${typed}{Enter}`)
      expect(onChange).not.toHaveBeenCalled()
      expect(screen.getByRole('alert')).toHaveTextContent('Entre 1 200 et 4 000 kcal.')
      expect(field).toHaveAttribute('aria-invalid', 'true')
      expect(field).toHaveAccessibleDescription('Entre 1 200 et 4 000 kcal.')
      expect(field).toHaveValue(typed)
    })

    it('Échap défait la saisie et l’erreur', async () => {
      const user = userEvent.setup()
      const { field, onChange } = energy()
      await user.clear(field)
      await user.type(field, '99{Enter}{Escape}')
      expect(field).toHaveValue(`2${thin}200`)
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      expect(field).not.toHaveAttribute('aria-invalid')
      expect(onChange).not.toHaveBeenCalled()
    })

    it('une saisie refusée s’efface quand la valeur change d’ailleurs (la poignée, une proposition)', async () => {
      const user = userEvent.setup()
      const { field, rerender, onChange } = energy()
      await user.clear(field)
      await user.type(field, 'abc{Enter}')
      rerender(
        <Slider name="Énergie" unit="kcal" spokenUnit="kilocalories par jour" value={3600} min={1200} max={4000} step={50} outOfRangeMessage="Entre 1 200 et 4 000 kcal." onChange={onChange} />,
      )
      expect(field).toHaveValue(`3${thin}600`)
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      expect(field).not.toHaveAttribute('aria-invalid')
    })

    it('`read` rend la saisie en cours sans qu’on ait quitté le champ, comme Entrée', async () => {
      const user = userEvent.setup()
      const fieldRef = createRef<SliderField>()
      const { field, onChange } = energy({ fieldRef })
      expect(fieldRef.current?.read()).toBe(2200)
      expect(onChange).not.toHaveBeenCalled()
      await user.clear(field)
      await user.type(field, '3020')
      let read: number | null | undefined
      act(() => {
        read = fieldRef.current?.read()
      })
      expect(read).toBe(3000)
      expect(onChange).toHaveBeenCalledExactlyOnceWith(3000)
    })

    it('`read` d’une saisie hors bornes rend `null` et dit les bornes ; `focus` met le focus au champ', async () => {
      const user = userEvent.setup()
      const fieldRef = createRef<SliderField>()
      const { field, onChange } = energy({ fieldRef })
      await user.clear(field)
      await user.type(field, '99')
      let read: number | null | undefined
      act(() => {
        read = fieldRef.current?.read()
        fieldRef.current?.focus()
      })
      expect(read).toBeNull()
      expect(onChange).not.toHaveBeenCalled()
      expect(screen.getByRole('alert')).toHaveTextContent('Entre 1 200 et 4 000 kcal.')
      expect(field).toHaveAttribute('aria-invalid', 'true')
      expect(document.activeElement).toBe(field)
    })

    it('un champ vidé puis quitté revient à la valeur, sans erreur', async () => {
      const user = userEvent.setup()
      const { field, onChange } = energy()
      await user.clear(field)
      await user.tab()
      expect(field).toHaveValue(`2${thin}200`)
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      expect(onChange).not.toHaveBeenCalled()
    })
  })

  it('un refus du serveur s’affiche avec son message et se relie au curseur', () => {
    const { slider } = energy({ error: 'Entre 1 200 et 4 000 kcal.' })
    expect(screen.getByRole('alert')).toHaveTextContent('Entre 1 200 et 4 000 kcal.')
    expect(slider).toHaveAccessibleDescription('Entre 1 200 et 4 000 kcal.')
  })

  it.each([
    ['des bornes inversées', { min: 4000, max: 1200 }],
    ['un pas nul', { step: 0 }],
  ])('refuse %s : la poignée ne sort jamais des bornes de l’API', (_cas, props) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(() => energy(props)).toThrow(RangeError)
  })

  it('passe axe, au repos et en erreur', async () => {
    const { container, unmount } = energy()
    expect(await verifieAxe(container)).toEqual([])
    unmount()
    const enErreur = energy({ error: 'Entre 1 200 et 4 000 kcal.', tone: 'ciel' })
    expect(await verifieAxe(enErreur.container)).toEqual([])
  })
})
