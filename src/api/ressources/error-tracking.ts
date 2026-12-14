/** The same form as the relay's (`relais/src/index.ts`): only an ingestion host of Sentry's EU region (D4). */
const EU_DSN = /^https:\/\/[0-9a-f]{32}@o\d{1,20}\.ingest\.de\.sentry\.io\/\d{1,20}$/

export interface ErrorTrackingSettings {
  dsn: string
  environment: 'essai' | 'prod'
}

/**
 * The error tracking settings the relay serves; `null` when nothing must be sent: no DSN (`204`), a page of the development server, a
 * refusal, or a form the relay would never give. Read by `src/error-tracking/report.ts` at the first error, outside React.
 */
export async function readErrorTrackingSettings(signal: AbortSignal): Promise<ErrorTrackingSettings | null> {
  const response = await fetch('/suivi-des-erreurs.json', { cache: 'no-store', signal })
  if (response.status !== 200) return null
  const body: unknown = await response.json()
  if (typeof body !== 'object' || body === null) return null
  const { dsn, environment } = body as Record<string, unknown>
  if (typeof dsn !== 'string' || !EU_DSN.test(dsn) || (environment !== 'essai' && environment !== 'prod')) return null
  return { dsn, environment }
}
