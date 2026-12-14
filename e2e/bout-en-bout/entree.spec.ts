import { expect, test } from '../garde.ts'
import { creeUnFoyer, entreParLeCode } from './aides/pile.ts'

test('Sam entre par le code reçu dans la boîte de la pile : la vraie API ouvre sa session, Aujourd’hui s’affiche', async ({ page, context }) => {
  const sam = creeUnFoyer()

  await entreParLeCode(page, sam)

  await expect(page.getByRole('heading', { name: 'Aujourd’hui', level: 1 })).toBeVisible()
  const session = (await context.cookies()).find((cookie) => cookie.name === '__Host-popote_session')
  expect(session).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Lax', path: '/' })
  const moi = await page.request.get('/api/v1/me')
  expect(moi.status()).toBe(200)
  expect(await moi.json()).toMatchObject({ id: sam.id, email: sam.email, household: { id: sam.foyer } })
})
