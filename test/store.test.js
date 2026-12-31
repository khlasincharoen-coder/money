const test = require('node:test');
const assert = require('node:assert');
const Store = require('../docs/store.js');

const days = ['2030-01-24', '2030-02-22'];
const tx = (date, amount, extra) => ({ id: date + amount, date, amount, type: 'out', cat: 'food', wallet: 'cash', note: '', ...extra });

test('cycle runs from payday to the day before the next', () => {
  assert.deepStrictEqual(Store.cycle(days, '2030-01-24'), { start: '2030-01-24', end: '2030-02-21', guessed: null });
  assert.strictEqual(Store.cycle(days, '2030-01-01').guessed, 'start');
  assert.strictEqual(Store.cycle(days, '2030-01-01').end, '2030-01-23');
  assert.deepStrictEqual(Store.cycle(days, '2030-03-25'), { start: '2030-03-22', end: '2030-04-21', guessed: 'end' });
  assert.deepStrictEqual(Store.cycle([], '2030-02-10'), { start: '2030-02-01', end: '2030-02-28', guessed: 'none' });
});

test('today allowance spreads what is left over the remaining days', () => {
  const s = Store.newState();
  s.paydays = days;
  s.cats[0].budget = 2900; // 29 วันในรอบ
  assert.strictEqual(Store.summary(s, '2030-01-24').todayLeft, 100);
  s.tx.push(tx('2030-01-24', 40));
  const first = Store.summary(s, '2030-01-24');
  assert.strictEqual(first.todayLeft, 60);
  assert.strictEqual(first.left, 2860);
  assert.strictEqual(first.forecast, 1160);
});

test('upcoming monthly items are held back, then posted once', () => {
  const s = Store.newState();
  s.paydays = days;
  s.cats[0].budget = 3900;
  s.recurring.push({ id: 'r', name: 'x', amount: 1000, type: 'out', cat: 'home', wallet: 'bank', next: '2030-01-31', day: 31 });
  assert.strictEqual(Store.summary(s, '2030-01-24').todayLeft, 100);
  assert.strictEqual(Store.postRecurring(s, '2030-03-01'), 2);
  assert.deepStrictEqual(s.tx.map((t) => t.date), ['2030-01-31', '2030-02-28']);
  assert.strictEqual(s.recurring[0].next, '2030-03-31');
  assert.strictEqual(Store.postRecurring(s, '2030-03-01'), 0);
  assert.strictEqual(Store.balance(s, s.wallets[1]), -2000);
});

test('dates can be pasted in several forms', () => {
  assert.deepStrictEqual(Store.parseDates('24/1/2573, 22 ก.พ. 2573\n2030-03-26 31/2/2573'), ['2030-01-24', '2030-02-22', '2030-03-26']);
});

test('payee is the last person or shop name on a slip', () => {
  assert.strictEqual(Store.payee('นาย ก ตัวอย่าง\nธนาคาร\nร้าน ทดสอบ\nจำนวน 10.00'), 'ร้าน ทดสอบ');
  assert.strictEqual(Store.payee('จำนวน 10.00'), '');
});

test('restore rejects files that are not backups', () => {
  assert.deepStrictEqual(Store.restore(JSON.stringify(Store.newState())).version, 1);
  assert.throws(() => Store.restore('{"version":1}'));
});

test('a transfer moves money between wallets without counting as spending', () => {
  const s = Store.newState();
  s.tx.push(tx('2030-01-24', 500, { type: 'move', wallet: 'bank', to: 'cash', cat: 'move' }));
  assert.strictEqual(Store.balance(s, s.wallets[0]), 500);
  assert.strictEqual(Store.balance(s, s.wallets[1]), -500);
  assert.strictEqual(Store.summary(s, '2030-01-24').spent, 0);
});

test('same amount and date is flagged as a possible duplicate', () => {
  const s = Store.newState();
  s.tx.push(tx('2030-01-24', 85));
  assert.strictEqual(Store.isDuplicate(s, 85, '2030-01-24'), true);
  assert.strictEqual(Store.isDuplicate(s, 85, '2030-01-25'), false);
});
