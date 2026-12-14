import { useQuery, useQueryClient, useSuspenseQuery, type UseQueryResult } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useId, useRef } from 'react'
import { nouvelleCle } from '../../api/idempotence'
import { assistantLimitOptions, type AssistantLimit } from '../../api/ressources/assistant-limit'
import { useFoyer } from '../../api/ressources/foyer'
import { useMoi } from '../../api/ressources/moi'
import { preferencesOptions, useSpeakRepliesWrite } from '../../api/ressources/preferences'
import { phraseDErreur } from '../../etats/phrase-erreur'
import { etats } from '../../textes/etats'
import { settings } from '../../textes/settings'
import { Bubble } from '../../ui/Bubble'
import { Button } from '../../ui/Button'
import { Gauge, type GaugeProps } from '../../ui/Gauge'
import { Pot } from '../../ui/Pot'
import { Screen } from '../../ui/Screen'
import { Switch } from '../../ui/Switch'
import { SUBJECT_SCREEN } from '../SettingsSubject'
import { hasDeviceVoice, sayWithDeviceVoice } from './deviceVoice'
import { parisDayOfMonth, parisTime, usageLevel, type UsageLevel } from './usage'

const textes = settings.popote.voice
const usage = settings.popote.usage

/**
 * « Popote et moi » (spec § 9) : ce qu'on lui a demandé, sa voix et « Ce que je sais de toi ». « Mains libres en cuisine » reste masqué
 * tant que l'essai sur de vrais téléphones n'a pas réussi (« Cuisiner », K-C6).
 */
export function PopoteScreen() {
  const { data: me } = useMoi()
  const { data: preferences } = useSuspenseQuery(preferencesOptions)
  const { data: household } = useFoyer()
  const limit = useQuery(assistantLimitOptions)
  return (
    <Screen className={SUBJECT_SCREEN}>
      <h1 className="titre text-titre-m">{settings.cards.popote}</h1>
      <div className="flex items-start gap-2">
        <Pot etat={limit.data?.mode === 'rest' ? 'sommeil' : 'repos'} className="size-21 shrink-0" />
        <PopoteBubble limit={limit.data} />
      </div>
      <UsageCard limit={limit} shared={household.members.length > 1} />
      <VoiceCard speaksReplies={preferences.person.speak_replies} name={me.display_name} />
      <KnowledgeCard />
    </Screen>
  )
}

/** Au repos, Popote dit ce qui l'arrête et quand elle revient (§ 9.1) ; tant qu'elle répond, même d'un maillon plus léger, elle montre son compteur. */
function PopoteBubble({ limit }: { limit: AssistantLimit | undefined }) {
  if (limit?.mode !== 'rest') {
    return (
      <Bubble data-testid="bulle-popote" className="min-w-0 flex-auto text-texte">
        <strong>{usage.bubble}</strong>
      </Bubble>
    )
  }
  const cause = limit.cause === 'day' || limit.cause === 'month' ? limit.cause : 'other'
  const back = limit.back_at === null || cause === 'other' ? null : backPhrase(cause, limit.back_at, true)
  return (
    <Bubble data-testid="bulle-popote" className="min-w-0 flex-auto text-texte">
      <strong>{usage.resting[cause]}</strong> {usage.resting.after}
      {back !== null && ` ${back}`}
    </Bubble>
  )
}

/** Le compteur du foyer, tel que l'API le rend : un reste qu'elle ne compte pas (`null`) n'est pas montré, et aucun plafond n'est écrit. */
function UsageCard({ limit, shared }: { limit: UseQueryResult<AssistantLimit>; shared: boolean }) {
  const headingId = useId()
  const counted = limit.data !== undefined && (limit.data.remaining_day_pct !== null || limit.data.remaining_month_pct !== null)
  return (
    <section aria-labelledby={headingId} aria-busy={limit.isPending} className="bloc flex flex-col gap-2.5 px-3 pt-2.5 pb-3">
      <h2 id={headingId} className="titre text-titre-s">
        {usage.title}
      </h2>
      {limit.isError ? (
        <>
          <p role="alert" className="text-erreur">
            {usage.readFailed}
          </p>
          <Button variant="blanc" size="petit" className="self-start" busy={limit.isFetching} onClick={() => void limit.refetch()}>
            {etats.reessayer}
          </Button>
        </>
      ) : limit.data === undefined ? null : counted ? (
        <>
          {limit.data.remaining_day_pct !== null && (
            <UsageWindow period="day" remaining={limit.data.remaining_day_pct} backAt={limit.data.day_back_at} warnBelow={limit.data.warn_below_pct} />
          )}
          {limit.data.remaining_month_pct !== null && (
            <UsageWindow period="month" remaining={limit.data.remaining_month_pct} backAt={limit.data.month_back_at} warnBelow={limit.data.warn_below_pct} />
          )}
          <p className="text-note text-gris">{shared ? usage.shared : usage.alone}</p>
        </>
      ) : (
        <p>{usage.uncounted}</p>
      )}
    </section>
  )
}

/** Le retour d'une fenêtre, lu à Paris : « Je reviens à 6 h. » quand le jour est plein, « Ça repart à 6 h. » avant, « Ça repart le 1er. » pour le mois. */
function backPhrase(period: 'day' | 'month', instant: string, full: boolean): string {
  if (period === 'month') return usage.monthBack(parisDayOfMonth(instant))
  return (full ? usage.dayBack.full : usage.dayBack.open)(parisTime(instant))
}

const TONE_OF = { ok: 'ciel', warn: 'jaune', full: 'rose' } as const satisfies Record<UsageLevel, GaugeProps['tone']>

/** Une fenêtre du compteur : son reste écrit (la couleur n'est jamais le seul signe), sa jauge, qui se remplit de ce qui est pris, et son retour. */
function UsageWindow({ period, remaining, backAt, warnBelow }: { period: 'day' | 'month'; remaining: number; backAt: string | null; warnBelow: number | null }) {
  const level = usageLevel(remaining, warnBelow)
  const back = backAt === null ? null : backPhrase(period, backAt, level === 'full')
  return (
    <div className="flex flex-col gap-1">
      <p className="flex flex-wrap items-baseline justify-between gap-x-2">
        <span className="font-extrabold">{usage[period]}</span>
        <span>{level === 'full' ? usage.reached[period] : usage.remaining(remaining)}</span>
      </p>
      <Gauge name={usage.used[period]} value={100 - remaining} tone={TONE_OF[level]} />
      {back !== null && <p className="text-note text-gris">{back}</p>}
    </div>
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
