// The note pop-up on a phone, over an on-screen keyboard that covers the page without shrinking it.
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { useStore } from '../../store/useStore';
import { PHONE_QUERY } from '../../utils/screen';
import NotePopup from './NotePopup';

afterEach(() => vi.unstubAllGlobals());

it('keeps to the part of the window that can be seen, with its buttons above the reminders', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('no server in tests')));
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === PHONE_QUERY, addEventListener: () => {}, removeEventListener: () => {},
  }));
  const view = Object.assign(new EventTarget(), { offsetTop: 0, offsetLeft: 0, width: 390, height: 844 });
  vi.stubGlobal('visualViewport', view);
  useStore.setState({
    trades: [{ uid: 'u', direction: 'long', status: 'active', legs: [], actions: [] } as never],
    notePrompts: [{ id: 'n', uid: 'u', kind: 'entry', at: null }],
  });
  const page = document.body.appendChild(document.createElement('div'));
  const root = createRoot(page);
  await act(async () => { root.render(<NotePopup />); });
  const note = page.querySelector<HTMLElement>('[role="dialog"]')!;
  await act(async () => { Object.assign(view, { offsetTop: 40, height: 400 }); view.dispatchEvent(new Event('resize')); });
  expect([note.parentElement!.style.top, note.parentElement!.style.height]).toEqual(['40px', '400px']);
  const save = [...note.querySelectorAll('button')].find(b => b.textContent === 'Save note')!;
  const reminders = note.querySelector('[aria-label="Reminders"]')!;
  expect(save.compareDocumentPosition(reminders) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  await act(async () => root.unmount());
  page.remove();
});
