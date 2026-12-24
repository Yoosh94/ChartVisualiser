import { beforeEach, describe, expect, it } from 'vitest';
import { db, reconcilePlaybooks, addDeletedPlaybookUids, savePlaybook, updatePlaybook } from './database';
import { legacyPlaybookUid } from '../utils/playbookSync';
import type { Trade } from '../types';

// ---------------------------------------------------------------------------
// Test data helpers
// ---------------------------------------------------------------------------

/** A closed trade carrying the denormalized playbook label that travels with server sync. */
function makeTrade(playbookId: number | undefined, playbookName: string | undefined): Trade {
  return {
    uid: `uid-${Math.random().toString(36).slice(2)}`,
    datasetName: 'JP225_DUKA',
    symbol: 'JP225_DUKA',
    direction: 'long',
    entryPrice: 100,
    stopLoss: 90,
    takeProfit: 120,
    positionSize: 1,
    status: 'closed',
    backtestDate: '2025-01-06',
    playbookId,
    playbookName,
    createdAt: new Date('2025-01-06T00:00:00Z'),
  } as Trade;
}

async function seedPlaybook(name: string, createdAt: string, extra?: Record<string, unknown>) {
  return db.playbooks.add({ name, createdAt: new Date(createdAt), ...extra } as never);
}

beforeEach(async () => {
  await Promise.all([db.trades.clear(), db.playbooks.clear(), db.settings.clear()]);
});

// ---------------------------------------------------------------------------
// reconcilePlaybooks
// ---------------------------------------------------------------------------

