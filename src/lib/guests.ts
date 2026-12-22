import { randomInt } from 'node:crypto';
import { getAll, getItem, setItem, setItems, deleteItem } from './store';
import { getAddress, saveAddress } from './addresses';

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
  group?: string; // The name of the group that we put this party in (for example "College friends")
  dietary?: string; // Dietary needs that we know, for example "Jane: vegetarian"
  plusOne?: boolean; // One of the seats is for a guest that this person brings (a "+1")
  // This party is linked into a different party. The record stays, so its code and
  // links continue to work (they open the party it is linked into) and the link can be undone.
  mergedInto?: string;
  mergedAt?: string;
}

export interface Settings {
  capacity: number; // Total number of guests the venue and budget allow
  groups?: string[]; // The names of the guest groups, in the order that we show them
  groupColors?: Record<string, number>; // The colour number of each group, so a group keeps its colour when the order changes
}

const PARTIES = 'parties';
const SETTINGS = 'settings';
export const DEFAULT_CAPACITY = 150;

// No 0/O, 1/I/L, so guests do not confuse letters.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

export const normalizeCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** All stored parties, also the ones that are linked into a different party. */
export async function listAllParties(): Promise<Party[]> {
  const parties = await getAll<Party>(PARTIES);
  return parties.sort((a, b) => a.list.localeCompare(b.list) || a.order - b.order);
}

/** The parties on the lists. A party that is linked into a different party is not here. */
export async function listParties(): Promise<Party[]> {
  return (await listAllParties()).filter((p) => !p.mergedInto);
}

/** The stored record for a code, as it is. */
const getOwn = (code: string) => getItem<Party>(PARTIES, normalizeCode(code));

/** The party for a code. The code of a linked party gives the party it is linked into. */
export async function getParty(code: string): Promise<Party | null> {
  let p = await getOwn(code);
  for (let i = 0; p?.mergedInto && i < 8; i++) p = await getOwn(p.mergedInto);
  return p?.mergedInto ? null : p;
}

