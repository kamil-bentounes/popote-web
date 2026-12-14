import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { BlockRefused, modifyBlock, todayThreadOptions, validateBlock, type Asker, type Block, type BlockRefusal, type LineCorrection, type Thread } from '../api/ressources/assistant'
import { todayOptions } from '../api/ressources/today'
import { delaiDeReprise, reessaie } from '../api/reprises'
import type { Phrase } from '../textes/budget'
import { today as texts } from '../textes/today'
import type { Meal } from './recap'

const words = texts.popote.recap
const THREAD = todayThreadOptions.queryKey

const REFUSED: Record<BlockRefusal, Phrase> = {
  bloc_version_perimee: words.refused.changed,
  moment_change: words.refused.changed,
  bloc_incomplet: words.refused.changed,
  bloc_deja_traite: words.refused.done,
  bloc_expire: words.refused.gone,
  bloc_introuvable: words.refused.gone,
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
 * Valider ou corriger un récapitulatif (spec § 5.7, § 6). Une écriture à la fois. Rien n'est écrit sans « Tout valider » ; la
 * validation se rejoue sans risque (la version vue la rend idempotente), une correction jamais : rejouée, elle viserait une version
 * déjà dépassée. Un refus montre le bloc tel que le serveur le tient, et dit pourquoi ; un bloc introuvable n'agit plus.
 * `onValidation` apprend l'issue d'une validation : `true` une fois le bloc validé montré.
 */
export function useRecap(
  threadId: string,
  shown: Block,
  { asker = 'app', onValidation }: { asker?: Asker; onValidation?: (validated: boolean) => void } = {},
) {
  const queryClient = useQueryClient()
  const [notice, setNotice] = useState<Phrase | null>(null)
  const [lost, setLost] = useState(false)
  const sending = useRef(false)

  // Une écriture aboutie ne rend la main qu'une fois le bloc à jour montré : un second appui viserait sinon la version d'avant.
  useEffect(() => {
    sending.current = false
  }, [shown.version, shown.state])

  async function show(block: Block) {
    await queryClient.cancelQueries({ queryKey: THREAD })
    queryClient.setQueryData(THREAD, (thread) => thread && withBlock(thread, block))
  }

  function refused(error: Error) {
    sending.current = false
    if (!(error instanceof BlockRefused)) {
      setNotice(words.failed)
      return
    }
    setNotice(REFUSED[error.refusal])
    if (error.block === null) setLost(true)
    else void show(error.block)
  }

  const validation = useMutation<Block, Error, Block>({
    mutationFn: (block) => validateBlock(threadId, block, asker),
    retry: reessaie,
    retryDelay: delaiDeReprise,
    onSuccess: async (validated) => {
      await show(validated)
      // La conclusion de Popote vient dans le fil, et l'accueil a de nouvelles jauges.
      void queryClient.invalidateQueries({ queryKey: THREAD })
      void queryClient.invalidateQueries({ queryKey: todayOptions.queryKey })
      onValidation?.(true)
    },
    onError: (error) => {
      refused(error)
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
    validate: (block: Block) => {
      if (start()) validation.mutate(block)
    },
    modify: (block: Block, correction: Correction) => {
      if (start()) modification.mutate({ block, correction })
    },
    busy: validation.isPending || modification.isPending,
    notice,
    lost,
  }
}
