import type { Phrase } from '../textes/budget'

/** Une phrase du catalogue et son morceau en gras (« **Tout est rangé.** 299 € pour finir novembre. ») ; une phrase sans gras n'en pose pas. */
export function StrongPhrase({ phrase }: { phrase: Phrase }) {
  return (
    <>
      {phrase.before}
      {phrase.strong !== '' && <strong>{phrase.strong}</strong>}
      {phrase.after}
    </>
  )
}
