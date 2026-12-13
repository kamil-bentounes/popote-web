// « Aide et bugs » (spec « Foyer et réglages », § 10 et § 10.1). Ne sont pas dans la spec (choix par défaut, révisables) : ce que dit la
// feuille de « Une question » tant que Popote ne répond pas, « Continuer », les phrases des refus du texte et de l'image, le libellé du
// champ, la phrase d'un signalement parti sans son image et « Revenir à l'aide ».
export const help = {
  tiles: 'Comment je t’aide',
  question: 'Une question',
  // « Une question » ouvrira la feuille de Popote, qui répondra sur l'appli : en attendant, la feuille « Bientôt ».
  questionSoon: 'Bientôt, tu pourras me poser tes questions sur l’appli, et je te mènerai au bon écran.',
  report: 'Signaler un bug',

  tell: {
    title: 'Mince ! Raconte-moi.',
    question: 'Qu’est-ce qui s’est passé ?',
    label: 'Ce qui s’est passé',
    tooShort: 'Dis-m’en un peu plus : 5 caractères au moins.',
    tooLong: 'C’est un peu long : 1 000 caractères au plus.',
    next: 'Continuer',
  },

  recap: {
    title: 'Voilà ce que j’envoie',
    to: 'à celui qui répare Popote seulement :',
    ticket: 'Signalement',
    said: 'Ce que tu as dit',
    screen: 'L’écran',
    device: 'Ton appareil',
    thisDevice: 'Celui-ci',
    version: 'La version',
    errors: 'Les dernières erreurs',
    noErrors: 'aucune',
    image: 'Une image',
    attach: 'Joindre une image de ton écran',
    imageWarning: 'Une capture peut montrer tes repas ou ton budget.',
    imageAlt: 'L’image que tu joins',
    removeImage: 'Retirer l’image',
    imageRefused: {
      count: 'Une seule image à la fois.',
      type: 'Une image JPEG ou PNG seulement.',
      size: 'Cette image dépasse 2 Mo.',
    },
    onlyWhat: 'Ne part que ce que tu écris ou joins.',
    noAdditions: 'L’appli n’y ajoute ni budget, ni repas.',
    ownTools: 'Celui qui répare Popote le lit avec ses propres outils.',
    send: 'Envoyer',
    edit: 'Modifier',
  },

  refused: {
    dailyQuota: { title: 'C’est noté pour aujourd’hui.', text: 'Reviens demain, ou ajoute un mot à un signalement en cours.' },
    tooManyOpen: { title: 'Tu as déjà cinq signalements en cours.', text: 'Ajoute un mot à l’un d’eux, ou attends qu’il soit traité.' },
  },

  sent: {
    stamp: 'Envoyé',
    title: 'Merci !',
    text: 'Je te dis quand c’est réparé.',
    withoutImage: 'Ton signalement est parti, mais pas ton image : le serveur ne l’a pas acceptée.',
    back: 'Revenir à l’aide',
  },
} as const
