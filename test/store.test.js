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

test('budget suggestion needs two weeks, then scales to the cycle and rounds up', () => {
  const s = Store.newState();
  s.paydays = days;
  s.tx.push(tx('2030-01-24', 280));
  assert.strictEqual(Store.suggestBudgets(s, '2030-02-05').ready, false);
  const early = Store.suggestBudgets(s, '2030-02-06'); // 14 วัน รอบยาว 29 วัน
  assert.deepStrictEqual(early.amounts, { food: 600 });
});

test('budget suggestion averages complete cycles once there are some', () => {
  const s = Store.newState();
  s.paydays = [...days, '2030-03-26'];
  s.tx.push(tx('2030-01-24', 1000), tx('2030-02-22', 2050), tx('2030-03-27', 9999));
  const found = Store.suggestBudgets(s, '2030-03-28');
  assert.strictEqual(found.cycles, 2);
  assert.deepStrictEqual(found.amounts, { food: 1600 });
});

test('budget above recorded income is reported only when income exists', () => {
  const s = Store.newState();
  s.paydays = days;
  s.cats[0].budget = 500;
  assert.strictEqual(Store.summary(s, '2030-01-25').overIncome, 0);
  s.tx.push(tx('2030-01-24', 400, { type: 'in', cat: 'income' }));
  assert.strictEqual(Store.summary(s, '2030-01-25').overIncome, 100);
});

test('spending pattern appears after 30 days and its report has no shop names', () => {
  const s = Store.newState();
  s.tx.push(tx('2030-01-01', 50, { note: 'ร้านลับ' }));
  assert.strictEqual(Store.insights(s, '2030-01-29').ready, false);
  s.tx.push(tx('2030-01-30', 950, { cat: 'other' }));
  const found = Store.insights(s, '2030-01-30');
  assert.strictEqual(found.total, 1000);
  assert.deepStrictEqual(found.small, { count: 1, total: 50 });
  assert.strictEqual(found.spentOfIncome, null);
  assert.ok(Store.advice(found).some((t) => t.includes('อื่น ๆ')));
  assert.ok(!Store.report(found).includes('ร้านลับ'));
});

test('only the billed card amount is taken from money before payday', () => {
  const s = Store.newState();
  s.paydays = days; // เงินออก 24 ม.ค. และ 22 ก.พ.
  s.wallets[1].opening = 10000;
  const card = { id: 'card', name: 'card', opening: 0, card: { close: 17, due: 1 } };
  s.wallets.push(card);
  s.tx.push(tx('2030-01-10', 3000, { wallet: 'card' }), tx('2030-01-20', 700, { wallet: 'card' }));
  let c = Store.cardStatus(s, card, '2030-01-25');
  assert.deepStrictEqual([c.closed, c.due, c.remaining, c.unbilled], ['2030-01-17', '2030-02-01', 3000, 700]);
  let v = Store.survival(s, '2030-01-25');
  assert.deepStrictEqual([v.bill, v.next, v.real, v.level], [3000, 700, 7000, 'ok']);
  // ยืนยันยอดใบแจ้งหนี้ที่มีค่าธรรมเนียม แล้วจ่ายบางส่วน
  card.card.bill = { close: '2030-01-17', amount: 3100 };
  s.tx.push(tx('2030-01-28', 1000, { type: 'move', wallet: 'bank', to: 'card' }));
  v = Store.survival(s, '2030-01-28');
  assert.deepStrictEqual([v.money, v.bill], [9000, 2100]);
  assert.strictEqual(Store.survival(s, '2030-02-05').level, 'late');
});

test('a bill due after the next payday is left to next salary', () => {
  const s = Store.newState();
  s.paydays = days;
  s.wallets[1].opening = 100;
  s.wallets.push({ id: 'card', name: 'card', opening: 0, card: { close: 17, due: 1 } });
  s.tx.push(tx('2030-01-10', 500, { wallet: 'card' }));
  const v = Store.survival(s, '2030-01-20'); // รอบเงินก่อน 24 ม.ค. ครบกำหนด 1 ก.พ.
  assert.deepStrictEqual([v.bill, v.next, v.real], [0, 500, 100]);
});

