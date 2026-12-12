import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useId } from 'react'
import { dataRetentionOptions, type RetentionItem } from '../../api/ressources/data-retention'
import { useMoi } from '../../api/ressources/moi'
import { TelechargerMesDonnees } from '../../compte/TelechargerMesDonnees'
import { settings } from '../../textes/settings'
import { Bubble } from '../../ui/Bubble'
import { Button } from '../../ui/Button'
import { Pot } from '../../ui/Pot'
import { Screen } from '../../ui/Screen'
import { SUBJECT_SCREEN } from '../SettingsSubject'
import { describeRetention, type RetentionRow } from './retention'

const textes = settings.data

/**
 * Le tableau en version étroite, la seule que la colonne d'un sujet laisse : la chose et sa durée sur une ligne, la suite dessous. Les trois
 * moteurs gardent la sémantique d'un tableau sous un autre `display` (WebKit depuis 2023) ; les en-têtes de colonne ne se voient pas, et la
 * suite redit le sien à l'œil seulement.
 */
function RetentionTable({ items, labelledBy }: { items: readonly RetentionItem[]; labelledBy: string }) {
  const rows = items.map(describeRetention).filter((row): row is RetentionRow => row !== null)
  return (
    <table aria-labelledby={labelledBy} className="block w-full">
      <thead className="sr-seul">
        <tr>
          <th scope="col">{textes.columns.thing}</th>
          <th scope="col">{textes.columns.duration}</th>
          <th scope="col">{textes.columns.onDeletion}</th>
        </tr>
      </thead>
      <tbody className="block divide-y-[length:var(--trait-fin)] divide-filet">
        {rows.map((row) => (
          <tr key={row.thing} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 py-2">
            <th scope="row" className="text-left text-effet font-normal">
              {row.name}
            </th>
            <td className="max-w-32 text-right font-titre text-note font-semibold">
              {row.duration}
            </td>
            <td className="col-span-2 text-note text-gris">
              <span aria-hidden="true">{textes.columns.onDeletion} : </span>
              {row.onDeletion}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** « Ce que Popote garde », lu à part : une lecture en échec le dit dans son bloc, sans tableau vide, et n'emporte pas « Tout effacer ». */
function Retention() {
  const headingId = useId()
  const { data, isError, refetch } = useQuery(dataRetentionOptions)
  return (
    <section aria-labelledby={headingId} className="bloc flex flex-col gap-1 px-3 pt-2.5 pb-2">
      <h2 id={headingId} className="titre text-titre-s">
        {textes.kept}
      </h2>
      {data !== undefined && <RetentionTable items={data.items} labelledBy={headingId} />}
      {data === undefined && isError && (
        <>
          <p>{textes.readFailed}</p>
          <Button variant="jaune" size="petit" className="self-start" onClick={() => void refetch()}>
            {textes.retry}
          </Button>
        </>
      )}
    </section>
  )
}

/** Le bouton de « Mon compte » (preuve récente, reprise), et ce que le fichier contient : sans foyer, l'archive de départ, à soi seul. */
function Download() {
  const headingId = useId()
  const inHousehold = useMoi().data.household !== null
  const { contents } = textes.download
  return (
    <section aria-labelledby={headingId} className="bloc flex flex-col gap-2 px-3 pt-2.5 pb-2">
      <h2 id={headingId} className="titre text-titre-s">
        {textes.download.title}
      </h2>
      <ul className="flex flex-col gap-1 text-note">
        <li>{contents.mine}</li>
        {inHousehold && (
          <>
            <li>{contents.household}</li>
            <li>{contents.never}</li>
          </>
        )}
      </ul>
      <TelechargerMesDonnees variant="jaune">{textes.download.button}</TelechargerMesDonnees>
    </section>
  )
}

/** « Mes données » (spec § 11) : ce que Popote garde, d'après l'API, le téléchargement et le chemin vers le départ. */
export function DataScreen() {
  const eraseId = useId()
  return (
    <Screen className={SUBJECT_SCREEN}>
      <h1 className="titre text-titre-m">{settings.lines.data}</h1>
      <div className="flex items-center gap-2">
        <Pot etat="repos" className="size-21 shrink-0" />
        <Bubble className="min-w-0 flex-auto text-texte">
          <strong>{textes.intro.strong}</strong> {textes.intro.after}
        </Bubble>
      </div>
      <Retention />
      <Download />
      <section aria-labelledby={eraseId} className="bloc flex flex-col items-start gap-1 px-3 pt-2.5 pb-2">
        <h2 id={eraseId} className="titre text-titre-s">
          {textes.eraseAll}
        </h2>
        <Link to="/compte/partir" className="lien lien--danger inline-flex items-center">
          {textes.deleteAccount}
        </Link>
      </section>
    </Screen>
  )
}