describe('reconcilePlaybooks', () => {
  it('backfills a uid on a playbook that predates syncing', async () => {
    const id = await seedPlaybook('raja banks', '2026-09-07T11:36:08Z');

    await reconcilePlaybooks();

    expect((await db.playbooks.get(id))?.uid).toBe(legacyPlaybookUid('raja banks'));
  });

  it('derives the same uid in every browser, so two profiles converge on one row', () => {
    // `++id` restarts per profile, so the name is the only stable identifier for legacy rows.
    expect(legacyPlaybookUid('8:45 sweep')).toBe(legacyPlaybookUid(' 8:45   Sweep '));
    expect(legacyPlaybookUid('8:45 sweep')).not.toBe(legacyPlaybookUid('8:45am sweep'));
  });

  it('recreates a playbook that survives only as a label on a trade', async () => {
    // The setup was created in another browser profile; only its trades synced across.
    await db.trades.bulkAdd([makeTrade(5, 'raja banks'), makeTrade(5, 'raja banks')] as never[]);

    const { created } = await reconcilePlaybooks();

    expect(created.map(p => p.name)).toEqual(['raja banks']);
    const rows = await db.playbooks.toArray();
    expect(rows).toHaveLength(1);
    expect(rows[0].uid).toBe(legacyPlaybookUid('raja banks'));
  });

  it('re-keys a trade whose playbookId points at a different setup locally', async () => {
    // id 3 is "15 min IFVG" here, but the synced trade's id 3 meant "8:45 sweep" where it was made.
    await seedPlaybook('15 min IFVG', '2026-07-15T05:19:38Z');
    const tradeId = await db.trades.add(makeTrade(1, '8:45 sweep') as never);

    const { retagged } = await reconcilePlaybooks();

    expect(retagged).toBe(1);
    const trade = await db.trades.get(tradeId as number);
    const resolved = await db.playbooks.get(trade!.playbookId!);
    expect(resolved?.name).toBe('8:45 sweep');
    // The label is the source of truth and is never rewritten.
    expect(trade!.playbookName).toBe('8:45 sweep');
  });

  it('keeps setups with similar names apart', async () => {
    await db.trades.bulkAdd([
      makeTrade(3, '8:45 sweep'),
      makeTrade(1, '8:45am sweep'),
    ] as never[]);

    await reconcilePlaybooks();

    const names = (await db.playbooks.toArray()).map(p => p.name).sort();
    expect(names).toEqual(['8:45 sweep', '8:45am sweep']);
  });

  it('collapses duplicate rows for one setup, keeping any description they carried', async () => {
    // Two concurrent pulls (React StrictMode mounts twice in dev) can each insert the same row.
    const keep = await seedPlaybook('15 min IFVG', '2026-07-15T05:19:38Z');
    await seedPlaybook('15 min IFVG', '2026-07-15T05:19:38Z', { description: 'Enter at half way' });

    const { deduped } = await reconcilePlaybooks();

    expect(deduped).toBe(1);
    const rows = await db.playbooks.toArray();
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(keep);
    expect(rows[0].description).toBe('Enter at half way');
  });

  it('leaves a trade with no playbook alone', async () => {
    const tradeId = await db.trades.add(makeTrade(undefined, undefined) as never);

    const { created, retagged } = await reconcilePlaybooks();

    expect(created).toEqual([]);
    expect(retagged).toBe(0);
    expect((await db.trades.get(tradeId as number))?.playbookId).toBeUndefined();
  });

  it('is idempotent — a second pass changes nothing', async () => {
    await db.trades.bulkAdd([makeTrade(5, 'raja banks'), makeTrade(3, '8:45 sweep')] as never[]);

    await reconcilePlaybooks();
    const second = await reconcilePlaybooks();

    expect(second).toEqual({ created: [], retagged: 0, deduped: 0, mergedUids: [] });
    expect(await db.playbooks.count()).toBe(2);
  });

  it('merges two rows that share a name but arrived with different uids', async () => {
    // The same setup entered separately in two browser profiles — each got its own uid.
    await db.playbooks.add({
      uid: 'pb-newer', name: '8:45 sweep', createdAt: new Date('2026-09-06T04:49:51Z'),
    } as never);
    await db.playbooks.add({
      uid: 'pb-older', name: '8:45 sweep', createdAt: new Date('2026-07-15T05:17:30Z'),
    } as never);
    const tradeId = await db.trades.add(makeTrade(99, '8:45 sweep') as never);

    const { deduped, mergedUids } = await reconcilePlaybooks();

    expect(deduped).toBe(1);
    const rows = await db.playbooks.toArray();
    expect(rows).toHaveLength(1);
    // Neither uid is canonical for the name, so the older row wins — a rule every browser can
    // apply identically, unlike the local autoincrement id.
    expect(rows[0].uid).toBe('pb-older');
    expect(mergedUids).toEqual(['pb-newer']);
    // The surviving row picks up the trades of both.
    expect((await db.trades.get(tradeId as number))!.playbookId).toBe(rows[0].id);
  });

  it('keeps the row whose uid is canonical for the name, even if it is newer', async () => {
    // After a rename, the retired name's row can be the older one — the canonical row still wins,
    // so the uid that gets tombstoned is the one belonging to the name being retired.
    await db.playbooks.add({
      uid: 'pb-retired-name', name: '8:45 sweep', createdAt: new Date('2026-07-15T05:17:30Z'),
    } as never);
    await db.playbooks.add({
      uid: legacyPlaybookUid('8:45 sweep'), name: '8:45 sweep', createdAt: new Date('2026-09-06T04:49:51Z'),
    } as never);

    const { mergedUids } = await reconcilePlaybooks();

    const rows = await db.playbooks.toArray();
    expect(rows).toHaveLength(1);
    expect(rows[0].uid).toBe(legacyPlaybookUid('8:45 sweep'));
    expect(mergedUids).toEqual(['pb-retired-name']);
  });

  it('picks the same survivor whatever order the rows were inserted in', async () => {
    const rowsFor = async (order: string[]) => {
      await db.playbooks.clear();
      for (const uid of order) {
        await db.playbooks.add({
          uid, name: 'dup', createdAt: new Date(uid === 'a' ? '2026-01-01' : '2026-06-01'),
        } as never);
      }
      await reconcilePlaybooks();
      return (await db.playbooks.toArray()).map(p => p.uid);
    };

    expect(await rowsFor(['a', 'b'])).toEqual(['a']);
    expect(await rowsFor(['b', 'a'])).toEqual(['a']);
  });

  it('does not rebuild a playbook that was deleted in another browser', async () => {
    // Deleting a setup must stick even while trades still carry its name.
    await addDeletedPlaybookUids([legacyPlaybookUid('raja banks')]);
    await db.trades.add(makeTrade(5, 'raja banks') as never);

    const { created } = await reconcilePlaybooks();

    expect(created).toEqual([]);
    expect(await db.playbooks.count()).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// savePlaybook / updatePlaybook timestamps
// ---------------------------------------------------------------------------

describe('playbook timestamps', () => {
  it('keeps the timestamp a synced row arrived with', async () => {
    // Stamping "now" on a pulled row made it look newer than the server copy, so the next sync
    // pushed it back up — a loop that also broke every newest-wins comparison.
    const arrived = new Date('2026-07-15T05:17:30Z');

    const id = await savePlaybook({ uid: 'pb-x', name: 'from server', createdAt: arrived, updatedAt: arrived });

    expect((await db.playbooks.get(id))?.updatedAt).toEqual(arrived);
  });

  it('stamps a locally created playbook with now', async () => {
    const before = Date.now();

    const id = await savePlaybook({ name: 'local', createdAt: new Date() } as never);

    expect(new Date((await db.playbooks.get(id))!.updatedAt!).getTime()).toBeGreaterThanOrEqual(before);
  });

  it('marks a local edit as changed, but preserves an explicit timestamp from a pull', async () => {
    const id = await savePlaybook({ uid: 'pb-y', name: 'x', createdAt: new Date('2026-01-01') });
    const serverStamp = new Date('2026-08-01T00:00:00Z');

    await updatePlaybook(id, { name: 'edited locally' });
    const afterLocal = (await db.playbooks.get(id))!.updatedAt!;
    await updatePlaybook(id, { name: 'from server', updatedAt: serverStamp });

    expect(new Date(afterLocal).getTime()).toBeGreaterThan(new Date('2026-01-01').getTime());
    expect((await db.playbooks.get(id))?.updatedAt).toEqual(serverStamp);
  });
});
