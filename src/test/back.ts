import type { AnyRouter } from '@tanstack/react-router'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { expect } from 'vitest'

/**
 * La feuille qu'ouvre `opens` a son entrée d'historique, à la même adresse (recherche comprise) : le retour arrière du navigateur la
 * ferme et laisse sur l'écran ; fermée autrement (Échap), elle retire son entrée, et le retour suivant quitte l'écran.
 */
export async function expectBackCloses(router: AnyRouter, opens: () => Promise<HTMLElement>) {
  const { href } = router.history.location
  const entry = () => router.history.location.state.__TSR_index
  const before = entry()

  await opens()
  await waitFor(() => expect(entry()).toBe(before + 1))
  expect(router.history.location.href).toBe(href)
  act(() => router.history.back())
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(entry()).toBe(before)

  const sheet = await opens()
  await waitFor(() => expect(entry()).toBe(before + 1))
  fireEvent(sheet, new Event('cancel', { cancelable: true }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  await waitFor(() => expect(entry()).toBe(before))
}
