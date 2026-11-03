/*
 * Focused backup merge regression tests. The project deliberately has no
 * TypeScript type-check command; transpileModule only strips syntax so Node's
 * built-in assert runner can execute these pure data transforms.
 *
 * Run: npm run test:backups
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const filename = path.join(__dirname, '../shared/utils/backupPlanning.ts');
const source = fs.readFileSync(filename, 'utf8');
const result = ts.transpileModule(source, {
  fileName: filename,
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
});
if (result.diagnostics?.length) {
  throw new Error(result.diagnostics.map(d => d.messageText).join('\n'));
}
const moduleUnderTest = { exports: {} };
new Function('require', 'module', 'exports', result.outputText)(
  require, moduleUnderTest, moduleUnderTest.exports
);
const { planRestore, BACKUP_VERSION } = moduleUnderTest;

const person = (id, extra = {}) => ({
  id, name: 'Alex Morgan', city: 'Lisbon', countryName: 'Portugal',
  countryCode: 'PRT', nationality: '', livesInCity: '', livesInCountry: '',
  notes: '', emoji: '🙂', createdAt: '2024-02-01', ...extra,
});
const trip = (id, photo, personId) => ({
  id, name: 'Portugal', startDate: '2024-05-01', endDate: '2024-05-07',
  notes: '', createdAt: '2024-01-01', personIds: [personId],
  places: [{
    type: 'city', label: 'Lisbon', countryCode: 'PRT',
    countryName: 'Portugal', lat: 38.7, lng: -9.1,
    date: '2024-05-01', photos: photo ? [photo] : [],
    personIds: [personId],
  }],
});
const backup = (sections) => ({
  app: 'world-explorer', version: BACKUP_VERSION, exportedAt: '2026-11-03',
  photosIncluded: false, media: {}, sections,
});

function test(label, run) {
  run();
  process.stdout.write('OK ' + label + '\n');
}

test('merge avoids a second contact for the same person met in the same place', () => {
  const current = { contacts: [person('local', { notes: 'Before' })] };
  const incoming = { contacts: [person('other', { notes: 'Updated' })] };
  const result = planRestore(backup(incoming), current, ['contacts'], 'merge');
  assert.equal(result.sections.contacts.length, 1);
  assert.equal(result.sections.contacts[0].id, 'local');
  assert.equal(result.sections.contacts[0].notes, 'Updated');
  assert.equal(result.personIdMap.other, 'local');
  assert.equal(result.counts.contacts.duplicates, 1);
  assert.equal(result.counts.contacts.updated, 1);
});

test('same name alone is not treated as a duplicate', () => {
  const current = { contacts: [person('local')] };
  const incoming = { contacts: [person('other', { city: 'Berlin', countryName: 'Germany' })] };
  const result = planRestore(backup(incoming), current, ['contacts'], 'merge');
  assert.equal(result.sections.contacts.length, 2);
  assert.equal(result.counts.contacts.added, 1);
});

test('merge preserves local contact and trip photographs when omitted from the file', () => {
  const current = {
    contacts: [person('local', { photoUri: 'file:///photos/alex.jpg' })],
    trips: [trip('local-trip', 'file:///photos/lisbon.jpg', 'local')],
  };
  const incoming = {
    contacts: [person('other', { notes: 'Travel buddy' })],
    trips: [trip('incoming-trip', null, 'other')],
  };
  const result = planRestore(backup(incoming), current, ['contacts', 'trips'], 'merge');
  assert.equal(result.sections.contacts[0].photoUri, 'file:///photos/alex.jpg');
  assert.deepEqual(result.sections.trips[0].places[0].photos, ['file:///photos/lisbon.jpg']);
  assert.equal(result.sections.trips[0].id, 'local-trip');
  assert.deepEqual(result.sections.trips[0].personIds, ['local']);
  assert.deepEqual(result.sections.trips[0].places[0].personIds, ['local']);
  assert.equal(result.tripIdMap['incoming-trip'], 'local-trip');
});

test('merged expenses retain the linked contact and trip IDs', () => {
  const current = {
    contacts: [person('local')],
    trips: [trip('local-trip', null, 'local')],
    expenses: { 'local-trip': [] },
  };
  const incoming = {
    contacts: [person('other')],
    trips: [trip('incoming-trip', null, 'other')],
    expenses: { 'incoming-trip': [{
      id: 'expense-1', tripId: 'incoming-trip',
      amount: 30, currency: 'EUR', amountHome: 26,
      homeCurrency: 'GBP', exchangeRate: 0.87, category: 'food',
      notes: 'Dinner', date: '2024-05-02', stopLabel: null,
      personIds: ['other'], payerId: 'other', createdAt: '2024-05-02',
    }] },
  };
  const result = planRestore(backup(incoming), current,
    ['contacts', 'trips', 'expenses'], 'merge');
  const expense = result.sections.expenses['local-trip'][0];
  assert.equal(expense.tripId, 'local-trip');
  assert.deepEqual(expense.personIds, ['local']);
  assert.equal(expense.payerId, 'local');
});

test('replace only changes the selected category', () => {
  const current = {
    contacts: [person('existing')],
    trips: [trip('trip', 'file:///photo.jpg', 'existing')],
  };
  const result = planRestore(backup({ contacts: [person('incoming')] }),
    current, ['contacts'], 'replace');
  assert.equal(result.sections.contacts[0].id, 'incoming');
  assert.equal(result.counts.contacts.replaced, 1);
  assert.equal(result.sections.trips, undefined);
});

test('merge updates known countries without demoting visited status', () => {
  const current = { countries: { PRT: 'visited', GBR: 'want' } };
  const incoming = { countries: { PRT: 'want', GBR: 'visited', FRA: 'want' } };
  const result = planRestore(backup(incoming), current, ['countries'], 'merge');
  assert.deepEqual(result.sections.countries, { PRT: 'visited', GBR: 'visited', FRA: 'want' });
  assert.equal(result.counts.countries.added, 1);
  assert.equal(result.counts.countries.updated, 1);
});

test('same expense ID is not duplicated on repeat import', () => {
  const expense = {
    id: 'e1', tripId: 'trip', amount: 12, currency: 'EUR',
    amountHome: 10, homeCurrency: 'GBP', exchangeRate: 0.83,
    category: 'food', notes: 'Lunch', date: '2024-05-02', stopLabel: null,
    personIds: [], payerId: null, createdAt: '2024-05-02',
  };
  const result = planRestore(backup({ expenses: { trip: [expense] } }),
    { expenses: { trip: [expense] } }, ['expenses'], 'merge');
  assert.equal(result.sections.expenses.trip.length, 1);
  assert.equal(result.counts.expenses.skipped, 1);
});