test('one total budget covers every way of paying', () => {
  const s = Store.newState();
  s.paydays = days;
  s.cats[0].budget = 100;
  assert.strictEqual(Store.summary(s, '2030-01-24').budget, 100);
  s.totalBudget = 2900;
  s.tx.push(tx('2030-01-24', 10), tx('2030-01-24', 20, { wallet: 'bank' }), tx('2030-01-24', 30, { wallet: 'card', cat: 'shop' }));
  const v = Store.summary(s, '2030-01-24');
  assert.deepStrictEqual([v.budget, v.spent, v.todayLeft], [2900, 60, 40]);
});

test('installment posts principal and interest until the last month, then stops', () => {
  assert.deepStrictEqual(Store.installment(1000, 3, 1), { principal: 333.33, interest: 10, amount: 343.33, last: 333.34 });
  const s = Store.newState();
  s.paydays = days;
  s.totalBudget = 5000;
  s.recurring.push({ id: 'p', name: 'x', type: 'out', cat: 'shop', wallet: 'card', price: 1000, months: 3, no: 2, rate: 1, amount: 343.33, next: '2030-01-30', day: 30 });
  assert.strictEqual(Store.summary(s, '2030-01-25').upcoming, 343.33);
  Store.postRecurring(s, '2030-06-01');
  assert.deepStrictEqual(s.tx.map((t) => [t.date, t.amount]), [['2030-01-30', 333.33], ['2030-01-30', 10], ['2030-02-28', 333.34], ['2030-02-28', 10]]);
  assert.strictEqual(s.recurring.length, 0);
});

test('planner suggests converting the largest card items when next salary is short', () => {
  const s = Store.newState();
  s.paydays = days;
  s.totalBudget = 14000;
  s.wallets.push({ id: 'card', name: 'card', opening: 0, card: { close: 17, due: 1 } });
  assert.strictEqual(Store.planner(s, '2030-01-25').ready, false);
  s.tx.push(tx('2030-01-24', 10000, { type: 'in', cat: 'income', wallet: 'bank' }),
    tx('2030-01-24', 9000, { wallet: 'card' }), tx('2030-01-25', 600, { wallet: 'card' }));
  const found = Store.planner(s, '2030-01-25');
  assert.deepStrictEqual([found.booked, found.living, found.free], [9600, 4400, -4000]);
  const x = Store.pickInstallments(found.items, 4000, 3, 0);
  assert.deepStrictEqual([x.picked.map((t) => t.amount), x.relief, x.short], [[9000], 6000, 0]);
  assert.strictEqual(Store.judge(found, 100, 3, 0).choice, 'no');
  assert.strictEqual(Store.judge({ ...found, free: 500 }, 1200, 3, 1).choice, 'split');
  assert.strictEqual(Store.judge({ ...found, free: 500 }, 400, 3, 1).choice, 'full');
  const after = Store.summary(s, '2030-01-25');
  assert.deepStrictEqual([after.quota, after.todayLeft, after.tomorrow], [178, -422, 162]);
});

test('budget belongs to one cycle and is proposed from income minus the card bill', () => {
  const s = Store.newState();
  s.paydays = days;
  s.totalBudget = 4000;
  s.budgetCycle = '2029-12-25';
  s.wallets.push({ id: 'card', name: 'card', opening: 0, card: { close: 17, due: 1 } });
  assert.strictEqual(Store.summary(s, '2030-01-26').budget, 0);
  assert.strictEqual(Store.budgetPlan(s, '2030-01-26'), null);
  s.tx.push(tx('2030-01-10', 3000, { wallet: 'card' }), tx('2030-01-26', 10000, { type: 'in', cat: 'income', wallet: 'bank' }));
  assert.deepStrictEqual(Store.budgetPlan(s, '2030-01-26'), { start: '2030-01-24', income: 10000, bill: 3000, cash: 0, shortfall: 3000, free: 0, budget: 7000 });
  s.tx.push(tx('2030-01-27', 3000, { type: 'move', wallet: 'bank', to: 'card', cat: undefined }));
  assert.strictEqual(Store.budgetPlan(s, '2030-01-28').bill, 3000);
  s.budgetCycle = '2030-01-24';
  assert.strictEqual(Store.summary(s, '2030-01-28').budget, 4000);
});

