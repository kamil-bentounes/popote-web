import { test, expect } from './garde.ts'
import { attendLeRepos, ouvreLeBanc, tabJusqua } from './banc.ts'
import { rapport } from './aides/contraste.ts'

test('le lien d’évitement focalisé reste au-dessus d’un soleil de 700 px (elementFromPoint)', async ({ page }) => {
  await ouvreLeBanc(page)
  await tabJusqua(page, '#lien-evitement')
  const points = await page.evaluate(() => {
    const lien = document.getElementById('lien-evitement')!
    // Au milieu du banc, le défilement du focus peut viser le lien à sa place de repos, 7 rem plus haut : focalisé, il finit alors hors de la
    // fenêtre (vu sur iPhone), où `elementFromPoint` ne trouve rien. On mesure l'empilement, pas le défilement.
    lien.scrollIntoView({ block: 'center' })
    const { left, top, width, height } = lien.getBoundingClientRect()
    const sur = (x: number, y: number) => document.elementFromPoint(x, y)?.closest('#lien-evitement') === lien
    // Les coins sont arrondis : on vise le milieu de chaque bord, en retrait du contour.
    const milieu = top + height / 2
    return { centre: sur(left + width / 2, milieu), bordGauche: sur(left + 12, milieu), bordDroit: sur(left + width - 12, milieu) }
  })
  expect(points).toEqual({ centre: true, bordGauche: true, bordDroit: true })
})

const ANNEAUX = ['Bouton', 'En pause (aria-disabled), focalisable', 'Champ', 'Lien', 'Cases du code', 'Avatar', 'Place libre', 'À essayer : il bascule au clavier', 'Énergie : la poignée, les flèches et le champ']

for (const cas of ANNEAUX) {
  test(`anneau de focus au clavier : ${cas}, encre de 4 px cerné de jaune`, async ({ page }) => {
    await ouvreLeBanc(page)
    await tabJusqua(page, `[data-cas="${cas}"] :is(button, input)`)
    await attendLeRepos(page)
    const mesure = await page.evaluate(() => {
      const jeton = (nom: string) => {
        const sonde = document.createElement('i')
        sonde.style.color = `var(${nom})`
        document.body.append(sonde)
        const couleur = getComputedStyle(sonde).color
        sonde.remove()
        return couleur
      }
      const actif = document.activeElement!
      const porteur = actif.matches('.cases-champ > input') ? actif.nextElementSibling! : actif // l'anneau des cases est sur `.cases`, frère de leur champ réel
      const style = getComputedStyle(porteur)
      return { style: style.outlineStyle, largeur: style.outlineWidth, couleur: style.outlineColor, ombre: style.boxShadow, encre: jeton('--color-encre'), jaune: jeton('--color-jaune') }
    })
    expect({ style: mesure.style, largeur: mesure.largeur, couleur: mesure.couleur }).toEqual({ style: 'solid', largeur: '4px', couleur: mesure.encre })
    expect(mesure.ombre).toContain(`${mesure.jaune} 0px 0px 0px 11px`)
  })
}

test('le bouton occupé garde l’aspect du principal et son rond ; en pause, il prend celui du désactivé, sans rond, et reste au clavier', async ({ page }) => {
  await ouvreLeBanc(page)
  const bouton = (legende: string) => `[data-section="Bouton"] [data-cas="${legende}"] button`
  const style = (selecteur: string) =>
    page.locator(selecteur).evaluate((el) => ({
      fond: getComputedStyle(el).backgroundColor,
      couleur: getComputedStyle(el).color,
      rond: getComputedStyle(el, '::after').content,
    }))
  const principal = await style(bouton('Principal, au repos'))
  const desactive = await style(bouton('Désactivé'))
  const occupe = await style(bouton('Occupé (aria-busy)'))
  const pause = await style(bouton('En pause (aria-disabled), focalisable'))
  expect(principal.fond).not.toBe(desactive.fond)
  expect({ fond: occupe.fond, couleur: occupe.couleur }).toEqual({ fond: principal.fond, couleur: principal.couleur })
  expect(occupe.rond).not.toBe('none') // le rond qui tourne
  expect({ fond: pause.fond, couleur: pause.couleur }).toEqual({ fond: desactive.fond, couleur: desactive.couleur })
  expect(pause.rond).toBe('none')
  // Occupé et en pause restent dans l'ordre du clavier (le focus ne saute pas pendant l'attente) : `tabJusqua` lève s'ils n'y sont pas.
  await tabJusqua(page, bouton('Occupé (aria-busy)'))
  await tabJusqua(page, bouton('En pause (aria-disabled), focalisable'))
})

