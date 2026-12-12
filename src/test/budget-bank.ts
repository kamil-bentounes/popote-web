import type { BankConnection, BankProposal, Reading } from '../api/ressources/budget-bank'

// Les banques, la connexion du compte joint et la première lecture de Sam (captures 16 à 21). Identifiants fixes.

export const bankEntry = (name: string, overrides: Partial<BankProposal> = {}): BankProposal => ({
  name,
  country: 'FR',
  group: null,
  entities_count: 1,
  ...overrides,
})

export const COMMON_BANKS: BankProposal[] = [
  bankEntry('Crédit Mutuel', { group: { name: 'Crédit Mutuel' }, entities_count: 18 }),
  bankEntry('Banque Populaire', { group: { name: 'Banque Populaire' }, entities_count: 12 }),
  bankEntry('Caisse d’Épargne', { group: { name: 'Caisse d’Épargne' }, entities_count: 15 }),
  bankEntry('La Banque Postale'),
]

/** Le jeton du retour, de la forme que l'API lui donne (`<uuid>.<secret>`). */
export const RETURN_TOKEN = '00000000-0000-4000-8000-0000000000f1.abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ'

export const JOINT_ACCOUNT = '00000000-0000-4000-8000-0000000000b1'
export const OTHER_ACCOUNT = '00000000-0000-4000-8000-0000000000b2'
export const CONNECTION = '00000000-0000-4000-8000-0000000000e5'

export function connection(overrides: Partial<BankConnection> = {}): BankConnection {
  return {
    id: CONNECTION,
    account_use: 'joint',
    owner: { first_name: 'Sam', is_me: true },
    can_manage: true,
    state: 'choosing_account',
    valid_until: '2027-05-12T00:00:00Z',
    read_state: null,
    version: 3,
    accounts: [
      { id: JOINT_ACCOUNT, last4: '4821', kind: 'CACC', chosen: false },
      { id: OTHER_ACCOUNT, last4: '0937', kind: 'CACC', chosen: false },
    ],
    ...overrides,
  }
}

export function reading(overrides: Partial<Reading> = {}): Reading {
  return {
    id: '00000000-0000-4000-8000-0000000000d1',
    connection_id: CONNECTION,
    account_id: JOINT_ACCOUNT,
    started_at: '2026-11-13T09:00:00Z',
    finished_at: '2026-11-13T09:00:20Z',
    outcome: 'ok',
    pages: 3,
    new_operations: 212,
    pending: 0,
    with_person: true,
    ...overrides,
  }
}
