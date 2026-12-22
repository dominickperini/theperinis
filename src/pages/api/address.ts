import type { APIRoute } from 'astro';
import { addByGuest, getParty, saveParty } from '../../lib/guests';
import { parseAddress, saveAddress } from '../../lib/addresses';
import { undoCannotCome } from '../../lib/cannotcome';
import { savePlanToCome, undoPlanToCome } from '../../lib/plantocome';
import { storageReady } from '../../lib/store';

export const prerender = false;

export const POST: APIRoute = async ({ request, redirect }) => {
  const form = await request.formData();

  // Bots fill in the hidden "website" field. People do not see it.
  if (form.get('website')) return redirect('/wedding/address/thanks', 303);

  const code = String(form.get('code') ?? '');
  // A guest whose name is not on our list adds it with the same form.
  const adding = !code && form.get('new') === '1';
  const partyName = String(form.get('party') ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const back = (error: string) =>
    redirect(
      adding
        ? `/wedding/address?new=1&last=${encodeURIComponent(String(form.get('last') ?? '').slice(0, 60))}&error=${error}`
        : `/wedding/address?code=${encodeURIComponent(code)}&error=${error}`,
      303,
    );
  if (!storageReady()) {
    console.error('Storage is not set up. Add Upstash for Redis in Vercel.');
    return back('server');
  }

  try {
    if (adding) {
      if (!partyName) return back('party');
      // The name on the envelope can be empty: then we use the names.
      if (!String(form.get('name') ?? '').trim()) form.set('name', partyName);
    }
    // Check the address before we add a name to the list.
    const { address, error } = parseAddress(form);
    if (!address) return back(error ?? 'server');

    const party = adding
      ? await addByGuest(partyName, Number.parseInt(String(form.get('seats') ?? '1'), 10))
      : code ? await getParty(code) : null;
    if (!party) return back(adding ? 'server' : 'code');

    await saveAddress({ ...address, code: party.code, party: party.name });
    // Keep the email on the party too, if we do not have one yet.
    if (address.email && !party.email) await saveParty({ ...party, email: address.email });

    // "We plan to come": an early answer, not the RSVP. The box shows the answer that we have,
    // so a box with no mark takes the answer back. A form with no box changes nothing.
    const plan = form.get('plan') === 'yes';
    if (plan) {
      await savePlanToCome(party.code, party.name);
      await undoCannotCome(party.code, 'guest');
    } else if (form.get('planAsked') === '1') {
      await undoPlanToCome(party.code, 'guest');
    }

    return redirect(`/wedding/address/thanks${plan ? '?plan=1' : ''}`, 303);
  } catch (err) {
    console.error('Could not save the address', err);
    return back('server');
  }
};
