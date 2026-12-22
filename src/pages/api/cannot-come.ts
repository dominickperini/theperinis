import type { APIRoute } from 'astro';
import { getParty } from '../../lib/guests';
import { saveCannotCome, undoCannotCome } from '../../lib/cannotcome';
import { undoPlanToCome } from '../../lib/plantocome';
import { storageReady } from '../../lib/store';
import { tooMany, visitor } from '../../lib/limit';

export const prerender = false;

// A guest tells us on the save-the-date address page that they cannot come that
// weekend (answer=no), or takes that answer back (answer=yes).
// This writes only the "cannot come" record. The invitation, the RSVP and the address do not change.
export const POST: APIRoute = async ({ request, redirect, clientAddress }) => {
  const form = await request.formData();

  // Bots fill in the hidden "website" field. People do not see it.
  if (form.get('website')) return redirect('/wedding/address/noted', 303);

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
    if (form.get('answer') === 'yes') {
      await undoCannotCome(party.code, 'guest');
      return redirect(`/wedding/address?code=${encodeURIComponent(party.code)}&ok=come`, 303);
    }
    await saveCannotCome(party.code, party.name, String(form.get('note') ?? ''));
    // The newest answer is the one in effect.
    await undoPlanToCome(party.code, 'guest');
    return redirect('/wedding/address/noted', 303);
  } catch (err) {
    console.error('Could not save the answer', err);
    return back('server');
  }
};
