import type { Page } from '@playwright/test'

/**
 * Un authentificateur de plateforme de Chromium (l'empreinte du téléphone) : il vérifie la personne et répond seul. Ses clés sont
 * synchronisées (BE et BS), comme celles d'un téléphone ou d'un gestionnaire de mots de passe.
 */
export async function virtualAuthenticator(page: Page) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('WebAuthn.enable', { enableUI: false })
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
      defaultBackupEligibility: true,
      defaultBackupState: true,
    },
  })
  return { cdp, authenticatorId }
}
