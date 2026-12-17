import { randomBytes, randomInt, randomUUID } from 'node:crypto'
import type { BrowserContext, Request } from '@playwright/test'
import { AUJOURDHUI } from '../aides/aujourdhui.ts'
import { NO_GOALS } from '../aides/objectifs.ts'
import { QUIET_POPOTE } from '../aides/popote.ts'

/*
 * Le monde des scénarios du parcours (spec « Entrer », § 12) : une seule API simulée, avec son état, que partagent les navigateurs de Sam
 * et de Léa. Ce que l'un fait, l'autre le lit à sa requête suivante. La boîte des mails est celle de ce monde : l'environnement d'essai et
 * sa boîte de test ne sont pas joignables d'ici, ces scénarios en sont la doublure locale. Les réponses suivent `src/api/schema.d.ts`, et,
 * pour les routes encore en revue côté API (départ, retrait, suppression, demande d'un nouveau lien), les contrats de leurs branches.
 */

const DAY_MS = 86_400_000
const INVITATION_LIFETIME_MS = 7 * DAY_MS
const DELETION_DELAY_MS = 30 * DAY_MS
/** Les codes faux tolérés avant la pause : la règle vit dans l'API, ce chiffre n'est que celui de ce monde. */
const WRONG_CODES_BEFORE_PAUSE = 3
const PAUSE_SECONDS = 300
const PROBLEM = 'application/problem+json'

type Role = 'owner' | 'member'

interface Person {
  id: string
  email: string
  firstName: string
  householdId: string | null
  role: Role | null
  leftAt: string | null
  leftReason: 'left' | 'removed' | null
  otherMemberFirstName: string | null
  passkeys: string[]
}

interface Invitation {
  id: string
  token: string
  householdId: string
  firstName: string
  email: string
  status: 'sent' | 'opened' | 'accepted'
  createdAt: string
  expiresAt: string
  renewalRequestedAt: string | null
  /** L'hôte a vu le lien (il l'a copié) : l'invité prouve sa boîte par un code. */
  needsMailCode: boolean
}

interface CodeRequest {
  id: string
  email: string
  code: string
}

interface Session {
  id: string
  personId: string
  /** La clé qui l'a ouverte ; null pour un code ou une invitation. */
  passkeyId: string | null
  browser: string
  os: string
  createdAt: string
}

export type MailKind = 'login-code' | 'reauthentication-code' | 'invitation' | 'invitation-code' | 'renewal-request' | 'removed'

export interface Mail {
  to: string
  kind: MailKind
  code?: string
  link?: string
}

/** Un navigateur : la session qu'il porte (le cookie de la vraie API) et la preuve qu'il a faite. */
export interface Device {
  readonly browser: string
  readonly os: string
  sessionId: string | null
  proven: boolean
}

interface Reply {
  status: number
  json?: unknown
  headers?: Record<string, string>
}

const problem = (status: number, code: string, extra: object = {}): Reply => ({ status, json: { title: code, code, ...extra } })
const apiPath = (url: URL) => url.pathname.replace(/^\/api\/v1/, '')
const now = () => new Date().toISOString()
const sixDigits = () => String(randomInt(1_000_000)).padStart(6, '0')

export class World {
  readonly mails: Mail[] = []
  private readonly people: Person[] = []
  private readonly households = new Map<string, string>()
  private readonly invitations: Invitation[] = []
  private readonly codeRequests: CodeRequest[] = []
  private readonly sessions: Session[] = []
  /** Les sessions ouvertes quand leur compte a été supprimé : elles rendent `401 compte_supprime` (0606 de l'API). */
  private readonly deletedAccountSessions = new Set<string>()
  /** Les routes (« DELETE /me ») dont la prochaine réponse se perd : l'API agit, le navigateur n'en reçoit rien. */
  private readonly lostReplies = new Set<string>()
  private wrongCodes = 0
  private readonly origin: string
  private readonly resendAfterSeconds: number

  /** `origin` : celle des liens des mails ; `resendAfterSeconds` : l'attente avant un nouveau code, que l'API fixe. */
  constructor(origin: string, resendAfterSeconds: number) {
    this.origin = origin
    this.resendAfterSeconds = resendAfterSeconds
  }

  /** Une personne propriétaire de son foyer, seule. */
  addOwner(firstName: string, email: string) {
    const householdId = randomUUID()
    this.households.set(householdId, `Foyer de ${firstName}`)
    return this.addPerson({ firstName, email, householdId, role: 'owner' })
  }

