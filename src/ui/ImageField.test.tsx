import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { verifieAxe } from '../test/axe'
import { ImageField, type ImageFieldProps } from './ImageField'

const CAPTURE = new File(['png'], 'capture.png', { type: 'image/png' })

const showField = (props: Partial<ImageFieldProps> = {}) => {
  const onChoose = vi.fn<(files: File[]) => void>()
  const onRemove = vi.fn<() => void>()
  const all: ImageFieldProps = {
    chooseLabel: 'Joindre une capture',
    removeLabel: 'Retirer l’image',
    previewLabel: 'L’image jointe',
    accept: 'image/jpeg,image/png',
    file: null,
    onChoose,
    onRemove,
    ...props,
  }
  const view = render(<ImageField {...all} />)
  return { ...view, onChoose, onRemove, rerenderWith: (file: File | null) => view.rerender(<ImageField {...all} file={file} />) }
}

const input = (container: HTMLElement) => container.querySelector<HTMLInputElement>('input[type="file"]')

describe('ImageField', () => {
  // happy-dom ne décode pas d'image : le dessin de l'aperçu se teste avec l'écran du signalement (`help.test.tsx`).
  beforeEach(() => {
    vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1, close: () => undefined }))
    onTestFinished(() => {
      vi.unstubAllGlobals()
    })
  })

  it('sans image, un bouton ouvre le choix d’une seule image, que la personne choisit, jamais prise d’office', async () => {
    const user = userEvent.setup()
    const opened = vi.spyOn(HTMLInputElement.prototype, 'click')
    onTestFinished(() => opened.mockRestore())
    const { container } = showField()

    expect(screen.queryByRole('img')).toBeNull()
    await user.tab()
    expect(screen.getByRole('button', { name: 'Joindre une capture' })).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(opened).toHaveBeenCalledOnce()
    expect(input(container)).toHaveAttribute('accept', 'image/jpeg,image/png')
    expect(input(container)).not.toHaveAttribute('capture')
    expect(input(container)).not.toHaveAttribute('multiple')
  })

  it('rend ce qui est choisi, puis vide le champ : la même image se choisit de nouveau après un refus', async () => {
    const user = userEvent.setup()
    const { container, onChoose } = showField()

    await user.upload(input(container)!, CAPTURE)

    expect(onChoose).toHaveBeenCalledExactlyOnceWith([CAPTURE])
    expect(input(container)!.value).toBe('')
  })

  it('choisie, l’image est montrée par son nom, se retire, et le focus passe au bouton qui remplace celui qui a servi', async () => {
    const user = userEvent.setup()
    const { onRemove, rerenderWith } = showField()
    screen.getByRole('button', { name: 'Joindre une capture' }).focus()

    rerenderWith(CAPTURE)
    expect(screen.getByRole('img', { name: 'L’image jointe' })).not.toHaveAttribute('src')
    expect(screen.queryByRole('button', { name: 'Joindre une capture' })).toBeNull()
    const remove = screen.getByRole('button', { name: 'Retirer l’image' })
    expect(remove).toHaveFocus()

    await user.keyboard('{Enter}')
    expect(onRemove).toHaveBeenCalledOnce()
    rerenderWith(null)
    expect(screen.queryByRole('img')).toBeNull()
    expect(screen.getByRole('button', { name: 'Joindre une capture' })).toHaveFocus()
  })

  it('à l’ouverture il ne prend pas le focus, ni quand l’image change alors que le focus est ailleurs', () => {
    const { rerenderWith } = showField({ file: CAPTURE })
    expect(document.body).toHaveFocus()

    const elsewhere = document.body.appendChild(document.createElement('button'))
    onTestFinished(() => elsewhere.remove())
    elsewhere.focus()
    rerenderWith(null)
    expect(elsewhere).toHaveFocus()
  })

  it.each([null, CAPTURE])('passe axe (image : %s)', async (file) => {
    const { container } = showField({ file })
    expect(await verifieAxe(container)).toEqual([])
  })
})
