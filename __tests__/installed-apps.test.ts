import { INSTALLED_LIST_LIMIT, filterInstalledApps, parseInstalledApps } from '../src/lib/installed-apps';

describe('installed apps list', () => {
  it('keeps valid packages once each, A to Z by name', () => {
    const out = parseInstalledApps([
      { packageName: 'com.whatsapp', label: 'WhatsApp' },
      { packageName: 'com.mcs.field', label: 'MCS' },
      { packageName: 'com.mcs.field', label: 'MCS again' },
      { packageName: 'com.android.chrome', label: 'chrome' },
      { packageName: 'not a package', label: 'Junk' },
      { packageName: 7, label: 'Number' },
      null,
      'text',
    ]);
    expect(out.map((a) => a.packageName)).toEqual(['com.android.chrome', 'com.mcs.field', 'com.whatsapp']);
    expect(out[1].label).toBe('MCS');
  });

  it('falls back to the package when an app has no name', () => {
    expect(parseInstalledApps([{ packageName: 'com.x.y', label: '   ' }, { packageName: 'com.x.z' }])).toEqual([
      { packageName: 'com.x.y', label: 'com.x.y' },
      { packageName: 'com.x.z', label: 'com.x.z' },
    ]);
  });

  it('returns nothing for anything that is not a list', () => {
    expect(parseInstalledApps(null)).toEqual([]);
    expect(parseInstalledApps({})).toEqual([]);
    expect(parseInstalledApps('x')).toEqual([]);
  });

  it('finds an app by part of its name or package, in any case and word order', () => {
    const apps = parseInstalledApps([
      { packageName: 'com.mcs.field', label: 'MCS Field Service' },
      { packageName: 'com.microsoft.teams', label: 'Teams' },
      { packageName: 'com.whatsapp', label: 'WhatsApp' },
    ]);
    expect(filterInstalledApps(apps, 'mcs').map((a) => a.label)).toEqual(['MCS Field Service']);
    expect(filterInstalledApps(apps, 'SERVICE mcs').map((a) => a.label)).toEqual(['MCS Field Service']);
    expect(filterInstalledApps(apps, 'microsoft').map((a) => a.label)).toEqual(['Teams']);
    expect(filterInstalledApps(apps, '')).toHaveLength(3);
    expect(filterInstalledApps(apps, 'zzz')).toEqual([]);
  });

  it('leaves out apps already offered elsewhere', () => {
    const apps = parseInstalledApps([
      { packageName: 'com.whatsapp', label: 'WhatsApp' },
      { packageName: 'com.mcs.field', label: 'MCS' },
    ]);
    expect(filterInstalledApps(apps, '', new Set(['com.whatsapp'])).map((a) => a.label)).toEqual(['MCS']);
  });

  it('draws a bounded number of rows at once', () => {
    expect(INSTALLED_LIST_LIMIT).toBeGreaterThan(10);
    expect(INSTALLED_LIST_LIMIT).toBeLessThanOrEqual(60);
  });
});
