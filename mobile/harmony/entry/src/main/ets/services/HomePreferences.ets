import { cryptoFramework } from '@kit.CryptoArchitectureKit';
import { util } from '@kit.ArkTS';

// Opaque per-workspace and account key in the existing, device-only secure vault.
function scopedKey(prefix: string, scope: string): string {
  const digest = cryptoFramework.createMd('SHA256');
  const data: cryptoFramework.DataBlob = { data: new util.TextEncoder().encodeInto(scope) };
  digest.updateSync(data);
  let key = prefix;
  for (const byte of digest.digestSync().data) {
    key += byte.toString(16).padStart(2, '0');
  }
  return key;
}

export function weatherPreferenceKey(scope: string): string {
  return scopedKey('biin-home-city-', scope);
}

export function amountPreferenceKey(origin: string, account: string): string {
  return scopedKey('biin-home-mask-', JSON.stringify([origin, account]));
}
