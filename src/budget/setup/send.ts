import { sameWrite, type DraftWrite, type useDraftWrites } from './useDraftWrites'

export type DraftWrites = ReturnType<typeof useDraftWrites>

/**
 * Une saisie restée incertaine ou refusée ne repart pas en quittant le champ (un appui sur « Vérifier » le fait quitter) : la petite
 * ligne propose d'y revenir. Un geste qui confirme (« Entrée », un choix) la rejoue, elle, telle qu'elle était partie, avec sa clé.
 */
export function send(writes: DraftWrites, write: DraftWrite, confirm: boolean, onWritten?: (charge: string | undefined) => void) {
  const failure = writes.failureOf(write)
  const failed = failure !== undefined && sameWrite(failure.write, write)
  if (failed && confirm) writes.retry(failure)
  else if (!failed) writes.write(write, onWritten)
}
