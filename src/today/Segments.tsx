import type { Segment } from '../api/ressources/assistant'

/** Le texte que Popote compose, segment par segment : le gras est seul mis en valeur, rien n'est interprété. */
export function Segments({ segments }: { segments: Segment[] }) {
  return segments.map((segment, index) =>
    // oxlint-disable-next-line react/no-array-index-key -- les segments d'un message ne bougent pas
    segment.t === 'gras' ? <strong key={index}>{segment.v}</strong> : <span key={index}>{segment.v}</span>,
  )
}
