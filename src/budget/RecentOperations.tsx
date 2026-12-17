import { useQuery } from '@tanstack/react-query'
import { useId } from 'react'
import { toSortOptions, useValidated } from '../api/ressources/budget-operations'
import { operations as texts } from '../textes/budget-operations'
import { Block } from '../ui/Block'
import { OperationsTable } from './operations/OperationsTable'

/**
 * « Les dernières opérations » de l'écran Budget sur PC (spec du monde Budget, § 14, B14) : celles du compte joint, à ranger en tête,
 * puis les validées du mois ; chaque étiquette mène à son opération dans « À ranger », pour la corriger. Mon compte perso a son écran
 * (§ 8.1). Une lecture en panne ne cache que sa partie ; les deux en panne, la section ne se montre pas, et le reste de l'écran demeure.
 */
export function RecentOperations({ month }: { month: string }) {
  const headingId = useId()
  // Sans `useToSort` : sa première panne prendrait tout l'écran, quand ce tableau n'en est qu'une partie.
  const toSort = useQuery(toSortOptions)
  const validated = useValidated(month)
  if (toSort.isPending || validated.isPending) return <div aria-hidden="true" className="squelette h-48" />
  if (toSort.isError && validated.isError) return null
  const done = validated.data?.household ?? []
  // Les deux listes se relisent chacune de leur côté : une opération validée entre les deux lectures ne se montre qu'une fois.
  const doneIds = new Set(done.map((operation) => operation.id))
  const rows = [...(toSort.data?.household ?? []).filter((operation) => !doneIds.has(operation.id)), ...done]
  return (
    <Block as="section" aria-labelledby={headingId} className="px-3.5 pt-2 pb-2.5">
      <h2 id={headingId} className="titre mb-1 text-libelle">
        {texts.latestHeading}
      </h2>
      {rows.length === 0 ? <p className="text-note texte-doux">{texts.noOperation}</p> : <OperationsTable operations={rows} month={month} correctable />}
    </Block>
  )
}
