import { randomInt } from 'node:crypto';
import { getAll, getItem, setItem, setItems, deleteItem } from './store';

// A party is one invitation: one person, a couple, or a family.
export type Status = 'not_invited' | 'invited' | 'attending' | 'declined';

export interface Party {
  code: string; // Also the id. Guests type it, or open the link with it.
  name: string;
  email: string;
  phone?: string; // For texting the save-the-date
  list: 'A' | 'B';
  seats: number; // How many people the invitation is for
  order: number; // Backfill order inside the list (lower goes first)
  status: Status;
  attending: number; // People who said yes
  invitedAt?: string;
  respondedAt?: string;
  stdSentAt?: string; // When we sent the electronic save-the-date
  addedByGuest?: string; // When a guest added this name on the address form (it was not on our list)
  reviewedAt?: string; // When we checked a name that a guest added
}

export interface Settings {
  capacity: number; // Total number of guests the venue and budget allow
}

const PARTIES = 'parties';
const SETTINGS = 'settings';
export const DEFAULT_CAPACITY = 150;

// No 0/O, 1/I/L, so guests do not confuse letters.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

export const normalizeCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');

export async function listParties(): Promise<Party[]> {
  const parties = await getAll<Party>(PARTIES);
  return parties.sort((a, b) => a.list.localeCompare(b.list) || a.order - b.order);
}

export async function getParty(code: string): Promise<Party | null> {
  return getItem<Party>(PARTIES, normalizeCode(code));
}

// Lower case, no accents, and only letters and spaces. "O'Brien-Núñez" -> "obrien nunez".
export const normalizeName = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z]+/g, ' ')
    .trim();

/**
 * Invited parties that have the last name as a full word in the party name.
 * A part of a word does not match ("Lee" does not find "Leeson"), so a search
 * shows only the parties of that family. With anyStatus, it also finds parties
 * that did not get an invitation yet (for the save-the-date address form).
 */
export async function findParties(lastName: string, { anyStatus = false } = {}): Promise<Party[]> {
  const q = normalizeName(lastName);
  if (q.length < 2) return [];
  const parties = await listParties();
  return parties
    .filter((p) => (anyStatus || p.status !== 'not_invited') && ` ${normalizeName(p.name)} `.includes(` ${q} `))
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, 20);
}

export async function saveParty(party: Party): Promise<void> {
  await setItem(PARTIES, party.code, party);
}

export async function deleteParty(code: string): Promise<void> {
  await deleteItem(PARTIES, normalizeCode(code));
}

export async function getSettings(): Promise<Settings> {
  return (await getItem<Settings>(SETTINGS, 'main')) ?? { capacity: DEFAULT_CAPACITY };
}

export async function saveSettings(settings: Settings): Promise<void> {
  await setItem(SETTINGS, 'main', settings);
}

/**
 * Reads one party per line: name, email, list, seats, phone.
 * Email and phone may be empty. List is A or B (with none: defaultList). Seats default to 1.
 * A name that contains a comma must be in double quotes.
 */
export function parseGuestLines(text: string, defaultList: 'A' | 'B' = 'B'): { rows: Omit<Party, 'code' | 'order'>[]; errors: string[] } {
  const rows: Omit<Party, 'code' | 'order'>[] = [];
  const errors: string[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    const cells = splitCsvLine(line).map((c) => c.trim());
    const [name = '', email = '', listCell = '', seatsCell = '', phone = ''] = cells;
    const list = listCell || defaultList;
    const seats = seatsCell || '1';
    if (/^names?$/i.test(name)) return; // Header row
    const n = Number.parseInt(seats, 10);
    const l = list.toUpperCase();
    if (!name) errors.push(`Line ${i + 1}: the name is empty.`);
    else if (email && !/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(email)) errors.push(`Line ${i + 1}: the second item must be an email, or empty.`);
    else if (l !== 'A' && l !== 'B') errors.push(`Line ${i + 1}: the list must be A or B.`);
    else if (!(n >= 1 && n <= 20)) errors.push(`Line ${i + 1}: seats must be a number from 1 to 20.`);
    else
      rows.push({
        name: name.slice(0, 200),
        email: email.slice(0, 200),
        phone: cleanPhone(phone),
        list: l,
        seats: n,
        status: 'not_invited',
        attending: 0,
      });
  });
  return { rows, errors };
}

