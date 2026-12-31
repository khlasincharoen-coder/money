const test = require('node:test');
const assert = require('node:assert');
const { canonical, toRows, decode, findBoxes } = require('../docs/ocr-core.js');

test('รวมสระอำ และแก้จุลภาคทศนิยม', () => {
  assert.strictEqual(canonical('จ\u0e4d\u0e32นวน 1,250,00'), 'จำนวน 1,250.00');
});
test('กรอบระดับเดียวกันอยู่แถวเดียว เรียงซ้ายไปขวา', () => {
  const line = (text, x0, y0) => ({ text, box: { x0, x1: x0 + 10, y0, y1: y0 + 10 } });
  assert.deepStrictEqual(toRows([line('60.00', 50, 2), line('วันที่', 0, 30), line('จำนวน', 0, 0)]), ['จำนวน 60.00', 'วันที่']);
});
test('ถอด CTC: ยุบตัวซ้ำและข้ามช่องว่าง', () => {
  const steps = [1, 1, 0, 1, 2];
  const probs = steps.flatMap((best) => [0, 1, 2].map((k) => (k === best ? 0.9 : 0.05)));
  assert.strictEqual(decode(probs, 5, 3, ['', 'ก', 'ข']).text, 'กกข');
});
test('หากรอบจากแผนที่ความน่าจะเป็น', () => {
  const prob = new Float32Array(20 * 20);
  for (let y = 5; y < 10; y++) for (let x = 3; x < 15; x++) prob[y * 20 + x] = 0.9;
  assert.strictEqual(findBoxes(prob, 20, 20, { thresh: 0.2, boxThresh: 0.4, unclip: 1.4 }).length, 1);
});
