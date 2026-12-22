import type { APIRoute } from 'astro';
import { getParty } from '../../lib/guests';
import { undoCannotCome } from '../../lib/cannotcome';
import { savePlanToCome } from '../../lib/plantocome';
import { storageReady } from '../../lib/store';
import { tooMany, visitor } from '../../lib/limit';

export const prerender = false;

// "We plan to come" with one click, for a guest who gave the address before.
// It saves only that answer: the invitation, the address and the RSVP do not change.
export const POST: APIRoute = async ({ request, redirect, clientAddress }) => {
  const form = await request.formData();

  // Bots fill in the hidden "website" field. People do not see it.
  if (form.get('website')) return redirect('/wedding/address/thanks', 303);

  const code = String(form.get('code') ?? '');
  const back = (error: string) => redirect(`/wedding/address?code=${encodeURIComponent(code)}&error=${error}`, 303);
  if (tooMany(visitor(request, () => clientAddress))) return back('server');
  if (!storageReady()) {
    console.error('Storage is not set up. Add Upstash for Redis in Vercel.');
    return back('server');
  }

  try {
    const party = code ? await getParty(code) : null;
    if (!party) return back('code');
    await savePlanToCome(party.code, party.name);
    // The newest answer is the one in effect.
    await undoCannotCome(party.code, 'guest');
    return redirect(`/wedding/address?code=${encodeURIComponent(party.code)}&ok=plan`, 303);
  } catch (err) {
    console.error('Could not save the answer', err);
    return back('server');
  }
};
