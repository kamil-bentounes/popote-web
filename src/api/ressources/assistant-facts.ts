import { queryOptions } from '@tanstack/react-query'
import { lit, litVide } from '../appel'
import { client } from '../client'
import { estRefus } from '../erreurs'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'

type Schemas = components['schemas']

/** Un fait de la personne (`moi`, l'autre membre ne le lit pas) ou du foyer ; son libellé est écrit par le serveur : du texte, jamais du
 * HTML. Passé `review_at`, l'écran demande « Toujours vrai ? ». */
export type Fact = Schemas['Fact']
/** La portée ou la valeur ; un corps vide confirme le fait tel quel. */
export type FactChange = Schemas['FactChange']

/** Les valeurs fermées de chaque catégorie qui n'est pas un goût : l'écran ne propose que celles-là. */
export const FACT_VALUES = {
  habitude_de_repas: ['saute_le_petit_dejeuner', 'petit_dejeuner_sucre', 'petit_dejeuner_sale', 'dejeuner_hors_de_la_maison', 'diner_leger', 'gouter'],
  materiel: ['four', 'micro_ondes', 'plaques', 'robot_cuiseur', 'friteuse_sans_huile', 'mixeur', 'cuiseur_vapeur', 'autocuiseur', 'barbecue'],
  rythme: ['cuisine_chaque_soir', 'cuisine_le_week_end', 'cuisine_en_avance', 'repas_rapides_en_semaine'],
} as const satisfies Partial<Record<Fact['category'], readonly NonNullable<Fact['value']>[]>>

export type ValueCategory = keyof typeof FACT_VALUES
export type FactValue = (typeof FACT_VALUES)[ValueCategory][number]

export const isValueCategory = (category: Fact['category']): category is ValueCategory => category in FACT_VALUES

/** Les faits de la personne, puis ceux du foyer ; jamais ceux que l'autre membre garde pour lui. */
export const factsOptions = queryOptions({
  queryKey: ['moi', 'faits'],
  queryFn: async ({ signal }) => (await lit(client.GET('/api/v1/assistant/faits', { signal }))).facts,
})

export interface FactCorrection {
  fact: Pick<Fact, 'id' | 'version'>
  change: FactChange
  cle: CleIdempotence
}

export const correctFact = ({ fact, change, cle }: FactCorrection) =>
  lit(client.PATCH('/api/v1/assistant/faits/{id}', { params: { path: { id: fact.id }, header: { 'If-Match': `"v${fact.version}"`, 'Idempotency-Key': cle } }, body: change }))

/** Sans clé d'idempotence : un fait oublié n'existe plus, et un `404` (une reprise, ou l'autre l'a oublié avant) dit la même chose. */
export async function forgetFact(id: string): Promise<void> {
  try {
    await litVide(client.DELETE('/api/v1/assistant/faits/{id}', { params: { path: { id } } }))
  } catch (error) {
    if (!estRefus(error, 404, 'fait_introuvable')) throw error
  }
}