  /** Une personne déjà dans le foyer de `ownerId`. */
  addMember(firstName: string, email: string, ownerId: string) {
    return this.addPerson({ firstName, email, householdId: this.person(ownerId).householdId, role: 'member' })
  }

  /** Une session déjà ouverte : le navigateur entre sans passer par la porte. */
  signIn(device: Device, personId: string) {
    device.sessionId = this.openSession(device, personId)
  }

  /** La prochaine réponse de `route` (« DELETE /me ») se perd en chemin : l'API l'a traitée, la connexion tombe avant la réponse. */
  loseNextReply(route: string) {
    this.lostReplies.add(route)
  }

  /** Les sessions de la personne ont échu : à sa prochaine requête, chacun de ses navigateurs revient à la porte. */
  expireSessions(email: string) {
    this.closeSessions((session) => this.person(session.personId).email === email)
  }

  /** Les sept jours de l'invitation ont passé. */
  expire(email: string) {
    this.invitationOf(email).expiresAt = new Date(Date.now() - 1000).toISOString()
  }

  lastMail(to: string, kind: MailKind): Mail {
    const mail = this.mails.findLast((candidate) => candidate.to === to && candidate.kind === kind)
    if (mail === undefined) throw new Error(`aucun mail « ${kind} » pour ${to}`)
    return mail
  }

  /** Ce que la base dirait de la personne : `undefined` une fois son compte supprimé. */
  find(email: string) {
    const person = this.people.find((candidate) => candidate.email === email)
    return person && { role: person.role, householdId: person.householdId, leftReason: person.leftReason }
  }

  /** Branche le navigateur sur ce monde : toute requête de `/api` y trouve sa réponse, sinon une 404. */
  async connect(context: BrowserContext, device: Device) {
    await context.route('**/api/**', async (route) => {
      const request = route.request()
      const reply = this.answer(device, request)
      if (this.lostReplies.delete(`${request.method()} ${apiPath(new URL(request.url()))}`)) return route.abort('connectionreset')
      await route.fulfill({
        status: reply.status,
        headers: reply.headers,
        contentType: reply.status >= 400 ? PROBLEM : 'application/json',
        body: reply.json === undefined ? '' : JSON.stringify(reply.json),
      })
    })
  }

  private answer(device: Device, request: Request): Reply {
    const url = new URL(request.url())
    const path = apiPath(url)
    const route = `${request.method()} ${path}`
    const body = (request.postDataJSON() ?? {}) as Record<string, unknown>
    switch (route) {
      case 'POST /login-codes':
        return this.sendLoginCode(String(body.email))
      case 'POST /sessions':
        return this.openSessionFrom(device, body)
      case 'POST /passkey-challenges':
        return { status: 200, json: { options: { challenge: randomBytes(16).toString('base64url'), rpId: 'localhost', timeout: 60_000, userVerification: 'required', allowCredentials: [] } } }
      case 'POST /invitations/inspections':
        return this.inspect(String(body.token))
      case 'POST /invitations/codes':
        return this.sendInvitationCode(String(body.token))
      case 'POST /invitations/acceptances':
        return this.accept(device, body)
      case 'POST /invitations/renewal-requests':
        return this.requestRenewal(String(body.token))
    }

    const me = this.sessionPerson(device)
    if (me === undefined) return problem(401, device.sessionId !== null && this.deletedAccountSessions.has(device.sessionId) ? 'compte_supprime' : 'non_authentifie')
    switch (route) {
      case 'GET /me':
        return { status: 200, json: this.describe(me) }
      case 'DELETE /me':
        return this.deleteAccount(device, me)
      case 'GET /me/today':
        return { status: 200, json: AUJOURDHUI }
      case 'GET /me/goals':
        return { status: 200, json: NO_GOALS }
      case 'GET /me/budget':
        return { status: 200, json: { tile: { state: 'not_set' } } }
      case 'POST /me/passkey-challenges':
        return this.passkeyChallenge(me, String(body.purpose))
      case 'POST /me/passkeys':
        return this.registerPasskey(device, me, body)
      case 'GET /me/passkeys':
        return { status: 200, json: { items: me.passkeys.map((id) => this.describePasskey(id, device)), next_cursor: null } }
      case 'POST /me/reauthentication-codes':
        return this.sendReauthenticationCode(me)
      case 'POST /me/reauthentication':
        return this.reauthenticate(device, body)
      case 'GET /me/sessions':
        return { status: 200, json: { items: this.sessionsOf(me, device), next_cursor: null } }
      case 'DELETE /me/sessions':
        if (url.searchParams.get('scope') !== 'others') return problem(422, 'portee_inconnue')
        this.closeSessions((session) => session.personId === me.id && session.id !== device.sessionId)
        return { status: 204 }
      case 'GET /household':
        return this.household(me)
      case 'GET /me/settings':
        return { status: 200, json: this.settings(me) }
      case 'GET /me/invitations':
        return { status: 200, json: { items: this.invitationsOf(me), next_cursor: null } }
      case 'POST /me/invitations':
        return this.invite(me, body)
      case 'POST /me/household-departure':
        return this.leave(device, me)
    }
    if (route.startsWith('DELETE /me/sessions/')) {
      const id = path.slice('/me/sessions/'.length)
      this.closeSessions((session) => session.personId === me.id && session.id === (id === 'current' ? device.sessionId : id))
      return { status: 204 }
    }
    if (route.startsWith('DELETE /household/members/')) return this.remove(device, me, path.slice('/household/members/'.length))
    const copied = /^POST \/me\/invitations\/([^/]+)\/links$/.exec(route)
    if (copied !== null) return this.copyLink(me, copied[1]!)
    if (url.pathname in QUIET_POPOTE) return { status: 200, json: QUIET_POPOTE[url.pathname] }
    return problem(404, 'introuvable')
  }

