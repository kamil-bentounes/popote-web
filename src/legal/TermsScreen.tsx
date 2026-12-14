import { legal } from '../textes/legal'
import { Contact, LegalPage, LegalSection, Points } from './LegalPage'

const textes = legal.terms

/** `/conditions` : les règles d'usage de l'appli, courtes. */
export function TermsScreen() {
  return (
    <LegalPage title={textes.title}>
      {textes.sections.map((section) => (
        <LegalSection key={section.title} title={section.title}>
          <Points items={section.items} />
        </LegalSection>
      ))}
      <LegalSection title={textes.question}>
        <p>{legal.publisher}</p>
        <Contact />
      </LegalSection>
    </LegalPage>
  )
}
