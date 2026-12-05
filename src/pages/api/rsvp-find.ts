import type { APIRoute } from 'astro';
import { getParty, normalizeCode, rsvpOpen, rsvpShown, searchParties, type Party } from '../../lib/guests';
import { getAddress } from '../../lib/addresses';
import { tooMany, visitor } from '../../lib/limit';

export const prerender = false;

// The name search of the RSVP page, with no page reload.
//   ?last=TEXT  gives the names that match.
//   ?code=CODE  gives one name.
// "open" tells if the RSVP form is open for the name (its printed invitation is sent).
// The search is here on the server: the browser never gets the full guest list.

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
  });

// The number of seats is only for a party that has its invitation.
const brief = (p: Party) => (rsvpOpen(p) ? { code: p.code, name: p.name, open: true, seats: p.seats } : { code: p.code, name: p.name, open: false });

export const GET: APIRoute = async ({ url, request, clientAddress }) => {
  if (tooMany(visitor(request, () => clientAddress))) return json({ error: 'wait' }, 429);

  try {
    const code = normalizeCode(url.searchParams.get('code') ?? '');
    if (code) {
      const party = await getParty(code);
      if (!party || !rsvpShown(party)) return json({ error: 'code' }, 404);
      // Only yes or no: we do not show a saved address.
      return json({ party: { ...brief(party), hasAddress: rsvpOpen(party) ? undefined : !!(await getAddress(party.code)) } });
    }
    const last = (url.searchParams.get('last') ?? '').trim().slice(0, 60);
    const { matches, more } = await searchParties(last, rsvpShown);
    return json({ matches: matches.map(brief), more });
  } catch (err) {
    console.error('Could not read the guest list', err);
    return json({ error: 'server' }, 500);
  }
};