  private addPerson({ firstName, email, householdId, role }: Pick<Person, 'firstName' | 'email' | 'householdId' | 'role'>) {
    const person: Person = { id: randomUUID(), email, firstName, householdId, role, leftAt: null, leftReason: null, otherMemberFirstName: null, passkeys: [] }
    this.people.push(person)
    return person.id
  }

  private person(id: string) {
    const person = this.people.find((candidate) => candidate.id === id)
    if (person === undefined) throw new Error(`personne inconnue ${id}`)
    return person
  }

  private invitationOf(email: string) {
    const invitation = this.invitations.findLast((candidate) => candidate.email === email)
    if (invitation === undefined) throw new Error(`aucune invitation pour ${email}`)
    return invitation
  }

  private openSession(device: Device, personId: string, passkeyId: string | null = null) {
    const session: Session = { id: randomUUID(), personId, passkeyId, browser: device.browser, os: device.os, createdAt: now() }
    this.sessions.push(session)
    device.proven = false
    return session.id
  }

  private sessionPerson(device: Device) {
    const session = this.sessions.find((candidate) => candidate.id === device.sessionId)
    return session && this.people.find((person) => person.id === session.personId)
  }

  private closeSessions(matches: (session: Session) => boolean) {
    for (let index = this.sessions.length - 1; index >= 0; index -= 1) if (matches(this.sessions[index]!)) this.sessions.splice(index, 1)
  }

  private membersOf(householdId: string | null) {
    return householdId === null ? [] : this.people.filter((person) => person.householdId === householdId)
  }

  private otherMember(me: Person) {
    return this.membersOf(me.householdId).find((person) => person.id !== me.id)
  }

  private describe(person: Person) {
    return {
      id: person.id,
      email: person.email,
      display_name: person.firstName,
      household: person.householdId === null ? null : { id: person.householdId, name: this.households.get(person.householdId) },
      role: person.role,
      left_household_at: person.leftAt,
      left_reason: person.leftReason,
      other_member_first_name: person.otherMemberFirstName,
      scheduled_deletion_at: person.leftAt === null ? null : new Date(Date.parse(person.leftAt) + DELETION_DELAY_MS).toISOString(),
    }
  }

  private describePasskey(id: string, device: Device) {
    const openedThisSession = this.sessions.some((session) => session.id === device.sessionId && session.passkeyId === id)
    return { id, name: 'Clé de l’appareil', created_at: now(), last_used_at: null, device_type: 'multi_device', backed_up: true, transports: ['internal'], opened_this_session: openedThisSession }
  }

