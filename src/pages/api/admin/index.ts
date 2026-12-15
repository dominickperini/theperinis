import type { APIRoute } from 'astro';
import { isAdmin, keyMatches, logIn, logOut } from '../../../lib/auth';
import {
  addGroup,
  addParties,
  deleteGroup,
  deleteParty,
  getParty,
  getSettings,
  linkParties,
  listParties,
  markInvited,
  markSaveTheDate,
  moveParties,
  normalizeName,
  parseGuestLines,
  renameGroup,
  reorderGroups,
  reviewParty,
  saveSettings,
  setContact,
  setDetails,
  setGroup,
  setNotInvited,
  setPlusOne,
  setReply,
  unlinkParty,
  updateParty,
} from '../../../lib/guests';
import { getAddress, saveAddress } from '../../../lib/addresses';
import { logChange } from '../../../lib/adminlog';
import { undoCannotCome } from '../../../lib/cannotcome';
import { keepPlan } from '../../../lib/tables';

export const prerender = false;

// All admin page buttons post here with an "action" field.
export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  const form = await request.formData();
  const action = String(form.get('action') ?? '');
  // Pages that post here can ask to come back to themselves.
  const back =
    form.get('back') === 'save-the-dates' ? '/wedding/admin/save-the-dates' : form.get('back') === 'tables' ? '/wedding/admin/tables' : '/wedding/admin';
  const tab = back.endsWith('save-the-dates') && form.get('list') === 'B' ? '&list=B' : '';
  const to = (msg: string, codes: string[] = []) =>
    redirect(`${back}?msg=${encodeURIComponent(msg)}${tab}${codes.length ? `&hl=${codes.slice(0, 40).join(',')}` : ''}`, 303);
  // A change: write it in the record of changes, then go back with the message. "codes" are the rows to mark.
  const done = async (msg: string, codes: string[] = []) => {
    await logChange(msg);
    return to(msg, codes);
  };
  // Nothing changed: go back with the message only.
  const fail = (msg: string) => to(msg);
  const missing = 'We cannot find this invitation.';
  const text = (name: string, max = 200) => String(form.get(name) ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  const seatsText = (n: number) => `${n} ${n === 1 ? 'seat' : 'seats'}`;
  const json = form.get('ajax') === '1';

  if (action === 'login') {
    if (!keyMatches(String(form.get('key') ?? ''))) return redirect('/wedding/admin?error=key', 303);
    logIn(cookies);
    return redirect('/wedding/admin', 303);
  }
  if (action === 'logout') {
    logOut(cookies);
    return redirect('/wedding/admin', 303);
  }
  if (!isAdmin(cookies)) return new Response('Not found', { status: 404 });

  switch (action) {
    case 'import': {
      const { rows, errors } = parseGuestLines(String(form.get('lines') ?? ''), form.get('defaultList') === 'A' ? 'A' : 'B');
      if (errors.length) return fail(`Nothing added. ${errors.slice(0, 3).join(' ')}`);
      // A name that is on the list already is not added again (for example when you paste the same rows twice).
      const seen = new Set((await listParties()).map((p) => normalizeName(p.name)));
      const fresh = rows.filter((r) => {
        const key = normalizeName(r.name);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      const skipped = rows.length - fresh.length;
      const n = await addParties(fresh);
      return (n ? done : fail)(
        `Added ${n} ${n === 1 ? 'invitation' : 'invitations'}.` +
          (skipped ? ` Skipped ${skipped} that ${skipped === 1 ? 'is' : 'are'} on the list already.` : ''),
      );
    }
    case 'invite': {
      const codes = form.getAll('code').map(String);
      const n = await markInvited(codes);
      return (n ? done : fail)(`Marked ${n} ${n === 1 ? 'invitation' : 'invitations'} as sent.`, codes);
    }
    case 'reply': {
      const code = String(form.get('code') ?? '');
      const value = String(form.get('reply') ?? '');
      if (value === 'not_invited') {
        const p = await setNotInvited(code);
        return p ? done(`${p.name}: the invitation is marked as not sent.`, [p.code]) : fail(missing);
      }
      const reply = value === 'waiting' ? null : Math.max(0, Number.parseInt(value, 10) || 0);
      const party = await setReply(code, reply);
      return party ? done(`Saved the reply for ${party.name}.`, [party.code]) : fail(missing);
    }
    case 'edit': {
      const was = await getParty(String(form.get('code') ?? ''));
      const { party, error } = await updateParty(String(form.get('code') ?? ''), {
        name: String(form.get('name') ?? ''),
        email: String(form.get('email') ?? ''),
        phone: String(form.get('phone') ?? ''),
        list: String(form.get('list') ?? ''),
        seats: Number.parseInt(String(form.get('seats') ?? ''), 10),
      });
      if (!party) return fail(error ?? 'Nothing changed.');
      // The same form can change the invitation state or the reply.
      const value = form.get('reply');
      const now = party.status === 'not_invited' ? 'not_invited' : party.status === 'invited' ? 'waiting' : party.status === 'declined' ? '0' : String(party.attending);
      if (typeof value === 'string' && value !== '' && value !== now) {
        if (value === 'not_invited') await setNotInvited(party.code);
        else if (value === 'waiting') {
          if (party.status === 'not_invited') await markInvited([party.code]);
          else await setReply(party.code, null);
        } else await setReply(party.code, Math.max(0, Number.parseInt(value, 10) || 0));
      }
      // The mailing address. Empty fields change nothing, so an address cannot be lost here.
      const old = await getAddress(party.code);
      const a = { line1: text('line1'), line2: text('line2'), city: text('city', 100), region: text('region', 100), postal: text('postal', 20) };
      const envelope = text('envelope');
      const country = text('country', 100);
      let addressNote = '';
      if (a.line1 || a.line2 || a.city || a.region || a.postal) {
        if (!a.line1 || !a.city || !a.postal) addressNote = ' The address did not change: it must have a street, a city, and a ZIP code.';
        else {
          const next = {
            ...a,
            code: party.code,
            party: party.name,
            name: envelope || old?.name || party.name,
            email: old?.email ?? '',
            country: country || old?.country || 'United States',
            submittedAt: old?.submittedAt ?? new Date().toISOString(),
          };
          const same = old && (['name', 'line1', 'line2', 'city', 'region', 'postal', 'country'] as const).every((k) => old[k] === next[k]);
          if (!same) {
            await saveAddress({ ...old, ...next, editedAt: new Date().toISOString() });
            addressNote = old ? ' The address changed.' : ' The address is added.';
          }
        }
      }
      // The group and the dietary needs. "New group" in the menu uses the name in the text field.
      if (form.has('group') || form.has('dietary')) {
        const pick = String(form.get('group') ?? '');
        await setDetails(party.code, {
          group: !form.has('group') ? undefined : pick !== '__new' ? pick : text('groupNew', 40) || undefined,
          dietary: form.has('dietary') ? String(form.get('dietary') ?? '') : undefined,
        });
      }
      // Say what changed, for the record of changes.
      const after = (await getParty(party.code)) ?? party;
      const changes: string[] = [];
      if (was) {
        if (was.name !== after.name) changes.push(`name (was ${was.name})`);
        if (was.email !== after.email) changes.push('email');
        if ((was.phone ?? '') !== (after.phone ?? '')) changes.push('phone');
        if (was.list !== after.list) changes.push(`moved to the ${after.list} list`);
        if (was.seats !== after.seats) changes.push(`${seatsText(after.seats)} (was ${was.seats})`);
        if (was.status !== after.status || was.attending !== after.attending) changes.push('invitation or RSVP state');
        if ((was.group ?? '') !== (after.group ?? '')) changes.push(after.group ? `group ${after.group}` : 'no group');
        if ((was.dietary ?? '') !== (after.dietary ?? '')) changes.push('dietary needs');
      }
      if (!changes.length && !addressNote) return fail(`${after.name}: nothing changed.`);
      return done(`Saved ${after.name}${changes.length ? `: ${changes.join(', ')}.` : '.'}${addressNote}`, [party.code]);
    }
    case 'plusone': {
      const on = form.get('on') === '1';
      const { party, error } = await setPlusOne(String(form.get('code') ?? ''), on);
      if (!party) return fail(error ?? missing);
      return done(`${party.name}: ${on ? 'gave a +1' : 'removed the +1'}. Now ${seatsText(party.seats)}.`, [party.code]);
    }
    case 'move': {
      const list = form.get('list') === 'A' ? 'A' : 'B';
      const moved = await moveParties(form.getAll('code').map(String), list);
      if (!moved.length) return fail(`Nothing changed. These names are on the ${list} list already.`);
      const names = moved.length <= 3 ? moved.map((p) => p.name).join('; ') : `${moved.length} invitations`;
      return done(`Moved to the ${list} list: ${names}.`, moved.map((p) => p.code));
    }
    case 'group': {
      // Put the ticked names in a group, or take them out of their group (empty name).
      const { group, changed } = await setGroup(form.getAll('code').map(String), text('group', 40));
      if (!changed.length) return fail(group ? `Nothing changed. These names are in ${group} already.` : 'Nothing changed.');
      const names = changed.length <= 3 ? changed.map((p) => p.name).join('; ') : `${changed.length} invitations`;
      return done(group ? `Added to the group ${group}: ${names}.` : `Removed from the group: ${names}.`, changed.map((p) => p.code));
    }
    case 'group-add': {
      const name = await addGroup(text('group', 40));
      return name ? done(`The group ${name} is ready. Drag rows onto its circle, or tick names and then click the circle.`) : fail('Type a name for the group.');
    }
    case 'group-rename': {
      const from = text('from', 40);
      const { name, count } = await renameGroup(from, text('to', 40));
      return name ? done(`The group ${from} is now ${name} (${count} ${count === 1 ? 'invitation' : 'invitations'}).`) : fail('Type a new name for the group.');
    }
    case 'group-order': {
      const order = await reorderGroups(form.getAll('group').map((g) => String(g).slice(0, 40)));
      return order ? done(`The order of the groups is now: ${order.join(', ')}.`) : fail('The order of the groups did not change.');
    }
    case 'group-delete': {
      const name = text('group', 40);
      const n = await deleteGroup(name);
      return done(`Deleted the group ${name}. ${n} ${n === 1 ? 'invitation stays' : 'invitations stay'} on the lists, with no group.`);
    }
    case 'link': {
      const { party, linked, error } = await linkParties(form.getAll('code').map(String));
      if (!party) return fail(error ?? 'Nothing changed.');
      return done(`Linked ${linked!.length + 1} names into one party: ${party.name}, ${seatsText(party.seats)}. To undo, open Change and select Unlink.`, [party.code]);
    }
    case 'unlink': {
      const { party, from, nameKept, error } = await unlinkParty(String(form.get('code') ?? ''));
      if (!party) return fail(error ?? 'Nothing changed.');
      return done(
        `Unlinked ${party.name}: it is a separate invitation again, with ${seatsText(party.seats)}.` +
          (from ? ` ${from.name} now has ${seatsText(from.seats)}.` : '') +
          (nameKept ? ' Make sure that the name of that party is correct.' : ''),
        [party.code, ...(from ? [from.code] : [])],
      );
    }
    case 'contact': {
      const party = await setContact(String(form.get('code') ?? ''), String(form.get('email') ?? ''), String(form.get('phone') ?? ''));
      return party ? done(`Saved the email and phone for ${party.name}.`, [party.code]) : fail(missing);
    }
    case 'contacts': {
      // One line each: invitation code or the exact party name, email, phone.
      const parties = await listParties();
      const missing: string[] = [];
      let n = 0;
      for (const line of String(form.get('lines') ?? '').split(/\r?\n/)) {
        if (!line.trim()) continue;
        const [key = '', email = '', phone = ''] = line.split(/\t|,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((c) => c.trim().replace(/^"|"$/g, ''));
        const p =
          parties.find((x) => x.code === key.toUpperCase()) ??
          parties.find((x) => normalizeName(x.name) === normalizeName(key));
        if (!p) { missing.push(key); continue; }
        await setContact(p.code, email || p.email, phone || p.phone || '');
        n++;
      }
      const miss = missing.length ? ` Not found: ${missing.slice(0, 5).join('; ')}${missing.length > 5 ? '…' : ''}.` : '';
      return done(`Saved contacts for ${n} ${n === 1 ? 'invitation' : 'invitations'}.${miss}`);
    }
    case 'std': {
      const sent = form.get('sent') === '1';
      const party = await markSaveTheDate(String(form.get('code') ?? ''), sent);
      const note = party ? `${party.name}: save the date marked as ${sent ? 'sent' : 'not sent'}.` : missing;
      if (json) {
        if (party) await logChange(note);
        return Response.json({ ok: !!party, sentAt: party?.stdSentAt ?? null });
      }
      return party ? done(note, [party.code]) : fail(missing);
    }
    case 'review': {
      // Keep a name that a guest added on the address form.
      const list = form.get('list') === 'A' ? 'A' : 'B';
      const party = await reviewParty(String(form.get('code') ?? ''), list, Number.parseInt(String(form.get('seats') ?? ''), 10));
      return party ? done(`Kept ${party.name}: on the ${list} list, with ${seatsText(party.seats)}.`, [party.code]) : fail(missing);
    }
    case 'cannotcome-clear': {
      // The answer "cannot come" from the address page is not correct: take it out. The record stays, with a mark.
      const names: string[] = [];
      for (const code of form.getAll('code').map(String).slice(0, 20)) {
        const r = await undoCannotCome(code, 'admin');
        if (r) names.push(r.party);
      }
      const party = await getParty(String(form.get('code') ?? ''));
      return names.length ? done(`Removed the answer "cannot come" for ${names.join('; ')}.`, party ? [party.code] : []) : fail('Nothing changed.');
    }
    case 'delete': {
      const gone = await deleteParty(String(form.get('code') ?? ''));
      return gone ? done(`Deleted the invitation for ${gone.name}.`) : fail(missing);
    }
    case 'tables-keep': {
      // Keep one table plan. This writes only the plan: no guest data changes.
      let raw: { who?: unknown; tableCount?: unknown; seats?: unknown; tables?: unknown };
      try {
        raw = JSON.parse(String(form.get('plan') ?? ''));
      } catch {
        return fail('The table plan was not saved. Please try again.');
      }
      const whole = (v: unknown, low: number, high: number, start: number) => {
        const n = Number.parseInt(String(v), 10);
        return Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : start;
      };
      const who = raw.who === 'AB' || raw.who === 'yes' ? raw.who : 'A';
      const tableCount = whole(raw.tableCount, 1, 60, 15);
      const seats = whole(raw.seats, 2, 30, 10);
      const known = new Map((await listParties()).map((p) => [p.code, p]));
      const used = new Set<string>();
      const tables = (Array.isArray(raw.tables) ? raw.tables : []).slice(0, tableCount).map((t) =>
        (Array.isArray(t) ? t : []).map(String).filter((c) => known.has(c) && !used.has(c) && !!used.add(c)),
      );
      if (!used.size) return fail('The table plan has no names. Nothing changed.');
      await keepPlan({ who, tableCount, seats, tables });
      const full = tables.filter((t) => t.length).length;
      return done(`Kept the table plan: ${used.size} ${used.size === 1 ? 'invitation' : 'invitations'} at ${full} ${full === 1 ? 'table' : 'tables'}.`);
    }
    case 'settings': {
      const capacity = Number.parseInt(String(form.get('capacity') ?? ''), 10);
      if (!(capacity > 0 && capacity < 10000)) return fail('The guest limit must be a number more than 0.');
      await saveSettings({ ...(await getSettings()), capacity });
      return done(`The guest limit is now ${capacity}.`);
    }
    default:
      return fail('Unknown action.');
  }
};
