import { useQuery } from '@tanstack/react-query'
import { useId } from 'react'
import { aboutOptions } from '../../api/ressources/about'
import { frontVersionOptions } from '../../api/ressources/version'
import { LegalLinks } from '../../legal/LegalLinks'
import { legalLinks } from '../../textes/legal-links'
import { settings } from '../../textes/settings'
import { Button } from '../../ui/Button'
import { Screen } from '../../ui/Screen'
import { SUBJECT_SCREEN } from '../SettingsSubject'

const textes = settings.about

// Les polices servies par l'appli, et le texte de leur licence qu'elle sert à côté (`public/licences/`).
const FONTS = [
  { name: 'Fredoka', licence: '/licences/LICENCE-fredoka-OFL.txt' },
  { name: 'Nunito', licence: '/licences/LICENCE-nunito-OFL.txt' },
] as const

// Le jour de l'API tel quel : lu à minuit UTC et écrit en UTC, il ne glisse pas d'un jour selon le fuseau de l'appareil.
const dayFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

/** « Quoi de neuf », lu à part : une lecture en échec le dit dans son bloc et n'est jamais « rien de neuf ». */
function News() {
  const headingId = useId()
  const { data, isError, refetch } = useQuery(aboutOptions)
  return (
    <section aria-labelledby={headingId} className="bloc flex flex-col gap-1.5 px-3 pt-2.5 pb-3">
      <h2 id={headingId} className="titre text-titre-s">
        {textes.news}
      </h2>
      {data !== undefined && data.news.length === 0 && <p>{textes.nothingNew}</p>}
      {data !== undefined && data.news.length > 0 && (
        <ul className="flex flex-col divide-y-[length:var(--trait-fin)] divide-filet">
          {data.news.map((news) => (
            <li key={news.id} className="flex flex-col py-1.5">
              <time dateTime={news.date} className="text-note text-gris">
                {dayFormat.format(new Date(`${news.date}T00:00:00Z`))}
              </time>
              {news.text}
            </li>
          ))}
        </ul>
      )}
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

/** La version du front qui tourne ; rien tant qu'elle se lit, « inconnue » si elle est illisible. */
function Version() {
  const { data, isError } = useQuery(frontVersionOptions)
  if (data === undefined && !isError) return null
  return <p className="text-note text-gris">{textes.version(data ?? null)}</p>
}

/** « À propos » (spec § 11) : la version du front, « Quoi de neuf », que rend l'API, les licences de ce que l'appli sert, et les pages publiques. */
export function AboutScreen() {
  const licencesId = useId()
  const legalId = useId()
  return (
    <Screen className={SUBJECT_SCREEN}>
      <h1 className="titre text-titre-m">{settings.lines.about}</h1>
      <Version />
      <News />
      <section aria-labelledby={licencesId} className="bloc flex flex-col items-start gap-1 px-3 pt-2.5 pb-2">
        <h2 id={licencesId} className="titre text-titre-s">
          {textes.licences}
        </h2>
        <p>{textes.fonts}</p>
        <ul className="flex flex-col">
          {FONTS.map((font) => (
            <li key={font.name}>
              <a href={font.licence} className="lien inline-flex items-center">
                {textes.fontLicence(font.name)}
              </a>
            </li>
          ))}
        </ul>
        <p>{textes.drawings}</p>
      </section>
      <section aria-labelledby={legalId} className="bloc flex flex-col items-start gap-1 px-3 pt-2.5 pb-2">
        <h2 id={legalId} className="titre text-titre-s">
          {legalLinks.heading}
        </h2>
        <LegalLinks className="flex-col" />
      </section>
    </Screen>
  )
}
