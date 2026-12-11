import type { Phrase } from '../textes/budget'

/** Une phrase du catalogue et son morceau en gras (« **Tout est rangé.** 299 € pour finir novembre. »). */
export function StrongPhrase({ phrase }: { phrase: Phrase }) {
  return (
    <>
      {phrase.before}
      <strong>{phrase.strong}</strong>
      {phrase.after}
    </>
  )
}
