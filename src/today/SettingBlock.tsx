import { useNavigate } from '@tanstack/react-router'
import type { Block } from '../api/ressources/assistant'
import { StrongPhrase } from '../budget/StrongPhrase'
import { today as texts } from '../textes/today'
import { Button } from '../ui/Button'
import { Segments } from './Segments'
import { effectOf, readSetting, type Setting } from './setting'
import { useBlockActions } from './useBlockActions'

const words = texts.popote.setting

/**
 * Un réglage que Popote propose (spec Foyer § 9.4) : ce qui change, tel que le serveur l'a écrit, avec « Valider » et « Modifier ».
 * Il ne s'applique qu'au toucher de « Valider » ; « Modifier » mène à l'écran du réglage, sans rien écrire (`onGo` : la feuille se
 * ferme). Une charge illisible n'est pas montrée, pour ne jamais faire valider un réglage que la personne n'a pas lu.
 */
export function SettingBlock({ threadId, block, onGo }: { threadId: string; block: Block; onGo?: () => void }) {
  const setting = readSetting(block.content)
  return (
    <div data-block className="flex flex-col gap-2.5">
      {setting === null ? (
        <p>
          <StrongPhrase phrase={texts.popote.recap.unreadable} />
        </p>
      ) : (
        <ReadableSetting threadId={threadId} block={block} setting={setting} onGo={onGo} />
      )}
    </div>
  )
}

function ReadableSetting({ threadId, block, setting, onGo }: { threadId: string; block: Block; setting: Setting; onGo?: () => void }) {
  const { screen, written } = effectOf(setting.kind)
  const { validate, busy, notice, lost } = useBlockActions(threadId, block, { written })
  const navigate = useNavigate()
  const pending = block.state === 'pending' && !lost

  function modify() {
    onGo?.()
    void navigate({ to: screen })
  }

  return (
    <>
      <p>
        <Segments segments={setting.summary} />
      </p>
      {notice !== null && (
        <p>
          <StrongPhrase phrase={notice} />
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="petit" busy={busy} disabled={!pending || !block.can_validate} onClick={() => validate(block)}>
          {words.validate}
        </Button>
        {pending && (
          <Button size="petit" variant="blanc" pause={busy} onClick={modify}>
            {words.modify}
          </Button>
        )}
      </div>
    </>
  )
}
