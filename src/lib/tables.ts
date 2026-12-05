import { getItem, setItem } from './store';

// The table plan that we keep. It is a record of its own (Redis hash "seating"),
// so a save here changes no guest, address or RSVP data.
export interface KeptPlan {
  savedAt: string;
  who: 'A' | 'AB' | 'yes'; // Which guests the plan is for
  tableCount: number;
  seats: number; // Seats at each table
  tables: string[][]; // The party codes at each table
}

const KEY = 'seating';

export async function getKeptPlan(): Promise<KeptPlan | null> {
  return getItem<KeptPlan>(KEY, 'main');
}

export async function keepPlan(plan: Omit<KeptPlan, 'savedAt'>): Promise<KeptPlan> {
  const kept: KeptPlan = { ...plan, savedAt: new Date().toISOString() };
  await setItem(KEY, 'main', kept);
  return kept;
}
