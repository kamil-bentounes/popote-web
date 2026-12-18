// « Aide et bugs » (spec « Foyer et réglages », § 10 à § 10.2). Ne sont pas dans la spec (choix par défaut, révisables) : « Continuer »,
// les phrases des refus du texte, de l'image et d'un mot, les libellés des champs, la phrase d'un signalement parti sans son image,
// « Revenir à l'aide », la phrase de « Une question » quand Popote se repose, et tout le détail d'un signalement hors « Ajouter un mot ».
export const help = {
  tiles: 'Comment je t’aide',
  question: 'Une question',
  questionResting: 'Je me repose\u202f: pose ta question à mon retour.',
  report: 'Signaler un bug',

  tell: {
    title: 'Mince\u202f! Raconte-moi.',
    question: 'Qu’est-ce qui s’est passé\u202f?',
    label: 'Ce qui s’est passé',
    tooShort: 'Dis-m’en un peu plus\u202f: 5 caractères au moins.',
    tooLong: 'C’est un peu long\u202f: 1 000 caractères au plus.',
    next: 'Continuer',
  },

  recap: {
    title: 'Voilà ce que j’envoie',
    to: 'à celui qui répare Popote seulement\u202f:',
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
    dailyQuota: {
      title: 'C’est noté pour aujourd’hui.',
      text: 'Reviens demain.',
      // Seulement quand un signalement est encore en cours : sans lui, ajouter un mot n'est pas possible.
      withOpen: 'Reviens demain, ou ajoute un mot à un signalement en cours.',
    },
    tooManyOpen: { title: 'Tu as déjà cinq signalements en cours.', text: 'Ajoute un mot à l’un d’eux, ou attends qu’il soit traité.' },
  },
  /** Le serveur traite encore le même envoi : il est peut-être parti, et le rejouer ne fait pas de doublon. */
  unsure: { title: 'Pas sûr qu’il soit parti.', text: 'Appuie de nouveau sur «\u202fEnvoyer\u202f»\u202f: il ne partira pas deux fois.' },

  sent: {
    stamp: 'Envoyé',
    title: 'Merci\u202f!',
    text: 'Je te dis quand c’est réparé.',
    withoutImage: 'Ton signalement est parti, mais pas ton image\u202f: le serveur ne l’a pas acceptée.',
    back: 'Revenir à l’aide',
  },

  mine: {
    title: 'Mes signalements',
    empty: { title: 'Aucun bug signalé.', text: 'Tant mieux\u202f!' },
    states: { received: 'reçu', seen: 'vu', fixed: 'réparé', closed: 'fermé' },
    today: (state: string) => `${state}, aujourd’hui`,
    on: (state: string, day: string) => `${state} le ${day}`,
    textErased: (phrase: string) => `${phrase}, texte effacé`,
    readFailed: 'Je n’arrive pas à lire tes signalements.',
    older: 'Voir les plus anciens',
  },

  detail: {
    title: 'Mon signalement',
    words: 'Les mots',
    you: 'Toi',
    owner: 'Celui qui répare Popote',
    wordErased: 'mot effacé',
    textErased: 'Texte effacé, 90 jours après la clôture.',
    imageAlt: 'L’image que tu as jointe',
    // Pas dans la spec, à confirmer : l'image qui ne se charge pas est au moins dite, comme au récapitulatif.
    imageAttached: 'jointe',
    add: 'Ajouter un mot',
    wordLabel: 'Ton mot',
    wordEmpty: 'Écris ton mot avant de l’ajouter.',
    wordTooLong: 'C’est un peu long\u202f: 1 000 caractères au plus.',
    added: 'Ton mot est ajouté.',
    final: 'Réparé ou fermé, c’est définitif\u202f: si le bug revient, fais un nouveau signalement.',
    refused: {
      closed: 'Ce signalement vient d’être réparé ou fermé\u202f: si le bug revient, fais un nouveau signalement.',
      tooManyWords: 'Vingt mots, c’est le maximum pour un signalement.',
    },
  },
} as const
