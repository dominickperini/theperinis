// The table plan: put the parties at tables so that a group sits together.
// This file has no storage code. The admin page runs it in the browser, so a
// new plan shows at once.
//
// The rules, in the order of their weight:
// 1. A party (one invitation) always stays at one table.
// 2. People of the same group sit at the same table, on as few tables as possible.
// 3. Seats that a group does not fill go to the group that is most like it:
//    the same kind first ("Dominick's family" with "Sarah's family", friends
//    with friends), then the same side.
// 4. Tables with the same or a similar group are next to each other in the numbers.

export interface SeatParty {
  code: string;
  name: string;
  seats: number;
  group: string; // '' = no group
}

export interface SeatOptions {
  tables: number; // How many tables
  seats: number; // Seats at each table
  sides: string[]; // The first names of the couple, to read "Dominick's ..." and "Sarah's ..."
}

export interface Plan {
  tables: string[][]; // The party codes at each table, in seat order
  left: string[]; // Parties that have no table (not enough seats, or the party is larger than a table)
  score: number; // Higher is better: how much people sit with their own or a similar group
  key: string; // The same for two plans that put the same parties together
}

const FAMILY = ['family', 'families', 'household', 'relatives', 'cousins', 'parents', 'siblings', 'aunts', 'uncles', 'grandparents', 'kin', 'inlaws'];
const FRIENDS = ['friends', 'friend', 'college', 'school', 'work', 'coworkers', 'colleagues', 'neighbors', 'neighbours', 'team', 'club', 'roommates', 'church', 'gym', 'band'];
const SMALL = ['of', 'the', 'and', 'from'];

