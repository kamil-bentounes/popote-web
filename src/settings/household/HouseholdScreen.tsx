import { useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useId, useRef, useState } from 'react'
import { householdOptions, type ColorSlot, type Household, type HouseholdMember } from '../../api/ressources/household-settings'
import { useMoi } from '../../api/ressources/moi'
import { composants } from '../../textes/composants'
import { settings } from '../../textes/settings'
import { Avatar } from '../../ui/Avatar'
import { memberTone } from '../../ui/memberTone'
import { Bubble } from '../../ui/Bubble'
import { Button } from '../../ui/Button'
import { Pencil } from '../../ui/icones'
import { Pot } from '../../ui/Pot'
import { Screen } from '../../ui/Screen'
import { SUBJECT_SCREEN } from '../SettingsSubject'
import { ColorPalette } from './ColorPalette'
import { currentName } from './name'
import { NameEditor } from './NameEditor'
import { useMemberColor } from './useMemberColor'
import { useRename } from './useRename'

const textes = settings.ourHousehold

/** Ce que dit la bulle : une phrase, parfois précédée de l'essentiel, en gras. */
type Speech = { strong?: string; after: string }

const initial = (name: string) => (Array.from(name)[0] ?? '').toLocaleUpperCase('fr')

/**
 * « Notre foyer » (spec § 8) : le nom du foyer, la couleur de chacun, l'invitation et le départ. Le nom et les couleurs ne changent qu'à
 * la réponse de l'API ; quand l'autre est passé avant (`412`, `409`), l'écran relit le foyer et le dit.
 */
export function HouseholdScreen() {
  const { data: household } = useSuspenseQuery(householdOptions)
  const { data: me } = useMoi()
  const myName = me.display_name ?? me.email ?? ''
  const nameOf = (member: HouseholdMember) => member.first_name ?? (member.is_me ? myName : settings.unnamed)
  const rename = useRename(household.name_version)
  const color = useMemberColor()
  const [speech, setSpeech] = useState<Speech>()
  const [editing, setEditing] = useState(false)
  const [palette, setPalette] = useState<string>()
  const avatarButtons = useRef(new Map<string, HTMLButtonElement>())
  // Le crayon n'existe pas pendant que le champ est ouvert : le focus lui revient quand il réapparaît.
  const focusPencil = useRef(false)
  const noteId = useId()
  const complete = household.members.length >= household.seats

  const closeEditor = () => {
    focusPencil.current = true
    setEditing(false)
  }

  const renameOutcome = {
    onRenamed: (customName: string | null) => {
      setSpeech({ after: textes.renamed(currentName({ ...household, custom_name: customName }, myName)) })
      closeEditor()
    },
    onStale: () => {
      setSpeech(textes.staleName)
      closeEditor()
    },
  }

  const colorOutcome = (member: HouseholdMember) => (slot: ColorSlot) => ({
    onChosen: () => {
      setSpeech({ after: member.is_me ? textes.color.done.mine : textes.color.done.theirs })
      setPalette(undefined)
      avatarButtons.current.get(member.id)?.focus()
    },
    onTaken: (fresh: Household | undefined) => {
      const members = fresh?.members ?? household.members
      const holder = members.find((other) => other.id !== member.id && other.color_slot === slot) ?? members.find((other) => other.id !== member.id)
      const strong = holder?.is_me ? textes.color.taken.mine : textes.color.taken.strong(holder === undefined ? settings.unnamed : nameOf(holder))
      setSpeech({ strong, after: textes.color.taken.after })
    },
    onChanged: () => {
      setSpeech({ strong: member.is_me ? textes.color.changed.mine : textes.color.changed.theirs(nameOf(member)), after: textes.color.changed.after })
    },
  })

  const waiting = (rename.pending !== undefined && rename.paused) || (color.pending !== undefined && color.paused)
  const said: Speech = waiting ? { after: composants.enAttente } : (speech ?? textes.bubble)
  const opened = household.members.find((member) => member.id === palette)

  return (
    <Screen className={SUBJECT_SCREEN}>
      <h1 className="titre text-titre-m">{settings.cards.household}</h1>
      <div className="flex min-h-23 items-center gap-2">
        <Pot etat="repos" className="size-21 shrink-0" />
        {/* Montée dès l'ouverture avec la phrase d'accueil, qui ne s'annonce pas : chaque phrase qui la remplace, si. */}
        <Bubble announce data-testid="bulle-foyer" className="min-w-0 flex-auto text-texte">
          {said.strong !== undefined && <strong className="block">{said.strong}</strong>} {said.after}
        </Bubble>
      </div>

      {editing ? (
        <NameEditor customName={household.custom_name} rename={rename} outcome={renameOutcome} onClose={closeEditor} />
      ) : (
        <div className="flex items-center gap-2">
          <p data-testid="nom-du-foyer" className="titre min-w-0 text-titre-m break-words">
            {currentName(household, myName)}
          </p>
          <button
            ref={(button) => {
              if (button !== null && focusPencil.current) {
                focusPencil.current = false
                button.focus()
              }
            }}
            type="button"
            aria-label={textes.rename}
            className="bouton bouton--blanc bouton--petit size-11.5 shrink-0 p-0"
            onClick={() => {
              rename.dismiss()
              setEditing(true)
            }}
          >
            <Pencil className="size-5.5" />
          </button>
        </div>
      )}

      <div className="bloc flex justify-center gap-8 px-3 py-3">
        {household.members.map((member) => {
          const name = nameOf(member)
          return (
            <div key={member.id} className="flex min-w-21.5 flex-col items-center gap-1">
              <button
                ref={(button) => {
                  if (button === null) avatarButtons.current.delete(member.id)
                  else avatarButtons.current.set(member.id, button)
                }}
                type="button"
                aria-label={textes.color.open(name)}
                aria-expanded={palette === member.id}
                className="choix-avatar"
                onClick={() => {
                  color.dismiss()
                  setPalette((current) => (current === member.id ? undefined : member.id))
                }}
              >
                <Avatar name={name} letter={initial(name)} tone={memberTone(member.color_slot)} className="size-21.5 text-[40px]" />
              </button>
              <span className="titre max-w-full text-titre-s break-words">{name}</span>
            </div>
          )
        })}
        {!complete && (
          <div className="flex flex-col items-center gap-1">
            <Avatar free aria-hidden="true" className="size-21.5 text-[40px]" />
            <span className="titre text-titre-s text-gris">{textes.freeSeat}</span>
          </div>
        )}
      </div>

      {opened !== undefined && (
        <ColorPalette key={opened.id} member={opened} members={household.members} nameOf={nameOf} color={color} outcomeFor={colorOutcome(opened)} />
      )}

      {complete ? (
        <Button variant="blanc" pause aria-describedby={noteId}>
          {textes.invite}
        </Button>
      ) : (
        <Link to="/foyer" className="bouton" aria-describedby={noteId}>
          {textes.invite}
        </Link>
      )}
      <p id={noteId} className="-mt-1 text-center text-note">
        {complete ? textes.full : textes.alone}
      </p>
      {complete && (
        <Link to="/foyer" className="lien self-center">
          {textes.members}
        </Link>
      )}
      <Link to="/compte/partir" className="lien self-center">
        {complete ? textes.leave : textes.deleteAccount}
      </Link>
      <p className="text-center text-note">
        {textes.firstName.before}
        <Link to="/compte" className="lien inline-flex items-center px-0">
          {textes.firstName.link}
        </Link>
        {textes.firstName.after}
      </p>
    </Screen>
  )
}
