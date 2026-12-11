// Les phrases des notifications push : proposées par le plan, Kamil les relit et la session design a la main sur le ton.
export const notifications = {
  /** Le repli : une notification dont le message est illisible montre ceci, car WebKit révoque l'abonnement d'un push qui ne montre rien. */
  fallbackTitle: 'Popote',
  fallbackBody: 'Popote a quelque chose à te montrer.',

  pageTitle: 'Notifications · Popote',
  heading: 'Notifications',
  unsupported: 'Ce navigateur ne sait pas envoyer de notifications. Essaie avec Popote installée sur ton téléphone.',
  installFirst: 'Pour recevoir des notifications sur iPhone, ajoute d’abord Popote à ton écran d’accueil.',
  installSteps: [
    'Touche le bouton Partager de Safari.',
    'Choisis « Sur l’écran d’accueil ».',
    'Ouvre Popote avec sa nouvelle icône, puis reviens ici.',
  ],
  unavailable: 'Les notifications ne sont pas encore disponibles.',
  ask: 'Popote peut te prévenir sur cet appareil. Le texte reste général : le détail s’affiche dans l’appli.',
  enable: 'Activer sur cet appareil',
  deniedIos: 'Les notifications sont bloquées pour Popote. Ouvre Réglages > Notifications > Popote et autorise-les.',
  denied: 'Les notifications sont bloquées pour Popote. Autorise-les dans les réglages de ton navigateur pour ce site.',
  activeHere: 'Les notifications sont actives sur cet appareil.',
  repair: 'Les notifications doivent être réactivées sur cet appareil.',
  reenable: 'Réactiver',
  test: 'Envoyer une notification d’essai',
  testSent: 'Notification envoyée. Elle arrive dans quelques secondes.',
  testNothing: 'Rien reçu ? Vérifie que Popote est autorisée à t’envoyer des notifications.',
  testLimit: 'Tu as déjà fait cinq essais cette heure-ci. Réessaie plus tard.',
  disable: 'Désactiver sur cet appareil',
  disabled: 'Les notifications sont coupées sur cet appareil.',
  tooManyDevices: 'Tu as déjà cinq appareils avec des notifications. Retires-en un depuis tes appareils.',
  worldsHeading: 'Ce que Popote t’envoie',
  nothingToSet: 'Rien à régler pour l’instant.',
  worldLabels: { budget: 'Budget', fridge: 'Frigo', week: 'Semaine', household: 'Foyer' },
} as const