  private sendLoginCode(email: string): Reply {
    const request: CodeRequest = { id: randomUUID(), email, code: sixDigits() }
    this.codeRequests.push(request)
    // Une adresse inconnue reçoit la même réponse : la porte ne dit pas qui a un compte.
    if (this.people.some((person) => person.email === email)) this.mails.push({ to: email, kind: 'login-code', code: request.code })
    return { status: 202, json: { code_request_id: request.id, expires_in_s: 600, resend_after_s: this.resendAfterSeconds, message: 'Un code est parti.' } }
  }

  private openSessionFrom(device: Device, body: Record<string, unknown>): Reply {
    if (body.method === 'passkey') {
      const credential = body.credential as { id: string; response: { userHandle: string } }
      const owner = this.people.find((person) => person.passkeys.includes(credential.id))
      if (owner === undefined || Buffer.from(credential.response.userHandle, 'base64url').toString() !== owner.id) return problem(401, 'cle_refusee')
      device.sessionId = this.openSession(device, owner.id, credential.id)
      return { status: 201, json: { id: device.sessionId } }
    }
    if (this.wrongCodes >= WRONG_CODES_BEFORE_PAUSE) return { ...problem(429, 'trop_de_demandes'), headers: { 'Retry-After': String(PAUSE_SECONDS) } }
    // Seul le dernier code demandé pour l'adresse vaut : le nouveau code éteint l'ancien.
    const latest = this.codeRequests.findLast((candidate) => candidate.email === body.email)
    const person = this.people.find((candidate) => candidate.email === body.email)
    if (latest === undefined || latest.id !== body.code_request_id || latest.code !== body.code || person === undefined) {
      this.wrongCodes += 1
      return problem(401, 'code_incorrect')
    }
    this.wrongCodes = 0
    device.sessionId = this.openSession(device, person.id)
    return { status: 201, json: { id: device.sessionId } }
  }

  private passkeyChallenge(me: Person, purpose: string): Reply {
    // Les gestes sensibles de ces scénarios se prouvent par un code : la personne n'a pas de clé sur ce navigateur.
    if (purpose === 'reauthentication') return problem(409, 'aucune_cle')
    return {
      status: 200,
      json: {
        options: {
          challenge: randomBytes(16).toString('base64url'),
          rp: { id: 'localhost', name: 'Popote' },
          user: { id: Buffer.from(me.id).toString('base64url'), name: me.email, displayName: me.firstName },
          pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
          authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
          excludeCredentials: [],
        },
      },
    }
  }

  private registerPasskey(device: Device, me: Person, body: Record<string, unknown>): Reply {
    const { id } = body.credential as { id: string }
    me.passkeys.push(id)
    return { status: 201, json: this.describePasskey(id, device) }
  }

  private sendReauthenticationCode(me: Person): Reply {
    const request: CodeRequest = { id: randomUUID(), email: me.email, code: sixDigits() }
    this.codeRequests.push(request)
    this.mails.push({ to: me.email, kind: 'reauthentication-code', code: request.code })
    return { status: 202, json: { code_request_id: request.id, resend_after_s: this.resendAfterSeconds } }
  }

  private reauthenticate(device: Device, body: Record<string, unknown>): Reply {
    const request = this.codeRequests.find((candidate) => candidate.id === body.code_request_id)
    if (request === undefined || request.code !== body.code) return problem(401, 'code_incorrect')
    device.proven = true
    return { status: 204 }
  }

  private sessionsOf(me: Person, device: Device) {
    return this.sessions
      .filter((session) => session.personId === me.id)
      .map(({ id, browser, os, createdAt }) => ({ id, browser, os, created_at: createdAt, last_seen_at: createdAt, opened_with: 'code', current: id === device.sessionId }))
  }

  /** L'état des cartes des réglages (popote-api #770) : ces scénarios n'en lisent que la carte du foyer, le reste est celui d'un foyer neuf. */
  private settings(me: Person) {
    const inHousehold = me.householdId !== null
    const household = inHousehold ? { state: this.membersOf(me.householdId).length === 2 ? 'two' : 'alone' } : null
    return {
      cards: {
        goals: inHousehold ? { state: 'to_set', energy_kcal: null, protein_g: null, pending: null } : null,
        notifications: { state: 'off', devices_activated: 0 },
        kitchen: inHousehold ? { state: 'to_set', appliances: [], supplement: null } : null,
        household,
        popote: null,
        help: { open_reports: 0, fixed_unseen: 0 },
      },
      dots: { to_set: [...(inHousehold ? ['goals', 'kitchen'] : []), 'notifications'], green: [] },
    }
  }

