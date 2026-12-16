// Le nom d'une banque choisie (`BanqueChoisie.name`) fait de 1 à 120 caractères.
const NAME_MAX = 120

/** La banque ou la caisse qu'une adresse redonne (`?banque=`). Une valeur retouchée hors de ces bornes n'en désigne aucune. */
export const bankNameOf = (value: unknown): string | undefined =>
  typeof value === 'string' && value.length > 0 && value.length <= NAME_MAX ? value : undefined
