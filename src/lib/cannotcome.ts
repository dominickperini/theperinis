import { getAll, getItem, setItem } from './store';

// An early "no": a guest tells us on the save-the-date address page that they
// cannot come that weekend. It is a note for us. It does not change the
// invitation or the RSVP: we decide on the admin page what to do with it.
// One record for each party code. A record is never deleted: when the guest (or
// we) take the answer back, the record gets "undoneAt".
export interface CannotCome {
  code: string;
  party: string; // Party name when the guest told us
  note: string; // What the guest typed for us (can be empty)
  at: string;
  undoneAt?: string; // The answer is not in effect from this time
  undoneBy?: 'guest' | 'admin';
}

const KEY = 'cannotcome';

export const cleanNote = (v: unknown) => (typeof v === 'string' ? v : '').replace(/\s+/g, ' ').trim().slice(0, 300);

/** The record for a code, also when the answer was taken back. */
export async function getCannotCome(code: string): Promise<CannotCome | null> {
  return getItem<CannotCome>(KEY, code);
}

/** True if the party told us that they cannot come, and did not take it back. */
export async function isAway(code: string): Promise<boolean> {
  const r = await getCannotCome(code);
  return !!r && !r.undoneAt;
}

export async function saveCannotCome(code: string, party: string, note: string): Promise<CannotCome> {
  const record: CannotCome = { code, party, note: cleanNote(note), at: new Date().toISOString() };
  await setItem(KEY, code, record);
  return record;
}

/** Take the answer back. The record stays. Gives null if there is no answer in effect. */
export async function undoCannotCome(code: string, by: 'guest' | 'admin'): Promise<CannotCome | null> {
  const r = await getCannotCome(code);
  if (!r || r.undoneAt) return null;
  const next: CannotCome = { ...r, undoneAt: new Date().toISOString(), undoneBy: by };
  await setItem(KEY, code, next);
  return next;
}

/** The answers that are in effect. */
export async function listCannotCome(): Promise<CannotCome[]> {
  return (await getAll<CannotCome>(KEY)).filter((r) => !r.undoneAt);
}
