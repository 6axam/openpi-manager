import Constants from 'expo-constants';

/** "official" for store builds (push + opt-in Firebase), "foss" for F-Droid/source builds. */
export const FLAVOR: 'official' | 'foss' = Constants.expoConfig?.extra?.flavor === 'official' ? 'official' : 'foss';
export const isOfficial = FLAVOR === 'official';

/** Load a proprietary module only in official builds (it's stubbed/unlinked otherwise). */
export function loadProprietary<T>(load: () => T): T | null {
  if (!isOfficial) return null;
  try {
    const mod = load() as T & { __pimStub?: boolean };
    return mod && !mod.__pimStub ? mod : null;
  } catch {
    return null;
  }
}