test('old money pays the card bill first and the rest is carried only when chosen', () => {
  assert.deepStrictEqual(Store.proposeBudget(10000, 3000, 5000, false), { shortfall: 0, free: 2000, budget: 10000 });
  assert.strictEqual(Store.proposeBudget(10000, 3000, 5000, true).budget, 12000);
  assert.strictEqual(Store.proposeBudget(10000, 3000, 1000, true).budget, 8000);
  assert.strictEqual(Store.proposeBudget(10000, 0, -4000, false).budget, 6000);
});

test('monthly card items are set aside before and after they are charged', () => {
  const s = Store.newState();
  s.paydays = days;
  s.totalBudget = 5000;
  s.wallets.push({ id: 'card', name: 'card', opening: 0, card: { close: 17, due: 1 } });
  s.wallets.find((w) => w.id === 'bank').opening = 8000;
  s.recurring.push({ id: 'r', name: 'x', type: 'out', cat: 'shop', wallet: 'card', amount: 300, next: '2030-01-30', day: 30 });
  assert.strictEqual(Store.summary(s, '2030-01-26').left, 4700);
  const before = Store.survival(s, '2030-01-26');
  assert.deepStrictEqual([before.cardFixed, before.real, before.booked], [300, 7700, 0]);
  Store.postRecurring(s, '2030-01-30');
  const after = Store.survival(s, '2030-01-30');
  assert.deepStrictEqual([after.cardFixed, after.real, after.booked], [300, 7700, 0]);
  assert.strictEqual(Store.summary(s, '2030-01-30').left, 4700);
});

test('slip log counts saved slips and keeps only the corrected amount and date', () => {
  const s = Store.newState();
  Store.logSlip(s, '2030-01-25', { amount: '100', date: '2030-01-25' }, { amount: 100, date: '2030-01-25' });
  assert.strictEqual(s.ocrLog, undefined);
  Store.logSlip(s, '2030-01-25', { amount: '', date: '2030-01-24' }, { amount: 50, date: '2030-01-25' });
  assert.strictEqual(Store.slipReport(s), 'สลิปที่บันทึก 2 ใบ ต้องแก้ 1 ใบ\n2030-01-25: ยอดเงิน อ่านได้ "ไม่ได้เลย" แก้เป็น "50", วันที่ อ่านได้ "2030-01-24" แก้เป็น "2030-01-25"');
});

test('installments use the credit limit at full price and free it as bills are paid', () => {
  const s = Store.newState();
  const card = { id: 'card', name: 'card', opening: 0, card: { close: 17, due: 1, limit: 50000 } };
  s.wallets.push(card);
  s.recurring.push({ id: 'p', name: 'x', type: 'out', cat: 'shop', wallet: 'card', price: 12000, months: 10, no: 1, rate: 1, amount: 1320, next: '2030-01-20', day: 20 });
  assert.deepStrictEqual(Store.credit(s, card, '2030-01-19'), { limit: 50000, principal: 12000, interest: 1200, other: 0, left: 36800 });
  Store.postRecurring(s, '2030-01-20');
  assert.deepStrictEqual(Store.credit(s, card, '2030-01-21'), { limit: 50000, principal: 12000, interest: 1200, other: 0, left: 36800 });
  assert.strictEqual(Store.credit(s, card, '2030-02-18').principal, 12000);
  s.tx.push(tx('2030-02-19', 1320, { type: 'move', wallet: 'bank', to: 'card' }));
  assert.deepStrictEqual(Store.credit(s, card, '2030-02-19'), { limit: 50000, principal: 10800, interest: 1080, other: 0, left: 38120 });
});

