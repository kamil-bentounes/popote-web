// Les pages publiques `/confidentialite` et `/conditions`, lisibles sans compte : leurs adresses sont déclarées chez des tiers (Enable Banking)
// et ne changent plus. Tout ce qu'elles disent vient du code et des docs de popote-api (origin/main du 14/12/2026) : les durées de
// `domain/retention.py`, les prestataires de `docs/securite.md` § 7.7, `ia/llm-config.yaml` (dont ses lignes datées : le son chez Groq,
// les images chez Cloudflare) et `docs/security/*.md`. Une durée ou un prestataire qui change là-bas change ici, à la main (`docs/front.md`).
// Les coordonnées des hébergeurs viennent de leurs pages officielles (lien de chacune à côté) : à relire si l'un déménage.

const CONTACT = 'bonjour@notre-popote.fr'
const PUBLISHER = 'Popote, projet personnel'

export const legal = {
  contact: CONTACT,
  publisher: PUBLISHER,
  back: 'Retour à Popote',
  updated: 'Mis à jour le 16 décembre 2026.',

  privacy: {
    title: 'Confidentialité',
    intro: [
      'Popote t’aide à manger et à cuisiner, à deux. Pour ça, l’appli garde ce que tu y notes. Ici, tu lis quoi, pourquoi, chez qui et combien de temps.',
      'Pas de publicité, pas de traceur, rien de revendu. Un seul cookie\u202f: celui de ta session.',
    ],
    who: {
      title: 'Qui en est responsable',
      text: `${PUBLISHER}, pour un foyer de deux personnes. Une question, une demande sur tes données\u202f:`,
    },
    data: {
      title: 'Ce que Popote garde',
      labels: {
        purpose: 'À quoi ça sert',
        basis: 'Sur quelle base',
        recipients: 'Qui le reçoit',
        duration: 'Combien de temps',
      },
      items: [
        {
          name: 'Ton compte',
          what: 'Ton adresse mail, ton prénom, ta couleur, tes clés d’accès.',
          purpose: 'Te reconnaître et t’envoyer tes codes de connexion.',
          basis: 'Le service que tu demandes\u202f: sans compte, pas de Popote.',
          recipients: 'Supabase (la base), Scaleway (l’appli et les mails).',
          duration: 'Jusqu’à la suppression de ton compte. Si tu quittes le foyer\u202f: 30 jours, puis effacé.',
        },
        {
          name: 'Ta sécurité',
          what: 'Tes sessions, le journal des connexions, ton adresse IP, des traces techniques.',
          purpose: 'Protéger ton compte, bloquer qui force la porte, réparer une panne.',
          basis: 'Notre intérêt légitime\u202f: garder l’appli sûre.',
          recipients: 'Supabase, Scaleway, Cloudflare (le site).',
          duration:
            'Une session\u202f: 90 jours au plus. Le journal de sécurité\u202f: 1 an (les connexions ratées\u202f: 90 jours). Les traces techniques\u202f: 30 jours.',
        },
        {
          name: 'Ce que tu notes',
          what: 'Tes repas, tes objectifs et leur historique, tes réglages, ce que Popote a retenu de toi.',
          purpose: 'Te montrer ta journée, ta semaine, et te proposer ce qui te va.',
          basis: 'Le service que tu demandes.',
          recipients: 'Supabase, Scaleway, et le service qui fait réfléchir Popote quand il en a besoin.',
          duration:
            'Jusqu’à la suppression de ton compte. Ce que tu fais oublier à Popote est effacé\u202f; sa copie pour «\u202fAnnuler\u202f»\u202f: 1 jour au plus. Ton poids n’est jamais gardé\u202f: il ne quitte pas ton téléphone.',
        },
        {
          name: 'Tes allergies',
          what: 'Les allergènes que tu choisis. C’est une donnée de santé.',
          purpose: 'Écarter des recettes. L’autre membre du foyer les voit, pour cuisiner pour vous deux.',
          basis: 'Ton accord explicite, demandé avant de les noter.',
          recipients: 'Supabase, Scaleway, et Google quand Popote choisit ou invente une recette pour toi.',
          duration: 'Jusqu’à ce que tu les retires\u202f: elles sont alors effacées.',
        },
        {
          name: 'Le foyer',
          what: 'Les recettes, le frigo, les courses, la semaine, le budget commun.',
          purpose: 'Partager la cuisine et le budget à deux.',
          basis: 'Le service que vous demandez, tous les deux.',
          recipients: 'Supabase, Scaleway.',
          duration: 'Tant que le foyer existe. Si tu pars, ce que tu as écrit pour le foyer y reste.',
        },
        {
          name: 'Tes échanges avec Popote',
          what: 'Ce que tu écris ou dis à Popote, et ses réponses.',
          purpose: 'Te répondre, et compter ce que tu demandes pour ne pas dépasser les limites.',
          basis: 'Le service que tu demandes. Le compteur\u202f: notre intérêt légitime.',
          recipients:
            'Supabase, Scaleway, et le service qui fait réfléchir Popote\u202f: Google, Groq ou Cloudflare. Il ne reçoit jamais ton adresse mail ni le nom du foyer\u202f; les prénoms du foyer sont masqués. Ce que tu écris, lui, part tel quel.',
          duration:
            'Ta phrase mot à mot\u202f: 2 jours. Le fil de la conversation\u202f: 30 jours. Le journal des appels, sans ce que tu as dit\u202f: 90 jours. Le compteur\u202f: 13 mois. Les deux derniers sont rendus anonymes si tu supprimes ton compte.',
        },
        {
          name: 'Tes «\u202fCe n’est pas ça\u202f»',
          what: 'Ce qui n’allait pas dans une réponse. Ta phrase et la réponse, seulement si tu es d’accord.',
          purpose: 'Corriger Popote, et le tester sur tes phrases avant un changement.',
          basis: 'Notre intérêt légitime. Ta phrase\u202f: ton accord.',
          recipients: 'Supabase, Scaleway. Ta phrase repasse par le service qui fait réfléchir Popote quand on le teste.',
          duration:
            'Le retour sans texte\u202f: 90 jours. Ta phrase\u202f: 30 jours dans l’appli, puis dans nos essais privés jusqu’à ce que tu retires ton accord ou partes.',
        },
        {
          name: 'Tes photos et ta voix',
          what: 'Une photo de ticket, d’étiquette ou du frigo. Ce que tu dis à Popote.',
          purpose: 'Lire la photo pour toi. Écrire ce que tu dis.',
          basis: 'Le service que tu demandes, quand tu le demandes.',
          recipients:
            'Google lit les photos et la voix. En cuisine et pour dicter une recette, c’est la reconnaissance de la parole de ton appareil, selon ses propres règles.',
          duration:
            'Une photo lue\u202f: effacée à la fin de la lecture. Une photo de saisie\u202f: 30 jours au plus. Le son de ta voix n’est jamais gardé.',
        },
        {
          name: 'Les notifications',
          what: 'L’adresse d’abonnement que donne ton navigateur.',
          purpose: 'T’envoyer les rappels que tu as choisis.',
          basis: 'Ton accord, que tu retires dans Réglages › Notifications.',
          recipients: 'Le service de notifications de ton navigateur. Le contenu est chiffré\u202f: lui ne le lit pas.',
          duration: 'Tant que ta session vit. Une notification envoyée\u202f: 3 jours. Une notification qui n’a pas pu partir\u202f: 30 jours.',
        },
        {
          name: 'Tes signalements',
          what: 'Le texte d’un bug, et ses images.',
          purpose: 'Réparer l’appli.',
          basis: 'Notre intérêt légitime\u202f: réparer ce qui casse.',
          recipients: 'Supabase, Scaleway.',
          duration: 'Les images\u202f: jusqu’à «\u202fRéparé\u202f» ou «\u202fFermé\u202f». Le texte\u202f: 90 jours après.',
        },
        {
          name: 'Les rapports d’erreur',
          what:
            'Quand Popote plante\u202f: le type de l’erreur, l’endroit du code, l’écran par son modèle («\u202fune recette\u202f», jamais son adresse), la référence affichée, la version. Jamais ce que tu as écrit ou dit, tes recettes, tes montants, ton nom ni ton identifiant. Au plus 5 rapports par onglet.',
          purpose: 'Voir un plantage et le réparer.',
          basis: 'Notre intérêt légitime\u202f: réparer ce qui casse.',
          recipients: 'Sentry. Ton navigateur lui donne, comme à tout site, son adresse IP et son type\u202f: Sentry masque l’adresse.',
          duration: '30 jours.',
        },
      ],
      backups:
        'Les sauvegardes de la base sont chiffrées et gardées 30 jours, chez Scaleway à Paris. Ce qui est effacé de l’appli en sort donc sous 30 jours.',
      device:
        'Sur ton appareil\u202f: le cookie de ta session, un repère qui dit qu’une clé d’accès a servi ici, la cuisine en cours (24 heures au plus), et le nombre de rapports d’erreur envoyés depuis l’onglet.',
    },
    bank: {
      title: 'Ta banque',
      items: [
        'Brancher ta banque est un choix\u202f: sans elle, le budget se remplit à la main.',
        'La lecture passe par Enable Banking, un prestataire agréé pour ça, contrôlé par l’autorité financière finlandaise. Popote lit seulement\u202f: aucun paiement, aucun virement.',
        'Tu donnes deux accords\u202f: un dans Popote, un chez ta banque. Celui de ta banque vaut 180 jours au plus, puis tu le renouvelles si tu veux.',
        'Popote lit 90 jours d’historique au branchement, puis les nouvelles opérations. Ce que la banque envoie brut est effacé le jour même.',
        'Popote ne garde jamais ton IBAN, le nom du titulaire, ni les comptes de ceux qui te paient ou que tu paies\u202f: seulement les 4 derniers chiffres du compte. Les secrets d’accès à la banque sont chiffrés.',
        'Les opérations sont gardées 12 mois, puis effacées. Restent les totaux du compte joint, par mois et par poste.',
        'Débrancher, quand tu veux, dans Budget › Réglages. Le compte joint\u202f: la lecture s’arrête, ce qui n’est pas validé est effacé, ce qui est validé reste. Changer de banque fait de même pour l’ancienne. Un compte perso\u202f: tout est effacé tout de suite.',
        'Si tu supprimes ton compte ou quittes le foyer\u202f: tes accords sont coupés, tes comptes perso effacés.',
      ],
    },
    recipients: {
      title: 'Qui reçoit tes données',
      intro: 'Voici qui reçoit tes données, pour quoi faire, et où.',
      items: [
        { name: 'Supabase', role: 'La base de données et les fichiers.', where: 'Union européenne.' },
        {
          name: 'Scaleway',
          role: 'L’appli, les mails, les sauvegardes.',
          where: 'Paris. Le contenu d’un mail est effacé une fois remis\u202f; une copie chiffrée reste 7 jours.',
        },
        {
          name: 'Cloudflare',
          role: 'Le site, et un des services qui font réfléchir Popote.',
          where: 'Le site passe par son réseau, partout dans le monde. Pour Popote, il ne garde pas tes questions\u202f; il ne dit pas où il les traite.',
        },
        {
          name: 'Google (Gemini, offre payante)',
          role: 'Fait réfléchir Popote, lit les photos et la voix.',
          where: 'Tout pays, sous clauses types. N’entraîne pas ses modèles avec tes données\u202f; les garde 55 jours pour repérer les abus.',
        },
        {
          name: 'Groq',
          role: 'Fait réfléchir Popote sur du texte.',
          where: 'États-Unis, sous clauses types. N’entraîne pas ses modèles\u202f; garde au plus 30 jours.',
        },
        { name: 'Enable Banking', role: 'Lit ta banque, si tu la branches.', where: 'Finlande.' },
        {
          name: 'Apple, Google, Mozilla, Microsoft',
          role: 'Livrent les notifications, selon ton navigateur.',
          where: 'Voient l’adresse d’abonnement et l’heure, jamais le contenu.',
        },
        {
          name: 'Sentry',
          role: 'Reçoit les rapports d’erreur, pour réparer l’appli.',
          where:
            'Francfort (Union européenne). Société américaine\u202f: un accès depuis les États-Unis reste possible, sous le cadre de protection des données UE–États-Unis et des clauses types.',
        },
      ],
    },
    rights: {
      title: 'Tes droits',
      intro: 'Tes données sont à toi. Dans l’appli\u202f:',
      items: [
        'Les lire et les emporter\u202f: Réglages › Mes données › Télécharger. Ce que Popote lit pour te répondre\u202f: Popote et moi › Ce que je sais de toi.',
        'Les corriger\u202f: Mon compte (ton prénom), Mes objectifs, Ce que je mange, La cuisine › Ce que j’ai retenu.',
        'Les effacer\u202f: Mon compte › Supprimer mon compte. Ce qui est à toi seul est effacé tout de suite\u202f; ce que tu as écrit pour le foyer y reste.',
        'Retirer un accord\u202f: Débrancher ta banque, Retirer mes allergies, couper les notifications. Ce qui a été fait avant reste valable.',
      ],
      byMail: 'Pour le reste (t’opposer à un usage, le limiter, retirer une phrase gardée, poser une question), écris à l’adresse du début.',
      complaint: {
        before: 'Si ça ne va pas, tu peux te plaindre auprès de la CNIL\u202f: ',
        link: 'adresser une plainte à la CNIL',
      },
    },
  },

  terms: {
    title: 'Conditions d’utilisation',
    sections: [
      {
        title: 'Popote',
        items: [
          `Popote est une appli pour manger, cuisiner et tenir un budget, à deux. Elle est éditée par ${PUBLISHER}.`,
          'Elle est gratuite et sans publicité.',
          'On n’y entre que sur invitation, à deux par foyer. On se connecte avec un code reçu par mail ou une clé d’accès.',
        ],
      },
      {
        title: 'Ce que Popote fait, et ne fait pas',
        items: [
          'Popote donne des repères. Ce n’est ni un avis médical, ni un conseil financier. Ses calculs sont faits pour des adultes.',
          'Popote peut se tromper. Vérifie toujours les ingrédients si tu as une allergie. Une réponse fausse\u202f? Signale-la dans Réglages › Aide et bugs.',
          'Ce que Popote peut faire a une limite, qui repart d’elle-même.',
        ],
      },
      {
        title: 'Le foyer et la banque',
        items: [
          'Le foyer se partage\u202f: l’autre voit les recettes, le frigo, les courses, la semaine et le budget commun.',
          'Brancher une banque ne sert qu’à lire tes comptes. Tu le fais avec Enable Banking, selon ses conditions et celles de ta banque.',
          'Ne branche que tes comptes, ou le compte joint du foyer.',
        ],
      },
      {
        title: 'Ce qui est interdit',
        items: [
          'Entrer dans le compte de quelqu’un d’autre, forcer l’appli, l’empêcher de marcher, ou s’en servir contre la loi.',
          'Dans ce cas, l’accès peut être coupé.',
        ],
      },
      {
        title: 'Si l’appli s’arrête',
        items: [
          'Popote est un projet personnel\u202f: elle peut tomber en panne, changer ou s’arrêter, sans garantie.',
          'Tu peux télécharger tes données à tout moment, et supprimer ton compte quand tu veux.',
          'Un changement de ces conditions est annoncé dans «\u202fQuoi de neuf\u202f», dans Réglages › À propos.',
        ],
      },
      {
        title: 'Le droit',
        items: ['Ces conditions suivent le droit français.'],
      },
    ],
    legalNotice: {
      title: 'Mentions légales',
      intro: 'Popote est éditée par un particulier, à titre non professionnel. Elle est hébergée par\u202f:',
      phone: 'Téléphone\u202f:',
      hosts: [
        {
          // https://www.cloudflare.com/website-terms/ (§ 15 et pied de page)
          hosts: 'Le site',
          name: 'Cloudflare, Inc.',
          address: '101 Townsend St, San Francisco, CA 94107, États-Unis',
          phone: { shown: '+1 650 319 8930', dialed: '+16503198930' },
        },
        {
          // Nom et adresse : https://www.scaleway.com/fr/mentions-legales/ ; ce numéro n'y est pas, il vient de ses conditions
          // publiées (https://www-uploads.scaleway.com/cgv_c14_en_3e058da64e.pdf, même société, RCS Paris 433 115 904).
          hosts: 'L’appli',
          name: 'Scaleway SAS',
          address: '8 rue de la Ville-l’Évêque, 75008 Paris, France',
          phone: { shown: '+33 1 84 13 00 00', dialed: '+33184130000' },
        },
      ],
    },
    question: 'Une question',
  },
} as const
