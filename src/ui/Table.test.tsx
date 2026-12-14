import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { verifieAxe } from '../test/axe'
import { Table, type TableColumn } from './Table'

interface Dish {
  name: string
  cook: string
  portions: string
  note: string
}

const dishes: readonly Dish[] = [
  { name: 'Lasagnes', cook: 'Sam', portions: '6 parts', note: 'Au congélo depuis dimanche' },
  { name: 'Dahl', cook: 'Léa', portions: '4 parts', note: 'Encore tiède' },
]

const columns: readonly TableColumn<Dish>[] = [
  { header: 'Qui cuisine', cell: (dish) => dish.cook, headerHidden: true },
  { header: 'Plat', cell: (dish) => dish.name },
  { header: 'Parts', cell: (dish) => dish.portions, end: true, className: 'font-titre' },
]

const narrowColumns: readonly TableColumn<Dish>[] = [
  { header: 'Plat', cell: (dish) => dish.name },
  { header: 'Parts', cell: (dish) => dish.portions },
  { header: 'Où il en est', cell: (dish) => dish.note },
]

describe('Table', () => {
  it('en version large, nomme le tableau, montre ses en-têtes et une ligne par entrée, dans l’ordre', () => {
    render(<Table label="Les plats de la semaine" columns={columns} rows={dishes} rowKey={(dish) => dish.name} />)

    const table = screen.getByRole('table', { name: 'Les plats de la semaine' })
    const lines = within(table).getAllByRole('row').slice(1)
    expect(within(table).getAllByRole('columnheader').map((header) => header.textContent)).toEqual(['Qui cuisine', 'Plat', 'Parts'])
    expect(lines.map((line) => within(line).getAllByRole('cell').map((cell) => cell.textContent))).toEqual([
      ['Sam', 'Lasagnes', '6 parts'],
      ['Léa', 'Dahl', '4 parts'],
    ])
    expect(within(table).queryAllByRole('rowheader')).toEqual([])
  })

  it('en version large, un en-tête caché se lit sans se voir, et une colonne de fin s’aligne à droite avec son en-tête', () => {
    render(<Table label="Les plats de la semaine" columns={columns} rows={dishes} rowKey={(dish) => dish.name} />)

    expect(screen.getByRole('columnheader', { name: 'Qui cuisine' }).firstElementChild).toHaveClass('sr-seul')
    expect(screen.getByRole('columnheader', { name: 'Plat' }).firstElementChild).toBeNull()
    expect(screen.getByRole('columnheader', { name: 'Parts' })).toHaveClass('tableau__fin')
    expect(screen.getByRole('cell', { name: '6 parts' })).toHaveClass('tableau__fin', 'font-titre')
    expect(screen.getByRole('cell', { name: 'Lasagnes' })).not.toHaveClass('tableau__fin')
  })

  it('en version étroite, la première colonne nomme sa ligne, les en-têtes ne se voient pas et la suite redit le sien à l’œil seulement', () => {
    render(<Table label="Ce que Popote garde" narrow columns={narrowColumns} rows={dishes} rowKey={(dish) => dish.name} />)

    const table = screen.getByRole('table', { name: 'Ce que Popote garde' })
    expect(table).toHaveClass('tableau', 'tableau--etroit')
    expect(within(table).getAllByRole('columnheader').map((header) => header.textContent)).toEqual(['Plat', 'Parts', 'Où il en est'])
    expect(within(table).getAllByRole('rowgroup')[0]).toHaveClass('sr-seul')
    expect(within(table).getAllByRole('rowheader').map((header) => header.textContent)).toEqual(['Lasagnes', 'Dahl'])

    const suite = within(table).getByRole('cell', { name: 'Encore tiède' })
    expect(suite).toHaveTextContent('Où il en est : Encore tiède')
    expect(within(suite).getByText('Où il en est :', { exact: false })).toHaveAttribute('aria-hidden', 'true')
    expect(within(table).getByRole('cell', { name: '4 parts' }).children).toHaveLength(0)
  })

  it('se nomme aussi par le titre qu’on lui désigne', () => {
    render(
      <>
        <h2 id="titre-plats">Ce qui mijote</h2>
        <Table labelledBy="titre-plats" columns={columns} rows={dishes} rowKey={(dish) => dish.name} />
      </>,
    )

    expect(screen.getByRole('table', { name: 'Ce qui mijote' })).toBeInTheDocument()
  })

  it('passe axe, en large comme en étroit', async () => {
    const { container } = render(
      <>
        <Table label="Les plats de la semaine" columns={columns} rows={dishes} rowKey={(dish) => dish.name} />
        <Table label="Ce que Popote garde" narrow columns={narrowColumns} rows={dishes} rowKey={(dish) => dish.name} />
      </>,
    )

    expect(await verifieAxe(container)).toEqual([])
  })
})