test('donation category and savings wallet are added, and savings is not spendable money', () => {
  const old = { version: 1, wallets: [{ id: 'bank', name: 'b', opening: 1000 }], cats: [], tx: [], quick: [], recurring: [], paydays: [], shops: {} };
  const s = Store.restore(JSON.stringify(old));
  assert.deepStrictEqual([s.cats.map((c) => c.id), s.wallets.map((w) => w.id)], [['donate'], ['bank', 'save']]);
  assert.strictEqual(Store.restore(JSON.stringify(s)).wallets.length, 2);
  s.tx.push(tx('2030-01-02', 400, { type: 'move', wallet: 'bank', to: 'save', cat: 'save' }));
  assert.strictEqual(Store.survival(s, '2030-01-03').money, 600);
});

test('upcoming list shows what is still to come in the chosen period and keeps savings out of the total', () => {
  const s = Store.newState();
  s.paydays = days;
  s.tx.push(tx('2030-01-25', 3000));
  s.recurring.push({ id: 'n', name: 'ค่าเน็ต', type: 'out', cat: 'home', wallet: 'bank', amount: 500, next: '2030-02-05', day: 5 });
  s.recurring.push({ id: 'i', name: 'ประกัน', type: 'out', cat: 'other', wallet: 'bank', amount: 1000, next: '2030-01-28', day: 28 });
  s.recurring.push({ id: 's', name: 'เงินออม', type: 'move', cat: 'save', to: 'save', wallet: 'bank', amount: 100, next: '2030-02-01', day: 1 });
  const cycleView = Store.upcomingList(s, '2030-01-26', Store.period(s, '2030-01-26', 'cycle'));
  assert.deepStrictEqual(cycleView.items.map((x) => x.name), ['ประกัน', 'เงินออม', 'ค่าเน็ต']);
  assert.strictEqual(cycleView.paid, 3000);
  assert.strictEqual(cycleView.coming, 1500);
  assert.strictEqual(cycleView.total, 4500);
  assert.strictEqual(cycleView.saving, 100);
  // เดือนปฏิทิน มกราคม: เหลือเฉพาะประกันวันที่ 28
  const monthView = Store.upcomingList(s, '2030-01-26', Store.period(s, '2030-01-26', 'month'));
  assert.deepStrictEqual([monthView.start, monthView.end], ['2030-01-01', '2030-01-31']);
  assert.deepStrictEqual(monthView.items.map((x) => x.name), ['ประกัน']);
  assert.strictEqual(monthView.total, 4000);
});

test('monthly savings is a transfer: not spending, still set aside before payday, posted with its target wallet', () => {
  const s = Store.newState();
  s.paydays = days;
  s.wallets.find((w) => w.id === 'bank').opening = 5000;
  s.totalBudget = 4000;
  s.budgetCycle = '2030-01-24';
  s.recurring.push({ id: 's', name: 'ออมรายเดือน', type: 'move', cat: 'save', to: 'save', wallet: 'bank', amount: 100, next: '2030-01-30', day: 30 });
  assert.strictEqual(Store.summary(s, '2030-01-25').left, 4000);
  assert.strictEqual(Store.survival(s, '2030-01-25').upcoming, 100);
  Store.postRecurring(s, '2030-01-30');
  const posted = s.tx.find((t) => t.recurring);
  assert.strictEqual(posted.type, 'move');
  assert.strictEqual(posted.to, 'save');
  assert.strictEqual(Store.balance(s, s.wallets.find((w) => w.id === 'save')), 100);
  assert.strictEqual(Store.summary(s, '2030-01-30').spent, 0);
});

