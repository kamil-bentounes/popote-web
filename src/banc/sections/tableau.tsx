import type { Section } from '../section'
import { Block } from '../../ui/Block'
import { Table, type TableColumn } from '../../ui/Table'

interface Purchase {
  day: string
  shop: string
  who: string
  amount: string
}

const purchases: readonly Purchase[] = [
  { day: 'lun. 3', shop: 'MARCHÉ DES LICES', who: 'Sam', amount: '−18,40 €' },
  { day: 'mer. 5', shop: 'BOULANGERIE DU PORT', who: 'Léa', amount: '−4,20 €' },
  { day: 'ven. 7', shop: 'VIREMENT DE LÉA', who: 'Léa', amount: '+250,00 €' },
]

const columns: readonly TableColumn<Purchase>[] = [
  { header: 'Jour', cell: (purchase) => purchase.day, className: 'whitespace-nowrap texte-doux' },
  { header: 'Libellé', cell: (purchase) => purchase.shop, className: 'text-pastille font-extrabold tracking-wide' },
  { header: 'Qui', cell: (purchase) => purchase.who },
  { header: 'Montant', cell: (purchase) => purchase.amount, end: true },
]

/** Le tableau en version large, ajouté au système par le monde « Foyer et réglages » (Q0) : sans pendant dans `reference.html`. */
export const section: Section = {
  titre: 'Tableau',
  colonne: 'pleine',
  cas: [
    {
      legende: 'En-têtes, lignes, un montant au bout',
      rendu: <Block className="px-4 py-2"><Table label="Les courses de la semaine" columns={columns} rows={purchases} rowKey={(purchase) => purchase.day} /></Block>,
    },
  ],
}