/** The parties that are linked into each party: code of the party -> linked parties. */
export async function linkedParties(): Promise<Map<string, Party[]>> {
  const out = new Map<string, Party[]>();
  for (const p of await listAllParties()) {
    if (!p.mergedInto) continue;
    out.set(p.mergedInto, [...(out.get(p.mergedInto) ?? []), p]);
  }
  return out;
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

/**
 * The name search of the address page, while the guest types. The search is on
 * the server, so the browser never gets the full guest list.
 * - 2 letters: only a full word of a name (for a last name such as "Li").
 * - 3 letters or more: also names that have a word that starts with the text.
 * Full-word matches come first (20 at most). Start-of-word matches fill the list to 8.
 */
export async function searchParties(text: string, keep: (p: Party) => boolean = () => true): Promise<{ matches: Party[]; more: boolean }> {
  const q = normalizeName(text);
  if (q.length < 2) return { matches: [], more: false };
  const byName = (a: Party, b: Party) => a.name.localeCompare(b.name);
  const full: Party[] = [];
  const start: Party[] = [];
  for (const p of await listParties()) {
    if (!keep(p)) continue;
    const name = ` ${normalizeName(p.name)} `;
    if (name.includes(` ${q} `)) full.push(p);
    else if (q.length >= 3 && name.includes(` ${q}`)) start.push(p);
  }
  const room = Math.max(0, 8 - Math.min(full.length, 20));
  return {
    matches: [...full.sort(byName).slice(0, 20), ...start.sort(byName).slice(0, room)],
    more: full.length > 20 || start.length > room,
  };
}

/** The RSVP form is open for a party when its printed invitation is sent. */
/**
 * The people of an invitation, as a guest reads them: a "+1" shows as "and guest".
 * If the name that we typed has these words already, it stays as it is.
 */
export const partyLabel = (p: Pick<Party, 'name' | 'plusOne'>) =>
  p.plusOne && !/\bguests?\b|\+\s*1|plus[ -]one/i.test(p.name) ? `${p.name} and guest` : p.name;

export const rsvpOpen = (p: Party) => p.status !== 'not_invited';
/**
 * The RSVP page shows a party when the RSVP is open for it, or when the party is on the A list:
 * an A-list party gets an invitation, so the page can say "not open yet" for it.
 * A B-list party that has no invitation is not shown: we do not know yet if it gets one.
 */
export const rsvpShown = (p: Party) => rsvpOpen(p) || p.list === 'A';

export async function saveParty(party: Party): Promise<void> {
  await setItem(PARTIES, party.code, party);
}

/** Deletes a party, and the parties that are linked into it. */
export async function deleteParty(code: string): Promise<Party | null> {
  const key = normalizeCode(code);
  const p = await getOwn(key);
  if (!p) return null;
  const all = await listAllParties();
  const drop = [key];
  // Linked parties can have linked parties of their own.
  for (let i = 0; i < drop.length; i++) for (const m of all) if (m.mergedInto === drop[i] && !drop.includes(m.code)) drop.push(m.code);
  for (const c of drop) await deleteItem(PARTIES, c);
  return p;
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

/** Give a "+1" (one more seat, for a guest that this person brings), or remove it. */
export async function setPlusOne(code: string, on: boolean): Promise<{ party?: Party; error?: string }> {
  const p = await getParty(code);
  if (!p) return { error: 'We cannot find this invitation.' };
  if (on === !!p.plusOne) return { party: p };
  if (on && p.seats >= 20) return { error: 'An invitation can have 20 seats at most. Nothing changed.' };
  const seats = on ? p.seats + 1 : Math.max(1, p.seats - 1);
  const party: Party = { ...p, seats, attending: Math.min(p.attending, seats), plusOne: on ? true : undefined };
  await saveParty(party);
  return { party };
}

/** Move parties to the A list or the B list. Gives the parties that changed. */
export async function moveParties(codes: string[], list: 'A' | 'B'): Promise<Party[]> {
  const items: Record<string, Party> = {};
  for (const code of codes) {
    const p = await getParty(code);
    if (p && p.list !== list) items[p.code] = { ...p, list };
  }
  await setItems(PARTIES, items);
  return Object.values(items);
}

// ---------- Groups and dietary needs ----------

export const cleanGroup = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 40);
const sameGroup = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The group names: the ones in the settings, then names that are only on a party. */
export function groupNames(settings: Settings, parties: Party[]): string[] {
  const out = [...(settings.groups ?? [])];
  for (const p of parties) if (p.group && !out.some((g) => sameGroup(g, p.group!))) out.push(p.group);
  return out;
}

/** The colour number of a group: the stored one, or its place in the order (groups from before we stored colours). */
export function groupColor(settings: Settings, groups: string[], name: string): number {
  return settings.groupColors?.[name] ?? Math.max(0, groups.indexOf(name));
}

// The colours of the groups, by colour number.
export const GROUP_PALETTE = ['#55653f', '#b08a3e', '#4f6b7a', '#a3553f', '#7b5a7a', '#3f6b5c', '#8a6d4b', '#6b6f7a'];
export const GROUP_COLORS = GROUP_PALETTE.length;

/** A colour number for a new group: the first one that no group has. */
function freeColor(colors: Record<string, number>, count: number): number {
  const used = new Set(Object.values(colors).map((n) => n % GROUP_COLORS));
  for (let i = 0; i < GROUP_COLORS; i += 1) if (!used.has(i)) return i;
  return count % GROUP_COLORS;
}

/**
 * Change the order of the groups. `names` is the new order; a group that is not in it stays, after the others.
 * Each group keeps its colour. Gives the new order, or null if nothing changed.
 */
export async function reorderGroups(names: string[]): Promise<string[] | null> {
  const settings = await getSettings();
  const groups = groupNames(settings, await listAllParties());
  const order: string[] = [];
  for (const n of names) {
    const have = groups.find((g) => sameGroup(g, cleanGroup(n)));
    if (have && !order.includes(have)) order.push(have);
  }
  for (const g of groups) if (!order.includes(g)) order.push(g);
  if (order.every((g, i) => g === groups[i]) && order.length === (settings.groups ?? []).length) return null;
  const groupColors = Object.fromEntries(groups.map((g) => [g, groupColor(settings, groups, g)]));
  await saveSettings({ ...settings, groups: order, groupColors });
  return order;
}

/** Makes a group if it is not there. Gives the name as it is stored ("family" finds "Family"). */
export async function addGroup(name: string): Promise<string | null> {
  const clean = cleanGroup(name);
  if (!clean) return null;
  const settings = await getSettings();
  const groups = groupNames(settings, await listAllParties());
  const have = groups.find((g) => sameGroup(g, clean));
  if (have && settings.groups?.includes(have)) return have;
  const stored = have ?? clean;
  const next: Settings = { ...settings, groups: have ? [...(settings.groups ?? []), have] : [...groups, clean] };
  // Colours are stored only after the first change of the order. Then a new group gets a colour that is free.
  if (settings.groupColors && settings.groupColors[stored] === undefined) {
    next.groupColors = { ...settings.groupColors, [stored]: have ? groupColor(settings, groups, have) : freeColor(settings.groupColors, groups.length) };
  }
  await saveSettings(next);
  return stored;
}

/** Put parties in a group. An empty name takes them out of their group. Gives the parties that changed. */
export async function setGroup(codes: string[], name: string): Promise<{ group: string; changed: Party[] }> {
  const group = name ? ((await addGroup(name)) ?? '') : '';
  const items: Record<string, Party> = {};
  for (const code of codes) {
    const p = await getParty(code);
    if (p && (p.group ?? '') !== group) items[p.code] = { ...p, group: group || undefined };
  }
  await setItems(PARTIES, items);
  return { group, changed: Object.values(items) };
}

/** Change the name of a group. If the new name is a group already, the two groups become one. */
export async function renameGroup(from: string, to: string): Promise<{ name?: string; count: number }> {
  const next = cleanGroup(to);
  if (!next) return { count: 0 };
  const settings = await getSettings();
  const all = await listAllParties();
  const name = (settings.groups ?? []).find((g) => sameGroup(g, next) && !sameGroup(g, from)) ?? next;
  const items: Record<string, Party> = {};
  for (const p of all) if (p.group && sameGroup(p.group, from)) items[p.code] = { ...p, group: name };
  await setItems(PARTIES, items);
  const groups: string[] = [];
  for (const g of settings.groups ?? []) {
    const n = sameGroup(g, from) ? name : g;
    if (!groups.some((x) => sameGroup(x, n))) groups.push(n);
  }
  if (!groups.some((x) => sameGroup(x, name))) groups.push(name);
  // The colour goes with the group to its new name. If the two groups become one, the colour of that one stays.
  let groupColors = settings.groupColors;
  if (groupColors) {
    const before = groupNames(settings, all);
    const old = before.find((g) => sameGroup(g, from));
    const { [old ?? from]: color, ...rest } = groupColors;
    groupColors = rest[name] === undefined ? { ...rest, [name]: color ?? (old ? groupColor(settings, before, old) : freeColor(rest, before.length)) } : rest;
  }
  await saveSettings({ ...settings, groups, ...(groupColors ? { groupColors } : {}) });
  return { name, count: Object.keys(items).length };
}

/** Delete a group. The parties stay on the lists, with no group. Gives the number of parties that were in it. */
export async function deleteGroup(name: string): Promise<number> {
  const settings = await getSettings();
  const items: Record<string, Party> = {};
  for (const p of await listAllParties()) if (p.group && sameGroup(p.group, name)) items[p.code] = { ...p, group: undefined };
  await setItems(PARTIES, items);
  const groupColors = settings.groupColors && Object.fromEntries(Object.entries(settings.groupColors).filter(([g]) => !sameGroup(g, name)));
  await saveSettings({ ...settings, groups: (settings.groups ?? []).filter((g) => !sameGroup(g, name)), ...(groupColors ? { groupColors } : {}) });
  return Object.keys(items).length;
}

/** Change the group and the dietary needs of one party. */
export async function setDetails(code: string, d: { group?: string; dietary?: string }): Promise<Party | null> {
  const p = await getParty(code);
  if (!p) return null;
  const next: Party = { ...p };
  if (d.group !== undefined) next.group = d.group ? ((await addGroup(d.group)) ?? undefined) : undefined;
  if (d.dietary !== undefined) next.dietary = d.dietary.replace(/\s+/g, ' ').trim().slice(0, 300) || undefined;
  await saveParty(next);
  return next;
}

/** "A", "A and B", "A, B and C". */
export const joinNames = (names: string[]) =>
  names.length <= 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** Takes one name out of a list of names. Gives null if the name is not in the text. */
export function dropName(full: string, part: string): string | null {
  const i = full.indexOf(part);
  if (i < 0 || !part) return null;
  const left = full.slice(0, i).replace(/(\s*,\s*|\s+and\s+|\s+&\s+)$/, '');
  const right = full.slice(i + part.length).replace(/^(\s*,\s*|\s+and\s+|\s+&\s+)/, '');
  if (!left || !right) return (left || right).trim() || null;
  return `${left}${/\sand\s|\s&\s/.test(right) ? ', ' : ' and '}${right}`;
}

/**
 * Link parties into one party (for example two people who come together).
 * The first code is the party that stays: it gets all the names and all the
 * seats. The other records stay in storage with "mergedInto", so their codes
 * and links open the party that stays, and the link can be undone.
 */
export async function linkParties(codes: string[]): Promise<{ party?: Party; linked?: Party[]; error?: string }> {
  const all = await listAllParties();
  const picked: Party[] = [];
  for (const c of codes.map(normalizeCode)) {
    const p = all.find((x) => x.code === c && !x.mergedInto);
    if (p && !picked.includes(p)) picked.push(p);
  }
  if (picked.length < 2) return { error: 'Select two or more names to link. Nothing changed.' };
  const [target, ...rest] = picked;
  const seats = picked.reduce((n, p) => n + p.seats, 0);
  if (seats > 20) return { error: 'One party can have 20 seats at most. Nothing changed.' };
  const name = joinNames(picked.map((p) => p.name));
  if (name.length > 200) return { error: 'The names are too long for one party. Nothing changed.' };

  // The reply state: a yes wins, then "invitation sent", then the state of the party that stays.
  const yes = picked.filter((p) => p.status === 'attending');
  const status: Status = yes.length ? 'attending' : picked.some((p) => p.status === 'invited') ? 'invited' : target.status;
  const first = (dates: (string | undefined)[]) => dates.filter(Boolean).sort()[0];
  const now = new Date().toISOString();
  const party: Party = {
    ...target,
    name,
    seats,
    email: target.email || rest.find((p) => p.email)?.email || '',
    phone: target.phone || rest.find((p) => p.phone)?.phone,
    status,
    attending: yes.reduce((n, p) => n + p.attending, 0),
    invitedAt: status === 'not_invited' ? undefined : (first(picked.map((p) => p.invitedAt)) ?? now),
    respondedAt: status === 'attending' || status === 'declined' ? (first(picked.map((p) => p.respondedAt)) ?? now) : undefined,
    stdSentAt: target.stdSentAt ?? first(rest.map((p) => p.stdSentAt)),
    plusOne: picked.some((p) => p.plusOne) ? true : undefined,
    group: target.group ?? rest.find((p) => p.group)?.group,
    dietary: picked.map((p) => p.dietary).filter(Boolean).join('; ').slice(0, 300) || undefined,
  };
  const items: Record<string, Party> = { [party.code]: party };
  for (const p of rest) items[p.code] = { ...p, mergedInto: party.code, mergedAt: now };
  await setItems(PARTIES, items);

  // Keep a mailing address: if the party that stays has none, it gets a copy of the first one.
  if (!(await getAddress(party.code))) {
    for (const p of rest) {
      const a = await getAddress(p.code);
      if (a) { await saveAddress({ ...a, code: party.code, party: party.name }); break; }
    }
  }
  return { party, linked: rest };
}

/**
 * Undo a link: the linked party comes back to the lists as it was, and the
 * party it was in loses those seats and that name.
 */
export async function unlinkParty(code: string): Promise<{ party?: Party; from?: Party; nameKept?: boolean; error?: string }> {
  const p = await getOwn(code);
  if (!p?.mergedInto) return { error: 'This party is not linked. Nothing changed.' };
  const from = await getOwn(p.mergedInto);
  const { mergedInto: _into, mergedAt: _at, ...party } = p;
  await saveParty(party);
  if (!from) return { party };
  const seats = Math.max(1, from.seats - p.seats);
  const name = dropName(from.name, p.name);
  const next: Party = { ...from, name: name ?? from.name, seats, attending: Math.min(from.attending, seats) };
  await saveParty(next);
  return { party, from: next, nameKept: name === null };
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
  const existing = await listAllParties();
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
  const existing = await listAllParties();
  const same = existing.find((p) => normalizeName(p.name) === normalizeName(clean));
  // A name that is linked into a different party gives that party.
  if (same) return same.mergedInto ? ((await getParty(same.code)) ?? same) : same;
  if (existing.filter((p) => p.addedByGuest && !p.reviewedAt && !p.mergedInto).length >= MAX_UNCHECKED) return null;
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
