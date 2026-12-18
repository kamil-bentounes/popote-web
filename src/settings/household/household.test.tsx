import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { creeRouteur } from '../../router'
import { composants } from '../../textes/composants'
import { erreurs } from '../../textes/erreurs'
import { navigation } from '../../textes/navigation'
import { settings } from '../../textes/settings'
import { verifieAxe } from '../../test/axe'
import { plain } from '../../test/home'
import { MotionProvider } from '../../ui/MotionProvider'

const textes = settings.ourHousehold

// Le routeur réel, l'arbre de routes réel et le client réel : seul le réseau est simulé.
const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  serveur.resetHandlers()
  onlineManager.setOnline(true)
})
afterAll(() => serveur.close())

const API = 'http://localhost:3000/api/v1'
const PROBLEME = { 'Content-Type': 'application/problem+json' }
const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Sam et Léa' } }
const MOI = { id: 'p1', first_name: 'Sam', role: 'owner', is_me: true, color_slot: 1 }
const LEA = { id: 'p2', first_name: 'Léa', role: 'member', is_me: false, color_slot: 2 }
const FOYER = { id: 'f1', name: 'Sam et Léa', custom_name: null, name_version: 3, seats: 2, members: [MOI, LEA] }
const SEUL = { ...FOYER, members: [MOI] }
const PATCH = { cards: {}, server_now: '2026-11-20T18:00:00Z' }
const APRES_LES_REPRISES = { timeout: 6000 }

const probleme = (status: number, code: string) =>
  HttpResponse.json({ type: `https://notre-popote.fr/problemes/${code}`, title: 'Refus', status, detail: '', instance: 'r1', code }, { status, headers: PROBLEME })

interface Envoi {
  url: string
  body: unknown
  key: string | null
  ifMatch: string | null
}

/** L'API du foyer : `note` garde chaque écriture dans `envois`, `relira` change ce que rendent les lectures suivantes. */
function api(foyer: object = FOYER) {
  const envois: Envoi[] = []
  let lu = foyer
  serveur.use(
    http.get(`${API}/me`, () => HttpResponse.json(SAM)),
    http.get(`${API}/household`, () => HttpResponse.json(lu)),
  )
  return {
    envois,
    note: async (request: Request) => {
      envois.push({ url: new URL(request.url).pathname, body: await request.json(), key: request.headers.get('Idempotency-Key'), ifMatch: request.headers.get('If-Match') })
    },
    relira: (suivant: object) => {
      lu = suivant
    },
  }
}

function monte() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: ['/reglages/foyer'] }) })
  return render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <MotionProvider>
          <RouterProvider router={routeur} />
        </MotionProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
}

const titre = () => screen.findByRole('heading', { name: settings.cards.household, level: 1 })
const bouton = (nom: string) => screen.getByRole('button', { name: nom })
const lien = (nom: string) => screen.getByRole('link', { name: nom })
const nom = () => plain(screen.getByTestId('nom-du-foyer').textContent)
const bulle = () => plain(screen.getByTestId('bulle-foyer').textContent)
const champ = () => screen.getByRole('textbox', { name: textes.nameField })
const avatarDe = (prenom: string) => within(bouton(textes.color.open(prenom))).getByRole('img', { name: prenom })
// Le jaune est la couleur par défaut de l'avatar : il n'a pas de classe à lui.
const couleurDe = (prenom: string) => /\bavatar--(menthe|ciel|rose|orange|lilas)\b/.exec(avatarDe(prenom).className)?.[1] ?? 'jaune'

async function renomme(user: ReturnType<typeof userEvent.setup>, texte: string) {
  await user.click(bouton(textes.rename))
  await user.clear(champ())
  await user.type(champ(), texte)
  await user.click(bouton(textes.save))
}

