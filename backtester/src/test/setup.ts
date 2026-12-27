import '@testing-library/jest-dom/vitest';

// Mock IndexedDB for Dexie
import 'fake-indexeddb/auto';

// Display choices are kept in localStorage. Each test starts with none.
import { beforeEach } from 'vitest';
beforeEach(() => globalThis.localStorage?.clear());
