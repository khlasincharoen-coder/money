const test = require('node:test');
const assert = require('node:assert');
const { parseSpoken, parseSlip } = require('../docs/parse.js');

test('ชื่อตามด้วยยอด', () => {
  assert.deepStrictEqual(parseSpoken('ข้าวมันไก่ 60'), { name: 'ข้าวมันไก่', amount: 60, category: 'อาหารและเครื่องดื่ม' });
});
test('เลขไทย จุลภาค และคำว่าบาท', () => {
  assert.strictEqual(parseSpoken('เสื้อ ๑,๒๐๐ บาท').amount, 1200);
  assert.strictEqual(parseSpoken('เสื้อ ๑,๒๐๐ บาท').name, 'เสื้อ');
});
test('ไม่มีตัวเลข', () => assert.strictEqual(parseSpoken('กาแฟ').amount, null));
test('สลิป: เอายอดเงิน ไม่เอาค่าธรรมเนียม', () => {
  const slip = 'โอนเงินสำเร็จ\n31 ธ.ค. 69 10:30 น.\nจํ า น ว น เงิน\n1,250.00 บาท\nค่าธรรมเนียม 0.00 บาท';
  assert.strictEqual(parseSlip(slip.replace('จํ า', 'จำ')).amount, 1250);
  assert.strictEqual(parseSlip(slip).date, '2026-12-31');
});
test('สลิป: ไม่พบยอด', () => assert.deepStrictEqual(parseSlip('xxx-x-x1234-x'), { amount: null, date: null }));
test('สลิป: สระอำแยกสองอักขระ และเลือกบรรทัดจำนวนก่อนยอดที่มากกว่า', () => {
  const slip = 'จ\u0e4d\u0e32นวน: 60.00 บาท\nยอดคงเหลือ 9,999.00';
  assert.strictEqual(parseSlip(slip).amount, 60);
});
