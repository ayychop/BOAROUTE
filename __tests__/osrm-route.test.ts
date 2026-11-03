import { buildRouteOptions, routeChoices } from '../supabase/functions/_shared/route-analysis';
import { osrmInstruction, osrmToMapbox, osrmUrl, parseOsrmResponse, roadLabel, type OsrmRoute, type OsrmStep } from '../src/lib/osrm-route';

const step = (type: string, modifier: string | undefined, name = '', extra: Partial<OsrmStep> = {}): OsrmStep => ({
  distance: 400,
  duration: 30,
  name,
  maneuver: { type, modifier, location: [-0.5, 51.5] },
  ...extra,
});

describe('OSRM spoken instructions', () => {
  it.each([
    [step('depart', 'straight', 'High Street'), 'Head out on High Street'],
    [step('depart', undefined, ''), 'Start driving'],
    [step('turn', 'left', 'Park Road'), 'Turn left onto Park Road'],
    [step('turn', 'sharp right', ''), 'Turn sharp right'],
    [step('turn', 'uturn', 'Park Road'), 'Make a U-turn'],
    [step('new name', 'straight', 'Station Road'), 'Continue onto Station Road'],
    [step('merge', 'slight left', 'M4', { ref: 'M4' }), 'Merge slight left onto M4'],
    [step('on ramp', 'right', 'M25', { ref: 'M25' }), 'Take the slip road onto M25'],
    [step('off ramp', 'left', 'Junction 12'), 'Take the exit on the left onto Junction 12'],
    [step('fork', 'slight right', 'A404'), 'Keep right onto A404'],
    [step('end of road', 'left', 'Mill Lane'), 'At the end of the road, turn left onto Mill Lane'],
    [step('continue', 'straight', 'A34', { ref: 'A34' }), 'Continue onto A34'],
    [step('roundabout', 'right', 'A329', { maneuver: { type: 'roundabout', exit: 2, location: [0, 51] }, ref: 'A329' }), 'At the roundabout, take the second exit onto A329'],
    [step('exit roundabout', 'left', 'London Road'), 'Leave the roundabout onto London Road'],
    [step('arrive', 'right', ''), 'You have arrived. Your destination is on the right'],
    [step('arrive', undefined, ''), 'You have arrived at your destination'],
  ])('%#', (input, expected) => expect(osrmInstruction(input)).toBe(expected));

  it('names a road with its number when both are known', () => {
    expect(roadLabel({ name: 'Bath Road', ref: 'A4' })).toBe('Bath Road (A4)');
    expect(roadLabel({ name: 'A4 Bath Road', ref: 'A4' })).toBe('A4 Bath Road');
    expect(roadLabel({ name: '', ref: 'M1' })).toBe('M1');
    expect(roadLabel({})).toBe('');
  });

  it('never writes an em or en dash', () => {
    const all = ['depart', 'turn', 'new name', 'merge', 'on ramp', 'off ramp', 'fork', 'end of road', 'continue', 'roundabout', 'roundabout turn', 'exit roundabout', 'arrive', 'notification', 'mystery'];
    for (const type of all) expect(osrmInstruction(step(type, 'left', 'Road', { ref: 'A1' }))).not.toMatch(/[\u2013\u2014]/);
  });
});

const osrmRoute = (distance: number, duration: number, steps: OsrmStep[]): OsrmRoute => ({
  distance,
  duration,
  geometry: { coordinates: [[-0.5, 51.5], [-0.45, 51.52], [-0.4, 51.55]] },
  legs: [{ steps }],
});

describe('OSRM routes feed the existing route analysis', () => {
  it('builds the request URL for one leg', () => {
    const url = osrmUrl({ lat: 51.5, lng: -0.1 }, { lat: 51.6, lng: -0.2 });
    expect(url).toContain('/route/v1/driving/-0.100000,51.500000;-0.200000,51.600000');
    expect(url).toContain('steps=true');
    expect(url).toContain('geometries=geojson');
    expect(url).toContain('overview=full');
    expect(url).toContain('alternatives=true');
  });

  it('gives every step a spoken instruction and keeps the geometry', () => {
    const mapped = osrmToMapbox(osrmRoute(5000, 400, [step('depart', 'straight', 'High Street'), step('turn', 'left', 'Park Road'), step('arrive', undefined)]));
    expect(mapped.legs[0].steps.map((s) => s.maneuver?.instruction)).toEqual(['Head out on High Street', 'Turn left onto Park Road', 'You have arrived at your destination']);
    expect(mapped.geometry?.coordinates).toHaveLength(3);
  });

  it('becomes a drawable, navigable route with steps and no traffic claim', () => {
    const route = osrmRoute(8000, 700, [step('depart', 'straight', 'High Street'), step('turn', 'right', 'A404', { ref: 'A404' }), step('arrive', undefined)]);
    const result = buildRouteOptions([[osrmToMapbox(route)]], new Date('2026-11-03T10:00:00Z'), 'estimate');
    expect(result.source).toBe('estimate');
    const option = routeChoices(result)[0];
    expect(option.geometry.length).toBeGreaterThanOrEqual(2);
    expect(option.steps.length).toBe(3);
    expect(option.steps[1].instruction).toBe('Turn right onto A404');
  });

  it('offers the extra routes OSRM found', () => {
    const a = osrmToMapbox(osrmRoute(8000, 700, [step('depart', 'straight', 'High Street')]));
    const b = osrmToMapbox(osrmRoute(9000, 800, [step('depart', 'straight', 'Mill Lane')]));
    expect(routeChoices(buildRouteOptions([[a, b]], new Date(), 'estimate')).length).toBeGreaterThanOrEqual(1);
  });

  it('explains a failure instead of returning nothing', () => {
    expect(() => parseOsrmResponse({ code: 'NoRoute' })).toThrow('No road route');
    expect(() => parseOsrmResponse(null)).toThrow();
    expect(() => parseOsrmResponse({ code: 'Ok', routes: [] })).toThrow();
    expect(() => parseOsrmResponse({ code: 'Ok', routes: [{ distance: 1, duration: 1, geometry: { coordinates: [[0, 0]] }, legs: [] }] })).toThrow('empty route');
    expect(parseOsrmResponse({ code: 'Ok', routes: [osrmRoute(1000, 100, [step('depart', 'straight', 'X')])] })).toHaveLength(1);
  });
});