/** Keeps digits and a leading +. "(303) 555-0100" -> "3035550100". */
export const cleanPhone = (s: string) => {
  const t = s.trim();
  return ((t.startsWith('+') ? '+' : '') + t.replace(/\D/g, '')).slice(0, 20);
};

/** Change the email and phone of a party. */
export async function setContact(code: string, email: string, phone: string): Promise<Party | null> {
  const p = await getParty(code);
  if (!p) return null;
  const next = { ...p, email: email.trim().slice(0, 200), phone: cleanPhone(phone) };
  await saveParty(next);
  return next;
}

/** Change the name, contact, list and seats of a party. The code, the links and the address stay the same. */
export async function updateParty(
  code: string,
  d: { name: string; email: string; phone: string; list: string; seats: number },
): Promise<{ party?: Party; error?: string }> {
  const p = await getParty(code);
  if (!p) return { error: 'We cannot find this invitation.' };
  const name = d.name.replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!name) return { error: 'The name is empty. Nothing changed.' };
  if (!(d.seats >= 1 && d.seats <= 20)) return { error: 'Seats must be a number from 1 to 20. Nothing changed.' };
  const email = d.email.trim().slice(0, 200);
  if (email && !/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(email)) return { error: 'The email is not correct. Nothing changed.' };
  const party: Party = {
    ...p,
    name,
    email,
    phone: cleanPhone(d.phone),
    list: d.list === 'A' ? 'A' : 'B',
    seats: d.seats,
    attending: Math.min(p.attending, d.seats),
  };
  await saveParty(party);
  return { party };
}

/** Undo "invitation sent": the party is "not invited" again and holds no seats. The RSVP answer file is not changed. */
export async function setNotInvited(code: string): Promise<Party | null> {
  const p = await getParty(code);
  if (!p) return null;
  const next: Party = { ...p, status: 'not_invited', attending: 0, invitedAt: undefined, respondedAt: undefined };
  await saveParty(next);
  return next;
}

/** Mark the electronic save-the-date as sent (or not sent). */
export async function markSaveTheDate(code: string, sent: boolean): Promise<Party | null> {
  const p = await getParty(code);
  if (!p) return null;
  const next = { ...p, stdSentAt: sent ? new Date().toISOString() : undefined };
  await saveParty(next);
  return next;
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',' || ch === '\t') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

export async function addParties(rows: Omit<Party, 'code' | 'order'>[]): Promise<number> {
  const existing = await listParties();
  const codes = new Set(existing.map((p) => p.code));
  let order = existing.reduce((max, p) => Math.max(max, p.order), 0);
  const items: Record<string, Party> = {};
  for (const row of rows) {
    let code = newCode();
    while (codes.has(code)) code = newCode();
    codes.add(code);
    items[code] = { ...row, code, order: ++order };
  }
  await setItems(PARTIES, items);
  return rows.length;
}

/** The most names that guests can add before we check them. This stops a flood from a bot. */
export const MAX_UNCHECKED = 200;

/**
 * A guest whose name is not on our list adds it on the address form. The new
 * party goes to the B list as "not invited", so it holds no seats, and it
 * shows on the admin page for us to check. If a party with the same name is
 * there already, we use that party and add nothing.
 */
