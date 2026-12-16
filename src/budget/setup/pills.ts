import type { CatalogPill, CatalogTheme, Charge } from '../../api/ressources/budget-setup'

/**
 * Les pastilles d'un thème (spec du monde Budget, § 5.2), dans l'ordre du catalogue : une pastille cochée par charge dite ici, une en
 * pointillés par charge dite dans un autre thème (`elsewhere` : le crédit auto, le crédit du logement), sinon la pastille vide ; puis
 * les charges dites ici hors du catalogue. Une charge est celle d'une pastille par son code, ou par le `credit_code` de « Loyer ou
 * crédit » quand c'est un crédit.
 */
export type Pill = { charge: Charge; pastille: CatalogPill | null; elsewhere: boolean } | { pastille: CatalogPill }

export const isOf = (pastille: CatalogPill, charge: Charge) => charge.code !== null && (charge.code === pastille.code || charge.code === pastille.credit_code)

export function pillsOf(theme: CatalogTheme, charges: readonly Charge[]): Pill[] {
  const here = charges.filter((charge) => charge.theme === theme.number)
  return [
    ...theme.pastilles.flatMap((pastille): Pill[] => {
      const said = charges.filter((charge) => isOf(pastille, charge))
      return said.length > 0 ? said.map((charge) => ({ charge, pastille, elsewhere: charge.theme !== theme.number })) : [{ pastille }]
    }),
    ...here.filter((charge) => !theme.pastilles.some((pastille) => isOf(pastille, charge))).map((charge) => ({ charge, pastille: null, elsewhere: false })),
  ]
}

/** Les pastilles cochées : celles d'une charge dite. */
export const checkedOf = (pills: readonly Pill[]) => pills.filter((pill) => 'charge' in pill)

/** Les charges que le thème montre en pointillés : dites ailleurs, une seule fois. */
export const saidElsewhere = (theme: CatalogTheme, charges: readonly Charge[]) =>
  pillsOf(theme, charges).flatMap((pill) => ('charge' in pill && pill.elsewhere ? [pill.charge] : []))
