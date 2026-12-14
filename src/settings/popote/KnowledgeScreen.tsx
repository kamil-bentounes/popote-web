import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useId } from 'react'
import { popoteKnowsOptions, type DataCategory, type DataService } from '../../api/ressources/popote-knows'
import { etats } from '../../textes/etats'
import { settings } from '../../textes/settings'
import { Button } from '../../ui/Button'
import { Screen } from '../../ui/Screen'
import { SUBJECT_SCREEN } from '../SettingsSubject'

const textes = settings.popote.knowledge

/**
 * « Ce que je sais de toi » (spec § 9.3) : ce que Popote lit, ce qui part, ce qui ne part jamais, et où. Tout vient de l'API, en codes que
 * l'écran traduit : une lecture en échec le dit, sans liste vide, et laisse la voix et les liens.
 */
export function KnowledgeScreen() {
  return (
    <Screen className={SUBJECT_SCREEN}>
      <h1 className="titre text-titre-m">{textes.title}</h1>
      <Knowledge />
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

// Un code que l'écran ne sait pas encore dire (l'API peut en apprendre avant lui) est laissé de côté plutôt que mal dit.
const labelsOf = (codes: readonly DataCategory[]) => codes.filter((code) => Object.hasOwn(textes.categories, code)).map((code) => textes.categories[code])

function Knowledge() {
  const { data, isError, refetch } = useQuery(popoteKnowsOptions)
  if (data === undefined) {
    return (
      isError && (
        <div className="bloc flex flex-wrap items-center justify-between gap-2 px-3 pt-2.5 pb-3">
          <p>{textes.readFailed}</p>
          <Button variant="jaune" size="petit" onClick={() => void refetch()}>
            {etats.reessayer}
          </Button>
        </div>
      )
    )
  }
  const { read_in_app: read, sent_to_provider: sent, services } = data
  return (
    <>
      <List title={textes.read.title} items={labelsOf(read)} />
      <List title={textes.sent.title} items={[textes.sent.freeText, ...labelsOf(sent.data)]} />
      <List title={textes.never.title} items={labelsOf(sent.never)} />
      <Services services={services} />
    </>
  )
}

function List({ title, items }: { title: string; items: readonly string[] }) {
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
    </section>
  )
}

function Services({ services }: { services: readonly DataService[] }) {
  const headingId = useId()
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
