// The list of things to think about when writing an entry note. There is one for all backtests and
// playbooks, and its only saved copy is on the server, as reminders/entry.

import { serverLoadVersioned, serverSaveVersioned, whenSaved } from './serverStore';

const REMINDERS = 'reminders';
const KEY = 'entry';

/** The list as last loaded or changed on this page. */
let latest: string[] = [];

/** The list, with any change of this page that is not saved. Throws when the server cannot say. */
export async function loadReminders(): Promise<string[]> {
  if (!(await whenSaved(REMINDERS, KEY))) return latest;
  latest = (await serverLoadVersioned<{ items: string[] }>(REMINDERS, KEY))?.items ?? [];
  return latest;
}

/** Save the list as typed, one reminder to a line. Returns it. A save that fails is tried again and shown. */
export function saveReminders(typed: string): string[] {
  latest = typed.split('\n').map(line => line.trim()).filter(Boolean);
  void serverSaveVersioned(REMINDERS, KEY, { items: latest });
  return latest;
}