test('a recurring item that looks like savings is only changed after the user says so, and no balance moves', () => {
  const old = Store.newState();
  old.wallets.find((w) => w.id === 'bank').opening = 10000;
  old.wallets.find((w) => w.kind === 'save').opening = 5000; // ยอดที่ผู้ใช้พิมพ์ไว้ รวมเงินที่โอนไปแล้ว
  old.recurring.push({ id: 's', name: 'เงินออม', type: 'out', cat: 'other', wallet: 'bank', amount: 100, next: '2030-03-01', day: 1 });
  old.recurring.push({ id: 'n', name: 'ค่าเน็ต', type: 'out', cat: 'home', wallet: 'bank', amount: 500, next: '2030-03-05', day: 5 });
  old.tx.push(tx('2030-01-01', 100, { note: 'เงินออม', wallet: 'bank', recurring: true }));
  old.tx.push(tx('2030-02-01', 100, { note: 'เงินออม', wallet: 'bank', recurring: true }));
  old.tx.push(tx('2030-02-02', 100, { note: 'เงินออม', wallet: 'bank' }));
  const data = Store.restore(JSON.stringify(old));
  assert.strictEqual(data.recurring[0].type, 'out'); // เปิดแอปแล้วไม่เปลี่ยนเอง
  assert.deepStrictEqual(Store.savingGuesses(data).map((r) => r.id), ['s']);
  const before = Object.fromEntries(data.wallets.map((w) => [w.id, Store.balance(data, w)]));
  assert.strictEqual(Store.makeSaving(data, 's'), 200);
  assert.deepStrictEqual(Object.fromEntries(data.wallets.map((w) => [w.id, Store.balance(data, w)])), before);
  assert.strictEqual(data.tx[2].type, 'out'); // จดเองไม่ได้มาจากรายการเกิดซ้ำ ไม่แตะ
  assert.strictEqual(Store.savingGuesses(data).length, 0);
  Store.postRecurring(data, '2030-03-01');
  assert.strictEqual(Store.balance(data, data.wallets.find((w) => w.kind === 'save')), 5100);
  // ผู้ใช้บอกว่าไม่ใช่เงินออม ไม่ถามอีก
  data.recurring.push({ id: 'x', name: 'ค่าออมสิน', type: 'out', cat: 'other', wallet: 'bank', amount: 50, next: '2030-03-03', day: 3 });
  data.recurring[2].keepExpense = true;
  assert.strictEqual(Store.savingGuesses(data).length, 0);
});

test('data already changed by the 1 Jan 2027 version is offered a savings balance check', () => {
  const s = Store.newState();
  s.wallets.find((w) => w.kind === 'save').opening = 5000;
  s.recurring.push({ id: 's', name: 'เงินออม', type: 'move', cat: 'save', to: 'save', wallet: 'bank', amount: 100, next: '2027-02-01', day: 1 });
  s.tx.push(tx('2026-12-01', 100, { note: 'เงินออม', wallet: 'bank', recurring: true, type: 'move', cat: 'save', to: 'save' }));
  assert.strictEqual(Store.savingReview(s), null); // ไม่ได้ถูกเปลี่ยนโดยรุ่นนั้น
  s.savingsMoved = true;
  assert.deepStrictEqual(Store.savingReview(s), { count: 1, total: 100 });
  s.savingsReviewed = true;
  assert.strictEqual(Store.savingReview(s), null);
});

test('calendar shows recurring due dates after today, savings marked, past dates left out', () => {
  const s = Store.newState();
  s.recurring.push({ id: 'n', name: 'ค่าเน็ตทดสอบ', type: 'out', cat: 'home', wallet: 'bank', amount: 700, next: '2030-01-10', day: 10 });
  s.recurring.push({ id: 's', name: 'ออมทดสอบ', type: 'move', cat: 'save', to: 'save', wallet: 'bank', amount: 1000, next: '2030-01-15', day: 15 });
  s.recurring.push({ id: 'i', name: 'รายรับประจำ', type: 'in', cat: 'other', wallet: 'bank', amount: 50, next: '2030-01-12', day: 12 });
  const jan = Store.dueOn(s, '2030-01-01', '2030-01-01', '2030-01-31');
  assert.deepStrictEqual(jan, [
    { date: '2030-01-10', name: 'ค่าเน็ตทดสอบ', amount: 700, save: false },
    { date: '2030-01-15', name: 'ออมทดสอบ', amount: 1000, save: true },
  ]);
  assert.strictEqual(Store.dueOn(s, '2030-01-12', '2030-01-01', '2030-01-31').length, 1); // วันที่ 10 ผ่านไปแล้ว
  assert.deepStrictEqual(Store.dueOn(s, '2030-01-01', '2030-02-01', '2030-02-28').map((x) => x.date), ['2030-02-10', '2030-02-15']);
});