export async function addByGuest(name: string, seats: number): Promise<Party | null> {
  const clean = name.replace(/\s+/g, ' ').trim().slice(0, 200);
  if (normalizeName(clean).length < 2) return null;
  const existing = await listParties();
  const same = existing.find((p) => normalizeName(p.name) === normalizeName(clean));
  if (same) return same;
  if (existing.filter((p) => p.addedByGuest && !p.reviewedAt).length >= MAX_UNCHECKED) return null;
  const codes = new Set(existing.map((p) => p.code));
  let code = newCode();
  while (codes.has(code)) code = newCode();
  const party: Party = {
    code,
    name: clean,
    email: '',
    list: 'B',
    seats: Math.min(Math.max(Math.round(seats) || 1, 1), 10),
    order: existing.reduce((max, p) => Math.max(max, p.order), 0) + 1,
    status: 'not_invited',
    attending: 0,
    addedByGuest: new Date().toISOString(),
  };
  await saveParty(party);
  return party;
}

/** We checked a name that a guest added: set its list and seats, and keep it. */
export async function reviewParty(code: string, list: 'A' | 'B', seats: number): Promise<Party | null> {
  const p = await getParty(code);
  if (!p) return null;
  const next: Party = {
    ...p,
    list,
    seats: Math.min(Math.max(Math.round(seats) || p.seats, 1), 20),
    reviewedAt: new Date().toISOString(),
  };
  await saveParty(next);
  return next;
}

export interface Stats {
  capacity: number;
  held: number; // Seats held by guests who are invited and have not replied, or said yes
  open: number;
  attending: number;
  declined: number; // Parties
  awaiting: number; // Parties invited with no reply
  aNotInvited: number;
  bNotInvited: number;
}

/** Seats a party holds now: all seats while we wait for a reply, the yes count after a reply. */
export const seatsHeld = (p: Party) =>
  p.status === 'invited' ? p.seats : p.status === 'attending' ? p.attending : 0;

export function stats(parties: Party[], settings: Settings): Stats {
  const held = parties.reduce((sum, p) => sum + seatsHeld(p), 0);
  return {
    capacity: settings.capacity,
    held,
    open: settings.capacity - held,
    attending: parties.reduce((sum, p) => sum + (p.status === 'attending' ? p.attending : 0), 0),
    declined: parties.filter((p) => p.status === 'declined').length,
    awaiting: parties.filter((p) => p.status === 'invited').length,
    aNotInvited: parties.filter((p) => p.list === 'A' && p.status === 'not_invited').length,
    bNotInvited: parties.filter((p) => p.list === 'B' && p.status === 'not_invited').length,
  };
}

/** The next B-list parties, in order, that fit in the open seats. */
export function backfill(parties: Party[], open: number): Party[] {
  const out: Party[] = [];
  let left = open;
  for (const p of parties) {
    if (p.list !== 'B' || p.status !== 'not_invited') continue;
    if (p.seats <= left) {
      out.push(p);
      left -= p.seats;
    }
  }
  return out;
}

export async function markInvited(codes: string[]): Promise<number> {
  const now = new Date().toISOString();
  const items: Record<string, Party> = {};
  for (const code of codes) {
    const p = await getParty(code);
    if (p && p.status === 'not_invited') items[p.code] = { ...p, status: 'invited', invitedAt: now };
  }
  await setItems(PARTIES, items);
  return Object.keys(items).length;
}

export async function setReply(code: string, attending: number | null): Promise<Party | null> {
  const p = await getParty(code);
  if (!p) return null;
  // "No reply" for a party with no invitation: there is nothing to change.
  if (attending === null && p.status === 'not_invited') return p;
  const updated: Party =
    attending === null
      ? { ...p, status: 'invited', attending: 0, respondedAt: undefined }
      : attending > 0
        ? { ...p, status: 'attending', attending: Math.min(attending, p.seats), respondedAt: new Date().toISOString() }
        : { ...p, status: 'declined', attending: 0, respondedAt: new Date().toISOString() };
  if (!updated.invitedAt) updated.invitedAt = new Date().toISOString();
  await saveParty(updated);
  return updated;
}
