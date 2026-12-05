import { deleteItem, getAll, setItem } from './store';

// A short record of each change that we make on the admin pages, so we can
// see what happened and when. It has no effect on the guest data.
export interface LogEntry {
  id: string;
  at: string;
  text: string;
}

const KEY = 'adminlog';
const KEEP = 200;

export async function recentChanges(limit = 50): Promise<LogEntry[]> {
  const all = await getAll<LogEntry>(KEY);
  return all.sort((a, b) => b.id.localeCompare(a.id)).slice(0, limit);
}

/** Adds one line to the record. A failure here must not stop the change itself. */
export async function logChange(text: string): Promise<void> {
  try {
    const at = new Date().toISOString();
    const id = `${at}-${Math.random().toString(36).slice(2, 8)}`;
    await setItem(KEY, id, { id, at, text: text.slice(0, 400) });
    // Keep the record small: remove the oldest lines.
    const all = await getAll<LogEntry>(KEY);
    if (all.length > KEEP + 40) {
      const old = all.sort((a, b) => a.id.localeCompare(b.id)).slice(0, all.length - KEEP);
      for (const e of old) await deleteItem(KEY, e.id);
    }
  } catch (err) {
    console.error('Could not write the admin record', err);
  }
}
