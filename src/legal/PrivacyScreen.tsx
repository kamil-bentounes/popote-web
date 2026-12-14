import { useId } from 'react'
import { legal } from '../textes/legal'
import { Contact, LegalPage, LegalSection, Points } from './LegalPage'

const textes = legal.privacy
const LABELS = Object.entries(textes.data.labels) as Array<[keyof typeof textes.data.labels, string]>

type DataItem = (typeof textes.data.items)[number]

/** Une donnée : ce que c'est, puis à quoi elle sert, sur quelle base, qui la reçoit et combien de temps. */
function DataCard({ item }: { item: DataItem }) {
  const headingId = useId()
  return (
    <article aria-labelledby={headingId} className="flex flex-col gap-1 border-t-[length:var(--trait-fin)] border-filet pt-2.5">
      <h3 id={headingId} className="font-titre text-texte">
        {item.name}
      </h3>
      <p>{item.what}</p>
      <dl className="flex flex-col gap-1 text-note">
        {LABELS.map(([key, label]) => (
          <div key={key}>
            <dt className="font-extrabold">{label}</dt>
            <dd>{item[key]}</dd>
          </div>
        ))}
      </dl>
    </article>
  )
}

/** `/confidentialite` : l'information des personnes (RGPD, art. 13), tirée du code et des docs de popote-api. */
export function PrivacyScreen() {
  return (
    <LegalPage title={textes.title}>
      {textes.intro.map((paragraph) => (
        <p key={paragraph}>{paragraph}</p>
      ))}
      <LegalSection title={textes.who.title}>
        <p>{textes.who.text}</p>
        <Contact />
      </LegalSection>
      <LegalSection title={textes.data.title}>
        {textes.data.items.map((item) => (
          <DataCard key={item.name} item={item} />
        ))}
        <p className="border-t-[length:var(--trait-fin)] border-filet pt-2.5">{textes.data.backups}</p>
        <p>{textes.data.device}</p>
      </LegalSection>
      <LegalSection title={textes.bank.title}>
        <Points items={textes.bank.items} />
      </LegalSection>
      <LegalSection title={textes.recipients.title}>
        <p>{textes.recipients.intro}</p>
        <ul className="flex flex-col">
          {textes.recipients.items.map((recipient) => (
            <li key={recipient.name} className="flex flex-col gap-0.5 border-t-[length:var(--trait-fin)] border-filet py-2">
              <h3 className="font-titre text-texte">{recipient.name}</h3>
              <p>{recipient.role}</p>
              <p className="text-note text-gris">{recipient.where}</p>
            </li>
          ))}
        </ul>
      </LegalSection>
      <LegalSection title={textes.rights.title}>
        <p>{textes.rights.intro}</p>
        <Points items={textes.rights.items} />
        <p>{textes.rights.byMail}</p>
        <p>
          {textes.rights.complaint.before}
          <a href="https://www.cnil.fr/fr/adresser-une-plainte" className="lien">
            {textes.rights.complaint.link}
          </a>
          .
        </p>
      </LegalSection>
    </LegalPage>
  )
}
