import type { ReactNode } from 'react'
import { classes } from './classes'

export interface TableColumn<Row> {
  header: string
  cell: (row: Row) => ReactNode
  /** L'en-tête se lit au lecteur d'écran sans se voir : une colonne dont le contenu se passe de titre (un avatar). */
  headerHidden?: boolean
  /** Aligné à droite, en-tête compris : un montant. */
  end?: boolean
  className?: string
}

type TableName = { label: string; labelledBy?: never } | { labelledBy: string; label?: never }

export type TableProps<Row> = TableName & {
  columns: readonly TableColumn<Row>[]
  rows: readonly Row[]
  rowKey: (row: Row) => string
  /**
   * La version des colonnes étroites : la première colonne nomme sa ligne, la deuxième se range au bout, la suite passe dessous et redit son
   * en-tête à l'œil seulement, puisque les en-têtes de colonne ne se voient plus.
   */
  narrow?: boolean
}

/**
 * Le tableau, ajouté au système par le monde « Foyer et réglages » (Q0) : des en-têtes de colonne, une ligne par entrée séparée d'un filet.
 * La version étroite garde la sémantique d'un tableau sous un autre `display` (les trois moteurs, WebKit depuis 2023).
 */
export function Table<Row>({ label, labelledBy, columns, rows, rowKey, narrow = false }: TableProps<Row>) {
  return (
    <table aria-label={label} aria-labelledby={labelledBy} className={classes('tableau', narrow && 'tableau--etroit')}>
      <thead className={narrow ? 'sr-seul' : undefined}>
        <tr>
          {columns.map((column) => (
            <th key={column.header} scope="col" className={column.end ? 'tableau__fin' : undefined}>
              {column.headerHidden && !narrow ? <span className="sr-seul">{column.header}</span> : column.header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={rowKey(row)}>
            {columns.map((column, index) => {
              const className = classes(column.end && 'tableau__fin', column.className) || undefined
              if (narrow && index === 0) {
                return (
                  <th key={column.header} scope="row" className={className}>
                    {column.cell(row)}
                  </th>
                )
              }
              return (
                <td key={column.header} className={className}>
                  {narrow && index > 1 && <span aria-hidden="true">{column.header} : </span>}
                  {column.cell(row)}
                </td>
              )
            })}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
