import { Link, useMatch } from '@tanstack/react-router'
import { useEffect, useRef, type ReactNode, type Ref } from 'react'
import { TropDeDemandes } from '../api/erreurs'
import { trackError } from '../error-tracking/report'
import { screenCode } from '../settings/help/screen-code'
import { etats } from '../textes/etats'
import { useHidesTalkBar } from '../today/talk-bar-visibility'
import { Button } from '../ui/Button'
import { CadreEtat } from './CadreEtat'
import { phraseDErreur } from './phrase-erreur'
import { TropDeDemandes as EcranLimite } from './TropDeDemandes'
import { useEnVeille } from './useEnVeille'

interface ContenuProps {
  erreur: unknown
  reessayer: () => void
  /** Le lien de retour : un `<Link>` du routeur dans l'appli, un simple geste au banc (qui n'a pas de routeur). */
  retour: ReactNode
  /** « Signaler » : un `<Link>` dans l'appli, quand le parcours peut s'ouvrir ; absent au banc. */
  signaler?: ReactNode
  className?: string
  /** Le titre, focalisable par le code : l'écran d'une route y pose le focus qu'il trouve perdu. */
  titre?: Ref<HTMLHeadingElement>
}

/**
 * Ce que l'on voit d'une erreur : la marmite inquiète, puis un bloc dont le titre et la phrase forment l'alerte (la SEULE région annoncée
 * de l'écran : la marmite est décorative, sans `annonce`), la référence à communiquer, et les deux gestes, hors de l'alerte (ils ne
 * s'annoncent pas avec elle). La phrase vient du catalogue (`phraseDErreur`), jamais de l'erreur. Ni Motion ni `Enter` : la frontière
 * d'erreur ne doit rien exiger de ce qui a peut-être justement échoué, ni un fournisseur de mouvement absent.
 */
export function ContenuErreur({ erreur, reessayer, retour, signaler, className, titre }: ContenuProps) {
  const { phrase, aide, rejouable, reference } = phraseDErreur(erreur)
  return (
    <CadreEtat marmite="inquiet" className={className}>
      <div role="alert">
        <h1 ref={titre} tabIndex={-1} className="titre text-titre-s outline-none">
          {etats.erreurTitre}
        </h1>
        <p className="mt-2">{phrase}</p>
        {aide !== null && <p className="mt-2 text-note texte-doux">{aide}</p>}
        {reference !== undefined && (
          <p className="mt-2 text-note texte-doux">
            {etats.reference} <span className="block break-all">{reference}</span>
          </p>
        )}
      </div>
      <div className="mt-5 flex flex-col items-center gap-3">
        {rejouable && <Button onClick={reessayer}>{etats.reessayer}</Button>}
        {retour}
        {signaler}
      </div>
    </CadreEtat>
  )
}

/**
 * L'écran d'erreur d'une route, dans la coque. Journalise UNE fois, avec la référence seulement (ni message, ni pile, ni détail : la
 * pile et l'erreur d'origine sont déjà dans le journal du routeur et de React, et l'API a gardé la sienne, reliée par la référence), et
 * la signale au suivi des erreurs, qui ne garde que ce qui ne dit rien de la personne (`src/error-tracking/`).
 * Pendant l'écran de réveil la coque est inerte : une alerte insérée là-dessous ne serait jamais annoncée (rien ne s'émet quand
 * `inert` tombe). L'écran attend donc la fermeture de l'écran de réveil, et pose alors son alerte, qui s'annonce. La barre « Parle-moi »
 * n'a rien à faire sous une panne : l'écran la cache. À la racine, l'écran remplace toute la coque : le lien touché a disparu, et le focus
 * avec lui ; il va au titre, comme à toute arrivée. Dans la coque, le changement de chemin s'en charge, et un focus encore posé ailleurs
 * y reste.
 */
export function ErreurEcran({ erreur, reessayer }: { erreur: unknown; reessayer: () => void }) {
  useHidesTalkBar()
  const { reference } = phraseDErreur(erreur)
  const enVeille = useEnVeille()
  const signaler = useLienSignaler()
  // Un tableau d'un élément : `undefined` (un `throw undefined`) est une erreur comme une autre, qu'une simple comparaison ne distinguerait pas de « rien journalisé ».
  const journalisee = useRef<readonly [unknown] | null>(null)
  useEffect(() => {
    // Le mode strict joue l'effet deux fois : une seule ligne par erreur.
    if (journalisee.current !== null && Object.is(journalisee.current[0], erreur)) return
    journalisee.current = [erreur]
    console.error('erreur de route :', reference ?? 'sans référence')
    trackError(erreur, { mechanism: 'error-screen', reference })
  }, [erreur, reference])
  const titre = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (!enVeille && (document.activeElement === null || document.activeElement === document.body)) titre.current?.focus()
  }, [enVeille])
  if (enVeille) return null
  const retour = <Link to="/" className="lien">{etats.retourAccueil}</Link>
  // Une limite n'est pas une panne : son écran a ses phrases et son décompte (`limite.ts`), et « Réessayer » attend la fin de l'attente.
  if (erreur instanceof TropDeDemandes) return <EcranLimite secondes={erreur.retryApresS} cle={erreur} reessayer={reessayer} retour={retour} />
  return <ContenuErreur erreur={erreur} reessayer={reessayer} retour={retour} signaler={signaler} titre={titre} />
}

/**
 * « Signaler » depuis l'écran en panne (spec « Foyer et réglages », § 10.1) : le parcours reçoit le code de l'écran, et joint seul le numéro
 * de l'erreur. Seulement sous une session lue : sans elle (la porte des écrans connectés elle-même en échec), le parcours ne s'ouvrirait pas.
 */
function useLienSignaler() {
  const sessionLue = useMatch({ from: '/_connecte', shouldThrow: false })?.status === 'success'
  const code = screenCode(useMatch({ strict: false }).fullPath)
  if (!sessionLue) return undefined
  return (
    <Link to="/reglages/aide/bug" search={{ ecran: code }} className="lien">
      {etats.signaler}
    </Link>
  )
}
