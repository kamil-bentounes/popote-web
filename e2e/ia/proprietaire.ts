import type { components } from '../../src/api/schema.d.ts'
import { expect } from '../garde.ts'
import type { Server } from './scenarios.ts'

/** Où le propriétaire met Popote : à son plein niveau, en mode réduit (un palier coupé) ou au repos (l'assistant coupé). */
export type AssistantMode = components['schemas']['AssistantLimit']['mode']

/** Les gestes du propriétaire de l'instance qu'un scénario demande (le 11) : sur le banc, le routeur factice les joue. */
export interface Owner {
  /** Rend la main quand la limite relue de Popote est passée dans ce mode. */
  switchAssistant(mode: AssistantMode): Promise<void>
}

// Chaque mode pose les deux réglages de l'instance (`popote-api`, docs/exploitation.md) : il ne dépend pas de celui d'avant.
const SWITCHES: Readonly<Record<AssistantMode, string>> = {
  normal: settings({ enabled: true }, []),
  reduced: settings({ enabled: true }, ['gemini_payant']),
  rest: settings({ enabled: false }, []),
}

const OWNER_SWITCHES_MS = 5 * 60_000

/**
 * Sur l'essai, le propriétaire est au clavier : la passe lui écrit la requête à lancer sur la base de l'essai, puis relit la limite de
 * Popote jusqu'à la voir changer.
 */
export function ownerAtTheKeyboard(server: Server): Owner {
  return {
    async switchAssistant(mode) {
      console.info(`Propriétaire : sur la base de l’essai, lancer\n${SWITCHES[mode]}`)
      await expect
        .poll(async () => (await server.limit()).mode, { message: `la limite relue de Popote passe en mode ${mode}`, timeout: OWNER_SWITCHES_MS, intervals: [5_000] })
        .toBe(mode)
    },
  }
}

function settings(assistant: { enabled: boolean }, cutTiers: string[]) {
  return [
    `update public.instance_setting set value = '${JSON.stringify(assistant)}' where key = 'assistant_actif';`,
    `update public.instance_setting set value = '${JSON.stringify({ tiers: cutTiers })}' where key = 'ia_paliers_coupes';`,
  ].join('\n')
}
