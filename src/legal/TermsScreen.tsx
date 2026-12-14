import { legal } from '../textes/legal'
import { Contact, LegalPage, LegalSection, Points } from './LegalPage'

const textes = legal.terms

/** `/conditions` : les règles d'usage de l'appli, courtes, puis les mentions légales (l'éditeur et ses hébergeurs). */
export function TermsScreen() {
  return (
    <LegalPage title={textes.title}>
      {textes.sections.map((section) => (
        <LegalSection key={section.title} title={section.title}>
          <Points items={section.items} />
        </LegalSection>
      ))}
      <LegalSection title={textes.legalNotice.title}>
        <p>{textes.legalNotice.intro}</p>
        <ul className="flex list-disc flex-col gap-1.5 pl-5">
          {textes.legalNotice.hosts.map((host) => (
            <li key={host.name}>
              {host.hosts} : {host.name}, {host.address}. {textes.legalNotice.phone}{' '}
              <a href={`tel:${host.phone.dialed}`} className="lien whitespace-nowrap">
                {host.phone.shown}
              </a>
            </li>
          ))}
        </ul>
      </LegalSection>
      <LegalSection title={textes.question}>
        <p>{legal.publisher}</p>
        <Contact />
      </LegalSection>
    </LegalPage>
  )
}
