import type { APIRoute } from 'astro';
import { getParty, normalizeCode, partyLabel, searchParties } from '../../lib/guests';
import { getAddress } from '../../lib/addresses';
import { isAway } from '../../lib/cannotcome';
import { isComing } from '../../lib/plantocome';
import { tooMany, visitor } from '../../lib/limit';

export const prerender = false;

// The name search of the address page, with no page reload.
//   ?last=TEXT  gives the names that match (code and name only).
//   ?code=CODE  gives one name, if we have an address for it already, and if the party told us that it cannot come or that it plans to come.
// The search is here on the server: the browser never gets the full guest list.

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
  });

export const GET: APIRoute = async ({ url, request, clientAddress }) => {
  if (tooMany(visitor(request, () => clientAddress))) return json({ error: 'wait' }, 429);

  try {
    const code = normalizeCode(url.searchParams.get('code') ?? '');
    if (code) {
      const party = await getParty(code);
      if (!party) return json({ error: 'code' }, 404);
      // Only yes or no: we do not show a saved address.
      // "label" is the names as the guest reads them (a +1 shows as "and guest").
      return json({ party: { code: party.code, name: party.name, label: partyLabel(party), plusOne: !!party.plusOne, hasAddress: !!(await getAddress(party.code)), away: await isAway(party.code), coming: await isComing(party.code) } });
    }
    const last = (url.searchParams.get('last') ?? '').trim().slice(0, 60);
    const { matches, more } = await searchParties(last);
    return json({ matches: matches.map((p) => ({ code: p.code, name: p.name })), more });
  } catch (err) {
    console.error('Could not read the guest list', err);
    return json({ error: 'server' }, 500);
  }
};