// Le halo (11 px) déborde sur les marges de 6 et 8 px qui séparent le champ de son libellé et de sa note : peint après eux, il en mangerait les lettres.
test.describe('le halo du focus', () => {
  // WebKit prend toute capture en injectant une feuille de style, que la CSP en `enforce` du banc refuse : la garde ferait échouer la
  // mesure. Ces essais mesurent des pixels, pas la CSP (garde.spec.ts et banc.axe.spec.ts la gardent sur le même banc, sans captures).
  test.use({ bypassCSP: true })

  for (const [cas, texte] of [['Champ', '.champ > label'], ['Champ', '.champ > small'], ['Cases du code', '.cases-code > label'], ['Cases du code', '.cases-message']]) {
    test(`passe sous le texte qui borde le champ : ${cas}, ${texte}, chaque trait reste`, async ({ page }) => {
      await ouvreLeBanc(page)
      const ecrit = page.locator(`[data-cas="${cas}"] ${texte}`)
      // Les deux images se prennent au même défilement : décalé d'une fraction de pixel, le lissage des lettres changerait sans halo.
      const defilement = await ecrit.evaluate((element) => {
        element.scrollIntoView({ block: 'center' })
        return Math.round(window.scrollY)
      })
      const image = async () => {
        await page.evaluate((y) => window.scrollTo(0, y), defilement)
        return page.screenshot({ clip: (await ecrit.boundingBox())!, animations: 'disabled' })
      }
      const avant = await image()
      await tabJusqua(page, `[data-cas="${cas}"] input`)
      await attendLeRepos(page)
      const apres = await image()
      const traitsEffaces = await page.evaluate(async (images) => {
        const pixels = async (png: string) => {
          const image = new Image()
          image.src = `data:image/png;base64,${png}`
          await image.decode()
          const toile = new OffscreenCanvas(image.width, image.height)
          const contexte = toile.getContext('2d')!
          contexte.drawImage(image, 0, 0)
          return contexte.getImageData(0, 0, image.width, image.height).data
        }
        const [a, b] = await Promise.all(images.map(pixels))
        // Un trait, c'est le cœur d'une lettre (l'encre, ou le gris #65568A de la note), effacé s'il devient aussi clair que le jaune (#FFC62E).
        // L'écart entre les deux seuils absorbe le lissage des bords, que le navigateur peut changer d'une image à l'autre.
        const somme = (p: Uint8ClampedArray, i: number) => p[i] + p[i + 1] + p[i + 2]
        let effaces = 0
        for (let i = 0; i < a.length; i += 4) if (somme(a, i) < 3 * 120 && somme(b, i) > 3 * 160) effaces++
        return effaces
      }, [avant.toString('base64'), apres.toString('base64')])
      expect(traitsEffaces).toBe(0)
    })
  }
})

// WebKit sur iPhone peint la case vide d'un bouton radio ou d'une case à cocher natifs en gris clair, rgb(205, 205, 205) : 1,59:1 sur
// le papier, quel que soit `accent-color`. Mesuré à l'écran, leur contour tient 3:1 (WCAG 1.4.11) dans chaque navigateur.
test.describe('le contour des cases natives', () => {
  // La capture de WebKit injecte une feuille de style, que la CSP du banc refuse (voir « le halo du focus »).
  test.use({ bypassCSP: true })

  for (const type of ['radio', 'checkbox']) {
    test(`le contour d’un ${type} natif vide tient 3:1 sur le papier`, async ({ page }) => {
      await ouvreLeBanc(page)
      await page.evaluate((type) => {
        const cadre = document.createElement('div')
        cadre.id = 'cadre-case'
        Object.assign(cadre.style, { position: 'fixed', top: '0', left: '0', zIndex: '1000', padding: '8px', background: '#fff' })
        const champ = document.createElement('input')
        champ.type = type
        champ.className = 'size-6'
        champ.setAttribute('aria-label', 'Case essayée')
        cadre.append(champ)
        document.body.append(cadre)
      }, type)
      const image = await page.locator('#cadre-case').screenshot({ animations: 'disabled' })
      const plusSombre = await page.evaluate(async (png) => {
        const lue = new Image()
        lue.src = `data:image/png;base64,${png}`
        await lue.decode()
        const toile = new OffscreenCanvas(lue.width, lue.height)
        const contexte = toile.getContext('2d')!
        contexte.drawImage(lue, 0, 0)
        const pixels = contexte.getImageData(0, 0, lue.width, lue.height).data
        let sombre = 0
        for (let i = 4; i < pixels.length; i += 4) if (pixels[i] + pixels[i + 1] + pixels[i + 2] < pixels[sombre] + pixels[sombre + 1] + pixels[sombre + 2]) sombre = i
        return `rgb(${pixels[sombre]}, ${pixels[sombre + 1]}, ${pixels[sombre + 2]})`
      }, image.toString('base64'))
      expect(rapport(plusSombre, 'rgb(255, 255, 255)')).toBeGreaterThanOrEqual(3)
    })
  }
})
