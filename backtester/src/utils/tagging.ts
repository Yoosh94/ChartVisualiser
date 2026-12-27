// What the server is doing about tags from notes (server/tagging.mjs), and the check of 20 notes that has to
// be accepted before it tags anything.

import { create } from 'zustand';
import type { TagSide } from '../types';
import { useTags } from './tagStore';

export interface TaggingStatus {
  accepted: boolean;
  model: string;
  /** Set when TAGGING_MODEL in backtester/.env decides the model. */
  envModel: string | null;
  /** Why notes cannot be tagged now, or null. */
  problem: { kind: string; message: string } | null;
  /** Notes waiting to be tagged. */
  waiting: number;
  /** Notes given up on, by trade uid. */
  failed: Record<string, { side: TagSide; at?: number; error?: string }[]>;
  /** Changes whenever tagging has changed a tag or a trade's tags. */
  version: string;
}

export interface CheckItem {
  side: TagSide;
  text: string;
  /** Made up, because fewer than 20 notes are saved. */
  sample: boolean;
  tags?: string[];
  error?: string;
}

export interface CheckRun {
  model: string;
  total: number;
  done: number;
  problem: string | null;
  items: CheckItem[];
}

export interface TaggingCheck {
  running: boolean;
  /** The installed models that can be checked. */
  models: string[];
  problem: string | null;
  runs: CheckRun[];
}

interface TaggingState {
  status: TaggingStatus | null;
  check: TaggingCheck | null;
  /** Why the last button press did nothing, or null. */
  error: string | null;
  loadStatus: () => Promise<void>;
  loadCheck: () => Promise<void>;
  /** Each resolves to whether the server took it. */
  startCheck: (model: string) => Promise<boolean>;
  accept: (model: string) => Promise<boolean>;
  retry: (tradeUid?: string) => Promise<boolean>;
}

/** The answer, or null when the server cannot say. */
async function read<T>(url: string): Promise<T | null> {
  try {
    const resp = await fetch(url);
    return resp.ok ? (await resp.json()) as T : null;
  } catch {
    return null;
  }
}

export const useTagging = create<TaggingState>((set, get) => {
  const post = async (url: string, body: object) => {
    set({ error: null });
    let error = 'The server is not running.';
    try {
      const resp = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (resp.ok) {
        await Promise.all([get().loadStatus(), get().loadCheck()]);
        return true;
      }
      error = ((await resp.json()) as { error?: string }).error ?? 'The server could not do that.';
    } catch {
      // It says so below.
    }
    set({ error });
    return false;
  };

  return {
    status: null,
    check: null,
    error: null,

    loadStatus: async () => {
      const status = await read<TaggingStatus>('/api/tagging');
      if (!status || typeof status.version !== 'string') return;
      const before = get().status?.version;
      // New tags: load them before the version counts as seen, so that a failed load is tried again.
      if (before !== status.version && !(await useTags.getState().load())) {
        set({ status: { ...status, version: before ?? '' } });
        return;
      }
      set({ status });
    },

    loadCheck: async () => {
      const check = await read<TaggingCheck>('/api/tagging/check');
      if (check && Array.isArray(check.runs)) set({ check });
    },

    startCheck: (model) => post('/api/tagging/check', { model }),
    accept: (model) => post('/api/tagging/accept', { model }),
    retry: (tradeUid) => post('/api/tagging/retry', { tradeUid }),
  };
});

const EVERY_MS = 3_000;

/** Keep the status, and the tags it changes, up to date. Returns a function that stops it. */
export function watchTagging(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const tick = async () => {
    await useTagging.getState().loadStatus();
    if (!stopped) timer = setTimeout(tick, EVERY_MS);
  };
  void tick();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
