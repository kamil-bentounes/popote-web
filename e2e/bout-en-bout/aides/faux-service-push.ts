import { createServer } from 'node:http'

/*
 * Un faux service de push (N13), lancé par la configuration du harnais à côté de l'API, qui l'admet par `POPOTE_PUSH_HOTES_DE_TEST` :
 * il garde chaque requête reçue et répond `201`, ou le statut posé par le test pour cette adresse. Il n'écoute que 127.0.0.1.
 *   POST /push/<id>       un envoi de l'API (corps chiffré, en-têtes VAPID)
 *   GET  /_recus/<id>     les envois reçus pour cette adresse, en JSON (corps en base64)
 *   PUT  /_statut/<id>    le statut des prochains envois vers cette adresse (corps : le nombre)
 */
export interface Recu {
  headers: Record<string, string | string[] | undefined>
  body: string
}

// Un message Web Push tient en 4 Kio (RFC 8030 § 7.2) ; au-delà, l'API a une faute que le test doit voir.
const TAILLE_MAX = 8192
const ADRESSE = /^\/(push|_recus|_statut)\/([\w-]{1,64})$/

const recus = new Map<string, Recu[]>()
const statuts = new Map<string, number>()

const serveur = createServer((requete, reponse) => {
  const morceaux: Buffer[] = []
  let taille = 0
  requete.on('data', (morceau: Buffer) => {
    taille += morceau.length
    if (taille <= TAILLE_MAX) morceaux.push(morceau)
  })
  requete.on('end', () => {
    const [, route, id] = ADRESSE.exec(requete.url ?? '') ?? []
    const corps = Buffer.concat(morceaux)
    if (taille > TAILLE_MAX) {
      reponse.writeHead(413).end()
    } else if (route === 'push' && requete.method === 'POST' && id !== undefined) {
      recus.set(id, [...(recus.get(id) ?? []), { headers: requete.headers, body: corps.toString('base64') }])
      reponse.writeHead(statuts.get(id) ?? 201).end()
    } else if (route === '_recus' && requete.method === 'GET' && id !== undefined) {
      reponse.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(recus.get(id) ?? []))
    } else if (route === '_statut' && requete.method === 'PUT' && id !== undefined) {
      const statut = Number(corps.toString())
      const valide = Number.isInteger(statut) && statut >= 200 && statut <= 599
      if (valide) statuts.set(id, statut)
      reponse.writeHead(valide ? 204 : 400).end()
    } else {
      reponse.writeHead(404).end()
    }
  })
})

const port = Number(process.argv[2])
if (!Number.isInteger(port) || port <= 0) throw new Error('usage : node faux-service-push.ts <port>')
serveur.listen(port, '127.0.0.1')