test('card plan splits the closed bill from new charges and says when pay comes', () => {
  const s = Store.newState();
  s.paydays = ['2030-01-26', '2030-02-26'];
  s.wallets.push({ id: 'c', name: 'บัตร', kind: 'card', opening: 0, card: { close: 17, due: 1 } });
  const card = s.wallets[3];
  s.tx.push(tx('2030-01-10', 2000, { wallet: 'c' }), tx('2030-01-20', 1500, { wallet: 'c' }));
  let p = Store.cardPlan(s, card, '2030-01-22');
  assert.deepStrictEqual([p.closed, p.due, p.remaining, p.unbilled, p.nextClose, p.nextDue, p.pay, p.payday],
    ['2030-01-17', '2030-02-01', 2000, 1500, '2030-02-17', '2030-03-01', 'before', '2030-01-26']);
  assert.strictEqual(Store.cardPlan(s, card, '2030-01-27').pay, 'got');
  assert.strictEqual(Store.cardPlan(s, card, '2030-02-01').pay, 'got'); // วันครบกำหนดยังไม่เลย
  assert.strictEqual(Store.cardPlan(s, card, '2030-02-02').pay, 'late');
  // จ่ายเต็มแล้ว ไม่มีบิลค้าง เหลือแต่ยอดรูดสะสม
  s.tx.push(tx('2030-01-28', 2000, { type: 'move', cat: 'card', wallet: 'bank', to: 'c' }));
  p = Store.cardPlan(s, card, '2030-01-29');
  assert.deepStrictEqual([p.remaining, p.unbilled, p.pay], [0, 1500, null]);
  // เงินเดือนเข้าหลังวันครบกำหนด ต้องใช้เงินที่มีอยู่
  s.paydays = ['2030-02-05'];
  assert.strictEqual(Store.cardPlan(s, card, '2030-01-22').pay, 'after');
});

test("today's number stays fixed during the day and leftovers move to the following days", () => {
  const s = Store.newState();
  s.paydays = ['2030-01-01', '2030-01-11'];
  s.totalBudget = 1000;
  const spend = (amount) => { s.tx = [tx('2030-01-01', amount)]; };
  const day1 = () => Store.summary(s, '2030-01-01');
  spend(20);
  assert.deepStrictEqual([day1().quota, day1().todayLeft, day1().tomorrow], [100, 80, 108]);
  spend(50);
  assert.deepStrictEqual([day1().quota, day1().tomorrow, Store.summary(s, '2030-01-02').quota], [100, 105, 105]);
  spend(110);
  assert.deepStrictEqual([day1().quota, day1().todayLeft, day1().tomorrow], [100, -10, 98]);
  const last = Store.summary(s, '2030-01-10');
  assert.deepStrictEqual([last.quota, last.tomorrow], [890, null]);
});

test('an expense entered ahead of time is taken off the budget first and does not eat its own day', () => {
  const s = Store.newState();
  s.paydays = ['2030-01-01', '2030-01-11'];
  s.totalBudget = 1000;
  s.tx.push(tx('2030-01-08', 100));
  Store.postRecurring(s, '2030-01-01');
  for (let d = 1; d <= 10; d++) {
    const day = `2030-01-${String(d).padStart(2, '0')}`;
    assert.deepStrictEqual([Store.summary(s, day).quota, Store.summary(s, day).todayLeft], [90, 90], day);
    s.tx.push(tx(day, 90));
  }
});

