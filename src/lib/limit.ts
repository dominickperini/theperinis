// A simple limit for each visitor, so that a script cannot read the guest list letter by letter.
// It is in the memory of one server, so it is not exact. A person who types does not reach it.
const WINDOW = 30_000;
const MOST = 80;
const seen = new Map<string, { at: number; n: number }>();

export function tooMany(who: string): boolean {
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

/** A name for the visitor: the network address, if the server knows it. */
export function visitor(request: Request, clientAddress: () => string): string {
  let who = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? '';
  try {
    who ||= clientAddress();
  } catch {
    // No address in this environment.
  }
  return who || 'unknown';
}
