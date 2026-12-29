// A browser gives `crypto.randomUUID` only to https and to this computer. A phone opens the app over plain
// http on the home network, so it is made from `getRandomValues`, which every page has.

export function ensureRandomUUID(target: Crypto = crypto): void {
  if (typeof target.randomUUID === 'function') return;
  Object.defineProperty(target, 'randomUUID', {
    configurable: true,
    value: () => {
      const bytes = target.getRandomValues(new Uint8Array(16));
      bytes[6] = (bytes[6] & 0x0f) | 0x40;   // version 4
      bytes[8] = (bytes[8] & 0x3f) | 0x80;   // the RFC 4122 variant
      const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    },
  });
}