  private household(me: Person): Reply {
    if (me.householdId === null) return problem(403, 'aucun_foyer')
    const members = this.membersOf(me.householdId).map((person, index) => ({
      id: person.id,
      first_name: person.firstName,
      role: person.role,
      is_me: person.id === me.id,
      color_slot: index + 1,
    }))
    return { status: 200, json: { id: me.householdId, name: this.households.get(me.householdId), custom_name: null, name_version: 0, seats: 2, members } }
  }

  private statusOf(invitation: Invitation) {
    if (invitation.status !== 'accepted' && Date.parse(invitation.expiresAt) < Date.now()) return 'expired'
    return invitation.status
  }

  private invitationsOf(me: Person) {
    return this.invitations
      .filter((invitation) => invitation.householdId === me.householdId)
      .toReversed()
      .map((invitation) => ({
        id: invitation.id,
        first_name: invitation.firstName,
        email: invitation.email,
        status: this.statusOf(invitation),
        mail: { state: 'accepted_by_provider' },
        created_at: invitation.createdAt,
        expires_at: invitation.expiresAt,
        last_sent_at: invitation.createdAt,
        resend_count: 0,
        renewal_requested_at: invitation.renewalRequestedAt,
      }))
  }

  private invite(me: Person, body: Record<string, unknown>): Reply {
    if (me.role !== 'owner' || me.householdId === null) return problem(403, 'reserve_au_responsable')
    const invitation: Invitation = {
      id: randomUUID(),
      token: randomBytes(24).toString('base64url'),
      householdId: me.householdId,
      firstName: String(body.first_name),
      email: String(body.email),
      status: 'sent',
      createdAt: now(),
      expiresAt: new Date(Date.now() + INVITATION_LIFETIME_MS).toISOString(),
      renewalRequestedAt: null,
      needsMailCode: false,
    }
    this.invitations.push(invitation)
    this.mails.push({ to: invitation.email, kind: 'invitation', link: `${this.origin}/invitation#${invitation.token}` })
    const { id, firstName, email, status, expiresAt } = invitation
    return { status: 201, json: { id, first_name: firstName, email, status, mail: { state: 'queued' }, expires_at: expiresAt } }
  }

  private hostOf(invitation: Invitation) {
    return this.membersOf(invitation.householdId).find((person) => person.role === 'owner')
  }

  /** Le lien déjà servi est mort ; l'échu dit le prénom de l'hôte, qui peut en renvoyer un. */
  private linkProblem(invitation: Invitation): Reply | undefined {
    const status = this.statusOf(invitation)
    if (status === 'accepted') return problem(410, 'invitation_utilisee')
    if (status === 'expired') return problem(410, 'invitation_expiree', { host_first_name: this.hostOf(invitation)?.firstName ?? null })
    return undefined
  }

  private inspect(token: string): Reply {
    const invitation = this.invitations.find((candidate) => candidate.token === token)
    if (invitation === undefined) return problem(404, 'introuvable')
    const refusal = this.linkProblem(invitation)
    if (refusal !== undefined) return refusal
    invitation.status = 'opened'
    const host = this.hostOf(invitation)
    return {
      status: 200,
      json: {
        host_first_name: host?.firstName,
        host_color_slot: host ? this.membersOf(invitation.householdId).indexOf(host) + 1 : null,
        invited_first_name: invitation.firstName,
        expires_at: invitation.expiresAt,
        needs_mail_code: invitation.needsMailCode,
      },
    }
  }

  /** Le lien de secours remplace le jeton : le lien du mail meurt, et l'invité devra taper un code reçu à l'adresse de l'invitation. */
  private copyLink(me: Person, invitationId: string): Reply {
    const invitation = this.invitations.find((candidate) => candidate.id === invitationId && candidate.householdId === me.householdId)
    if (me.role !== 'owner' || invitation === undefined) return problem(404, 'introuvable')
    if (this.statusOf(invitation) === 'accepted' || this.statusOf(invitation) === 'expired') return problem(409, 'invitation_terminee')
    invitation.token = randomBytes(24).toString('base64url')
    invitation.needsMailCode = true
    return { status: 201, json: { link: `${this.origin}/invitation#${invitation.token}`, expires_at: invitation.expiresAt } }
  }