/** Reads a group name: whose side it is, and what kind of group it is. */
export function describeGroup(name: string, sides: string[]): { side: number; kind: string; cat: 'family' | 'friends' | 'other' } {
  const words = name
    .toLowerCase()
    .replace(/['’]s\b/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const found = new Set<number>();
  const rest = words.filter((w) => {
    // "Dom", "Dominic" and "Dominick" are the same side.
    const i = sides.findIndex((s) => {
      const side = s.toLowerCase();
      return w.length >= 3 && (side.startsWith(w) || w.startsWith(side.slice(0, Math.min(side.length, 6))));
    });
    if (i >= 0) found.add(i);
    return i < 0 && !SMALL.includes(w);
  });
  return {
    side: found.size === 1 ? [...found][0] : -1,
    kind: rest.join(' '),
    cat: rest.some((w) => FAMILY.includes(w)) ? 'family' : rest.some((w) => FRIENDS.includes(w)) ? 'friends' : 'other',
  };
}

/** How much two groups are alike. 10 = the same group. 0 = not alike. */
export function similarity(a: string, b: string, sides: string[]): number {
  if (a === b) return a === '' ? 1 : 10;
  if (!a || !b) return 0;
  const A = describeGroup(a, sides);
  const B = describeGroup(b, sides);
  let s = 0;
  if (A.kind && A.kind === B.kind) s = 6; // "Dominick's family" and "Sarah's family"
  else if (A.cat !== 'other' && A.cat === B.cat) s = 4; // "immediate household" and "family"
  if (A.side >= 0 && A.side === B.side) s += 1.5;
  return s;
}

// A random number generator that gives the same numbers for the same seed.
function rng(seed: number) {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The order to seat the groups: start with the first group, then always the
 * group that is most like the last one. Thus similar groups get tables that
 * are next to each other, and seats that remain go to a similar group.
 */
export function groupChain(groups: string[], sides: string[]): string[] {
  const rest = [...groups];
  const chain: string[] = [];
  let last: string | null = null;
  while (rest.length) {
    let best = 0;
    if (last !== null) {
      for (let i = 1; i < rest.length; i += 1) {
        if (similarity(last, rest[i], sides) > similarity(last, rest[best], sides)) best = i;
      }
    }
    last = rest.splice(best, 1)[0];
    chain.push(last);
  }
  return chain;
}

/** One plan. The seed 0 gives the basic plan; other seeds give other plans of the same quality or almost. */
export function makePlan(parties: SeatParty[], groupOrder: string[], opt: SeatOptions, seed = 0): Plan {
  const S = Math.max(1, opt.seats);
  const T = Math.max(1, opt.tables);
  const rnd = rng(seed + 1);
  const cache = new Map<string, number>();
  const sim = (a: string, b: string) => {
    const k = `${a}\n${b}`;
    let v = cache.get(k);
    if (v === undefined) cache.set(k, (v = similarity(a, b, opt.sides)));
    return v;
  };

  // The groups that have people, in our order. People with no group go last.
  const have = new Set(parties.map((p) => p.group));
  const names = [...groupOrder.filter((g) => g && have.has(g)), ...[...have].filter((g) => g && !groupOrder.includes(g)).sort()];
  if (have.has('')) names.push('');
  const chain = groupChain(names, opt.sides);
  const place = new Map(chain.map((g, i) => [g, i]));

  const left: SeatParty[] = [];
  const byGroup = new Map<string, SeatParty[]>(chain.map((g) => [g, []]));
  // Large parties first. With a seed, parties change places, so the plan puts other people together.
  const sorted = [...parties]
    .map((p) => ({ p, r: seed ? rnd() : 0 }))
    .sort((a, b) => (seed % 2 ? a.r - b.r : b.p.seats - a.p.seats || a.r - b.r) || a.p.name.localeCompare(b.p.name))
    .map((x) => x.p);
  for (const p of sorted) {
    if (p.seats > S || p.seats < 1) left.push(p);
    else byGroup.get(p.group)!.push(p);
  }
  let waiting = sorted.reduce((n, p) => n + (p.seats <= S && p.seats >= 1 ? p.seats : 0), 0);

  // Take from a list the parties that fill `room` seats best: a set with `aim` seats if there is one,
  // or else the nearest number. The list order decides between equal sets, so a seed gives other sets.
  const takeSet = (list: SeatParty[], room: number, aim: number): SeatParty[] => {
    // from[c] = the index of the last party of a set with c seats, and the seats before it.
    const from: ({ i: number; before: number } | null)[] = Array(room + 1).fill(null);
    const can = Array(room + 1).fill(false);
    can[0] = true;
    list.forEach((p, i) => {
      for (let c = room; c >= p.seats; c -= 1) {
        if (!can[c] && can[c - p.seats] && (from[c - p.seats]?.i ?? -1) < i) {
          can[c] = true;
          from[c] = { i, before: c - p.seats };
        }
      }
    });
    let best = 0;
    for (let c = 1; c <= room; c += 1) if (can[c] && Math.abs(c - aim) <= Math.abs(best - aim)) best = c;
    const picked: number[] = [];
    for (let c = best; c > 0; c = from[c]!.before) picked.push(from[c]!.i);
    return picked.sort((a, b) => b - a).map((i) => list.splice(i, 1)[0]).reverse();
  };

  const tables: SeatParty[][] = [];
  let cur: SeatParty[] = [];
  let free = S;
  const open = () => {
    if (cur.length) tables.push(cur);
    cur = [];
    free = S;
  };
  // Are the seats scarce? Then no seat can stay empty.
  const scarce = () => waiting > (T - tables.length - 1) * S;
  const sit = (set: SeatParty[]) => {
    for (const p of set) {
      cur.push(p);
      free -= p.seats;
      waiting -= p.seats;
    }
    if (free === 0) open();
  };
  const seatsOf = (list: SeatParty[]) => list.reduce((n, p) => n + p.seats, 0);

  // Give the free seats of the open table to other groups. `here` is the group at the table.
  // A group that fits on one table is not cut. A group goes there in full, or only its loose part
  // (the people who do not fill a table), or, for a group of more than one table, as many as fit.
  const fill = (here: string, skip: string | null, must: boolean) => {
    const order = chain.filter((o) => o !== skip && byGroup.get(o)!.length).sort((a, b) => sim(here, b) - sim(here, a) || place.get(a)! - place.get(b)!);
    const give = (o: string) => {
      const l = byGroup.get(o)!;
      const n = seatsOf(l);
      if (!n || !cur.length) return;
      if (n <= free) sit(takeSet(l, free, n));
      else if (n % S > 0 && n % S <= free) sit(takeSet(l, free, n % S));
      else if (n > S || o === '') sit(takeSet(l, free, free));
    };
    // 1. The groups that are like the group at the table.
    for (const o of order) if (o && sim(here, o) >= 4) give(o);
    if (!must) return;
    // 2. People with no group. 3. Other groups. 4. If no seat can stay empty: cut a small group.
    if (skip !== '') give('');
    for (const o of order) give(o);
    for (const o of order) if (cur.length) sit(takeSet(byGroup.get(o)!, free, free));
  };

  for (const g of chain) {
    const list = byGroup.get(g)!;
    if (!list.length) continue;
    if (cur.length) {
      // The table of the group before has free seats.
      const here = cur[cur.length - 1].group;
      const total = seatsOf(list);
      const part = total % S; // The people of this group who do not fill a table.
      if ((total <= free || (part > 0 && part <= free)) && (sim(here, g) >= 4 || scarce())) {
        // The full group, or only its loose part, goes there. The others get full tables of their own.
        sit(takeSet(list, free, total <= free ? total : part));
      }
      if (cur.length && list.length) {
        if (scarce()) fill(here, null, true);
        open();
      }
    }
    while (list.length) {
      sit(takeSet(list, free, free));
      if (!list.length || !cur.length) continue;
      // No party of this group fits in the free seats.
      fill(g, g, scarce());
      open();
    }
  }
  open();

  // More tables than we have: put those parties in free seats of the other tables, next to the most similar people.
  const freeAt = (t: SeatParty[]) => S - t.reduce((n, p) => n + p.seats, 0);
  const like = (p: SeatParty, t: SeatParty[]) => t.reduce((n, x) => n + (x === p ? 0 : p.seats * x.seats * sim(p.group, x.group)), 0);
  while (tables.length > T) {
    for (const p of tables.pop()!) {
      let best = -1;
      for (let i = 0; i < tables.length; i += 1) {
        if (freeAt(tables[i]) >= p.seats && (best < 0 || like(p, tables[i]) > like(p, tables[best]))) best = i;
      }
      if (best >= 0) tables[best].push(p);
      else left.push(p);
    }
  }
  while (tables.length < T) tables.push([]);

  // Make the plan better step by step: move a party, or change two parties, when people then sit with
  // more similar people. A step that cuts a group in one more piece has a high cost, so it almost never occurs.
  const CUT = 400;
  const at = new Map<string, number[]>(chain.map((g) => [g, tables.map((t) => t.filter((p) => p.group === g).length)]));
  // The change in the number of pieces of the group of p, when p goes from table a to table b.
  const cut = (p: SeatParty, a: number, b: number) => (p.group ? (at.get(p.group)![b] === 0 ? 1 : 0) - (at.get(p.group)![a] === 1 ? 1 : 0) : 0);
  const went = (p: SeatParty, a: number, b: number) => {
    at.get(p.group)![a] -= 1;
    at.get(p.group)![b] += 1;
  };
  for (let pass = 0; pass < 40; pass += 1) {
    let better = false;
    for (let a = 0; a < tables.length; a += 1) {
      for (let b = 0; b < tables.length; b += 1) {
        if (a === b) continue;
        const A = tables[a];
        const B = tables[b];
        for (let i = 0; i < A.length; i += 1) {
          const p = A[i];
          const stay = like(p, A);
          if (freeAt(B) >= p.seats && B.length && like(p, B) - stay - CUT * cut(p, a, b) > 1e-9) {
            A.splice(i, 1);
            B.push(p);
            went(p, a, b);
            better = true;
            i -= 1;
            continue;
          }
          for (let j = 0; j < B.length; j += 1) {
            const q = B[j];
            if (freeAt(A) + p.seats < q.seats || freeAt(B) + q.seats < p.seats) continue;
            const pair = p.seats * q.seats * sim(p.group, q.group);
            const pieces = p.group === q.group ? 0 : cut(p, a, b) + cut(q, b, a);
            const gain = like(p, B) - pair + (like(q, A) - pair) - stay - like(q, B) - CUT * pieces;
            if (gain > 1e-9) {
              A[i] = q;
              B[j] = p;
              went(p, a, b);
              went(q, b, a);
              better = true;
              break;
            }
          }
        }
      }
    }
    if (!better) break;
  }

  // The order of the tables: by the largest group at the table (in the order of the chain), full tables of
  // a group before its mixed table. Thus similar tables are neighbours. Empty tables go last.
  const lead = (t: SeatParty[]) => {
    const n = new Map<string, number>();
    for (const p of t) n.set(p.group, (n.get(p.group) ?? 0) + p.seats);
    const [g, seats] = [...n].sort((a, b) => b[1] - a[1] || place.get(a[0])! - place.get(b[0])!)[0] ?? ['', 0];
    return { at: t.length ? place.get(g)! : Infinity, seats };
  };
  for (const t of tables) t.sort((a, b) => place.get(a.group)! - place.get(b.group)! || b.seats - a.seats || a.name.localeCompare(b.name));
  tables.sort((a, b) => lead(a).at - lead(b).at || lead(b).seats - lead(a).seats || freeAt(a) - freeAt(b));

  // The score: people with similar people, less a cost for each group that is on more tables than it needs.
  let score = 0;
  for (const t of tables) for (const p of t) score += like(p, t) / 2;
  for (const g of chain) {
    if (!g) continue;
    const pieces = tables.filter((t) => t.some((p) => p.group === g)).length;
    const people = tables.reduce((n, t) => n + t.reduce((m, p) => m + (p.group === g ? p.seats : 0), 0), 0);
    score -= CUT * Math.max(0, pieces - Math.ceil(people / S));
  }
  return {
    tables: tables.map((t) => t.map((p) => p.code)),
    left: left.map((p) => p.code),
    score: Math.round(score),
    key: tables
      .map((t) => t.map((p) => p.code).sort().join(','))
      .filter(Boolean)
      .sort()
      .join('|'),
  };
}

/** Different plans, the best first. No plan is there two times. */
export function makePlans(parties: SeatParty[], groupOrder: string[], opt: SeatOptions, most = 12): Plan[] {
  const seen = new Set<string>();
  const plans: Plan[] = [];
  for (let seed = 0; seed < 24; seed += 1) {
    const plan = makePlan(parties, groupOrder, opt, seed);
    if (seen.has(plan.key)) continue;
    seen.add(plan.key);
    plans.push(plan);
  }
  // The best plans first. Fewer people with no table is better than a higher score. The basic plan stays first when all is equal.
  const seatsLeft = (p: Plan) => p.left.reduce((n, code) => n + (parties.find((x) => x.code === code)?.seats ?? 0), 0);
  return plans
    .map((p, i) => ({ p, i, left: seatsLeft(p) }))
    .sort((a, b) => a.left - b.left || b.p.score - a.p.score || a.i - b.i)
    // Plans that are clearly worse than the best one are not shown (but there are 3 plans at least, if we have them).
    .filter((x, n, all) => n < 3 || (x.left === all[0].left && x.p.score >= all[0].p.score * 0.95))
    .slice(0, most)
    .map((x) => x.p);
}
