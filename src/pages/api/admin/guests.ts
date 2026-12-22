import type { APIRoute } from 'astro';
import { isAdmin } from '../../../lib/auth';
import { linkedParties, listParties } from '../../../lib/guests';
import { ADDRESS_COLUMNS, addressCells, listAddresses } from '../../../lib/addresses';
import { csvCell, csvResponse } from '../../../lib/csv';
import { listCannotCome } from '../../../lib/cannotcome';
import { listPlanToCome } from '../../../lib/plantocome';

export const prerender = false;

// The guest list as CSV, with each invitation link and mailing address, for mail merge or printing.
export const GET: APIRoute = async ({ cookies, url }) => {
  if (!isAdmin(cookies)) return new Response('Not found', { status: 404 });
  const parties = await listParties();
  const byCode = new Map((await listAddresses()).map((a) => [a.code, a]));
  // Who told us on the address page that they cannot come that weekend: the invitation, or a name that is linked into it.
  const away = new Map((await listCannotCome()).map((r) => [r.code, r]));
  const linked = await linkedParties();
  // Who told us on the address page that they plan to come (an early answer, not the RSVP).
  const coming = new Map((await listPlanToCome()).map((r) => [r.code, r]));
  const comingAt = (code: string) => [code, ...(linked.get(code) ?? []).map((m) => m.code)].map((c) => coming.get(c)?.at).filter(Boolean)[0] ?? '';
  const awayOf = (code: string) => [code, ...(linked.get(code) ?? []).map((m) => m.code)].map((c) => away.get(c)).filter((r) => !!r);
  const cols = ['list', 'name', 'email', 'phone', 'seats', 'status', 'attending', 'code', 'link', 'addressLink', 'invitedAt', 'respondedAt', ...ADDRESS_COLUMNS, 'addressReceivedAt', 'addedByGuest', 'saveTheDateSentAt', 'group', 'dietary', 'plusOne', 'cannotComeAt', 'cannotComeNote', 'planToComeAt'];
  const rows = parties.map((p) =>
    [
      p.list, p.name, p.email, p.phone ?? '', p.seats, p.status, p.attending, p.code,
      `${url.origin}/wedding/rsvp?code=${p.code}`, `${url.origin}/wedding/address?code=${p.code}`,
      p.invitedAt, p.respondedAt, ...addressCells(byCode.get(p.code)),
      byCode.get(p.code)?.submittedAt ?? '', p.addedByGuest ? 'yes' : '', p.stdSentAt ?? '', p.group ?? '', p.dietary ?? '', p.plusOne ? 'yes' : '',
      awayOf(p.code)[0]?.at ?? '', awayOf(p.code).map((r) => r.note).filter(Boolean).join('; '),
      comingAt(p.code),
    ]
      .map(csvCell)
      .join(','),
  );
  return csvResponse([cols.join(','), ...rows], 'guests.csv');
};
