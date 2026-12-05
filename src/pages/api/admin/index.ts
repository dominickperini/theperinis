import type { APIRoute } from 'astro';
import { isAdmin, keyMatches, logIn, logOut } from '../../../lib/auth';
import {
  addParties,
  deleteParty,
  getSettings,
  listParties,
  markInvited,
  markSaveTheDate,
  normalizeName,
  parseGuestLines,
  reviewParty,
  saveSettings,
  setContact,
  setNotInvited,
  setReply,
  updateParty,
} from '../../../lib/guests';

export const prerender = false;

// All admin page buttons post here with an "action" field.
export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  const form = await request.formData();
  const action = String(form.get('action') ?? '');
  // Pages that post here can ask to come back to themselves.
  const back = form.get('back') === 'save-the-dates' ? '/wedding/admin/save-the-dates' : '/wedding/admin';
  const tab = back.endsWith('save-the-dates') && form.get('list') === 'B' ? '&list=B' : '';
  const done = (msg: string) => redirect(`${back}?msg=${encodeURIComponent(msg)}${tab}`, 303);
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
      if (errors.length) return done(`Nothing added. ${errors.slice(0, 3).join(' ')}`);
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
      return done(
        `Added ${n} ${n === 1 ? 'invitation' : 'invitations'}.` +
          (skipped ? ` Skipped ${skipped} that ${skipped === 1 ? 'is' : 'are'} on the list already.` : ''),
      );
    }
    case 'invite': {
      const codes = form.getAll('code').map(String);
      const n = await markInvited(codes);
      return done(`Marked ${n} ${n === 1 ? 'invitation' : 'invitations'} as sent.`);
    }
    case 'reply': {
      const code = String(form.get('code') ?? '');
      const value = String(form.get('reply') ?? '');
      if (value === 'not_invited') {
        const p = await setNotInvited(code);
        return done(p ? `${p.name}: the invitation is marked as not sent.` : 'We cannot find this invitation.');
      }
      const reply = value === 'waiting' ? null : Math.max(0, Number.parseInt(value, 10) || 0);
      const party = await setReply(code, reply);
      return done(party ? `Saved the reply for ${party.name}.` : 'We cannot find this invitation.');
    }
    case 'edit': {
      const { party, error } = await updateParty(String(form.get('code') ?? ''), {
        name: String(form.get('name') ?? ''),
        email: String(form.get('email') ?? ''),
        phone: String(form.get('phone') ?? ''),
        list: String(form.get('list') ?? ''),
        seats: Number.parseInt(String(form.get('seats') ?? ''), 10),
      });
      if (!party) return done(error ?? 'Nothing changed.');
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
      return done(`Saved the changes for ${party.name}.`);
    }
    case 'contact': {
      const party = await setContact(String(form.get('code') ?? ''), String(form.get('email') ?? ''), String(form.get('phone') ?? ''));
      return done(party ? `Saved the email and phone for ${party.name}.` : 'We cannot find this invitation.');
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
      if (json) return Response.json({ ok: !!party, sentAt: party?.stdSentAt ?? null });
      return done(party ? `${party.name}: save-the-date marked as ${sent ? 'sent' : 'not sent'}.` : 'We cannot find this invitation.');
    }
    case 'review': {
      // Keep a name that a guest added on the address form.
      const list = form.get('list') === 'A' ? 'A' : 'B';
      const party = await reviewParty(String(form.get('code') ?? ''), list, Number.parseInt(String(form.get('seats') ?? ''), 10));
      return done(party ? `${party.name} is on the ${list} list, with ${party.seats} ${party.seats === 1 ? 'seat' : 'seats'}.` : 'We cannot find this invitation.');
    }
    case 'delete': {
      await deleteParty(String(form.get('code') ?? ''));
      return done('Deleted the invitation.');
    }
    case 'settings': {
      const capacity = Number.parseInt(String(form.get('capacity') ?? ''), 10);
      if (!(capacity > 0 && capacity < 10000)) return done('The guest limit must be a number more than 0.');
      await saveSettings({ ...(await getSettings()), capacity });
      return done(`The guest limit is now ${capacity}.`);
    }
    default:
      return done('Unknown action.');
  }
};
