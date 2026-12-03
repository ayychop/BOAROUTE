const mockStore = new Map<string, string>();
jest.mock('../src/lib/prefs', () => ({
  getPref: (k: string) => mockStore.get(k) ?? null,
  setPref: (k: string, v: string | null) => (v === null ? mockStore.delete(k) : mockStore.set(k, v)),
}));

import { SILENT_SUFFIX, channelFor, isMuted, setMuted } from '../src/lib/sound-mute';
import { getPref } from '../src/lib/prefs';

describe('sound mute', () => {
  afterEach(() => setMuted(false));

  it('starts unmuted, flips, and is remembered on the device', () => {
    expect(isMuted()).toBe(false);
    setMuted(true);
    expect(isMuted()).toBe(true);
    expect(getPref('sound.muted')).toBe('true');
    setMuted(false);
    expect(getPref('sound.muted')).toBeNull();
  });

  it('sends notifications to the silent twin channel only while muted', () => {
    expect(channelFor('reminders')).toBe('reminders');
    setMuted(true);
    expect(channelFor('reminders')).toBe(`reminders${SILENT_SUFFIX}`);
    expect(channelFor('visit-alarm-v2', false)).toBe('visit-alarm-v2');
  });
});
