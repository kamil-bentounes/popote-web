import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ErreurApi } from '../api/erreurs'
import { verifieAxe } from '../test/axe'
import { erreurs } from '../textes/erreurs'
import { etats } from '../textes/etats'
import { trackError } from '../error-tracking/report'
import { FiletDeDernierRecours } from './FiletDeDernierRecours'

vi.mock('../error-tracking/report', () => ({ trackError: vi.fn<() => void>() }))

afterEach(() => vi.restoreAllMocks())

function Bombe({ erreur }: { erreur: unknown }): never {
  // eslint-disable-next-line @typescript-eslint/only-throw-error -- une valeur quelconque levée : c'est le sujet du test
  throw erreur
}

function monte(erreur: unknown, recharge: () => void = () => undefined) {
  // React journalise lui-même l'erreur attrapée : ce bruit n'est pas celui qu'on teste.
  const trace = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const rendu = render(
    <StrictMode>
      <FiletDeDernierRecours recharge={recharge}>
        <Bombe erreur={erreur} />
      </FiletDeDernierRecours>
    </StrictMode>,
  )
  return { trace, ...rendu }
}

describe('FiletDeDernierRecours', () => {
  it('ne montre rien de plus que ses enfants quand tout va bien', () => {
    render(
      <FiletDeDernierRecours recharge={() => undefined}>
        <p>Tout va bien</p>
      </FiletDeDernierRecours>,
    )
    expect(screen.getByText('Tout va bien')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('main')).toBeNull()
  })

  it('une erreur de la racine, du routeur ou d’un fournisseur donne une page entière : un <main>, l’alerte, le lien vers « / » et « Réessayer »', () => {
    monte(new TypeError('x is undefined'))
    const principal = screen.getByRole('main')
    expect(within(principal).getByRole('alert')).toHaveTextContent(erreurs.inattendu)
    expect(within(principal).getByRole('heading', { level: 1, name: etats.erreurTitre })).toBeInTheDocument()
    expect(within(principal).getByRole('link', { name: etats.retourAccueil })).toHaveAttribute('href', '/')
    expect(within(principal).getByRole('button', { name: etats.reessayer })).toBeInTheDocument()
  })

  it('« Réessayer » recharge la page (un rechargement complet : plus rien de ce qui a planté ne reste), et rien ne se recharge seul', async () => {
    const recharge = vi.fn<() => void>()
    const user = userEvent.setup()
    monte(new Error('boum'), recharge)
    expect(recharge).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: etats.reessayer }))
    expect(recharge).toHaveBeenCalledOnce()
  })

  it('ne montre ni le message ni la pile de l’erreur, même quand elle est en anglais', () => {
    monte(new Error('secret-interne Failed to fetch'))
    expect(document.body).not.toHaveTextContent(/secret-interne|Failed to fetch/)
  })

  it('donne le titre du document (la page d’erreur n’a plus le titre de la route) et pose le focus sur la page', () => {
    document.title = 'Avant'
    monte(new Error('x'))
    expect(document.title).toBe(etats.erreurTitre)
    expect(screen.getByRole('main')).toHaveFocus()
  })

  it('journalise UNE ligne, avec la référence seulement (mode strict compris)', () => {
    const erreur = new ErreurApi({ status: 500, title: 'x', instance: 'req_filet', detail: 'NullPointer' })
    const { trace } = monte(erreur)
    const nos = trace.mock.calls.filter(([premier]) => premier === 'erreur de dernier recours :')
    expect(nos).toEqual([['erreur de dernier recours :', 'req_filet']])
    expect(JSON.stringify(trace.mock.calls.filter(([premier]) => premier === 'erreur de dernier recours :'))).not.toContain('NullPointer')
  })

  it('signale l’erreur au suivi des erreurs UNE fois, avec sa référence (mode strict compris)', () => {
    vi.mocked(trackError).mockClear()
    const erreur = new ErreurApi({ status: 500, title: 'x', instance: 'req_filet' })
    monte(erreur)
    expect(trackError).toHaveBeenCalledExactlyOnceWith(erreur, { mechanism: 'last-resort', reference: 'req_filet' })
  })

  it.each([[undefined], [null], ['une chaîne'], [{ message: 42 }]])('attrape aussi une valeur qui n’est pas une erreur (%s)', (valeur) => {
    const { trace } = monte(valeur)
    expect(screen.getByRole('alert')).toHaveTextContent(erreurs.inattendu)
    expect(trace.mock.calls.filter(([premier]) => premier === 'erreur de dernier recours :')).toEqual([['erreur de dernier recours :', 'sans référence']])
  })

  it('passe axe', async () => {
    const { container } = monte(new Error('x'))
    expect(await verifieAxe(container)).toEqual([])
  })
})