describe('/reglages/foyer : Notre foyer (Q5)', () => {
  it('montre le nom tiré des prénoms, les deux avatars, « Inviter quelqu’un » grisé à deux, le chemin vers les membres et « Quitter le foyer »', async () => {
    api()
    const { container } = monte()
    await titre()
    await waitFor(() => expect(document.title).toBe(navigation.titreReglagesFoyer))

    expect(nom()).toBe('Sam et Léa')
    expect(couleurDe('Sam')).toBe('jaune')
    expect(couleurDe('Léa')).toBe('menthe')
    expect(bouton(textes.invite)).toHaveAttribute('aria-disabled', 'true')
    expect(bouton(textes.invite)).toHaveAccessibleDescription(textes.full)
    // À deux, « Inviter quelqu’un » est éteint : sans ce lien, « Retirer du foyer » (/foyer) ne s’atteindrait qu’à l’adresse.
    expect(lien(textes.members)).toHaveAttribute('href', '/foyer')
    expect(lien(textes.leave)).toHaveAttribute('href', '/compte/partir')
    // « Mon compte » est aussi dans les sujets des réglages : celui de la phrase du prénom.
    const prenom = screen.getByText((_texte, element) => element?.tagName === 'P' && plain(element.textContent) === 'Ton prénom se change dans Mon compte.')
    expect(within(prenom).getByRole('link', { name: textes.firstName.link })).toHaveAttribute('href', '/compte')
    expect(screen.queryByRole('link', { name: textes.deleteAccount })).not.toBeInTheDocument()
    await verifieAxe(container)
  })

  it('avant tout changement, la marmite dit ce qui se règle ici ; la bulle reste la région qui annoncera la suite', async () => {
    api()
    monte()
    await titre()

    expect(bulle()).toBe(`${textes.bubble.strong} ${textes.bubble.after}`)
    expect(screen.getByTestId('bulle-foyer')).toHaveRole('status')
    expect(screen.getByTestId('bulle-foyer')).not.toHaveClass('opacity-0')
  })

  it('un nom choisi contenant du HTML est montré tel quel', async () => {
    api({ ...FOYER, custom_name: '<b>Chez nous</b>' })
    monte()
    await titre()
    expect(nom()).toBe('<b>Chez nous</b>')
    expect(screen.getByTestId('nom-du-foyer').querySelector('b')).toBeNull()
  })

  it('seul(e) dans le foyer : une place libre, « Inviter quelqu’un » actif, « Supprimer mon compte » à la place de « Quitter le foyer »', async () => {
    api(SEUL)
    const { container } = monte()
    await titre()
    expect(nom()).toBe('Sam')
    expect(screen.getByText(textes.freeSeat)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: textes.color.open('Léa') })).not.toBeInTheDocument()
    expect(screen.getByText(textes.alone)).toBeInTheDocument()
    expect(screen.queryByText(textes.full)).not.toBeInTheDocument()
    expect(lien(textes.invite)).toHaveAttribute('href', '/foyer')
    expect(screen.queryByRole('link', { name: textes.members })).not.toBeInTheDocument()
    expect(lien(textes.deleteAccount)).toHaveAttribute('href', '/compte/partir')
    expect(screen.queryByRole('link', { name: textes.leave })).not.toBeInTheDocument()
    await verifieAxe(container)
  })

  describe('le nom', () => {
    it('« Chez nous » : écrit avec la version lue et une clé, montré, annoncé ; le focus revient au crayon', async () => {
      const { envois, note, relira } = api()
      serveur.use(
        http.patch(`${API}/household`, async ({ request }) => {
          await note(request)
          relira({ ...FOYER, custom_name: 'Chez nous', name_version: 4 })
          return HttpResponse.json({ custom_name: 'Chez nous', name_version: 4, patch: PATCH })
        }),
      )
      const user = userEvent.setup()
      monte()
      await titre()
      expect(screen.queryByRole('button', { name: textes.clear })).not.toBeInTheDocument()

      await user.click(bouton(textes.rename))
      expect(champ()).toHaveFocus()
      expect(champ()).toHaveValue('')
      expect(screen.queryByRole('button', { name: textes.clear })).not.toBeInTheDocument()
      await user.type(champ(), '  Chez nous ')
      await user.click(bouton(textes.save))

      await waitFor(() => expect(nom()).toBe('Chez nous'))
      expect(envois).toEqual([{ url: '/api/v1/household', body: { custom_name: 'Chez nous' }, key: expect.stringMatching(/^".+"$/), ifMatch: '"v3"' }])
      expect(bulle()).toBe(textes.renamed('Chez nous'))
      expect(bouton(textes.rename)).toHaveFocus()
      expect(screen.queryByRole('textbox', { name: textes.nameField })).not.toBeInTheDocument()
    })

    it.each([
      ['vide', '   '],
      ['de 41 caractères', 'a'.repeat(41)],
      ['avec un lien', 'Chez www.nous.fr'],
      ['avec une adresse', 'HTTPS://nous'],
      ['avec un sens d’écriture', 'Chez\u202Enous'],
      ['avec un caractère invisible', 'Chez\u200Bnous'],
      ['avec un caractère de contrôle', 'Chez\u0007nous'],
      ['avec une demi-paire seule', 'Chez\uD800nous'],
      ['avec un liant hors d’un emoji', 'Chez\u200Dnous'],
      ['avec un liant après une lettre', 'Marc\u200D'],
    ])('un nom %s est refusé avant tout envoi, et le focus revient au champ', async (_cas, texte) => {
      const { envois } = api()
      const user = userEvent.setup()
      monte()
      await titre()
      await user.click(bouton(textes.rename))
      await user.paste(texte)
      await user.click(bouton(textes.save))
      expect(screen.getByRole('alert')).toHaveTextContent(textes.invalidName)
      expect(champ()).toHaveAttribute('aria-invalid', 'true')
      expect(champ()).toHaveFocus()
      expect(envois).toEqual([])
    })

    it.each([
      ['d’un caractère', 'Z'],
      ['de 40 caractères', 'é'.repeat(40)],
      ['de 40 caractères composés, une fois réunis', 'e\u0301'.repeat(40)],
      ['de 40 emoji', '🏠'.repeat(40)],
      ['avec des emojis composés', 'La cantine \u{1F469}\u200D\u{1F373} \u{1F468}\u200D\u{1F469}\u200D\u{1F467} \u{1F3F3}\uFE0F\u200D\u{1F308}'],
      ['avec un emoji composé à la peau choisie', '\u{1F9D1}\u{1F3FD}\u200D\u{1F373} \u{1F43B}\u200D\u2744\uFE0F'],
    ])('un nom %s est accepté', async (_cas, texte) => {
      const { envois, note } = api()
      serveur.use(
        http.patch(`${API}/household`, async ({ request }) => {
          await note(request)
          return HttpResponse.json({ custom_name: texte, name_version: 4, patch: PATCH })
        }),
      )
      const user = userEvent.setup()
      monte()
      await titre()
      await user.click(bouton(textes.rename))
      await user.paste(texte)
      await user.click(bouton(textes.save))
      await waitFor(() => expect(envois).toHaveLength(1))
      expect(envois[0]?.body).toEqual({ custom_name: texte.normalize('NFC') })
    })

    it('un refus du serveur (422) se dit sous le champ, qui garde ce qui est écrit', async () => {
      api()
      serveur.use(http.patch(`${API}/household`, () => probleme(422, 'nom_de_foyer_invalide')))
      const user = userEvent.setup()
      monte()
      await titre()
      await renomme(user, 'Chez nous')
      expect(await screen.findByRole('alert')).toHaveTextContent(textes.invalidName)
      expect(champ()).toHaveValue('Chez nous')
      expect(champ()).toHaveFocus()
    })

    it('deux renommages en même temps : « Le nom vient de changer. », le nom de l’autre est montré, le suivant part sur la nouvelle version', async () => {
      const { envois, note, relira } = api()
      let premier = true
      serveur.use(
        http.patch(`${API}/household`, async ({ request }) => {
          await note(request)
          if (premier) {
            premier = false
            relira({ ...FOYER, custom_name: 'La cabane', name_version: 5 })
            return probleme(412, 'precondition_echouee')
          }
          return HttpResponse.json({ custom_name: 'Chez nous', name_version: 6, patch: PATCH })
        }),
      )
      const user = userEvent.setup()
      monte()
      await titre()
      await renomme(user, 'Chez nous')

      await waitFor(() => expect(bulle()).toBe(`${textes.staleName.strong} ${textes.staleName.after}`))
      expect(nom()).toBe('La cabane')
      expect(screen.queryByRole('textbox', { name: textes.nameField })).not.toBeInTheDocument()
      expect(bouton(textes.rename)).toHaveFocus()

      await renomme(user, 'Chez nous')
      await waitFor(() => expect(envois).toHaveLength(2))
      expect(envois[1]?.ifMatch).toBe('"v5"')
      expect(envois[1]?.key).not.toBe(envois[0]?.key)
    })

    it('« Effacer le nom » envoie un nom nul ; le foyer reprend les prénoms', async () => {
      const { envois, note, relira } = api({ ...FOYER, custom_name: 'Chez nous', name_version: 4 })
      serveur.use(
        http.patch(`${API}/household`, async ({ request }) => {
          await note(request)
          relira({ ...FOYER, custom_name: null, name_version: 5 })
          return HttpResponse.json({ custom_name: null, name_version: 5, patch: PATCH })
        }),
      )
      const user = userEvent.setup()
      monte()
      await titre()
      expect(nom()).toBe('Chez nous')
      await user.click(bouton(textes.rename))
      expect(champ()).toHaveValue('Chez nous')
      await user.click(bouton(textes.clear))
      await waitFor(() => expect(nom()).toBe('Sam et Léa'))
      expect(envois).toEqual([{ url: '/api/v1/household', body: { custom_name: null }, key: expect.stringMatching(/^".+"$/), ifMatch: '"v4"' }])
      // § 8 : sans nom choisi, le foyer « s'appelle Sam et Léa » ; « Foyer » n'est que le titre de l'écran.
      expect(bulle()).toBe(textes.renamed('Sam et Léa'))
    })

    it('« Annuler » ferme le champ sans rien écrire et rend le focus au crayon', async () => {
      const { envois } = api()
      const user = userEvent.setup()
      monte()
      await titre()
      await user.click(bouton(textes.rename))
      await user.type(champ(), 'Chez nous')
      await user.click(bouton(composants.annuler))
      expect(screen.queryByRole('textbox', { name: textes.nameField })).not.toBeInTheDocument()
      expect(nom()).toBe('Sam et Léa')
      expect(bouton(textes.rename)).toHaveFocus()
      expect(envois).toEqual([])
    })

    it('deux appuis rapides sur « Enregistrer » ne font qu’un renommage', async () => {
      const { envois, note } = api()
      let libere: () => void = () => undefined
      serveur.use(
        http.patch(`${API}/household`, async ({ request }) => {
          await note(request)
          await new Promise<void>((resolve) => {
            libere = resolve
          })
          return HttpResponse.json({ custom_name: 'Chez nous', name_version: 4, patch: PATCH })
        }),
      )
      const user = userEvent.setup()
      monte()
      await titre()
      await user.click(bouton(textes.rename))
      await user.type(champ(), 'Chez nous')
      await user.dblClick(bouton(textes.save))
      await waitFor(() => expect(envois).toHaveLength(1))
      expect(bouton(textes.save)).toHaveAttribute('aria-busy', 'true')
      libere()
      await waitFor(() => expect(bulle()).toBe(textes.renamed('Chez nous')))
      expect(envois).toHaveLength(1)
    })

    it(
      'réseau coupé : l’erreur est dite, le champ reste ; « Enregistrer » rejoue le même renommage, à la même clé',
      async () => {
        const { envois, note } = api()
        let coupe = true
        serveur.use(
          http.patch(`${API}/household`, async ({ request }) => {
            await note(request)
            if (coupe) return HttpResponse.error()
            return HttpResponse.json({ custom_name: 'Chez nous', name_version: 4, patch: PATCH })
          }),
        )
        const user = userEvent.setup()
        monte()
        await titre()
        await renomme(user, 'Chez nous')

        expect(await screen.findByRole('alert', {}, APRES_LES_REPRISES)).toHaveTextContent(erreurs.reseau)
        expect(champ()).toHaveValue('Chez nous')
        coupe = false
        await user.click(bouton(textes.save))
        await waitFor(() => expect(bulle()).toBe(textes.renamed('Chez nous')))
        expect(new Set(envois.map((envoi) => envoi.key)).size).toBe(1)
      },
      APRES_LES_REPRISES.timeout + 2000,
    )

    it('hors ligne, le renommage attend le réseau et le dit ; « Annuler » le retire', async () => {
      const { envois, note } = api()
      serveur.use(
        http.patch(`${API}/household`, async ({ request }) => {
          await note(request)
          return HttpResponse.json({ custom_name: 'Chez nous', name_version: 4, patch: PATCH })
        }),
      )
      const user = userEvent.setup()
      monte()
      await titre()
      onlineManager.setOnline(false)
      await renomme(user, 'Chez nous')
      await waitFor(() => expect(bulle()).toBe(composants.enAttente))
      expect(bouton(textes.save)).toHaveAttribute('aria-busy', 'true')

      await user.click(bouton(composants.annuler))
      expect(screen.queryByRole('textbox', { name: textes.nameField })).not.toBeInTheDocument()
      onlineManager.setOnline(true)
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(envois).toEqual([])
    })
  })

  describe('la couleur de chacun', () => {
    it('toucher son avatar ouvre six pastilles ; la sienne est choisie, celle de Léa grisée ; « Ciel » l’écrit et l’avatar change', async () => {
      const { envois, note, relira } = api()
      serveur.use(
        http.put(`${API}/household/members/:id/color`, async ({ request }) => {
          await note(request)
          relira({ ...FOYER, members: [{ ...MOI, color_slot: 3 }, LEA] })
          return HttpResponse.json({ colors: [{ member_id: 'p1', color_slot: 3 }, { member_id: 'p2', color_slot: 2 }], patch: PATCH })
        }),
      )
      const user = userEvent.setup()
      const { container } = monte()
      await titre()

      await user.click(bouton(textes.color.open('Sam')))
      expect(bouton(textes.color.open('Sam'))).toHaveAttribute('aria-expanded', 'true')
      const grille = screen.getByRole('group', { name: textes.color.legend('Sam') })
      const pastilles = within(grille).getAllByRole('button')
      expect(pastilles.map((pastille) => pastille.getAttribute('aria-label'))).toEqual(['Jaune', 'Menthe, celle de Léa', 'Ciel', 'Rose', 'Orange', 'Lilas'])
      expect(pastilles.map((pastille) => pastille.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false', 'false', 'false', 'false'])
      expect(within(grille).getByRole('button', { name: 'Menthe, celle de Léa' })).toHaveAttribute('aria-disabled', 'true')
      expect(within(grille).getByRole('button', { name: 'Jaune' })).toHaveFocus()
      await verifieAxe(container)

      await user.click(within(grille).getByRole('button', { name: 'Ciel' }))
      await waitFor(() => expect(bulle()).toBe(plain(textes.color.done.mine)))
      expect(envois).toEqual([{ url: '/api/v1/household/members/p1/color', body: { color_slot: 3, expected_color_slot: 1 }, key: expect.stringMatching(/^".+"$/), ifMatch: null }])
      await waitFor(() => expect(couleurDe('Sam')).toBe('ciel'))
      expect(screen.queryByRole('group', { name: textes.color.legend('Sam') })).not.toBeInTheDocument()
      expect(bouton(textes.color.open('Sam'))).toHaveFocus()
    })

    it('la couleur prise par l’autre ne part pas, ni la sienne', async () => {
      const { envois } = api()
      const user = userEvent.setup()
      monte()
      await titre()
      await user.click(bouton(textes.color.open('Sam')))
      await user.click(bouton('Menthe, celle de Léa'))
      await user.click(bouton('Jaune'))
      expect(envois).toEqual([])
      expect(screen.getByRole('group', { name: textes.color.legend('Sam') })).toBeInTheDocument()
    })

    it('chacun peut changer la couleur de l’autre ; la marmite parle alors de l’autre', async () => {
      const { envois, note } = api()
      serveur.use(
        http.put(`${API}/household/members/:id/color`, async ({ request }) => {
          await note(request)
          return HttpResponse.json({ colors: [{ member_id: 'p1', color_slot: 1 }, { member_id: 'p2', color_slot: 6 }], patch: PATCH })
        }),
      )
      const user = userEvent.setup()
      monte()
      await titre()
      await user.click(bouton(textes.color.open('Léa')))
      const grille = screen.getByRole('group', { name: textes.color.legend('Léa') })
      expect(within(grille).getByRole('button', { name: 'Jaune, celle de Sam' })).toHaveAttribute('aria-disabled', 'true')
      await user.click(within(grille).getByRole('button', { name: 'Lilas' }))
      await waitFor(() => expect(envois).toHaveLength(1))
      expect(envois[0]?.url).toBe('/api/v1/household/members/p2/color')
      await waitFor(() => expect(bulle()).toBe(plain('Ça lui va bien\u202f!')))
    })

    it('ouvrir l’autre palette ferme la première : une seule à la fois', async () => {
      api()
      const user = userEvent.setup()
      monte()
      await titre()
      await user.click(bouton(textes.color.open('Sam')))
      await user.click(bouton(textes.color.open('Léa')))
      expect(screen.queryByRole('group', { name: textes.color.legend('Sam') })).not.toBeInTheDocument()
      expect(screen.getByRole('group', { name: textes.color.legend('Léa') })).toBeInTheDocument()
      await user.click(bouton(textes.color.open('Léa')))
      expect(screen.queryByRole('group', { name: textes.color.legend('Léa') })).not.toBeInTheDocument()
    })

    it('deux appuis en même temps sur la même couleur : « Léa vient de prendre cette couleur. », la grille se met à jour, rien ne change pour Sam', async () => {
      const { note, relira } = api()
      serveur.use(
        http.put(`${API}/household/members/:id/color`, async ({ request }) => {
          await note(request)
          relira({ ...FOYER, members: [MOI, { ...LEA, color_slot: 3 }] })
          return probleme(409, 'couleur_prise')
        }),
      )
      const user = userEvent.setup()
      monte()
      await titre()
      await user.click(bouton(textes.color.open('Sam')))
      await user.click(bouton('Ciel'))

      await waitFor(() => expect(bulle()).toBe(`${textes.color.taken.strong('Léa')} ${textes.color.taken.after}`))
      const grille = screen.getByRole('group', { name: textes.color.legend('Sam') })
      expect(within(grille).getByRole('button', { name: 'Ciel, celle de Léa' })).toHaveAttribute('aria-disabled', 'true')
      expect(within(grille).getByRole('button', { name: 'Menthe' })).not.toHaveAttribute('aria-disabled')
      expect(couleurDe('Sam')).toBe('jaune')
      expect(couleurDe('Léa')).toBe('ciel')
    })

    it('la couleur choisie pour Léa vient d’être donnée à Sam : la marmite le dit à Sam, pas « Sam vient de prendre cette couleur »', async () => {
      const { relira } = api()
      serveur.use(
        http.put(`${API}/household/members/:id/color`, () => {
          relira({ ...FOYER, members: [{ ...MOI, color_slot: 6 }, LEA] })
          return probleme(409, 'couleur_prise')
        }),
      )
      const user = userEvent.setup()
      monte()
      await titre()
      await user.click(bouton(textes.color.open('Léa')))
      await user.click(bouton('Lilas'))

      await waitFor(() => expect(bulle()).toBe(plain('C’est maintenant ta couleur. Choisis-en une autre.')))
      expect(couleurDe('Sam')).toBe('lilas')
      expect(couleurDe('Léa')).toBe('menthe')
    })

    it('Léa a changé de couleur depuis la lecture : « La couleur de Léa vient de changer. », et l’écran montre celle gardée', async () => {
      const { envois, note, relira } = api()
      serveur.use(
        http.put(`${API}/household/members/:id/color`, async ({ request }) => {
          await note(request)
          relira({ ...FOYER, members: [MOI, { ...LEA, color_slot: 3 }] })
          return probleme(409, 'couleur_changee')
        }),
      )
      const user = userEvent.setup()
      monte()
      await titre()
      await user.click(bouton(textes.color.open('Léa')))
      await user.click(bouton('Rose'))

      await waitFor(() => expect(bulle()).toBe(`${textes.color.changed.theirs('Léa')} ${textes.color.changed.after}`))
      expect(envois[0]?.body).toEqual({ color_slot: 4, expected_color_slot: 2 })
      expect(couleurDe('Léa')).toBe('ciel')
      const grille = screen.getByRole('group', { name: textes.color.legend('Léa') })
      expect(within(grille).getByRole('button', { name: 'Ciel' })).toHaveAttribute('aria-pressed', 'true')
      expect(within(grille).getByRole('button', { name: 'Rose' })).toHaveAttribute('aria-pressed', 'false')
    })

    it('sa propre couleur changée depuis la lecture : « Ta couleur vient de changer. »', async () => {
      const { relira } = api()
      serveur.use(
        http.put(`${API}/household/members/:id/color`, () => {
          relira({ ...FOYER, members: [{ ...MOI, color_slot: 6 }, LEA] })
          return probleme(409, 'couleur_changee')
        }),
      )
      const user = userEvent.setup()
      monte()
      await titre()
      await user.click(bouton(textes.color.open('Sam')))
      await user.click(bouton('Rose'))

      await waitFor(() => expect(bulle()).toBe(`${textes.color.changed.mine} ${textes.color.changed.after}`))
      expect(couleurDe('Sam')).toBe('lilas')
    })

    it('deux appuis rapides sur une pastille ne font qu’une écriture', async () => {
      const { envois, note } = api()
      let libere: () => void = () => undefined
      serveur.use(
        http.put(`${API}/household/members/:id/color`, async ({ request }) => {
          await note(request)
          await new Promise<void>((resolve) => {
            libere = resolve
          })
          return HttpResponse.json({ colors: [{ member_id: 'p1', color_slot: 4 }, { member_id: 'p2', color_slot: 2 }], patch: PATCH })
        }),
      )
      const user = userEvent.setup()
      monte()
      await titre()
      await user.click(bouton(textes.color.open('Sam')))
      await user.dblClick(bouton('Rose'))
      await user.click(bouton('Orange'))
      await waitFor(() => expect(envois).toHaveLength(1))
      libere()
      await waitFor(() => expect(bulle()).toBe(plain(textes.color.done.mine)))
      expect(envois).toHaveLength(1)
    })

    it('une erreur de réseau se dit, la palette reste ; la même couleur rejoue la même clé', async () => {
      const { envois, note } = api()
      let coupe = true
      serveur.use(
        http.put(`${API}/household/members/:id/color`, async ({ request }) => {
          await note(request)
          if (coupe) return HttpResponse.error()
          return HttpResponse.json({ colors: [{ member_id: 'p1', color_slot: 4 }, { member_id: 'p2', color_slot: 2 }], patch: PATCH })
        }),
      )
      const user = userEvent.setup()
      monte()
      await titre()
      await user.click(bouton(textes.color.open('Sam')))
      await user.click(bouton('Rose'))
      expect(await screen.findByRole('alert', {}, APRES_LES_REPRISES)).toHaveTextContent(erreurs.reseau)
      coupe = false
      await user.click(bouton('Rose'))
      await waitFor(() => expect(bulle()).toBe(plain(textes.color.done.mine)))
      expect(new Set(envois.map((envoi) => envoi.key)).size).toBe(1)
    }, APRES_LES_REPRISES.timeout + 2000)
  })
})
