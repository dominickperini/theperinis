import { getAll, getItem, setItem } from './store';

// An early "yes": a guest tells us on the save-the-date address page that they
// plan to come. It is a note for us, not the RSVP: the formal invitation with
// the RSVP comes later. It does not change the invitation, the seats or the RSVP.
// One record for each party code. A record is never deleted: when the guest takes
// the answer back (or says "cannot come"), the record gets "undoneAt".
export interface PlanToCome {
  code: string;
  party: string; // Party name when the guest told us
  at: string;
  undoneAt?: string; // The answer is not in effect from this time
  undoneBy?: 'guest' | 'admin';
}

const KEY = 'plantocome';

/** The record for a code, also when the answer was taken back. */
export async function getPlanToCome(code: string): Promise<PlanToCome | null> {
  return getItem<PlanToCome>(KEY, code);
}

/** True if the party told us that they plan to come, and did not take it back. */
export async function isComing(code: string): Promise<boolean> {
  const r = await getPlanToCome(code);
  return !!r && !r.undoneAt;
}

/** Save the answer. An answer that is in effect already keeps its first date. */
export async function savePlanToCome(code: string, party: string): Promise<PlanToCome> {
  const old = await getPlanToCome(code);
  if (old && !old.undoneAt) return old;
  const record: PlanToCome = { code, party, at: new Date().toISOString() };
  await setItem(KEY, code, record);
  return record;
}

/** Take the answer back. The record stays. Gives null if there is no answer in effect. */
export async function undoPlanToCome(code: string, by: 'guest' | 'admin'): Promise<PlanToCome | null> {
  const r = await getPlanToCome(code);
  if (!r || r.undoneAt) return null;
  const next: PlanToCome = { ...r, undoneAt: new Date().toISOString(), undoneBy: by };
  await setItem(KEY, code, next);
  return next;
}

/** The answers that are in effect. */
export async function listPlanToCome(): Promise<PlanToCome[]> {
  return (await getAll<PlanToCome>(KEY)).filter((r) => !r.undoneAt);
}
