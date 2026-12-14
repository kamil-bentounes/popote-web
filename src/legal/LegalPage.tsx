import { Link } from '@tanstack/react-router'
import { useId, type ReactNode } from 'react'
import { legal } from '../textes/legal'
import { Screen } from '../ui/Screen'
import { LegalLinks } from './LegalLinks'

/**
 * Une page publique, lue sans compte et sans l'API : aucune lecture, donc jamais l'écran de réveil devant elle. Une colonne de lecture sur
 * le fond crème, le retour à Popote en haut, les deux pages en bas.
 */
export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Screen className="min-h-dvh">
      <div className="mx-auto flex max-w-170 flex-col gap-4 px-4.5 pt-4 pb-10">
        <Link to="/" className="lien inline-flex items-center self-start">
          {legal.back}
        </Link>
        <h1 className="titre text-titre-l">{title}</h1>
        <p className="text-note text-gris">{legal.updated}</p>
        {children}
        <footer className="pt-2">
          <LegalLinks />
        </footer>
      </div>
    </Screen>
  )
}

/** Une partie de la page, nommée par son titre (une région, pour qui navigue par repères). */
export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  const headingId = useId()
  return (
    <section aria-labelledby={headingId} className="bloc flex flex-col gap-2 px-3.5 pt-3 pb-3.5">
      <h2 id={headingId} className="titre text-titre-s">
        {title}
      </h2>
      {children}
    </section>
  )
}

/** Une liste à puces, une phrase par élément. */
export function Points({ items }: { items: readonly string[] }) {
  return (
    <ul className="flex list-disc flex-col gap-1.5 pl-5">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  )
}

/** L'adresse où écrire, pour une question ou une demande sur ses données. */
export function Contact() {
  return (
    <a href={`mailto:${legal.contact}`} className="lien inline-flex items-center self-start">
      {legal.contact}
    </a>
  )
}
