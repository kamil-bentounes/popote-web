import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { expect, type Page } from '@playwright/test'

/* La pile du harnais : ses noms et ports viennent de `scripts/bout-en-bout.sh`, la seule source. */
export function requise(nom: string): string {
  const valeur = process.env[nom]
  if (!valeur) throw new Error(`${nom} absente : lancer npm run e2e:bout-en-bout`)
  return valeur
}

const CONTENEUR_DE_LA_BASE = `supabase_db_${requise('SUPABASE_PROJECT_ID')}`
const MAILPIT = `http://127.0.0.1:${requise('SUPABASE_LOCAL_SMTP_PORT')}`

/**
 * Du SQL dans la base de la pile, en administrateur (rien de l'appli ne passe par là : seulement ce que l'appli ne sait pas
 * faire, comme créer un foyer). Les valeurs sont des variables psql (`:'nom'`) : elles n'entrent jamais dans le texte.
 */
export function sql(texte: string, variables: Record<string, string> = {}): string {
  const options = Object.entries(variables).flatMap(([nom, valeur]) => ['-v', `${nom}=${valeur}`])
  return execFileSync(
    'docker',
    ['exec', '-i', CONTENEUR_DE_LA_BASE, 'psql', '-X', '-q', '-t', '-A', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', ...options],
    { input: texte, encoding: 'utf8' },
  ).trim()
}

export interface Personne {
  id: string
  email: string
  prenom: string
  foyer: string
}

/** Une personne seule dans un foyer neuf, comme l'hôte d'un foyer après sa création ; une adresse à elle par test. */
export function creeUnFoyer(prenom = 'Sam'): Personne {
  const id = randomUUID()
  const foyer = randomUUID()
  const email = `${prenom.toLowerCase()}-${id.slice(0, 8)}@exemple.fr`
  sql(
    `insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, created_at, updated_at)
       values ('00000000-0000-0000-0000-000000000000', :'id', 'authenticated', 'authenticated', :'email', now(), now(), now());
     insert into public.household (id, name) values (:'foyer', 'Foyer de ' || :'prenom');
     insert into public.user_profile (id, household_id, display_name) values (:'id', :'foyer', :'prenom');`,
    { id, email, foyer, prenom },
  )
  return { id, email, prenom, foyer }
}

interface Resume {
  ID: string
}

/** Le code à six chiffres du dernier mail reçu par `adresse` dans la boîte de la pile ; le mail est retiré une fois lu. */
export async function codeRecu(adresse: string): Promise<string> {
  let mail: Resume | undefined
  await expect
    .poll(
      async () => {
        const reponse = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${adresse}"`)}`)
        mail = ((await reponse.json()) as { messages: Resume[] }).messages[0]
        return mail
      },
      { message: `aucun mail pour ${adresse} dans la boîte de la pile`, timeout: 15_000 },
    )
    .toBeDefined()
  const { Text } = (await (await fetch(`${MAILPIT}/api/v1/message/${mail!.ID}`)).json()) as { Text: string }
  await fetch(`${MAILPIT}/api/v1/messages`, { method: 'DELETE', body: JSON.stringify({ IDs: [mail!.ID] }) })
  const code = /\b(\d{6})\b/.exec(Text)?.[1]
  if (code === undefined) throw new Error('le mail reçu ne porte pas de code à six chiffres')
  return code
}

/**
 * Demande le code sur `/entrer`, le lit dans la boîte et le tape : la session est ouverte, et un navigateur qui sait créer une clé d'accès
 * la propose (`/entrer/cle`).
 */
export async function tapeLeCode(page: Page, personne: Personne, retour = '/') {
  await page.goto(`/entrer?retour=${encodeURIComponent(retour)}`)
  await page.getByLabel('Ton e-mail').fill(personne.email)
  await page.getByRole('button', { name: 'Continuer' }).click()
  await page.getByRole('heading', { name: 'Regarde tes mails' }).waitFor()
  await page.getByLabel('Code à 6 chiffres').pressSequentially(await codeRecu(personne.email))
  await expect(page).toHaveURL(/\/entrer\/cle\?/)
}

/** Entre par le code et passe la clé d'accès : la personne arrive sur `retour` avec sa session. */
export async function entreParLeCode(page: Page, personne: Personne, retour = '/') {
  await tapeLeCode(page, personne, retour)
  await page.getByRole('button', { name: 'Plus tard' }).click()
  await expect(page).toHaveURL(new URL(retour, page.url()).href)
  // L'adresse change d'abord ; l'offre de clé d'accès, avec son propre « Activer », reste à l'écran tant que la page demandée se charge
  await expect(page.getByRole('button', { name: 'Plus tard' })).toBeHidden()
}
