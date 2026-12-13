import { queryOptions } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { lit, litVide } from '../appel'
import { client } from '../client'
import { estRefus } from '../erreurs'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'

/*
 * Les faits que Popote retient en parlant (plan IA) : routes ABSENTES DU CONTRAT au moment d'écrire cet écran (`popote-api` #939). Leurs
 * formes sont recopiées ici de cette demande et passent par le vrai client : quand le contrat les portera, `MissingPaths` s'efface au
 * profit de `paths`. Tant qu'elles manquent, `routes-protegees.ts` ne les connaît pas : une `401` sur l'une d'elles ne mène pas à
 * « Session expirée ».
 */

/** Les valeurs fermées de chaque catégorie qui n'est pas un goût : l'écran ne propose que celles-là. */
export const FACT_VALUES = {
  habitude_de_repas: ['saute_le_petit_dejeuner', 'petit_dejeuner_sucre', 'petit_dejeuner_sale', 'dejeuner_hors_de_la_maison', 'diner_leger', 'gouter'],
  materiel: ['four', 'micro_ondes', 'plaques', 'robot_cuiseur', 'friteuse_sans_huile', 'mixeur', 'cuiseur_vapeur', 'autocuiseur', 'barbecue'],
  rythme: ['cuisine_chaque_soir', 'cuisine_le_week_end', 'cuisine_en_avance', 'repas_rapides_en_semaine'],
} as const

export type ValueCategory = keyof typeof FACT_VALUES
export type FactValue = (typeof FACT_VALUES)[ValueCategory][number]
/** `moi` : la personne seule, l'autre membre ne le lit pas ; `foyer` : tout le foyer. */
export type FactScope = 'moi' | 'foyer'

export interface Fact {
  id: string
  /** À rendre dans `If-Match` pour le corriger. */
  version: number
  scope: FactScope
  category: 'aime' | 'n_aime_pas' | 'evite_par_gout' | ValueCategory
  /** L'aliment d'un goût ; `null` sinon. */
  food_id: string | null
  /** `null` pour un goût. */
  value: FactValue | null
  /** Le fait écrit par le serveur (« N'aime pas : Champignon de Paris ») : du texte, jamais du HTML. */
  label: string
  /** Passé ce moment, l'écran demande « Toujours vrai ? ». */
  review_at: string
}

/** Un `PATCH` : la portée ou la valeur ; un corps vide confirme le fait tel quel. */
export interface FactChange {
  scope?: FactScope
  value?: FactValue
}

type Problem = components['schemas']['ProblemDetails']
type Json<T> = { content: { 'application/json': T } }
type Fail = { content: { 'application/problem+json': Problem } }
type Fails = { 401: Fail; 403: Fail; 404: Fail; 409: Fail; 412: Fail; 422: Fail; 428: Fail }

interface MissingPaths {
  '/api/v1/assistant/faits': {
    get: { responses: { 200: Json<{ facts: Fact[] }> } & Fails }
  }
  '/api/v1/assistant/faits/{id}': {
    patch: {
      parameters: { path: { id: string }; header: { 'If-Match': string; 'Idempotency-Key': string } }
      requestBody: Json<FactChange>
      responses: { 200: Json<Fact> } & Fails
    }
    delete: {
      parameters: { path: { id: string } }
      responses: { 204: { content?: never } } & Fails
    }
  }
}

const api = client as unknown as Client<MissingPaths>

export const isValueCategory = (category: Fact['category']): category is ValueCategory => category in FACT_VALUES

/** Les faits de la personne, puis ceux du foyer ; jamais ceux que l'autre membre garde pour lui. */
export const factsOptions = queryOptions({
  queryKey: ['moi', 'faits'],
  queryFn: async ({ signal }) => (await lit(api.GET('/api/v1/assistant/faits', { signal }))).facts,
})

export interface FactCorrection {
  fact: Pick<Fact, 'id' | 'version'>
  change: FactChange
  cle: CleIdempotence
}

export const correctFact = ({ fact, change, cle }: FactCorrection) =>
  lit(api.PATCH('/api/v1/assistant/faits/{id}', { params: { path: { id: fact.id }, header: { 'If-Match': `"v${fact.version}"`, 'Idempotency-Key': cle } }, body: change }))

/** Sans clé d'idempotence : un fait oublié n'existe plus, et un `404` (une reprise, ou l'autre l'a oublié avant) dit la même chose. */
export async function forgetFact(id: string): Promise<void> {
  try {
    await litVide(api.DELETE('/api/v1/assistant/faits/{id}', { params: { path: { id } } }))
  } catch (error) {
    if (!estRefus(error, 404, 'fait_introuvable')) throw error
  }
}
