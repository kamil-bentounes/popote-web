import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import {
  BlockRefused,
  modifyBlock,
  todayThreadOptions,
  validateBlock,
  type Asker,
  type Block,
  type BlockAction,
  type BlockRefusal,
  type BlockValidated,
  type LineCorrection,
  type Thread,
} from '../api/ressources/assistant'
import { todayOptions } from '../api/ressources/today'
import { delaiDeReprise, reessaie } from '../api/reprises'
import type { Phrase } from '../textes/budget'
import { today as texts } from '../textes/today'
import type { Meal } from './recap'

const words = texts.popote.recap
const THREAD = todayThreadOptions.queryKey

// La conclusion de Popote (« C'est noté. ») s'écrit sur le serveur juste après la réponse de la validation : le fil se relit à ces
// délais, jusqu'à ce qu'elle y soit.
const CONCLUSION_READS_MS = [0, 400, 1000, 2500]

// `null` : le bloc recomposé dit lui-même pourquoi il ne se valide plus.
const REFUSED: Record<BlockRefusal, Phrase | null> = {
  bloc_version_perimee: words.refused.changed,
  moment_change: words.refused.changed,
  bloc_incomplet: words.refused.changed,
  reglage_change: words.refused.changed,
  couleur_prise: null,
  // Le bloc qui en dit plus le dit par `explain`.
  charges_refusees: words.failed,
  avance_refusee: words.failed,
  bloc_deja_traite: words.refused.done,
  bloc_expire: words.refused.gone,
  bloc_introuvable: words.refused.gone,
}

export interface BlockOptions {
  /** Qui valide : la feuille, ou le mode voix. */
  asker?: Asker
  /** L'issue d'une validation : `true` une fois le bloc validé montré. */
  onValidation?: (validated: boolean) => void
  /** Ce que la validation change, hors du fil et de l'accueil : à relire une fois écrite. */
  written?: readonly QueryKey[]
  /** Ce que le bloc dit d'un refus, quand il en sait plus que son code ; `undefined` : la phrase du code. */
  explain?: (refused: BlockRefused) => Phrase | undefined
}

export interface Correction {
  lines: LineCorrection[]
  meal: Meal | null
}

/** Le fil, ce bloc remplacé par sa version à jour : il reste le bloc en attente tant qu'il attend. */
function withBlock(thread: Thread, block: Block): Thread {
  const replaces = thread.pending_block === null || thread.pending_block.id === block.id
  return {
    ...thread,
    pending_block: replaces ? (block.state === 'pending' ? block : null) : thread.pending_block,
    last_block: thread.last_block?.id === block.id ? block : thread.last_block,
  }
}

/**
 * Valider ou corriger un bloc (spec § 5.7, § 6 ; un réglage, spec Foyer § 9.4). Une écriture à la fois. Rien n'est écrit sans
 * « Valider » ; la validation se rejoue sans risque (la version vue la rend idempotente), une correction jamais : rejouée, elle
 * viserait une version déjà dépassée. Un refus montre le bloc tel que le serveur le tient, et dit pourquoi ; un bloc introuvable
 * n'agit plus.
 */
export function useBlockActions(threadId: string, shown: Block, { asker = 'app', onValidation, written = [], explain }: BlockOptions = {}) {
  const queryClient = useQueryClient()
  const [notice, setNotice] = useState<Phrase | null>(null)
  const [lost, setLost] = useState(false)
  const sending = useRef(false)
  const mounted = useRef(false)
  const frame = useRef<HTMLDivElement>(null)
  // Le bloc qu'une écriture finie va montrer : une fois montré, le focus perdu revient au cadre.
  const landing = useRef<Pick<Block, 'version' | 'state'> | null>(null)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  // Le bouton touché s'est désactivé ou n'est plus là (le bloc validé, la question répondue) : sans cela, le focus tomberait sur la page.
  useEffect(() => {
    const expected = landing.current
    if (expected === null || expected.version !== shown.version || expected.state !== shown.state) return
    landing.current = null
    const active = document.activeElement
    const element = frame.current
    const lost = active === null || active === document.body || !active.isConnected || (element?.contains(active) === true && active.matches(':disabled'))
    if (lost) element?.focus()
  })

  // Une écriture aboutie ne rend la main qu'une fois le bloc à jour montré : un second appui viserait sinon la version d'avant.
  useEffect(() => {
    sending.current = false
  }, [shown.version, shown.state])

  async function show(block: Block) {
    await queryClient.cancelQueries({ queryKey: THREAD })
    landing.current = block
    queryClient.setQueryData(THREAD, (thread) => thread && withBlock(thread, block))
  }

  async function refused(error: Error) {
    sending.current = false
    if (!(error instanceof BlockRefused) || error.block === null) landing.current = shown
    if (!(error instanceof BlockRefused)) {
      setNotice(words.failed)
      return
    }
    setNotice(explain?.(error) ?? REFUSED[error.refusal])
    if (error.block === null) setLost(true)
    else await show(error.block)
  }

  async function readConclusion(messagesBefore: number) {
    for (const wait of CONCLUSION_READS_MS) {
      await new Promise((resolve) => setTimeout(resolve, wait))
      if (!mounted.current) return
      await queryClient.invalidateQueries({ queryKey: THREAD })
      if ((queryClient.getQueryData(THREAD)?.messages.length ?? 0) > messagesBefore) return
    }
  }

  const validation = useMutation<BlockValidated, Error, { block: Block; action: BlockAction; messagesBefore: number }>({
    mutationFn: ({ block, action }) => validateBlock(threadId, block, asker, action),
    retry: reessaie,
    retryDelay: delaiDeReprise,
    onSuccess: async (validated, { messagesBefore }) => {
      await show(validated.block)
      // La conclusion de Popote vient dans le fil, et l'accueil a de nouvelles jauges.
      void readConclusion(messagesBefore)
      void queryClient.invalidateQueries({ queryKey: todayOptions.queryKey })
      for (const queryKey of written) void queryClient.invalidateQueries({ queryKey })
      onValidation?.(true)
    },
    onError: async (error) => {
      await refused(error)
      onValidation?.(false)
    },
  })

  const modification = useMutation<Block, Error, { block: Block; correction: Correction }>({
    mutationFn: ({ block, correction }) => modifyBlock(threadId, block, correction, asker),
    onSuccess: show,
    onError: refused,
  })

  function start() {
    if (sending.current) return false
    sending.current = true
    setNotice(null)
    return true
  }

  return {
    validate: (block: Block, action: BlockAction = 'valider') => {
      if (start()) validation.mutate({ block, action, messagesBefore: queryClient.getQueryData(THREAD)?.messages.length ?? 0 })
    },
    modify: (block: Block, correction: Correction) => {
      if (start()) modification.mutate({ block, correction })
    },
    busy: validation.isPending || modification.isPending,
    /** L'action qui part, le temps de sa réponse. */
    sending: validation.isPending ? validation.variables.action : null,
    /** Ce que la dernière validation a écrit, une fois faite. */
    validated: validation.data ?? null,
    /** Le refus de la dernière validation, tel que le serveur l'a dit. */
    refusal: validation.error instanceof BlockRefused ? validation.error : null,
    notice,
    lost,
    /** Le cadre du bloc (`BlockFrame`), où revient le focus perdu par une écriture. */
    frame,
  }
}