test('the suggested budget knows how much money this cycle really has', () => {
  const s = Store.newState();
  s.paydays = ['2030-01-01', '2030-02-01'];
  s.tx.push(tx('2030-01-01', 1000, { type: 'in', cat: 'income', wallet: 'bank' }), tx('2030-01-02', 900));
  assert.strictEqual(Store.suggestBudgets(s, '2030-01-15').usable, 1000);
  // จ่ายบิลบัตรของรอบนี้ 300 โดยไม่มีเงินเดิม จึงเหลือตั้งงบได้ 700
  s.wallets.push({ id: 'card', name: 'card', opening: -300, card: { close: 17, due: 1 } });
  s.tx.push(tx('2030-01-03', 300, { type: 'move', wallet: 'bank', to: 'card' }));
  assert.strictEqual(Store.suggestBudgets(s, '2030-01-15').usable, 700);
});

test('there is one daily number: the lower of the budget and the money actually held', () => {
  const s = Store.newState();
  s.paydays = ['2030-01-01', '2030-01-11'];
  s.totalBudget = 1000;
  const cash = s.wallets.find((w) => w.id === 'cash');
  cash.opening = 500;
  assert.deepStrictEqual([Store.allowance(s, '2030-01-01').quota, Store.allowance(s, '2030-01-01').byMoney], [50, true]);
  // จ่ายเงินสดวันนี้ ตัวเลขของวันนี้ไม่เปลี่ยน
  s.tx.push(tx('2030-01-01', 30));
  const a = Store.allowance(s, '2030-01-01');
  assert.deepStrictEqual([a.quota, a.todayLeft, a.tomorrow], [50, 20, 52]);
  assert.strictEqual(Store.allowance(s, '2030-01-01').cardShort, 0);
  s.wallets.push({ id: 'card', name: 'card', opening: 0, card: { close: 17, due: 1 } });
  s.tx.push(tx('2030-01-01', 600, { wallet: 'card' }));
  assert.strictEqual(Store.allowance(s, '2030-01-01').cardShort, 130);
  cash.opening = 5000;
  assert.deepStrictEqual([Store.allowance(s, '2030-01-01').quota, Store.allowance(s, '2030-01-01').byMoney], [100, false]);
});

test('money parked in savings to pay the card does not lower the budget or the daily number', () => {
  const s = Store.newState();
  s.paydays = ['2030-01-01', '2030-02-01'];
  s.totalBudget = 3000;
  s.wallets.find((w) => w.id === 'bank').opening = 2000;
  s.wallets.push({ id: 'card', name: 'card', opening: 0, card: { close: 17, due: 1 } });
  s.tx.push(tx('2030-01-02', 1500, { wallet: 'card' }));
  const now = () => { const a = Store.allowance(s, '2030-01-20'); return [a.left, a.quota, a.tomorrow, a.cardShort]; };
  const before = now();
  const move = (amount, cat, from, to) => s.tx.push(tx('2030-01-20', amount, { type: 'move', cat, wallet: from, to }));
  move(1500, 'hold', 'bank', 'save');
  assert.deepStrictEqual([now(), Store.parked(s, '2030-01-20')], [before, 1500]);
  // จ่ายบิลจากเงินที่พักไว้ ยอดพักลดเอง
  move(1500, 'paycard', 'save', 'card');
  assert.deepStrictEqual([Store.parked(s, '2030-01-20'), Store.survival(s, '2030-01-20').held, now()[0]], [0, 0, before[0]]);
  // เงินออมจริงไม่ถูกนับ
  move(1000, 'save', 'bank', 'save');
  assert.strictEqual(Store.survival(s, '2030-01-20').held, 0);
});

test('installment advice compares 3, 6 and 10 months and picks the cheapest one that covers the gap', () => {
  const items = [{ amount: 1202 }];
  const { options, best } = Store.compareTerms(items, 419.78, 0.74);
  assert.deepStrictEqual(options.map((o) => [o.months, o.monthly, o.interest, o.short]), [[3, 409.56, 26.67, 0], [6, 209.22, 53.34, 0], [10, 129.09, 88.9, 0]]);
  assert.strictEqual(best.months, 3);
  // 3 เดือนไม่พอ จึงขยับเป็นแบบที่พอ
  assert.strictEqual(Store.compareTerms(items, 900, 0.74).best.months, 6);
  assert.strictEqual(Store.judgeTerms({ level: 'ok', free: 250 }, 1202, 0.74).months, 6);
});

