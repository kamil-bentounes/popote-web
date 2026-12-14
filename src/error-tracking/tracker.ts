import {
  BrowserClient,
  defaultStackParser,
  makeFetchTransport,
  Scope,
  type BrowserOptions,
  type ErrorEvent,
  type Exception,
  type StackFrame,
} from '@sentry/browser'

/** How the error reached us: a global listener (not handled) or one of our error screens (handled). */
export type Mechanism = 'onerror' | 'onunhandledrejection' | 'error-screen' | 'last-resort'

export interface TrackerSettings {
  dsn: string
  environment: 'essai' | 'prod'
  /** The version of the front, read in `version.json`; `null` when unreadable. */
  release: string | null
  /** The origin of the app: a frame of any other origin (an extension, another site) loses its address. */
  origin: string
}

export interface ErrorReport {
  /** The template of the route (`/recettes/$recipeId`), never the address the person visited. */
  route?: string
  /** The request id of the API, which links this report to the API's own. */
  reference?: string
  mechanism: Mechanism
}

export interface Tracker {
  send(error: Error, report: ErrorReport): void
}

const HANDLED: ReadonlySet<Mechanism> = new Set(['error-screen', 'last-resort'])

const ROUTE = /^\/[\w./$-]{0,200}$/
const REFERENCE = /^[0-9a-f]{32}$/
const RELEASE = /^[0-9A-Za-z._+-]{1,30}$/
const ERROR_TYPE = /^[A-Za-z_$][\w$]{0,99}$/
const MECHANISM = /^[a-z-]{1,30}$/
// `?` is the name the stack parser gives an anonymous function.
const FUNCTION_NAME = /^[\w$.<>[\] ?]{1,200}$/
const PATH_SEGMENT = /^[\w.-]{1,100}$/
const IDENTIFIER = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{16,}|\d+)$/i

/**
 * The SDK collects by default; the allow-list of `keepOnly` drops all of it anyway, but `userInfo: false` is also what tells Sentry never
 * to infer the address of the sender from the connection (`infer_ip: never`).
 */
const COLLECT_NOTHING: BrowserOptions['dataCollection'] = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  urlQueryParams: false,
  stackFrameVariables: false,
  frameContextLines: 0,
}

/**
 * A Sentry client of our own, never the global one of `Sentry.init`: no integration (no global handler, no breadcrumb, no trace, no
 * session, no replay), no client report. Our listeners (`report.ts`) decide what is sent; `keepOnly` decides what of it leaves.
 */
export function createTracker(settings: TrackerSettings, transport: BrowserOptions['transport'] = makeFetchTransport): Tracker {
  const client = new BrowserClient({
    dsn: settings.dsn,
    transport,
    stackParser: defaultStackParser,
    integrations: [],
    sendClientReports: false,
    maxBreadcrumbs: 0,
    dataCollection: COLLECT_NOTHING,
    beforeSend: (event) => keepOnly(event, settings),
  })
  client.init()
  return {
    send(error, report) {
      const scope = new Scope()
      if (report.route !== undefined) scope.setTag('route', report.route)
      if (report.reference !== undefined) scope.setTag('reference', report.reference)
      client.captureException(error, { mechanism: { type: report.mechanism, handled: HANDLED.has(report.mechanism) } }, scope)
    },
  }
}

/**
 * A new event made of what may leave, and nothing else: the type of the error, its stack, the route, the reference, the version and the
 * environment. Never the message, the request, the user, a context, an extra or a breadcrumb. What is not in the expected form is dropped.
 */
function keepOnly(event: ErrorEvent, settings: TrackerSettings): ErrorEvent | null {
  const values = event.exception?.values
  if (values === undefined || values.length === 0) return null
  const route = matching(event.tags?.route, ROUTE)
  const reference = matching(event.tags?.reference, REFERENCE)
  const release = matching(settings.release, RELEASE)
  return {
    type: undefined,
    event_id: event.event_id,
    timestamp: event.timestamp,
    platform: 'javascript',
    level: 'error',
    environment: settings.environment,
    ...(release !== undefined && { release }),
    ...(route !== undefined && { transaction: route }),
    tags: { ...(route !== undefined && { route }), ...(reference !== undefined && { reference }) },
    exception: { values: values.map((exception) => keptException(exception, settings.origin)) },
  }
}

function keptException(exception: Exception, origin: string): Exception {
  const { mechanism, stacktrace } = exception
  return {
    type: matching(exception.type, ERROR_TYPE) ?? 'Error',
    ...(mechanism !== undefined && {
      mechanism: { type: matching(mechanism.type, MECHANISM) ?? 'generic', handled: mechanism.handled === true },
    }),
    ...(stacktrace?.frames !== undefined && { stacktrace: { frames: stacktrace.frames.map((frame) => keptFrame(frame, origin)) } }),
  }
}

function keptFrame(frame: StackFrame, origin: string): StackFrame {
  const name = matching(frame.function, FUNCTION_NAME)
  const filename = frame.filename === undefined ? undefined : keptAddress(frame.filename, origin)
  return {
    ...(name !== undefined && { function: name }),
    ...(filename !== undefined && { filename }),
    ...(Number.isInteger(frame.lineno) && { lineno: frame.lineno }),
    ...(Number.isInteger(frame.colno) && { colno: frame.colno }),
    ...(typeof frame.in_app === 'boolean' && { in_app: frame.in_app }),
  }
}

/** An address of the app without its query, its fragment or its identifiers; `undefined` for any other origin. */
function keptAddress(address: string, origin: string): string | undefined {
  if (!URL.canParse(address)) return undefined
  const url = new URL(address)
  if (url.origin !== origin) return undefined
  const path = url.pathname
    .split('/')
    .map((segment) => (segment === '' || (PATH_SEGMENT.test(segment) && !IDENTIFIER.test(segment)) ? segment : ':id'))
    .join('/')
  return origin + path
}

function matching(value: unknown, form: RegExp): string | undefined {
  return typeof value === 'string' && form.test(value) ? value : undefined
}
