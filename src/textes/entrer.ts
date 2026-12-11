// Les phrases de la porte, du code et de l'empreinte (spec « Entrer », § 4.1 à § 4.3), au mot près. Les états communs (réseau, `5xx`, session
// expirée, `429` hors de ces deux écrans) ne sont PAS redits ici : leur source est la fondation (`etats.ts`, `limite.ts`, `session.ts`).
export const entrer = {
  titrePorte: 'Entrer · Popote',
  titreCode: 'Ton code · Popote',
  titreCle: 'Ton empreinte · Popote',
  marque: 'Popote',
  accroche: ['On cuisine une fois.', 'On se régale toute la semaine.'],
  entrer: 'Entrer',

  email: 'Ton e-mail',
  emailExemple: 'toi@exemple.fr',
  emailMalForme: 'Il manque quelque chose dans cette adresse.',
  continuer: 'Continuer',
  sansMotDePasse: 'Pas de mot de passe. Je t’envoie un code.',

  retourBulle: 'Re-bonjour !',
  retourTitre: 'Content de te revoir',
  retourTexte: 'Entre avec ton empreinte, ou reçois un code.',
  entrerAvecEmpreinte: 'Entrer avec mon empreinte',
  recevoirUnCodeParMail: 'Recevoir un code par mail',
  /** L'empreinte annulée ou refusée : la marmite le dit, sans alerte. */
  empreintePasGrave: 'Pas grave. Réessaie, ou reçois un code.',

  codeTitre: 'Regarde tes mails',
  codeRetour: 'Retour',
  codeLibelle: 'Code à 6 chiffres',
  /** Sous le titre : l'adresse est mise en gras par l'écran, qui coupe la phrase autour. */
  codePartDebut: 'Un code à 6 chiffres part vers ',
  codePartFin: '.',
  codeDuree: 'Il marche 10 minutes.',
  codeJuste: 'C’est le bon !',
  codeRefuse: 'Ce code ne marche pas (faux ou expiré).',
  nouveauCode: 'Recevoir un nouveau code',
  nouveauCodeDans: (secondes: number) => `Nouveau code dans ${secondes} s`,
  nouveauCodeParti: 'Un nouveau code part vers ton adresse. Il marche 10 minutes.',

  /** `duree` vient de `dureeLisible` (« 15 minutes »). */
  tropDeDemandes: (duree: string) => `Trop de demandes. Réessaie dans ${duree}.`,
  pause: (duree: string) => `Trop de demandes. On fait une pause de ${duree}.`,
  nouveauCodePossible: (decompte: string) => `Nouveau code possible dans ${decompte}`,

  cleTitre: ['La prochaine fois,', 'ton doigt suffit'],
  cleTexteTelephone: 'Sur ce téléphone, tu entres avec ton empreinte ou ton visage. Sans code.',
  // La spec (§ 4.3) ne donne que le passage propre au PC : « ton empreinte, ton visage ou le code de ton ordinateur ». Phrase à confirmer.
  cleTextePc: 'Sur cet ordinateur, tu entres avec ton empreinte, ton visage ou le code de ton ordinateur.',
  activer: 'Activer',
  poseTonDoigt: 'Pose ton doigt…',
  cleActivee: 'C’est activé !',
  plusTard: 'Plus tard',
} as const
