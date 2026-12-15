import { ErreurApi, ErreurReseau } from '../api/erreurs'
import { readErrorTrackingSettings } from '../api/ressources/error-tracking'
import { readFrontVersion } from '../api/ressources/version'
import { estEchecDeChargementDeModule } from '../etats/chargement-module'
import type { ErrorReport, Mechanism, Tracker } from './tracker'

const TIMEOUT_MS = 10_000
/**
 * The free plan takes 5,000 errors a month for the whole organisation, and the API keeps half of it (`docs/exploitation-front.md`): a few
 * reports are enough to see a defect, and a defect that loops, even through reloads, cannot drain the quota.
 */
const MAX_REPORTS_PER_SESSION = 5
/** Only a count: nothing of an error is written in the browser. */
const SENT_COUNT_KEY = 'popote.erreurs-signalees'
/** The route templates (never an address) of the gateway failures sent: one outage would otherwise be sent at each screen and retry. */
const GATEWAY_FAILURE_ROUTES_KEY = 'popote.pannes-de-passerelle-signalees'
/** The innermost frame of a stack, in Chrome (`at f (url:1:2)`) and in Firefox or Safari (`f@url:1:2`). */
const FIRST_FRAME = /([^\s(@]+):(\d+):(\d+)\)?$/m

let currentRoute: () => string | undefined = () => undefined
let tracker: Promise<Tracker | null> | undefined
/** Kept also in memory: the session storage may be refused (strict private browsing) or full. */
let sentCount = 0
const sentByThisPage = new Set<string>()
const gatewayFailureRoutes = new Set<string>()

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
    const gatewayFailureRoute = isGatewayFailure(error) ? (report.route ?? '') : undefined
    if (gatewayFailureRoute !== undefined && sentGatewayFailureRoutes().has(gatewayFailureRoute)) return
    if (!admit(fingerprint(error, report.route))) return
    if (gatewayFailureRoute !== undefined) rememberGatewayFailure(gatewayFailureRoute)
    tracker ??= loadTracker().catch(() => null)
    tracker.then((loaded) => loaded?.send(error, report)).catch(() => undefined)
  } catch {
    // Reporting an error must never cause another one.
  }
}

/**
 * A refusal of the API, a network cut, a cancelled request or a code chunk gone with a deployment is not a defect of the app. Neither is
 * a `503`: the API means it (a service or the database down, "try again"), and its own tracking has the cause.
 */
function isDefectOfTheApp(error: unknown): error is Error {
  if (!(error instanceof Error)) return false
  if (error instanceof ErreurApi) return error.status >= 500 && error.status !== 503
  return !(error instanceof ErreurReseau) && error.name !== 'AbortError' && !estEchecDeChargementDeModule(error)
}

/** The relay answering for an API it could not reach (`502`) or that did not answer in time (`504`). */
function isGatewayFailure(error: Error): boolean {
  return error instanceof ErreurApi && (error.status === 502 || error.status === 504)
}

function routeOrNothing(): string | undefined {
  try {
    return currentRoute()
  } catch {
    return undefined
  }
}

/** Never the message: the same defect may hold different data at each throw. */
function fingerprint(error: Error, route: string | undefined): string {
  const frame = FIRST_FRAME.exec(error.stack ?? '')
  const location = frame === null ? '' : `${frame[1]!.replace(/[?#].*$/, '')}:${frame[2]}:${frame[3]}`
  return `${error.name}|${route ?? ''}|${location}`
}

function admit(errorFingerprint: string): boolean {
  if (sentByThisPage.has(errorFingerprint)) return false
  const sent = Math.max(sentCount, storedCount())
  if (sent >= MAX_REPORTS_PER_SESSION) return false
  sentByThisPage.add(errorFingerprint)
  sentCount = sent + 1
  try {
    sessionStorage.setItem(SENT_COUNT_KEY, String(sentCount))
  } catch {
    // The memory alone counts.
  }
  return true
}

function sentGatewayFailureRoutes(): ReadonlySet<string> {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(GATEWAY_FAILURE_ROUTES_KEY) ?? '[]')
    if (Array.isArray(stored)) for (const route of stored) if (typeof route === 'string') gatewayFailureRoutes.add(route)
  } catch {
    // The memory alone remembers.
  }
  return gatewayFailureRoutes
}

function rememberGatewayFailure(route: string): void {
  gatewayFailureRoutes.add(route)
  try {
    sessionStorage.setItem(GATEWAY_FAILURE_ROUTES_KEY, JSON.stringify([...gatewayFailureRoutes]))
  } catch {
    // The memory alone remembers.
  }
}

function storedCount(): number {
  try {
    const stored = Number(sessionStorage.getItem(SENT_COUNT_KEY))
    return Number.isSafeInteger(stored) && stored > 0 ? stored : 0
  } catch {
    return 0
  }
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
