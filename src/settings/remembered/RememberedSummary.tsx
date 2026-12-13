import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useId } from 'react'
import { rememberedOptions } from '../../api/ressources/remembered'
import { settings } from '../../textes/settings'
import { Button } from '../../ui/Button'

const textes = settings.remembered

/**
 * « Ce que j'ai retenu » sur « La cuisine » : le nombre que rend l'API et « Voir ». Lu à part de la cuisine : une lecture en échec le dit
 * ici, sans emporter l'écran, et n'est jamais montrée comme « rien de retenu ».
 */
export function RememberedSummary() {
  const headingId = useId()
  const { data, isError, refetch } = useQuery(rememberedOptions)
  return (
    <section aria-labelledby={headingId} className="bloc flex flex-wrap items-center justify-between gap-2 px-3 pt-2.5 pb-3">
      <div className="min-w-0">
        <h2 id={headingId} className="titre text-titre-s">
          {textes.title}
        </h2>
        {data !== undefined && <p>{data.total === 0 ? textes.nothing : textes.count(data.total)}</p>}
        {data === undefined && isError && <p>{textes.readFailed}</p>}
      </div>
      {data !== undefined && data.total > 0 && (
        <Link to="/reglages/cuisine/retenu" aria-label={textes.seeAll} className="bouton bouton--blanc bouton--petit">
          {textes.see}
        </Link>
      )}
      {data === undefined && isError && (
        <Button variant="jaune" size="petit" onClick={() => void refetch()}>
          {textes.retry}
        </Button>
      )}
    </section>
  )
}
