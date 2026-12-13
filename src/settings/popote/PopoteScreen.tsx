import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useId, useRef } from 'react'
import { nouvelleCle } from '../../api/idempotence'
import { useMoi } from '../../api/ressources/moi'
import { preferencesOptions, useSpeakRepliesWrite } from '../../api/ressources/preferences'
import { phraseDErreur } from '../../etats/phrase-erreur'
import { settings } from '../../textes/settings'
import { Button } from '../../ui/Button'
import { Pot } from '../../ui/Pot'
import { Screen } from '../../ui/Screen'
import { Switch } from '../../ui/Switch'
import { SUBJECT_SCREEN } from '../SettingsSubject'
import { hasDeviceVoice, sayWithDeviceVoice } from './deviceVoice'

const textes = settings.popote.voice

/**
 * « Popote et moi » (spec § 9) : sa voix et « Ce que je sais de toi ». Le compteur de ce qu'on lui a demandé attend l'API (R7) ;
 * « Mains libres en cuisine » reste masqué tant que l'essai sur de vrais téléphones n'a pas réussi (« Cuisiner », K-C6).
 */
export function PopoteScreen() {
  const { data: me } = useMoi()
  const { data: preferences } = useSuspenseQuery(preferencesOptions)
  return (
    <Screen className={SUBJECT_SCREEN}>
      <h1 className="titre text-titre-m">{settings.cards.popote}</h1>
      <Pot etat="repos" className="size-21 shrink-0" />
      <VoiceCard speaksReplies={preferences.person.speak_replies} name={me.display_name} />
      <KnowledgeCard />
    </Screen>
  )
}

function KnowledgeCard() {
  const headingId = useId()
  return (
    <section aria-labelledby={headingId} className="bloc flex flex-wrap items-center justify-between gap-2 px-3 pt-2.5 pb-3">
      <h2 id={headingId} className="titre text-titre-s">
        {settings.popote.knowledge.title}
      </h2>
      <Link to="/reglages/popote/savoir" className="bouton bouton--blanc bouton--petit">
        {settings.popote.knowledge.see}
      </Link>
    </section>
  )
}

/** « Ma voix » : « Popote parle », réglage de la personne qui ne bascule qu'à la réponse de l'API, et « Écouter » sur cet appareil. */
function VoiceCard({ speaksReplies, name }: { speaksReplies: boolean; name: string | null }) {
  const headingId = useId()
  const queryClient = useQueryClient()
  const write = useSpeakRepliesWrite()
  // L'état de l'écriture n'est vu qu'au rendu suivant : deux appuis dans le même instant liraient tous deux « rien ne part ».
  const attempt = useRef<AbortController>(undefined)
  const speaks = hasDeviceVoice()

  const toggle = (enabled: boolean) => {
    if (attempt.current !== undefined) return
    const controller = new AbortController()
    attempt.current = controller
    write.mutate(
      { enabled, cle: nouvelleCle(), signal: controller.signal },
      {
        onSettled: () => {
          if (attempt.current === controller) attempt.current = undefined
        },
      },
    )
  }

  // L'API a pu écrire avant l'abandon : l'écran relit ce qu'elle garde.
  const cancel = () => {
    attempt.current?.abort()
    attempt.current = undefined
    write.reset()
    void queryClient.invalidateQueries({ queryKey: preferencesOptions.queryKey })
  }

  return (
    <section aria-labelledby={headingId} className="bloc flex flex-col px-3 pt-2.5 pb-3">
      <h2 id={headingId} className="titre text-titre-s">
        {textes.title}
      </h2>
      <Switch
        label={textes.speaks}
        description={speaks ? undefined : textes.unavailable}
        checked={speaksReplies}
        pending={write.isPending}
        disabled={!speaks}
        onToggle={toggle}
        onCancel={cancel}
        action={
          speaks && (
            <Button variant="blanc" size="petit" onClick={() => void sayWithDeviceVoice(textes.hello(name))}>
              {textes.listen}
            </Button>
          )
        }
      />
      {write.isError && (
        <p role="alert" className="text-note text-erreur">
          {phraseDErreur(write.error).phrase}
        </p>
      )}
    </section>
  )
}
