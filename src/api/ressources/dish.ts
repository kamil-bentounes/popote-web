import { queryOptions } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { lit } from '../appel'
import { client } from '../client'
import type { components, paths } from '../fridge-schema'

/*
 * La fiche d'un plat (S8) : le plat et ses parts vivantes, les plus pressées d'abord, chacune avec son jeton et ses gestes permis.
 * La route n'est pas encore dans le contrat épinglé : ses types viennent de `fridge-schema.d.ts`, et ce transtypage disparaît au
 * `contrat:sync` qui l'apporte. D'ici là, elle n'est pas non plus dans `routes-protegees.ts` : une 401 n'ouvre pas « session expirée ».
 */
const dishClient = client as unknown as Client<paths>

export type DishDetail = components['schemas']['DishDetail']
export type DishPortion = components['schemas']['DishPortion']

export const dishOptions = (dishId: string) =>
  queryOptions({
    queryKey: ['dish', dishId],
    queryFn: ({ signal }) => lit(dishClient.GET('/api/v1/dishes/{dish_id}', { params: { path: { dish_id: dishId } }, signal })),
  })
