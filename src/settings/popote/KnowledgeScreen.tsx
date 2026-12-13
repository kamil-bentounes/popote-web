import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useId, type ReactNode } from 'react'
import { dataServicesOptions, type DataService } from '../../api/ressources/assistant-services'
import { etats } from '../../textes/etats'
import { settings } from '../../textes/settings'
import { Button } from '../../ui/Button'
import { Screen } from '../../ui/Screen'
import { SUBJECT_SCREEN } from '../SettingsSubject'

const textes = settings.popote.knowledge

/**
 * « Ce que je sais de toi » (spec § 9.3) : ce que Popote lit, ce qui part, et où. Les deux listes sont des textes de l'écran, fixés par la
 * spec ; les services viennent de l'API, lus à part : une lecture en échec le dit sans emporter les listes.
 */
export function KnowledgeScreen() {
  return (
    <Screen className={SUBJECT_SCREEN}>
      <h1 className="titre text-titre-m">{textes.title}</h1>
      <List title={textes.read.title} items={textes.read.items} />
      <List title={textes.sent.title} items={textes.sent.items}>
        <p className="text-note">{textes.sent.never}</p>
      </List>
      <Services />
      <p>{textes.voice}</p>
      <nav className="flex flex-col items-start gap-2">
        <Link to="/reglages/cuisine/retenu" className="lien">
          {textes.remembered}
        </Link>
        <Link to="/reglages/donnees" className="lien">
          {textes.data}
        </Link>
      </nav>
    </Screen>
  )
}

function List({ title, items, children }: { title: string; items: readonly string[]; children?: ReactNode }) {
  const headingId = useId()
  return (
    <section aria-labelledby={headingId} className="bloc flex flex-col gap-2 px-3 pt-2.5 pb-3">
      <h2 id={headingId} className="titre text-titre-s">
        {title}
      </h2>
      <ul className="list-disc pl-5">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      {children}
    </section>
  )
}

function Services() {
  const headingId = useId()
  const { data: services, isError, refetch } = useQuery(dataServicesOptions)
  if (services === undefined) {
    return (
      isError && (
        <div className="bloc flex flex-wrap items-center justify-between gap-2 px-3 pt-2.5 pb-3">
          <p>{textes.services.readFailed}</p>
          <Button variant="jaune" size="petit" onClick={() => void refetch()}>
            {etats.reessayer}
          </Button>
        </div>
      )
    )
  }
  return (
    <section aria-labelledby={headingId} className="bloc flex flex-col gap-2 px-3 pt-2.5 pb-3">
      <h2 id={headingId} className="titre text-titre-s">
        {textes.services.title(services.length)}
      </h2>
      <ul className="flex flex-col gap-2">
        {services.map((service) => (
          <ServiceLine key={service.name} service={service} />
        ))}
      </ul>
    </section>
  )
}

// Les phrases de l'API sont du texte, jamais du HTML.
function ServiceLine({ service }: { service: DataService }) {
  return (
    <li>
      <strong>{service.name}</strong>
      <span className="block text-note">{textes.services.where(service.location)}</span>
      <span className="block text-note">{textes.services.kept(service.kept)}</span>
      {service.may_train && <span className="block text-note">{textes.services.trains}</span>}
      {service.human_review && <span className="block text-note">{textes.services.humanReview}</span>}
    </li>
  )
}