test('a recorded card expense turns into an installment in place of the full payment', () => {
  const s = Store.newState();
  s.wallets.push({ id: 'card', name: 'card', opening: 0, card: { close: 17, due: 1 } });
  s.tx.push(tx('2030-01-02', 1202, { id: 'a', wallet: 'card' }));
  Store.toInstallment(s, s.tx[0], { price: 1202, months: 3, no: 1, rate: 0.74 }, '2030-01-02', 'shop', '2030-01-20');
  assert.deepStrictEqual(s.tx.map((t) => [t.amount, t.plan]), [[400.67, 'principal'], [8.89, 'interest']]);
  assert.deepStrictEqual([s.recurring.length, s.recurring[0].no, s.recurring[0].next], [1, 2, '2030-02-02']);
});

test('after converting, the next round gains exactly what the installment advice promised', () => {
  for (const days of [1, 30]) {
    const s = Store.newState();
    s.paydays = ['2030-01-01', '2030-02-01'];
    s.totalBudget = 11000;
    s.wallets.push({ id: 'card', name: 'card', opening: 0, card: { close: 17, due: 1 } });
    s.tx.push(tx('2030-01-20', 10000, { type: 'in', cat: 'income', wallet: 'bank' }), tx('2030-01-20', 1202, { id: 'a', wallet: 'card' }));
    // 30 วัน: ประมาณรายจ่ายสดจากที่จดจริง
    if (days === 30) s.tx.push(tx('2029-12-22', 11000, { wallet: 'cash' }));
    const before = Store.planner(s, '2030-01-20');
    const [three] = Store.compareTerms(before.items, -before.free, 0.74).options;
    Store.toInstallment(s, s.tx.find((t) => t.id === 'a'), { price: 1202, months: 3, no: 1, rate: 0.74 }, '2030-01-20', 'shop', '2030-01-20');
    assert.strictEqual(Store.planner(s, '2030-01-20').free, Store.round(before.free + three.relief), before.source);
  }
});

test('the installment deadline is the next statement date of the card that holds the purchases', () => {
  const s = Store.newState();
  s.paydays = ['2030-01-01', '2030-02-01'];
  s.totalBudget = 11000;
  s.wallets.push({ id: 'card', name: 'card', opening: 0, card: { close: 17, due: 1 } });
  s.tx.push(tx('2030-01-02', 10000, { type: 'in', cat: 'income', wallet: 'bank' }), tx('2030-01-02', 1202, { wallet: 'card' }));
  assert.deepStrictEqual(Store.planner(s, '2030-01-02').deadline, { date: '2030-01-17', days: 15 });
  assert.deepStrictEqual(Store.planner(s, '2030-01-16').deadline, { date: '2030-01-17', days: 1 });
  assert.deepStrictEqual(Store.planner(s, '2030-01-17').deadline, { date: '2030-01-17', days: 0 });
});

test('แก้ดอกเบี้ยรายการผ่อนตามใบแจ้งหนี้ ได้ทั้งงวดเดียวและทุกงวดที่เหลือ', () => {
  const s = Store.newState();
  s.recurring.push({ id: 'p', name: 'ของผ่อน', type: 'out', cat: 'other', wallet: 'cash', price: 600, months: 6, no: 2, rate: 1, amount: 106, next: '2030-01-10', day: 10 });
  Store.editPlan(s, 'p', { next: '2030-01-10', fee: 4.5, onlyNext: true });
  assert.equal(s.recurring[0].amount, 104.5);
  Store.postRecurring(s, '2030-01-10');
  assert.deepEqual(s.tx.map((t) => t.amount), [100, 4.5]);
  assert.equal(s.recurring[0].amount, 106);
  Store.editPlan(s, 'p', { next: '2030-02-10', fee: 0, onlyNext: false });
  Store.postRecurring(s, '2030-03-10');
  assert.deepEqual(s.tx.slice(2).map((t) => t.amount), [100, 100]);
});
