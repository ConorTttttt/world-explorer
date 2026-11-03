/**
 * Focused banking regression tests without the Expo runtime.
 * Run: npm run test:banking
 * TypeScript is transpiled only; the project does not run a type checker.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.join(__dirname, '..');
const tempStorage = new Map();
const AsyncStorage = {
  async getItem(key) { return tempStorage.get(key) ?? null; },
  async setItem(key, value) { tempStorage.set(key, value); },
};
const mocks = {
  'expo-crypto': { randomUUID: () => 'new-uuid' },
  xlsx: {},
  '@react-native-async-storage/async-storage': AsyncStorage,
  './tripStatus': { todayString: () => '2026-11-03' },
};

function load(file) {
  const filename = path.join(root, file);
  const content = fs.readFileSync(filename, 'utf8');
  const transpiled = ts.transpileModule(content, {
    fileName: filename,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  });
  if (transpiled.diagnostics?.length) throw new Error('Transpilation failed: ' + file);
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', transpiled.outputText)(
    id => {
      if (id in mocks) return mocks[id];
      if (id.startsWith('.') && id !== './tripStatus') {
        const relative = path.relative(root, path.resolve(path.dirname(filename), id + '.ts'));
        return load(relative);
      }
      return require(id);
    }, mod, mod.exports,
  );
  return mod.exports;
}

const bank = load('shared/utils/bankImport.ts');
const currency = load('shared/utils/currency.ts');
const expenseCurrency = load('shared/utils/expenseCurrency.ts');

function test(name, body) {
  return Promise.resolve().then(body).then(() => {
    process.stdout.write('✓ ' + name + '\n');
  });
}

const expense = (overrides = {}) => ({
  id: 'e1', tripId: 'trip', amount: 20, currency: 'EUR',
  amountHome: 17, homeCurrency: 'GBP', exchangeRate: 0.85,
  category: 'food', notes: 'Lunch', date: '2026-06-03',
  stopLabel: null, personIds: [], payerId: null,
  createdAt: '2026-06-03T00:00:00Z', ...overrides,
});
const transaction = (overrides = {}) => ({
  id: 'tx1', date: '2026-06-03', description: 'Cafe',
  amount: 20, currency: 'EUR',
  amountHome: null, homeCurrency: '', exchangeRate: null,
  rateSource: null, suggestedCategory: 'food', originalCategory: '',
  isExcludedType: false, shouldImport: true, isDuplicate: false,
  duplicateExpenseId: null, source: 'revolut', ...overrides,
});

(async () => {
  await test('bank importer flags previously logged transactions and leaves them unselected', () => {
    const csv = [
      'Type,Started Date,Completed Date,Description,Amount,Currency,State',
      'CARD_PAYMENT,2026-06-03 12:00:00,2026-06-03 12:00:00,Lunch,-20,EUR,COMPLETED',
      'CARD_PAYMENT,2026-06-04 12:00:00,2026-06-04 12:00:00,Train,-8,EUR,COMPLETED',
    ].join('\n');
    const parsed = bank.parseRevolutCSV(csv, '', '', [expense()]);
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].isDuplicate, true);
    assert.equal(parsed[0].shouldImport, false);
    assert.equal(parsed[1].shouldImport, true);
  });

  await test('within-file repeats are deselected without suppressing other merchants', () => {
    const rows = bank.flagRepeatedStatementRows([
      transaction({ id: 'one' }),
      transaction({ id: 'two', description: ' cafe ' }),
      transaction({ id: 'three', description: 'Museum' }),
    ]);
    assert.equal(rows[1].isDuplicate, true);
    assert.equal(rows[1].shouldImport, false);
    assert.equal(rows[2].isDuplicate, false);
    assert.equal(rows[2].shouldImport, true);
  });

  await test('conversion uses historic rates for each date and preserves Wise actual amounts', async () => {
    const calls = [];
    const lookup = async (home, date) => {
      calls.push([home, date]);
      return {
        baseCurrency: 'GBP',
        rates: { EUR: date === '2026-06-03' ? 1.25 : 2 },
        fetchedAt: '2026-06-03T00:00:00Z',
      };
    };
    const values = await currency.convertTransactions([
      transaction({ id: 'one', amount: 100 }),
      transaction({ id: 'two', date: '2026-06-04', amount: 100 }),
      transaction({ id: 'three', date: '2026-06-03', amount: 50 }),
      transaction({ id: 'wise', rateSource: 'file', amountHome: 72, exchangeRate: 0.72, homeCurrency: 'GBP' }),
    ], 'GBP', lookup);
    assert.equal(values[0].amountHome, 80);
    assert.equal(values[1].amountHome, 50);
    assert.equal(values[2].amountHome, 40);
    assert.equal(values[3].amountHome, 72);
    assert.deepEqual(calls.sort((a,b)=>a[1].localeCompare(b[1])),
      [['GBP','2026-06-03'], ['GBP','2026-06-04']]);
  });

  await test('offline dates never fall back to the latest exchange rate', async () => {
    const values = await currency.convertTransactions([
      transaction({ id: 'offline', date: '2025-04-20' }),
      transaction({ id: 'same', currency: 'GBP', amount: 9 }),
    ], 'GBP', async () => { throw new Error('Offline'); });
    assert.equal(values[0].amountHome, null);
    assert.equal(values[0].rateSource, null);
    assert.equal(values[1].amountHome, 9);
    assert.equal(values[1].exchangeRate, 1);
  });

  await test('different trip budget currencies never alter the user default', () => {
    const a = { budgetCurrency: 'EUR' };
    const b = { budgetCurrency: 'USD' };
    const base = 'GBP';
    assert.equal(expenseCurrency.reportingCurrencyForTrip(a, base), 'EUR');
    assert.equal(expenseCurrency.reportingCurrencyForTrip(b, base), 'USD');
    assert.equal(expenseCurrency.reportingCurrencyForTrip({}, base), 'GBP');
    assert.equal(base, 'GBP');
  });

  await test('exact bank charged rates survive a round trip through currencies', () => {
    const paid = expense({
      bankAmountHome: 18.42,
      bankHomeCurrency: 'GBP',
      bankExchangeRate: 0.921,
    });
    const actual = expenseCurrency.actualBankConversion(paid, 'GBP');
    assert.deepEqual(actual, { amountHome: 18.42, exchangeRate: 0.921 });
    assert.equal(expenseCurrency.actualBankConversion(paid, 'USD'), null);
    assert.equal(expenseCurrency.actualBankConversion(expense(), 'GBP'), null);
  });

  await test('old-currency amounts are not displayed under new currency labels', () => {
    const current = expense();
    const [shown] = expenseCurrency.expensesForCurrency([current], 'EUR');
    assert.equal(shown.amountHome, null);
    assert.equal(shown.homeCurrency, 'EUR');
    assert.equal(current.amountHome, 17);
    assert.equal(current.homeCurrency, 'GBP');
    assert.equal(expenseCurrency.needsExpenseConversion(current, 'EUR'), true);
    assert.equal(expenseCurrency.needsExpenseConversion(current, 'GBP'), false);
  });
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
