import type { APIRoute } from 'astro';
import { getParty, normalizeCode, searchParties } from '../../lib/guests';
import { getAddress } from '../../lib/addresses';

export const prerender = false;

// The name search of the address page, with no page reload.
//   ?last=TEXT  gives the names that match (code and name only).
//   ?code=CODE  gives one name, and if we have an address for it already.
// The search is here on the server: the browser never gets the full guest list.

// A simple limit for each visitor, so that a script cannot read the list letter by letter.
// It is in the memory of one server, so it is not exact. A person who types does not reach it.
const WINDOW = 30_000;
const MOST = 80;
const seen = new Map<string, { at: number; n: number }>();
function tooMany(who: string): boolean {
  const now = Date.now();
  if (seen.size > 5000) seen.clear();
  const e = seen.get(who);
  if (!e || now - e.at > WINDOW) {
    seen.set(who, { at: now, n: 1 });
    return false;
  }
  e.n += 1;
  return e.n > MOST;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
  });

export const GET: APIRoute = async ({ url, request, clientAddress }) => {
  let who = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? '';
  try {
    who ||= clientAddress;
  } catch {
    // No address in this environment.
  }
  if (tooMany(who || 'unknown')) return json({ error: 'wait' }, 429);

  try {
    const code = normalizeCode(url.searchParams.get('code') ?? '');
    if (code) {
      const party = await getParty(code);
      if (!party) return json({ error: 'code' }, 404);
      // Only yes or no: we do not show a saved address.
      return json({ party: { code: party.code, name: party.name, hasAddress: !!(await getAddress(party.code)) } });
    }
    const last = (url.searchParams.get('last') ?? '').trim().slice(0, 60);
    const { matches, more } = await searchParties(last);
    return json({ matches: matches.map((p) => ({ code: p.code, name: p.name })), more });
  } catch (err) {
    console.error('Could not read the guest list', err);
    return json({ error: 'server' }, 500);
  }
};
