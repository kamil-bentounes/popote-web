import { ErreurApi, ErreurReseau } from '../api/erreurs'
import { readErrorTrackingSettings } from '../api/ressources/error-tracking'
import { readFrontVersion } from '../api/ressources/version'
import { estEchecDeChargementDeModule } from '../etats/chargement-module'
import type { ErrorReport, Mechanism, Tracker } from './tracker'

const TIMEOUT_MS = 10_000
/**
 * The free plan takes 5,000 errors a month for the whole organisation, and the API keeps half of it (`docs/exploitation-front.md`): a few
 * reports are enough to see a defect, the same error is sent once per tab session, and a defect that loops cannot drain the quota.
 */
const MAX_REPORTS_PER_SESSION = 5
const SENT_KEY = 'popote.erreurs-signalees'
/** The innermost frame of a stack, in Chrome (`at f (url:1:2)`) and in Firefox or Safari (`f@url:1:2`). */
const FIRST_FRAME = /([^\s(@]+):(\d+):(\d+)\)?$/m
/** The name of an error class; any other name (set by hand, it may hold anything) counts as `Error`. */
const ERROR_NAME = /^[A-Za-z_$][\w$]{0,99}$/

let currentRoute: () => string | undefined = () => undefined
let tracker: Promise<Tracker | null> | undefined
/** What this tab has sent, kept also in memory: the session storage may be refused (strict private browsing) or full. */
let sentInMemory: readonly string[] = []

/**
 * Listens to the uncaught errors and the rejected promises of the window, as early as possible. `route` gives the template of the current
 * route, never its address.
 */
export function startErrorTracking(target: Window, route: () => string | undefined): void {
  currentRoute = route
  target.addEventListener('error', (event) => trackError(event.error, { mechanism: 'onerror' }))
  target.addEventListener('unhandledrejection', (event) => trackError(event.reason, { mechanism: 'onunhandledrejection' }))
}

/**
 * Sends a defect of the app to Sentry, if the relay gives a DSN. The SDK is loaded at the first error sent only, never at start-up. Never
 * throws: it runs inside our error screens.
 */
export function trackError(error: unknown, { mechanism, reference }: { mechanism: Mechanism; reference?: string }): void {
  try {
    if (!isDefectOfTheApp(error)) return
    const report: ErrorReport = { route: routeOrNothing(), reference, mechanism }
    if (!admit(fingerprint(error, report.route))) return
    tracker ??= loadTracker().catch(() => null)
    tracker.then((loaded) => loaded?.send(error, report)).catch(() => undefined)
  } catch {
    // Reporting an error must never cause another one.
  }
}

/** A refusal of the API, a network cut, a cancelled request or a code chunk gone with a deployment is not a defect of the app. */
function isDefectOfTheApp(error: unknown): error is Error {
  if (!(error instanceof Error)) return false
  if (error instanceof ErreurApi) return error.status >= 500
  return !(error instanceof ErreurReseau) && error.name !== 'AbortError' && !estEchecDeChargementDeModule(error)
}

function routeOrNothing(): string | undefined {
  try {
    return currentRoute()
  } catch {
    return undefined
  }
}

/** Kept in this tab's storage: never the message, a free name or the query of a script's address, which may hold what the person typed. */
function fingerprint(error: Error, route: string | undefined): string {
  const name = ERROR_NAME.test(error.name) ? error.name : 'Error'
  const frame = FIRST_FRAME.exec(error.stack ?? '')
  const location = frame === null ? '' : `${frame[1]!.replace(/[?#].*$/, '')}:${frame[2]}:${frame[3]}`
  return `${name}|${route ?? ''}|${location}`
}

function admit(errorFingerprint: string): boolean {
  const sent = sentThisSession()
  if (sent.length >= MAX_REPORTS_PER_SESSION || sent.includes(errorFingerprint)) return false
  sentInMemory = [...sent, errorFingerprint]
  try {
    sessionStorage.setItem(SENT_KEY, JSON.stringify(sentInMemory))
  } catch {
    // The memory alone counts.
  }
  return true
}

function sentThisSession(): readonly string[] {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(SENT_KEY) ?? '[]')
    if (Array.isArray(stored) && stored.every((item) => typeof item === 'string')) return [...new Set([...stored, ...sentInMemory])]
  } catch {
    // The memory alone counts.
  }
  return sentInMemory
}

async function loadTracker(): Promise<Tracker | null> {
  const settings = await readErrorTrackingSettings(AbortSignal.timeout(TIMEOUT_MS))
  if (settings === null) return null
  const [{ createTracker }, release] = await Promise.all([
    import('./tracker'),
    readFrontVersion(AbortSignal.timeout(TIMEOUT_MS)).catch(() => null),
  ])
  return createTracker({ ...settings, release, origin: location.origin })
}
