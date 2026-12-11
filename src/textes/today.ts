// Textes du parcours « Aujourd'hui » (spec `2026-11-13-parcours-aujourdhui-design.md`), au mot près.
export const today = {
  talkBar: {
    /** § 4.6 : le texte de la barre, qui la nomme aussi (le nom accessible contient ce qu'on lit). */
    prompt: 'Parle-moi, ou écris',
    /** Le micro de la barre : le nom du micro du prototype. */
    microphone: 'Parler',
  },
  /** La feuille d'attente que la barre et le micro ouvrent tant que la feuille de Popote et le mode vocal n'existent pas (plan, H1). */
  soon: {
    title: 'Bientôt',
    text: 'Popote apprend à t’écouter : ce sera là très vite.',
    close: 'Fermer',
  },
} as const
