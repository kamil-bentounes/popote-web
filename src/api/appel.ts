import { erreurs as textes } from '../textes/erreurs'
import { depuisReponse, ErreurApi } from './erreurs'

type Resultat<Donnees> = { data?: Donnees; error?: unknown; response: Response }

// openapi-fetch lève un `SyntaxError` quand une réponse réussie n'est pas du JSON (page d'un proxy ou d'un portail) : aucune
// réponse exploitable, donc le statut 0. Le message de `JSON.parse` cite le début du corps : la cause est réécrite sans lui.
// Le reste (réseau, délai, annulation) a déjà son type : le client lit le corps avant de rendre la main (`avecDelai`).
async function attends<Donnees>(promesse: Promise<Resultat<Donnees>>): Promise<Resultat<Donnees>> {
  try {
    return await promesse
  } catch (erreur) {
    if (erreur instanceof SyntaxError) throw new ErreurApi({ status: 0, title: textes.inattendu }, { cause: new SyntaxError('corps de réponse illisible') })
    throw erreur
  }
}

/** Rend les données d'un appel du client, ou lève l'erreur typée (`ErreurApi`, `TropDeDemandes`, `ErreurReseau`). */
export async function lit<Donnees>(promesse: Promise<Resultat<Donnees>>): Promise<Donnees> {
  const { data, error, response } = await attends(promesse)
  if (!response.ok) throw depuisReponse(response, error)
  if (data === undefined) throw new ErreurApi({ status: response.status, title: textes.inattendu })
  return data
}

/**
 * Comme `lit`, pour une relecture conditionnelle (`If-None-Match`) : `null` sur une `304`, la version déjà lue est toujours la bonne ;
 * sinon les données et leur étiquette (`ETag`), à renvoyer à la relecture suivante.
 */
export async function litSiChangee<Donnees>(promesse: Promise<Resultat<Donnees>>): Promise<{ data: Donnees; etag: string | null } | null> {
  const { data, error, response } = await attends(promesse)
  if (response.status === 304) return null
  if (!response.ok) throw depuisReponse(response, error)
  if (data === undefined) throw new ErreurApi({ status: response.status, title: textes.inattendu })
  return { data, etag: response.headers.get('ETag') }
}

/** Comme `lit`, pour une route sans corps de réponse : une `204` est un succès. */
export async function litVide(promesse: Promise<Resultat<undefined>>): Promise<void> {
  const { error, response } = await attends(promesse)
  if (!response.ok) throw depuisReponse(response, error)
}
