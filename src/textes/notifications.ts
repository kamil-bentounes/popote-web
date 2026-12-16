// Les phrases des notifications : celles de la spec « Foyer et réglages » (§ 6), au ton de Popote, drôle et chaleureux.
export const notifications = {
  /** Le repli : une notification dont le message est illisible montre ceci, car WebKit révoque l'abonnement d'un push qui ne montre rien. */
  fallbackTitle: 'Popote',
  fallbackBody: 'Popote a quelque chose à te montrer.',

  heading: 'Notifications',
  noMoney: { strong: 'Jamais d’argent', rest: ' sur ton écran verrouillé\u202f: ni montant, ni libellé de banque.' },

  installFirst: 'Sur iPhone, installe d’abord Popote sur ton écran d’accueil.',
  unsupported: 'Ce navigateur ne sait pas envoyer de notifications. Essaie Chrome, Firefox, ou Popote installée sur ton téléphone.',
  unavailable: 'Les notifications ne sont pas encore disponibles.',
  ask: { strong: 'Je te préviens ici\u202f?', rest: ' Le minuteur, les repas à sortir, ton virement.' },
  enable: 'Activer',
  deniedIos: 'Tu as dit non à ton téléphone. Ça se change dans ses réglages.',
  // Ailleurs, c'est le navigateur qui garde le refus, comme le dit « Comment faire »
  denied: 'Tu as dit non à ton navigateur. Ça se change dans ses réglages.',
  howTo: 'Comment faire',
  activeHere: 'Sur cet appareil\u202f: activées',
  repair: 'Les notifications doivent être réactivées sur cet appareil.',
  reenable: 'Réactiver',
  noDeviceLeft: { strong: 'Plus d’appareil activé.', rest: ' Tu ne reçois plus de rappel.' },
  disabled: 'Les notifications sont coupées sur cet appareil.',
  tooManyDevices: 'Tu as déjà cinq appareils avec des notifications. Retires-en un depuis tes appareils.',

  test: 'Envoyer un essai',
  testSent: 'Essai envoyé. Il arrive dans quelques secondes.',
  testLimit: 'Tu as déjà fait cinq essais cette heure-ci. Réessaie plus tard.',
  received: 'Reçu\u202f?',
  receivedYes: 'Oui',
  receivedNo: 'Non, rien',

  howToSheet: {
    close: 'Compris',
    deniedIos: 'Ouvre Réglages, puis Notifications, puis Popote, et autorise-les.',
    denied: 'Autorise-les dans les réglages de ton navigateur pour ce site.',
    comeBack: 'Reviens ici\u202f: je regarde de nouveau.',
    installSteps: [
      'Touche le bouton Partager de Safari.',
      'Choisis «\u202fSur l’écran d’accueil\u202f».',
      'Ouvre Popote avec sa nouvelle icône, puis reviens ici.',
    ],
    notInSafari: 'Pas dans Safari\u202f? Ouvre d’abord Popote dans Safari.',
    focus:
      'Un mode Concentration ou Ne pas déranger peut cacher les notifications. Coupe-le un instant, ou autorise Popote dans ce mode, puis refais un essai.',
  },

  subjectsHeading: 'Ce que je t’envoie',
  // Les exemples sont les rappels de la spec, un ou deux par famille : les prénoms et les plats y sont permis.
  subjects: {
    fridge: {
      label: 'Frigo',
      examples: [
        'Les lasagnes aux épinards et ricotta de demain dorment encore au congélo. Réveille-les, Sam\u202f!',
        'Dernier jour pour le curry de poulet au lait de coco\u202f: ce soir, c’est lui ou la poubelle.',
      ],
    },
    week: {
      label: 'Semaine',
      examples: [
        'Ta semaine est toute blanche, Sam. Un coup de baguette, et le chili revient au menu\u202f?',
        'Hier est tout vide dans ton carnet, Léa\u202f! Dis-moi ce que tu as mangé, même si c’était un chili.',
      ],
    },
    budget: {
      label: 'Budget',
      examples: ['Le mois prochain frappe à la porte\u202f: prépare ton virement, Sam.', 'Léa te fait un petit coucou\u202f: le virement du mois t’attend.'],
    },
    household: { label: 'Popote et le foyer', examples: ['Léa a rejoint le foyer\u202f: bienvenue à la table\u202f!'] },
  },
  bankStillWarns: 'L’accès à ta banque te préviendra quand même\u202f: sans lui je ne lis plus rien.',
  kitchen: {
    strong: 'Cuisine\u202f: toujours, pendant une session.',
    rest: ' Le minuteur, l’arrivée en cuisine, ce qui reste à ranger.',
    examples: [
      'Ding\u202f! Le curry de poulet au lait de coco est prêt. Éteins le feu avant qu’il ne s’impatiente.',
      'Léa est en cuisine\u202f: les lasagnes aux épinards et ricotta comptent sur toi.',
    ],
  },

  quietHours: 'Ne pas déranger\u202f: de 22\u00a0h à 8\u00a0h',
  quietHoursDetail: 'Heure de Paris, et ça ne se règle pas. Seule la cuisine en session passe.',
  reminders: {
    summary: 'Rappel par rappel',
    reminder: 'Rappel',
    atNight: 'Entre 22\u00a0h et 8\u00a0h',
    rows: [
      ['Budget à confirmer, virement à préparer, à faire ou en retard, point du mois', 'différé à 8\u00a0h, si encore vrai'],
      ['Rappel de l’autre', 'différé à 8\u00a0h\u202f; au plus un par jour'],
      ['Opérations à ranger («\u202fce soir\u202f»)', 'abandonné\u202f: «\u202fce soir\u202f» serait faux le lendemain'],
      ['Accès à la banque', 'différé à 8\u00a0h\u202f; aucun interrupteur'],
      ['Minuteur, minuteur oublié, arrivée en cuisine, à ranger', 'passe toujours'],
      ['À sortir (19\u00a0h la veille)', 'abandonné\u202f: «\u202fdemain\u202f» serait faux'],
      ['Dernier jour (9\u00a0h), semaine vide (dimanche 18\u00a0h)', 'abandonné'],
      ['Relance des journées (10\u00a0h)', 'abandonnée'],
      ['Essai', 'passe toujours'],
      ['Foyer (invitation acceptée), bug réparé, réponse à ton signalement', 'différé à 8\u00a0h'],
    ],
  },

  deliveriesHeading: 'Les derniers envois',
  noDeliveries: 'Rien ces trois derniers jours.',
  deliverySubjects: {
    fridge: 'Frigo',
    week: 'Semaine',
    budget: 'Budget',
    household: 'Popote et le foyer',
    kitchen: 'Cuisine',
    assistant: 'Popote et moi',
    test: 'Essai',
  },
} as const
