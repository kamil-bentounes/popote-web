import { useState } from 'react'
import { CONTAINERS_MAX, type DressedRecipe, type DressingChange } from '../api/ressources/cooking-dressing'
import type { MembreDuFoyer } from '../api/ressources/foyer'
import { kitchen } from '../textes/kitchen'
import { recipes as recipeTexts } from '../textes/recipes'
import { Button } from '../ui/Button'
import { Minus, Plus } from '../ui/icones'
import { Sheet } from '../ui/Sheet'
import { useBackCloses } from '../ui/useBackCloses'
import { memberName } from './phrases'

const texts = kitchen.dressing

interface DressingSplitSheetProps {
  open: boolean
  onClose: () => void
  recipe: DressedRecipe
  /** La version du dressage lu, sur laquelle part le changement. */
  version: number
  /** Le foyer, dans son ordre : une ligne par membre. */
  members: readonly MembreDuFoyer[]
  /** Le changement, et la version du partage dont la feuille est partie. */
  onChange: (change: DressingChange, version: number) => void
}

/**
 * « 3 pour moi, 1 pour Léa » (§ 12.1) : les barquettes de chacun, dont la somme fait celles de la recette. Seule dans son foyer, une
 * personne n'y règle que leur nombre : tout est pour elle. « Parts égales » garde le nombre et rend le partage à l'API. À sa borne, un
 * bouton attend sans quitter le focus. Ses comptes partent de la version lue à l'ouverture, et leur changement aussi : quand l'autre
 * change le dressage pendant qu'elle est ouverte, l'API refuse ces comptes au lieu de les poser par-dessus (§ 12.3).
 */
export function DressingSplitSheet({ open, onClose, recipe, version, members, onChange }: DressingSplitSheetProps) {
  useBackCloses('dressingSplit', open, onClose)
  const [counts, setCounts] = useState(() => startingCounts(recipe, members))
  const [openedOn] = useState(version)
  const total = counts.reduce((sum, count) => sum + count, 0)
  const alone = members.length === 1
  const changed = (split: DressingChange['split']) => onChange({ recipe_id: recipe.recipe_id, containers: total, split }, openedOn)
  const add = (rank: number, step: 1 | -1) => setCounts(counts.map((count, each) => (each === rank ? count + step : count)))

  return (
    <Sheet open={open} onClose={onClose} title={(alone ? texts.countTitle : texts.splitTitle)(recipe.title ?? recipeTexts.untitled)}>
      <div className="flex flex-col gap-4">
        {members.map((member, rank) => (
          <div key={member.id} className="flex items-center gap-3">
            <span className="min-w-0 flex-auto font-extrabold">{memberName(member)}</span>
            <Button
              size="petit"
              variant="blanc"
              className="w-11.5 px-0"
              aria-label={texts.fewer(memberName(member))}
              pause={counts[rank] === 0 || total === 1}
              onClick={() => add(rank, -1)}
            >
              <Minus className="size-5" />
            </Button>
            <span className="w-8 text-center text-titre-s tabular-nums">{counts[rank]}</span>
            <Button
              size="petit"
              variant="blanc"
              className="w-11.5 px-0"
              aria-label={texts.more(memberName(member))}
              pause={total === CONTAINERS_MAX}
              onClick={() => add(rank, 1)}
            >
              <Plus className="size-5" />
            </Button>
          </div>
        ))}
        <output className="block">{texts.total(total)}</output>
        <div className="flex flex-wrap gap-2.5">
          <Button
            variant="jaune"
            onClick={() => changed(alone ? null : Object.fromEntries(members.map((member, rank) => [member.id, counts[rank] ?? 0])))}
          >
            {texts.noted}
          </Button>
          {!alone && (
            <Button variant="blanc" onClick={() => changed(null)}>
              {texts.equal}
            </Button>
          )}
        </div>
      </div>
    </Sheet>
  )
}

/**
 * Le partage lu : celui posé à la main, sinon les barquettes de chacun. Un plat qui attend la balance n'en a pas encore : la feuille
 * part alors de parts égales, la barquette de reste à la première personne.
 */
function startingCounts({ containers, split, shares }: DressedRecipe, members: readonly MembreDuFoyer[]): number[] {
  if (split !== null) return members.map((member) => split[member.id] ?? 0)
  if (shares.length > 0) return members.map((member) => shares.find(({ person_id }) => person_id === member.id)?.grams.length ?? 0)
  return members.map((_, rank) => Math.floor(containers / members.length) + (rank < containers % members.length ? 1 : 0))
}
