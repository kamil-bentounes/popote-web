// La clé publique d'exemple de la RFC 8292 (§ 3.2, paramètre `k`) : publique, mais gitleaks la prend pour une clé d'API
export const SERVER_KEY = 'BA1Hxzyi1RUM1b5wjxsn7nGxAszw2u61m164i3MrAIxHF6YK5h4SDYic-dRuU_RCPCfA5aq9ojSwk5Y2EmClBPs' // gitleaks:allow

/** Une autre clé valide : celle d'avant une rotation, ou d'un autre serveur. */
export const OTHER_KEY = SERVER_KEY.replace(/^BA1H/, 'BB1H')