  private sendInvitationCode(token: string): Reply {
    const invitation = this.invitations.find((candidate) => candidate.token === token)
    if (invitation === undefined) return problem(404, 'introuvable')
    const refusal = this.linkProblem(invitation)
    if (refusal !== undefined) return refusal
    const request: CodeRequest = { id: randomUUID(), email: invitation.email, code: sixDigits() }
    this.codeRequests.push(request)
    this.mails.push({ to: invitation.email, kind: 'invitation-code', code: request.code })
    return { status: 202, json: { code_request_id: request.id, expires_in_s: 600 } }
  }

  private accept(device: Device, body: Record<string, unknown>): Reply {
    const invitation = this.invitations.find((candidate) => candidate.token === body.token)
    if (invitation === undefined) return problem(404, 'introuvable')
    const refusal = this.linkProblem(invitation)
    if (refusal !== undefined) return refusal
    if (invitation.needsMailCode) {
      const latest = this.codeRequests.findLast((candidate) => candidate.email === invitation.email)
      if (latest === undefined || latest.id !== body.code_request_id || latest.code !== body.code) return problem(401, 'code_incorrect')
    }
    const existing = this.people.find((person) => person.email === invitation.email)
    if (existing?.householdId != null) return problem(409, 'compte_existant')
    if (this.membersOf(invitation.householdId).length >= 2) return problem(409, 'foyer_complet')
    invitation.status = 'accepted'
    const firstName = typeof body.first_name === 'string' ? body.first_name : invitation.firstName
    // Une personne sortie d'un foyer garde son compte 30 jours : l'invitation le reprend.
    const person = existing ?? this.person(this.addPerson({ firstName, email: invitation.email, householdId: null, role: null }))
    Object.assign(person, { firstName, householdId: invitation.householdId, role: 'member', leftAt: null, leftReason: null, otherMemberFirstName: null })
    device.sessionId = this.openSession(device, person.id)
    return { status: 201, json: { id: device.sessionId } }
  }

  private requestRenewal(token: string): Reply {
    const invitation = this.invitations.find((candidate) => candidate.token === token)
    const host = invitation && this.hostOf(invitation)
    // La même réponse pour tout jeton : l'API ne dit pas si le lien existe.
    if (invitation !== undefined && host !== undefined && this.statusOf(invitation) === 'expired') {
      invitation.renewalRequestedAt = now()
      this.mails.push({ to: host.email, kind: 'renewal-request' })
    }
    return { status: 202, json: { message: 'Demande transmise.' } }
  }

  private remove(device: Device, me: Person, memberId: string): Reply {
    if (me.role !== 'owner') return problem(403, 'reserve_au_responsable')
    const member = this.otherMember(me)
    if (member === undefined || member.id !== memberId) return problem(404, 'introuvable')
    if (!device.proven) return problem(403, 'reauthentification_requise')
    Object.assign(member, { householdId: null, role: null, leftAt: now(), leftReason: 'removed', otherMemberFirstName: me.firstName })
    // À la différence d'un départ, le retrait ferme toutes les sessions de la personne retirée.
    this.closeSessions((session) => session.personId === member.id)
    this.mails.push({ to: member.email, kind: 'removed' })
    return { status: 204 }
  }

  private leave(device: Device, me: Person): Reply {
    if (!device.proven) return problem(403, 'reauthentification_requise')
    const other = this.otherMember(me)
    if (other !== undefined) other.role = 'owner'
    Object.assign(me, { householdId: null, role: null, leftAt: now(), leftReason: 'left', otherMemberFirstName: other?.firstName ?? null })
    return { status: 200, json: { left_at: me.leftAt, scheduled_deletion_at: this.describe(me).scheduled_deletion_at } }
  }

  /** R6 : l'autre membre devient responsable et le foyer reste ; sans autre membre, le foyer part avec le compte. */
  private deleteAccount(device: Device, me: Person): Reply {
    if (!device.proven) return problem(403, 'reauthentification_requise')
    const other = this.otherMember(me)
    if (other !== undefined) other.role = 'owner'
    else if (me.householdId !== null) this.households.delete(me.householdId)
    for (const session of this.sessions) if (session.personId === me.id) this.deletedAccountSessions.add(session.id)
    this.closeSessions((session) => session.personId === me.id)
    this.people.splice(this.people.indexOf(me), 1)
    return { status: 204 }
  }
}
