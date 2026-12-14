import type { Section } from '../section'
import { Block } from '../../ui/Block'
import { Table, type TableColumn } from '../../ui/Table'

interface Kept {
  thing: string
  duration: string
  onDeletion: string
}

const kept: readonly Kept[] = [
  { thing: 'Tes recettes', duration: 'Tant que le foyer vit', onDeletion: 'Effacées avec le foyer' },
  { thing: 'Les tickets de caisse lus', duration: '30 jours', onDeletion: 'Effacés aussitôt' },
  { thing: 'Ce que Léa a dit à Popote', duration: '90 jours', onDeletion: 'Effacé avec son compte' },
]

const columns: readonly TableColumn<Kept>[] = [
  { header: 'Ce qui est gardé', cell: (row) => row.thing },
  { header: 'Combien de temps', cell: (row) => row.duration },
  { header: 'À l’effacement', cell: (row) => row.onDeletion },
]

/** Le tableau en version étroite, ajouté au système par le monde « Foyer et réglages » (Q0) : sans pendant dans `reference.html`. */
export const section: Section = {
  titre: 'Tableau étroit',
  colonne: 320,
  cas: [
    {
      legende: 'La chose et sa durée, la suite dessous',
      rendu: <Block className="px-3 py-1"><Table narrow label="Ce que Popote garde" columns={columns} rows={kept} rowKey={(row) => row.thing} /></Block>,
    },
  ],
}
