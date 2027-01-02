const KEY = 'money-v1';
const baht = (n) => n.toLocaleString('th-TH', { maximumFractionDigits: 2 });
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const thai = (s) => new Date(s + 'T00:00:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });

let state;
let loadError = '';
try {
  const saved = localStorage.getItem(KEY);
  state = saved ? Store.restore(saved) : Store.newState();
} catch (e) {
  // ไม่เขียนทับข้อมูลเดิมที่อ่านไม่ได้
  loadError = e.message;
  state = Store.newState();
}
let tab = 'home';
let editing = null;
let month = today().slice(0, 7);
// ว่าง = ดูทั้งเดือน
let day = '';
let drafts = [];
let reading = '';
let proposal = null;
let editFrom = 'home';
// วันที่สำรองข้อมูลล่าสุด เก็บแยกจากข้อมูลหลัก รูปแบบข้อมูลเดิมจึงไม่เปลี่ยน
const BACKUP_KEY = 'money-last-backup';
// ช่วงที่ดูในหน้าภาพรวม (cycle = รอบเงินเดือน, month = เดือนปฏิทิน) เก็บแยกจากข้อมูลหลักเช่นกัน
const PERIOD_KEY = 'money-period';
let periodMode = localStorage.getItem(PERIOD_KEY) === 'month' ? 'month' : 'cycle';

function save() {
  if (loadError) return toast('อ่านข้อมูลเดิมไม่ได้ จึงยังไม่บันทึกทับ กรุณากู้จากไฟล์สำรองในหน้าตั้งค่า', { bad: true });
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { toast('บันทึกไม่สำเร็จ: ' + e.message, { bad: true }); }
}

// สร้างองค์ประกอบโดยใส่ข้อความเป็นข้อความล้วนเสมอ
function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k.startsWith('on') || k === 'className' || k === 'value' || k === 'checked') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== false && c !== undefined));
  return el;
}

// แถบแจ้งผลด้านล่างจอ แทนหน้าต่างเด้ง มีปุ่มเลิกทำเมื่อส่ง undo มา
let toastTimer;
function hideToast() { const el = document.getElementById('toast'); if (el) el.hidden = true; }
function toast(text, { undo, bad } = {}) {
  let el = document.getElementById('toast');
  if (!el) { el = h('div', { id: 'toast', role: 'status', 'aria-live': 'polite' }); document.body.append(el); }
  clearTimeout(toastTimer);
  el.className = bad ? 'bad' : '';
  el.replaceChildren(...[h('span', null, text),
    undo && h('button', { type: 'button', onclick: () => { hideToast(); undo(); } }, 'เลิกทำ')].filter(Boolean));
  el.hidden = false;
  toastTimer = setTimeout(hideToast, undo || bad ? 8000 : 4000);
}

// แสดงข้อความผิดพลาดใต้ช่องที่ต้องแก้ พร้อมขอบแดง แล้วพาไปที่ช่องนั้น
function showError(control, text) {
  const host = control.closest('label') || control.parentElement;
  host.querySelector(':scope > .err')?.remove();
  host.append(h('div', { className: 'err', role: 'alert' }, text));
  control.classList.add('invalid');
  const clear = () => { control.classList.remove('invalid'); host.querySelector(':scope > .err')?.remove(); };
  control.addEventListener('input', clear, { once: true });
  control.addEventListener('change', clear, { once: true });
  control.scrollIntoView?.({ block: 'center' });
  control.focus?.();
}

const bahtU = (n) => `${baht(n)} บาท`;
const bigMoney = (n, cls = '') => h('div', { className: 'big ' + cls }, baht(n), h('span', { className: 'unit' }, 'บาท'));
const daysSince = (date) => Math.round((new Date(today() + 'T00:00:00') - new Date(date + 'T00:00:00')) / 864e5);
// ปุ่มเลือกไฟล์ที่เป็นภาษาไทย แทนปุ่มเดิมของเบราว์เซอร์ที่ขึ้นภาษาอังกฤษ
const filePicker = (text, input) => h('label', { className: 'pick' }, text, input);
// แป้นตัวเลขของไอโฟนไม่มีเครื่องหมายลบ จึงมีปุ่มสลับให้
const signed = (input) => {
  input.setAttribute('inputmode', 'decimal');
  const flip = h('button', { type: 'button', className: 'soft', 'aria-label': 'สลับบวกลบ' }, '±');
  flip.onpointerdown = (e) => e.preventDefault();
  flip.onclick = (e) => {
    e.preventDefault();
    input.value = input.value.startsWith('-') ? input.value.slice(1) : '-' + input.value;
    if (Number.isFinite(Number(input.value.replace(/,/g, '')))) {
      input.dispatchEvent(new Event('input'));
      input.dispatchEvent(new Event('change'));
    }
  };
  return h('div', { className: 'signed' }, input, flip);
};
const card = (title, ...body) => h('section', null, title && h('h2', null, title), ...body);
const field = (label, control) => h('label', null, label, control);
const select = (items, value, props) => {
  const el = h('select', props, items.map((x) => h('option', { value: x.id }, x.name)));
  if (items.some((x) => x.id === value)) el.value = value;
  return el;
};
const MOVES = [{ id: 'move', name: 'โอนระหว่างกระเป๋า' }, { id: 'paycard', name: 'จ่ายบิลบัตรเครดิต' }, { id: 'hold', name: 'พักเงินจ่ายบัตร (เข้าเงินออม)' }, { id: 'save', name: 'เงินออม' }];
const isMove = (id) => MOVES.some((m) => m.id === id);
// ปลายทางที่เลือกให้ก่อน ตามชนิดการโอน
const moveTarget = (id) => (id === 'paycard' ? state.wallets.find((w) => w.card || w.kind === 'card') : id === 'save' || id === 'hold' ? state.wallets.find((w) => w.kind === 'save') : state.wallets.find((w) => w.id === 'cash'))?.id;
const catName = (id) => state.cats.find((c) => c.id === id)?.name || MOVES.find((m) => m.id === id)?.name || (id === 'income' ? 'รายรับ' : 'ไม่มีหมวด');
const walletName = (id) => state.wallets.find((w) => w.id === id)?.name || '-';
const toAmount = (v) => { const n = Store.round(Number(String(v).replace(/,/g, ''))); return Number.isFinite(n) && n > 0 ? n : null; };

function addTx(t) {
  const added = { id: Store.newId(), ...t };
  if (added.type === 'out' && added.date > today()) added.planned = true;
  state.tx.push(added);
  save();
  return added;
}
// เลิกทำการเพิ่มรายการ
const undoAdd = (added) => () => { state.tx = state.tx.filter((x) => x !== added); save(); render(); };

function txList(list, empty) {
  if (!list.length) return h('small', null, empty);
  return [...list].sort((a, b) => b.date.localeCompare(a.date)).map((t) => h('div', { className: 'row' },
    h('div', null, t.note || catName(t.cat), h('small', null, `${thai(t.date)} · ${t.type === 'move' ? `${catName(t.cat)} จาก ${walletName(t.wallet)} ไป ${walletName(t.to)}` : catName(t.cat)}`)),
    h('button', { className: 'soft', onclick: () => { editFrom = tab; editing = t.id; go('add'); } },
      `${{ in: '+', out: '−', move: '⇄ ' }[t.type]}${baht(t.amount)}`)));
}

const overText = (s) => s.overIncome
  ? `งบรวม ${baht(s.budget)} เกินรายรับที่จดในรอบนี้ (${baht(s.income)}) อยู่ ${baht(s.overIncome)} บาท` : '';

const SURVIVAL_TEXT = {
  late: 'เลยวันครบกำหนดบัตรแล้วและยังมียอดค้างในแอป ถ้ายังไม่จ่ายให้จ่ายทันที ถ้าจ่ายแล้วให้จดเป็นรายการโอนเข้าบัตร',
  debt: 'เงินที่มีไม่พอจ่ายบิลบัตรเต็มยอด หยุดรูดบัตรก่อน',
  short: 'จ่ายบิลบัตรแล้ว เงินจะไม่พอรายการประจำก่อนวันเงินเดือนเข้า ควรงดรายจ่ายที่เลื่อนได้',
  next: 'ยอดรูดที่จองเงินเดือนรอบหน้าไว้ สูงกว่ารายรับที่จดรอบนี้ หยุดรูดบัตรก่อน',
  budget: 'เงินจริงมีน้อยกว่างบที่เหลือ',
  ok: 'จ่ายบิลรอบนี้ได้เต็มยอด',
};

function survivalCard() {
  const v = Store.survival(state, today());
  if (!v.ready) return card('อยู่รอดถึงวันเงินเดือนเข้า', h('small', null, 'ใส่ยอดจริงของเงินสด บัญชี และบัตรเครดิต (ใส่ติดลบ) ที่หน้ากระเป๋าก่อน'),
    h('button', { className: 'soft', onclick: () => go('wallets', 'wallet-first') }, 'ไปใส่ยอดในกระเป๋า'));
  const line = (label, value) => h('div', { className: 'row' }, label, h('b', null, bahtU(value)));
  return card('อยู่รอดถึงวันเงินเดือนเข้า',
    line('เงินที่มี', v.money),
    v.held ? line('บวกเงินพักจ่ายบัตร (อยู่ในเงินออม)', v.held) : null,
    line(v.due ? `หักบิลบัตร (จ่ายภายใน ${thai(v.due)})` : 'หักบิลบัตรที่ต้องจ่ายก่อนวันเงินเดือนเข้า', v.bill),
    line('หักรายการประจำที่จะถึง', v.upcoming),
    v.cardFixed ? line('หักรายการประจำบนบัตรของรอบนี้', v.cardFixed) : null, line('เงินจริงที่เหลือ', v.real),
    // มีงบแล้ว ตัวเลขต่อวันแสดงที่หน้าหลักที่เดียว
    v.real > 0 && !Store.summary(state, today()).budget ? h('p', null, `ใช้ได้เฉลี่ยวันละ ${baht(v.perDay)} บาท อีก ${v.daysLeft} วัน`) : null,
    h('div', { className: v.level === 'ok' ? 'good' : 'bad' }, SURVIVAL_TEXT[v.level]),
    v.booked ? line('รูดอื่น ๆ แล้ว จองเงินเดือนรอบหน้า', v.booked) : null,
    v.booked && v.income ? h('small', null, `ถ้ารายรับรอบหน้าเท่ารอบนี้ จะเหลือ ${baht(Store.round(v.income - v.booked))} บาท`) : null);
}

// ตั้งรอบบัตรและยืนยันยอดตามใบแจ้งหนี้
function cardSettings(w) {
  if (['cash', 'bank'].includes(w.id) || w.kind === 'bank' || w.kind === 'save') return null;
  const dayInput = (value) => h('input', { inputmode: 'numeric', value: value ? String(value) : '' });
  const close = dayInput(w.card?.close);
  const due = dayInput(w.card?.due);
  const setup = [
    field('บัตรเครดิต: ตัดรอบวันที่', close), field('จ่ายภายในวันที่', due),
    h('button', {
      className: 'soft',
      onclick: () => {
        const [c, d] = [Number(close.value), Number(due.value)];
        const okDay = (n) => Number.isInteger(n) && n >= 1 && n <= 31;
        if (!okDay(c)) return showError(close, 'ใส่วันที่ 1 ถึง 31');
        if (!okDay(d)) return showError(due, 'ใส่วันที่ 1 ถึง 31');
        w.card = { ...w.card, close: c, due: d };
        save();
        render();
      },
    }, 'บันทึกรอบบัตร'),
  ];
  // บัญชีธนาคารไม่ต้องเห็นช่องบัตร เปิดให้เองเฉพาะกระเป๋าที่ชื่อบอกว่าเป็นบัตร
  if (!w.card && w.kind === 'card') return h('div', null, h('small', { className: 'bad' }, 'ใส่รอบบัตรก่อน แอปจึงจะคิดเป็นบัตรเครดิต'), setup);
  if (!w.card) return h('details', /บัตร|เครดิต|card/i.test(w.name) ? { open: true } : null, h('summary', null, 'เป็นบัตรเครดิต? แตะเพื่อตั้งรอบบัตร'), setup);
  const status = Store.cardStatus(state, w, today());
  const amount = h('input', { inputmode: 'decimal', value: String(status.amount) });
  const room = Store.credit(state, w, today());
  const line = (label, value, cls) => h('div', { className: 'row' }, label, h('b', { className: cls || '' }, baht(value)));
  return h('div', null,
    room.limit ? line('วงเงินที่เหลือ', room.left, room.left < 0 ? 'bad' : 'good') : null,
    room.limit ? line('วงเงินทั้งหมด', room.limit) : null,
    room.principal || room.interest ? [line('ใช้ไปกับรายการผ่อน', room.principal), line('ดอกเบี้ยผ่อนที่ยังต้องจ่าย', room.interest), line('รายการอื่นที่ยังไม่จ่าย', room.other)] : null,
    field('วงเงินบัตรทั้งหมด (พิมพ์แล้วแตะที่ว่าง)', h('input', {
      inputmode: 'decimal', value: room.limit ? String(room.limit) : '',
      onchange: (e) => { w.card.limit = toAmount(e.target.value) || 0; save(); rerender(); },
    })),
    h('p', null, `ใบแจ้งหนี้ตัดรอบ ${thai(status.closed)} จ่ายภายใน ${thai(status.due)} ยังค้าง ${baht(status.remaining)} รูดหลังตัดรอบ ${baht(status.unbilled)}`),
    h('small', { className: status.confirmed ? 'good' : 'bad' }, status.confirmed ? 'ยืนยันยอดใบแจ้งหนี้แล้ว' : 'ยังไม่ได้ยืนยัน ตอนนี้ใช้ยอดที่แอปคิดจากรายการที่จด'),
    field('ยอดตามใบแจ้งหนี้ (ก่อนหักที่จ่าย)', amount),
    h('button', {
      onclick: () => {
        const value = Store.round(Number(amount.value.replace(/,/g, '')));
        if (!Number.isFinite(value) || value < 0 || !amount.value.trim()) return showError(amount, 'ใส่ยอดตามใบแจ้งหนี้');
        w.card.bill = { close: status.closed, amount: value };
        save();
        render();
      },
    }, 'ยืนยันยอด'),
    h('details', null, h('summary', null, 'แก้รอบบัตร'), setup));
}

function setBudget(value, carry = 0) {
  state.totalBudget = value;
  state.budgetCarry = carry;
  state.budgetCycle = Store.cycle(state.paydays, today()).start;
  save();
}

// แก้งบเมื่อไรก็ได้ เงินเหลือที่เคยเลือกรวมไว้ในรอบนี้ยังนับอยู่
function editBudget(value) {
  setBudget(value, Store.summary(state, today()).budget ? state.budgetCarry || 0 : 0);
}

function budgetEditor(current) {
  const amount = h('input', { inputmode: 'decimal', value: current ? String(current) : '' });
  return h('details', null, h('summary', null, current ? `งบรอบนี้ ${baht(current)} บาท (แตะเพื่อแก้)` : 'ตั้งงบเอง'),
    field('งบของรอบนี้ (บาท)', amount),
    h('button', {
      onclick: () => {
        const value = toAmount(amount.value);
        if (!value) return showError(amount, 'ใส่ยอดงบก่อน');
        editBudget(value);
        toast(`ตั้งงบรอบนี้ ${baht(value)} บาทแล้ว`);
        render();
      },
    }, 'บันทึกงบ'));
}

function budgetCard() {
  const found = Store.budgetPlan(state, today());
  if (!found) return null;
  const bill = h('input', { inputmode: 'decimal', value: String(found.bill) });
  const cash = h('input', { value: String(found.cash) });
  const carry = h('input', { type: 'checkbox', style: 'width:auto' });
  const carryRow = h('label', null, carry, ' รวมเงินเหลือเป็นรายรับรอบนี้');
  const note = h('small');
  const amount = h('input', { inputmode: 'decimal' });
  const calc = () => Store.proposeBudget(found.income, toAmount(bill.value) || 0,
    Number(cash.value.replace(/,/g, '')) || 0, carry.checked);
  const sync = () => {
    const x = calc();
    carryRow.hidden = !x.free;
    note.textContent = x.free ? `เงินเหลือหลังหักบิลบัตร ${baht(x.free)} บาท`
      : x.shortfall ? `เงินเดิมไม่พอจ่ายบิล หักจากรายรับ ${baht(x.shortfall)} บาท` : 'ไม่มีเงินเหลือจากรอบก่อน';
    amount.value = String(x.budget);
  };
  for (const el of [bill, cash, carry]) el.addEventListener('input', sync);
  sync();
  return card('งบของรอบนี้',
    h('div', { className: 'row' }, 'รายรับที่จดในรอบนี้', h('b', null, baht(found.income))),
    field('บิลบัตรที่ต้องจ่ายรอบนี้ (ไม่มีใส่ 0)', bill),
    field('เงินที่มีอยู่ก่อนรายรับรอบนี้ (ทุกกระเป๋าที่ไม่ใช่บัตร)', signed(cash)),
    note, carryRow,
    field('งบที่เสนอ (แก้ได้)', amount),
    h('button', {
      onclick: () => {
        const value = toAmount(amount.value);
        if (!value) return showError(amount, 'ใส่ยอดงบก่อน');
        setBudget(value, carry.checked ? calc().free : 0);
        toast(`ตั้งงบรอบนี้ ${baht(value)} บาทแล้ว`);
        render();
      },
    }, 'ยืนยันงบ'));
}

// ขั้นเริ่มใช้ แสดงจนกว่าจะทำครบ แต่ละขั้นมีปุ่มพาไปที่ช่องนั้น
function startCard() {
  const steps = [
    { done: state.paydays.length > 0, text: 'ใส่วันเงินเดือนเข้า', tab: 'settings', target: 'paydays' },
    { done: state.wallets.some((w) => w.opening !== 0), text: 'ใส่ยอดเงินในกระเป๋า', tab: 'wallets', target: 'wallet-first' },
    { done: state.tx.length > 0, text: 'จดรายการแรก', tab: 'add', target: 'entry-quick' },
  ];
  const left = steps.filter((x) => !x.done).length;
  if (!left) return null;
  return card(`เริ่มใช้ ${steps.length} ขั้น (เหลือ ${left})`,
    h('ol', { className: 'steps' }, steps.map((x, i) => h('li', null,
      h('span', { className: x.done ? 'done' : '' }, `${i + 1}. ${x.text}`),
      x.done ? h('span', { className: 'good' }, 'เสร็จแล้ว') : h('button', { onclick: () => go(x.tab, x.target) }, 'ไปทำ')))));
}

// ถามก่อนเปลี่ยนรายการที่ดูเหมือนเงินออมเป็นการโอนเข้ากระเป๋าเงินออม แอปไม่เปลี่ยนเอง
function savingCards() {
  const asks = Store.savingGuesses(state).map((r) => card('รายการนี้เป็นเงินออมหรือเปล่า',
    h('p', null, `"${r.name}" ${baht(r.amount)} บาทต่อเดือน ตั้งไว้เป็นรายจ่าย จึงถูกหักจากงบ`),
    h('small', null, 'ถ้าเป็นเงินออม แอปจะเปลี่ยนเป็นการโอนเข้ากระเป๋าเงินออม ไม่หักงบ แต่ยังกันเงินไว้ก่อนวันเงินเดือนเข้า ยอดทุกกระเป๋าเท่าเดิม'),
    h('div', { className: 'row' },
      h('button', { onclick: () => { Store.makeSaving(state, r.id); save(); toast(`เปลี่ยน ${r.name} เป็นโอนเข้าเงินออมแล้ว`); render(); } }, 'เป็นเงินออม'),
      h('button', { className: 'soft', onclick: () => { r.keepExpense = true; save(); render(); } }, 'ไม่ใช่ เป็นรายจ่าย'))));
  const review = Store.savingReview(state);
  const box = state.wallets.find((w) => w.kind === 'save');
  const check = review && card('ตรวจยอดเงินออม',
    h('p', null, `ตอนปรับแอปเมื่อ 1 ม.ค. 2570 แอปเปลี่ยนรายการเงินออมที่ลงไปแล้ว ${review.count} รายการ รวม ${baht(review.total)} บาท เป็นการโอนเข้ากระเป๋าเงินออม`),
    h('div', { className: 'row' }, 'ยอดกระเป๋าเงินออมตอนนี้', h('b', null, bahtU(Store.balance(state, box)))),
    h('small', null, `ถ้ายอดที่คุณพิมพ์ไว้ในกระเป๋าเงินออมรวมเงินก้อนนี้อยู่แล้ว ยอดตอนนี้จะสูงเกินจริง ${baht(review.total)} บาท`),
    h('div', { className: 'row' },
      h('button', { onclick: () => { box.opening = Store.round(box.opening - review.total); state.savingsReviewed = true; save(); toast(`หักยอดเงินออมออก ${baht(review.total)} บาทแล้ว`); render(); } }, `สูงเกิน หักออก ${baht(review.total)}`),
      h('button', { className: 'soft', onclick: () => { state.savingsReviewed = true; save(); render(); } }, 'ยอดถูกแล้ว')));
  return [...asks, check];
}

// เตือนเมื่อไม่ได้สำรองข้อมูลเกิน 7 วัน
function backupReminder() {
  if (!state.tx.length) return null;
  const last = localStorage.getItem(BACKUP_KEY);
  const days = last ? daysSince(last) : null;
  if (days !== null && days <= 7) return null;
  return card('ควรสำรองข้อมูล',
    h('div', { className: 'bad' }, days === null ? 'ยังไม่เคยสำรองข้อมูล ข้อมูลอยู่ในเครื่องนี้เท่านั้น' : `สำรองครั้งล่าสุดเมื่อ ${days} วันก่อน`),
    h('div', { className: 'row' }, h('button', { onclick: backup }, 'สำรองตอนนี้')));
}

// วันนี้เหลือเท่าไรจากตัวเลขของวันนี้ ใช้เกินเท่าไร และกระทบวันถัดไปอย่างไร
function todayHead(s) {
  const over = Store.round(s.dailyToday - s.quota);
  let next = null;
  if (s.left < 0) next = h('div', { className: 'bad' }, `งบรอบนี้หมดแล้ว เกินงบ ${baht(-s.left)} บาท`);
  else if (s.tomorrow !== null) next = h('div', { className: s.tomorrow < s.quota ? 'bad' : '' }, `ตั้งแต่พรุ่งนี้ ใช้ได้วันละ ${baht(s.tomorrow)} บาท ถึง ${thai(s.end)}`);
  else next = h('div', null, 'วันนี้เป็นวันสุดท้ายของรอบ');
  return [
    h('div', null, over > 0 ? 'วันนี้ใช้เกินแล้ว' : 'วันนี้ใช้ได้อีก'),
    // ใช้เกิน: เลขใหญ่เป็น ใช้ไป/ตัวเลขของวันนี้ แล้วบอกส่วนที่เกินในบรรทัดถัดไป
    over > 0 ? h('div', { className: 'big ratio bad' }, `${baht(s.dailyToday)}/${baht(s.quota)}`, h('span', { className: 'unit' }, 'บาท'))
      : bigMoney(s.todayLeft, s.todayLeft < 0 ? 'bad' : 'good'),
    h('div', null, over > 0 ? `เกินไป ${baht(over)} บาท` : `ตัวเลขของวันนี้ ${baht(s.quota)} บาท ใช้ไป ${baht(s.dailyToday)} บาท`),
    next,
    s.byMoney ? h('small', { className: 'bad' }, s.real < 0 ? 'เงินที่มีไม่พอรายการที่ต้องจ่าย ควรงดใช้เงิน' : 'คิดจากเงินที่มีจริง เพราะน้อยกว่างบ') : null,
    s.cardShort ? h('div', { className: 'bad' }, `บัตรเกินเงินที่มี ${baht(s.cardShort)} บาท งดรูดเพิ่ม เงินเดือนเข้าแล้วจ่ายเต็ม`) : null,
  ];
}

// นับถึงวันเงินเดือนเข้า โดยนับวันนี้ด้วย วันสุดท้ายของรอบคือวันก่อนเงินเข้า
function countdown(s) {
  const noPayday = s.guessed === 'none' || s.guessed === 'end';
  if (s.daysLeft === 1 && !noPayday) return h('div', { className: 'countdown' }, h('b', null, 'พรุ่งนี้'), 'เงินเดือนก็เข้าแล้ว');
  return h('div', { className: 'countdown' }, 'อีก ', h('b', null, String(s.daysLeft)), noPayday ? ' วัน (รวมวันนี้) จะสิ้นรอบ' : ' วัน (รวมวันนี้) เงินเดือนจะเข้าแล้ว');
}

function home() {
  const s = Store.summary(state, today());
  const quick = state.quick.map((q) => h('button', {
    className: 'soft',
    onclick: () => {
      const added = addTx({ date: today(), amount: q.amount, type: 'out', cat: q.cat, wallet: q.wallet, note: q.name });
      toast(`จด ${q.name} ${baht(q.amount)} บาทแล้ว`, { undo: undoAdd(added) });
      render();
    },
  }, `${q.name} ${baht(q.amount)}`));
  const head = s.todayLeft === null
    ? [h('p', null, 'ยังไม่ได้ตั้งงบของรอบนี้'), s.income ? null : h('small', null, 'จดเงินที่เข้าบัญชีจริงเป็นรายรับ แล้วแอปจะเสนองบให้'), budgetEditor(0)]
    : [...todayHead(Store.allowance(state, today())),
      budgetEditor(s.budget)];
  const note = { none: 'ยังไม่ได้ใส่วันเงินเดือนเข้า จึงนับตามเดือนปฏิทิน', start: 'วันเริ่มรอบเป็นค่าประมาณ ใส่วันเงินเดือนเข้าครั้งก่อนได้ที่หน้าตั้งค่า', end: 'หมดรายการวันเงินเดือนเข้าแล้ว ใส่วันของปีใหม่ที่หน้าตั้งค่า' }[s.guessed];
  return [
    startCard(),
    ...savingCards(),
    card(null, countdown(s),
      head, h('small', null, `รอบ ${thai(s.start)} ถึง ${thai(s.end)}`), note && h('small', { className: 'bad' }, note), s.overIncome ? h('div', { className: 'bad' }, overText(s)) : null),
    budgetCard(),
    cardDueCard(),
    survivalCard(),
    card('จดด่วน', quick.length ? h('div', { className: 'chips' }, quick)
      : [h('small', null, 'ปุ่มจดรายการที่ซื้อบ่อยในแตะเดียว'), h('button', { className: 'soft', onclick: () => go('settings', 'quick-name') }, 'ตั้งปุ่มจดด่วน')]),
    Store.insights(state, today()).ready && card(null, h('button', { className: 'soft', onclick: () => go('overview') }, 'สรุปรูปแบบการใช้ 30 วันพร้อมแล้ว')),
    backupReminder(),
    card('ล่าสุด', txList(state.tx.slice(-8), 'ยังไม่มีรายการ')),
  ];
}

// เงินรอจ่ายบัตร: ยอดบิลที่ต้องกันไว้ แยกจากยอดที่รูดสะสมของบิลถัดไป ซ่อนเมื่อไม่มียอดค้าง
function cardDueCard() {
  const now = today();
  const rows = state.wallets.filter((w) => w.card).map((w) => ({ w, p: Store.cardPlan(state, w, now) }))
    .filter(({ p }) => p.remaining > 0 || p.unbilled > 0);
  if (!rows.length) return null;
  const many = rows.length > 1;
  const PAY = {
    late: (p) => `เลยวันครบกำหนด ${thai(p.due)} แล้ว ถ้ายังไม่จ่ายให้จ่ายเต็มยอดทันที ถ้าจ่ายแล้วให้จดเป็นการจ่ายบิลบัตร`,
    got: (p) => `เงินเดือนเข้าแล้วเมื่อ ${thai(p.payday)} กันเงิน ${baht(p.remaining)} บาทไว้จ่ายบิลนี้ก่อน ที่เหลือจึงเป็นเงินใช้ของรอบใหม่`,
    before: (p) => `เงินเดือนเข้า ${thai(p.payday)} ก่อนวันครบกำหนด พอเงินเข้าให้กัน ${baht(p.remaining)} บาทไว้จ่ายบิลนี้ก่อน`,
    after: () => 'เงินเดือนรอบถัดไปเข้าหลังวันครบกำหนด ต้องใช้เงินที่มีอยู่ตอนนี้จ่ายบิลนี้',
  };
  return card('เงินรอจ่ายบัตร', rows.map(({ w, p }) => [
    many ? h('b', null, w.name) : null,
    p.remaining > 0 ? h('div', { className: 'row' }, h('span', null, 'บิลที่ต้องจ่าย', h('small', null, `ตัดรอบ ${thai(p.closed)} · จ่ายภายใน ${thai(p.due)}`)), h('b', { className: p.late ? 'bad' : '' }, bahtU(p.remaining))) : null,
    p.unbilled > 0 ? h('div', { className: 'row' }, h('span', null, 'รูดสะสมรอบนี้', h('small', null, `เข้าบิล ${thai(p.nextClose)} · จ่ายภายใน ${thai(p.nextDue)}`)), h('b', null, bahtU(p.unbilled))) : null,
    p.pay ? h('small', { className: p.pay === 'late' || p.pay === 'after' ? 'bad' : '' }, PAY[p.pay](p)) : null,
    p.remaining > 0 && !p.confirmed ? h('small', null, 'ยอดบิลคิดจากรายการที่จด ใส่ยอดตามใบแจ้งหนี้ได้ที่หน้ากระเป๋า') : null,
  ]).flat());
}

function insightCard() {
  const found = Store.insights(state, today());
  if (!found.ready) return card('รูปแบบการใช้ 30 วัน', h('small', null, `ยังเก็บข้อมูลอยู่: ${found.have} จาก 30 วัน`));
  const tips = Store.advice(found);
  const text = h('textarea', { rows: '8', readonly: '' });
  text.value = Store.report(found);
  const copy = h('button', {
    onclick: async () => {
      try { await navigator.clipboard.writeText(text.value); copy.textContent = 'คัดลอกแล้ว'; }
      catch (e) { text.select(); toast('คัดลอกอัตโนมัติไม่ได้ ให้กดค้างที่ข้อความแล้วคัดลอกเอง', { bad: true }); }
    },
  }, 'คัดลอกยอดสรุป');
  return card('รูปแบบการใช้ 30 วัน',
    tips.length ? h('ul', null, tips.map((t) => h('li', null, t))) : h('p', null, 'ยังไม่พบจุดที่น่าเตือนตามกฎที่ตั้งไว้'),
    h('small', null, 'ถ้าอยากให้วิเคราะห์ลึกกว่านี้ ตรวจข้อความด้านล่างก่อน แล้วคัดลอกไปวางในแชตกับ Claude ข้อความไม่มีชื่อร้านหรือชื่อรายการ แต่มียอดเงินและชื่อหมวดของคุณ'),
    text, h('div', { className: 'row' }, copy));
}

function plannerCard() {
  const found = Store.planner(state, today());
  if (!state.wallets.some((w) => w.card)) return null;
  if (!found.ready) return card('ตัวช่วยเรื่องผ่อน', h('small', null, found.reason));
  const price = h('input', { inputmode: 'decimal', placeholder: 'ราคาของที่จะซื้อ' });
  const rate = h('input', { inputmode: 'decimal', value: '0.74' });
  const which = h('div');
  const buy = h('p');
  // สิ่งที่ผู้ใช้แตะเลือก: จำนวนเดือน และรายการที่จะเปลี่ยนเป็นผ่อน ยังไม่เลือกปุ่มบันทึกจะกดไม่ได้
  let chosen = null;
  const selected = new Set();
  const room = (n) => (n < 0 ? `รอบหน้ายังขาด ${baht(-n)}\u00a0บาท` : `รอบหน้ามีช่องว่างให้ใช้จ่ายได้ ${baht(n)}\u00a0บาท`);
  const convert = (items, months, percent) => {
    const olds = items.map((item) => state.tx.find((t) => t.id === item.id));
    const lines = olds.map((old) => `${old.note || catName(old.cat)} ${baht(old.amount)} บาท เดือนละ ${baht(Store.installment(old.amount, months, percent).amount)}`);
    if (!confirm(`เปลี่ยนเป็นผ่อน ${months} เดือน\n${lines.join('\n')}\nกดตกลงเมื่อธนาคารอนุมัติให้ผ่อนแล้ว`)) return;
    const before = { tx: [...state.tx], recurring: [...state.recurring] };
    for (const old of olds) Store.toInstallment(state, old, { price: old.amount, months, no: 1, rate: percent }, old.date, old.note || catName(old.cat), today());
    save();
    toast(`ตั้งผ่อน ${olds.length} รายการ ${months} เดือนแล้ว`, { undo: () => { Object.assign(state, before); save(); render(); } });
    render();
  };
  const sync = () => {
    const percent = Number(rate.value || 0);
    if (!(percent >= 0 && percent < 10)) {
      which.textContent = 'ใส่ดอกเบี้ยต่อเดือนให้ถูกต้อง';
      buy.textContent = '';
      return;
    }
    if (found.free < 0) {
      const { options, best } = Store.compareTerms(found.items, -found.free, percent);
      const shown = options.find((o) => o.months === chosen) || best;
      const marked = shown ? shown.picked.filter((t) => selected.has(t.id)) : [];
      const after = Store.round(found.free + marked.reduce((sum, t) => sum + t.amount - t.monthly, 0));
      which.replaceChildren(
        ...(best ? [
          h('h2', null, `แนะนำ ผ่อน ${best.months} เดือน`),
          h('small', null, best.short ? `ยังขาดอีก ${baht(best.short)} บาท ต้องลดรายจ่ายอื่นด้วย` : 'พอส่วนที่ขาด และเสียดอกเบี้ยน้อยที่สุด'),
          ...shown.picked.map((t) => h('button', {
            type: 'button', className: selected.has(t.id) ? 'plan-item on' : 'plan-item', 'aria-pressed': String(selected.has(t.id)),
            onclick: () => { chosen = shown.months; if (!selected.delete(t.id)) selected.add(t.id); sync(); },
          },
          h('span', null, t.note || catName(t.cat), h('small', null, thai(t.date))), h('b', null, `${baht(t.amount)} บาท`),
          h('small', { className: 'tap' }, selected.has(t.id) ? '✓ เลือกแล้ว' : 'แตะเพื่อเลือก'))),
          h('small', null, 'แตะจำนวนเดือน'),
          ...options.map((o) => h('button', {
            type: 'button', className: o.months === chosen ? 'plan-term on' : 'plan-term', 'aria-pressed': String(o.months === chosen),
            // แตะจำนวนเดือน เลือกรายการที่แนะนำของแบบนั้นให้ครบ
            onclick: () => { chosen = o.months; selected.clear(); for (const t of o.picked) selected.add(t.id); sync(); },
          },
          h('span', null, `${o.months} เดือน${o === best ? ' (แนะนำ)' : ''}`,
            h('small', null, `ดอกเบี้ยรวม ${baht(o.interest)}`), h('small', null, room(Store.round(found.free + o.relief)))),
          h('b', null, `${baht(o.monthly)} บาท/เดือน`))),
          marked.length ? h('small', null, `เลือก ${marked.length} รายการ ผ่อน ${shown.months} เดือน · ${room(after)}`) : null,
          Object.assign(h('button', { type: 'button', className: 'plan-save', onclick: () => convert(marked, shown.months, percent) }, 'บันทึกเป็นผ่อนชำระ'), { disabled: !marked.length }),
        ] : [h('small', null, 'ไม่มีรายการบัตรที่ยังเปลี่ยนเป็นผ่อนได้ ต้องลดรายจ่าย')]));
    }
    const value = toAmount(price.value);
    if (!value) { buy.textContent = ''; return; }
    const j = Store.judgeTerms(found, value, percent);
    buy.className = j.choice === 'no' ? 'bad' : 'good';
    buy.textContent = {
      full: `จ่ายเต็มได้${j.interest ? ' ไม่ต้องผ่อน ไม่เสียดอกเบี้ย' : ''}`,
      split: `จ่ายเต็มไม่ไหว แนะนำผ่อน ${j.months} เดือน เดือนละ ${baht(j.monthly)} บาท ดอกเบี้ยรวม ${baht(j.interest)} บาท`,
      no: 'ยังไม่ควรซื้อ',
    }[j.choice];
  };
  for (const el of [price, rate]) el.oninput = sync;
  sync();
  return card('ตัวช่วยเรื่องผ่อน',
    h('p', { className: found.free < 0 ? 'bad next-money' : 'good next-money' },
      found.free < 0 ? `เงินรอบหน้าจะขาดราว ${baht(-found.free)}\u00a0บาท`
        : found.free > 0 ? `เงินรอบหน้าจะเหลือราว ${baht(found.free)}\u00a0บาท` : 'เงินรอบหน้าจะพอดี ไม่เหลือและไม่ขาด'),
    h('small', null, `คิดจากรายรับรอบนี้ ${baht(found.income)} หักบัตรที่รูดแล้ว ${baht(found.booked)} รายการประจำ ${baht(found.fixed)} และค่าใช้จ่ายสด ${baht(found.living)} (${found.source === 'records' ? 'จากที่จดจริง' : 'ประมาณจากงบ'})`),
    found.free < 0 && found.deadline ? h('p', { className: 'bad deadline' }, found.deadline.days > 0
      ? `หมายเหตุ: ถ้าจะผ่อน ต้องขอธนาคารก่อนวันที่ ${thai(found.deadline.date)} (เหลืออีก ${found.deadline.days}\u00a0วัน รวมวันนี้) ไม่เช่นนั้นต้องหาเงินมาโปะ ${baht(-found.free)}\u00a0บาท เพื่อจ่ายบัตรเต็มจำนวน`
      : `หมายเหตุ: วันนี้ตัดยอดแล้ว ขอผ่อนรอบนี้ไม่ทัน ต้องหาเงินมาโปะ ${baht(-found.free)}\u00a0บาท เพื่อจ่ายบัตรเต็มจำนวน`) : null,
    found.free < 0 ? [field('ดอกเบี้ยผ่อนต่อเดือน (%)', rate), which] : null,
    h('h2', null, 'กำลังจะซื้อของใหม่'), field('ราคา', price), buy);
}

// รายจ่ายที่จะถึง: แยกจากที่จ่ายแล้ว และบอกยอดรวมทั้งช่วง
function upcomingCard(range) {
  const u = Store.upcomingList(state, today(), range);
  const rows = u.items.map((x) => h('div', { className: 'row' },
    h('span', null, x.name || 'ไม่มีชื่อรายการ', h('small', null, `${thai(x.date)}${x.save ? ' · โอนเข้าเงินออม ไม่นับในงบ' : ''}`)),
    h('span', null, bahtU(x.amount))));
  return card('รายจ่ายที่จะถึง',
    rows.length ? rows : h('small', null, `ไม่มีรายจ่ายที่จะถึงก่อน ${thai(u.end)}`),
    h('div', { className: 'row' }, 'จ่ายแล้ว', h('b', null, bahtU(u.paid))),
    h('div', { className: 'row' }, 'จะถึง', h('b', null, bahtU(u.coming))),
    h('div', { className: 'row' }, `รวมทั้งช่วง (ถึง ${thai(u.end)})`, h('b', null, bahtU(u.total))),
    u.saving ? h('small', null, `เงินออมที่จะโอนอีก ${baht(u.saving)} บาท ไม่รวมในยอดนี้`) : null);
}

function overview() {
  const now = today();
  const cycleRange = Store.cycle(state.paydays, now);
  const range = Store.period(state, now, periodMode);
  // งบตั้งไว้ต่อรอบเงินเดือน ถ้าเดือนปฏิทินไม่ตรงกับรอบ จะไม่เทียบกับงบ
  const withBudget = range.start === cycleRange.start && range.end === cycleRange.end;
  const s = Store.summary(state, now, range);
  const pick = (mode, label) => h('button', {
    className: 'soft' + (periodMode === mode ? ' on' : ''), 'aria-pressed': String(periodMode === mode),
    onclick: () => { periodMode = mode; localStorage.setItem(PERIOD_KEY, mode); render(); },
  }, label);
  const cats = s.cats.filter((c) => c.used).sort((a, b) => b.used - a.used)
    .map((c) => h('div', { className: 'row' }, h('span', null, c.name), h('span', null, bahtU(c.used))));
  const budget = withBudget && s.budget;
  return [
    h('div', { className: 'chips period' }, pick('cycle', 'ตามรอบเงินเดือน'), pick('month', 'ตามเดือนปฏิทิน')),
    card(periodMode === 'month' ? 'เดือนนี้' : 'รอบนี้',
      h('small', null, `${thai(range.start)} ถึง ${thai(range.end)}`),
      h('div', { className: 'row' }, 'ใช้ไปแล้ว', h('b', null, bahtU(s.spent))),
      withBudget ? h('div', { className: 'row' }, 'งบรอบนี้', h('b', null, bahtU(s.budget))) : null,
      budget ? h('div', { className: 'bar' }, h('i', { className: s.spent > s.budget ? 'over' : '', style: `width:${Math.min(100, (s.spent / s.budget) * 100)}%` })) : null,
      h('div', { className: 'row' }, periodMode === 'month' ? 'คาดว่าสิ้นเดือนใช้รวม' : 'คาดว่าสิ้นรอบใช้รวม', h('b', { className: budget && s.forecast > s.budget ? 'bad' : '' }, bahtU(s.forecast))),
      budget ? h('div', { className: 'row' }, 'ตัวเลขใช้ได้ของวันนี้', h('b', { className: s.quota < 0 ? 'bad' : '' }, bahtU(Store.allowance(state, today()).quota))) : null,
      withBudget && s.overIncome ? h('div', { className: 'bad' }, overText(s)) : null,
      withBudget ? null : h('small', null, 'งบตั้งไว้ต่อรอบเงินเดือน สลับเป็น "ตามรอบเงินเดือน" เพื่อเทียบกับงบ'),
      h('small', null, 'ยอดคาดการณ์คิดจากค่าเฉลี่ยต่อวันที่ใช้มา รวมรายการที่เกิดซ้ำ ช่วงต้นรอบอาจคลาดมาก')),
    upcomingCard(range),
    plannerCard(),
    insightCard(),
    card('ใช้ไปกับอะไร', cats.length ? cats : h('small', null, 'ยังไม่มีข้อมูล')),
  ];
}

let planEditing = null;
// วันที่ที่เลือกในปฏิทินตอนกดปุ่ม + ใช้กับรายการเดียว ทางเข้าอื่นเริ่มที่วันปัจจุบัน
let addDate = '';
const openGroups = new Set();

function itemRow(title, detail, amount, edit, remove) {
  return h('div', { className: 'item' },
    h('div', { className: 'row' }, h('div', null, title, h('small', null, detail)), h('b', null, amount)),
    h('div', { className: 'row item-actions' },
      h('button', { className: 'soft', onclick: edit }, 'แก้ไข'),
      h('button', { className: 'danger', onclick: remove }, 'ลบ')));
}

function txItem(t) {
  const detail = `${thai(t.date)} · ${t.type === 'move' ? `${catName(t.cat)} จาก ${walletName(t.wallet)} ไป ${walletName(t.to)}` : walletName(t.wallet)}`;
  const amount = `${{ in: '+', out: '−', move: '⇄ ' }[t.type]}${baht(t.amount)}`;
  return itemRow(t.note || catName(t.cat), detail, amount,
    () => { editFrom = 'items'; editing = t.id; go('add'); },
    () => {
      if (!confirm(`ลบ "${t.note || catName(t.cat)}" ${baht(t.amount)} บาท?`)) return;
      const i = state.tx.indexOf(t);
      state.tx.splice(i, 1);
      save();
      render();
      toast('ลบรายการแล้ว', { undo: () => { state.tx.splice(Math.min(i, state.tx.length), 0, t); save(); render(); } });
    });
}

function planItem(r, date, amount) {
  const detail = `${thai(date)} · ยังไม่ถึงกำหนด${r.months ? ` · ผ่อน ${r.months} เดือน` : ' · ทุกเดือน'} · ${walletName(r.wallet)}`;
  return itemRow(r.name, detail, baht(amount),
    () => { planEditing = r.id; render(); window.scrollTo(0, 0); },
    () => {
      if (!confirm(`เลิกรายการ "${r.name}" ทั้งหมด? งวดต่อจากนี้ทุกงวดจะไม่ถูกบันทึก รายการที่ลงไปแล้วยังอยู่`)) return;
      const i = state.recurring.indexOf(r);
      state.recurring.splice(i, 1);
      save();
      render();
      toast('เลิกรายการแล้ว', { undo: () => { state.recurring.splice(Math.min(i, state.recurring.length), 0, r); save(); render(); } });
    });
}

function planForm(r) {
  const text = (value, extra) => h('input', { value: String(value), ...extra });
  const number = (value) => text(value, { inputmode: 'decimal' });
  const name = text(r.name);
  const next = h('input', { type: 'date', value: r.next });
  const wallet = select(state.wallets, r.wallet);
  const cat = r.type === 'out' ? select(state.cats, r.cat) : null;
  const close = () => { planEditing = null; render(); };
  let price, months, no, fee, scope, amount, preview, oldFee;
  if (r.months) {
    oldFee = Store.planOf(r).nextInterest;
    price = number(r.price);
    months = number(r.months);
    no = number(r.no);
    fee = number(oldFee);
    scope = select([{ id: 'all', name: 'ทุกงวดที่เหลือ' }, { id: 'next', name: 'งวดถัดไปงวดเดียว' }], r.nextFee === undefined ? 'all' : 'next');
    preview = h('div', { className: 'next-money' });
    const show = () => {
      const p = toAmount(price.value), m = Number(months.value), f = Number(fee.value);
      preview.textContent = p && m > 0 && f >= 0 ? `งวดถัดไป ${baht(Store.round(Store.round(p / m) + f))} บาท` : '';
    };
    for (const el of [price, months, fee]) el.addEventListener('input', show);
    show();
  } else amount = number(r.amount);
  const submit = () => {
    if (!next.value || next.value <= today()) return showError(next, 'เลือกวันหลังจากวันนี้');
    const v = { name: name.value.trim() || r.name, next: next.value, wallet: wallet.value, ...(cat && { cat: cat.value }) };
    if (r.months) {
      v.price = toAmount(price.value);
      v.months = Number(months.value);
      v.no = Number(no.value);
      const f = Number(fee.value);
      if (!v.price) return showError(price, 'ใส่ราคาเต็ม');
      if (!Number.isInteger(v.months) || v.months < 1) return showError(months, 'ใส่จำนวนเดือน');
      if (!Number.isInteger(v.no) || v.no < 1 || v.no > v.months) return showError(no, `ใส่งวด 1 ถึง ${v.months}`);
      if (fee.value.trim() === '' || !(f >= 0)) return showError(fee, 'ใส่ดอกเบี้ยเป็นบาท ถ้าไม่มีใส่ 0');
      // ไม่ได้แตะช่องดอกเบี้ย ให้คิดตามอัตราเดิมต่อไป
      if (f !== oldFee || (scope.value === 'next') !== (r.nextFee !== undefined)) { v.fee = f; v.onlyNext = scope.value === 'next'; }
    } else {
      v.amount = toAmount(amount.value);
      if (!v.amount) return showError(amount, 'ใส่ยอดเงินมากกว่า 0');
    }
    const before = { ...r };
    Store.editPlan(state, r.id, v);
    save();
    close();
    toast('แก้รายการแล้ว', { undo: () => { state.recurring[state.recurring.findIndex((x) => x.id === before.id)] = before; save(); render(); } });
  };
  return card(r.months ? 'แก้รายการผ่อน' : 'แก้รายการประจำ',
    field('รายการ', name),
    r.months
      ? [field('ราคาเต็ม (บาท)', price), field('จำนวนเดือน', months), field('งวดถัดไปคืองวดที่', no),
        field('ดอกเบี้ยต่องวด (บาท) ตามใบแจ้งหนี้', fee), field('ดอกเบี้ยนี้ใช้กับ', scope), preview]
      : field('ยอดเงิน (บาท)', amount),
    field('วันของครั้งถัดไป', next), cat && field('หมวด', cat), field('กระเป๋า', wallet),
    h('div', { className: 'row save-bar' }, h('button', { onclick: submit }, 'บันทึก'), h('button', { className: 'soft', onclick: close }, 'ยกเลิก')));
}

function calendarPage() {
  const now = today();
  const editingPlan = state.recurring.find((r) => r.id === planEditing);
  if (editingPlan) return [planForm(editingPlan)];
  const [y, m] = month.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const from = `${month}-01`;
  const to = `${month}-${String(count).padStart(2, '0')}`;
  // รายการประจำที่จะครบกำหนดในเดือนนี้ แยกตามรายการ เพื่อกดแก้หรือเลิกได้
  const due = state.recurring.flatMap((r) => Store.dueOn({ ...state, recurring: [r] }, now, from, to).map((x) => ({
    ...x, plan: r,
    amount: r.nextFee !== undefined && x.date !== r.next ? Store.round(Store.planOf(r).principal + Store.planOf(r).interest) : x.amount,
  })));
  const cells = Array.from({ length: first }, () => h('span'));
  for (let i = 1; i <= count; i++) {
    const date = `${month}-${String(i).padStart(2, '0')}`;
    const total = state.tx.filter((t) => t.date === date && t.type === 'out').reduce((a, t) => a + t.amount, 0);
    const dueHere = due.filter((x) => x.date === date);
    const dueOut = dueHere.filter((x) => !x.save).reduce((a, x) => a + x.amount, 0);
    const label = total ? h('small', null, baht(Math.round(total)))
      : dueOut ? h('small', { className: 'due' }, baht(Math.round(dueOut)))
        : dueHere.length ? h('small', { className: 'due' }, 'ออม') : null;
    const payday = state.paydays.includes(date) ? h('small', { className: 'pay' }, 'เงินเข้า') : null;
    cells.push(h('button', {
      className: 'soft' + (date === day ? ' on' : '') + (date === now ? ' today' : ''), 'aria-pressed': String(date === day),
      onclick: () => { day = day === date ? '' : date; render(); },
    }, String(i), label, payday, !label && !payday ? h('small', null, ' ') : null));
  }
  const move = (n) => () => { month = Store.addMonth(from, n).slice(0, 7); day = ''; render(); };
  const shown = (date) => (day ? date === day : date >= from && date <= to);
  const groups = new Map();
  const add = (x, date, amount, row, coming) => {
    const [id, name, order] = x.type === 'out' ? [x.cat, catName(x.cat), 0] : x.type === 'in' ? ['income', 'รายรับ', 1] : ['move', 'โอนเงินและเงินออม', 2];
    if (!groups.has(id)) groups.set(id, { id, name, order, total: 0, coming: 0, rows: [] });
    const g = groups.get(id);
    g.total = Store.round(g.total + amount);
    if (coming) g.coming = Store.round(g.coming + amount);
    g.rows.push({ date, row });
  };
  for (const t of state.tx.filter((t) => shown(t.date))) add(t, t.date, t.amount, txItem(t), t.date > now);
  for (const x of due.filter((x) => shown(x.date))) add(x.plan, x.date, x.amount, planItem(x.plan, x.date, x.amount), true);
  const sorted = [...groups.values()].sort((a, b) => a.order - b.order || b.total - a.total);
  return [
    card(null,
      h('div', { className: 'row' }, h('button', { className: 'soft', 'aria-label': 'เดือนก่อน', onclick: move(-1) }, '‹'),
        h('b', null, new Date(y, m - 1, 1).toLocaleDateString('th-TH', { month: 'long', year: 'numeric' })),
        h('button', { className: 'soft', 'aria-label': 'เดือนถัดไป', onclick: move(1) }, '›')),
      h('div', { className: 'row' },
        h('button', { className: 'soft', onclick: () => { month = now.slice(0, 7); day = now; render(); } }, 'วันนี้'),
        day ? h('button', { className: 'soft', onclick: () => { day = ''; render(); } }, 'ดูทั้งเดือน') : null),
      h('div', { className: 'cal' }, ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'].map((d) => h('small', null, d)), cells)),
    h('h2', null, day ? thai(day) : 'รายการทั้งเดือน'),
    day && state.paydays.includes(day) ? h('small', { className: 'pay' }, 'วันเงินเดือนเข้า') : null,
    sorted.length ? sorted.map((g) => {
      // เลือกวันเดียว กางหัวข้อให้เลย
      const box = h('details', { className: 'group', ...((day || openGroups.has(g.id)) && { open: '' }) },
        h('summary', null,
          h('span', null, `${g.name} (${g.rows.length})`, g.coming ? h('small', null, `ในนี้ยังไม่ถึงกำหนด ${baht(g.coming)} บาท`) : null),
          h('b', null, bahtU(g.total))),
        g.rows.sort((a, b) => a.date.localeCompare(b.date)).map((x) => x.row));
      if (!day) box.addEventListener('toggle', () => { if (box.open) openGroups.add(g.id); else openGroups.delete(g.id); });
      return h('section', null, box);
    }) : card(null, h('small', null, 'ไม่มีรายการ')),
    h('div', { className: 'fab-space' }),
    h('button', {
      className: 'fab', 'aria-label': 'จดรายการใหม่',
      onclick: () => { editing = null; addDate = day; go('add', 'entry-quick'); },
    }, '+'),
  ];
}

// หมวดรายรับ: ชุดตั้งต้น บวกที่ผู้ใช้เพิ่มเอง โดยให้ "อื่น ๆ" อยู่ท้ายเสมอ
const incomeSources = () => [...new Set(['เงินเดือน', 'เบี้ยประชุม', 'ค่าล่วงเวลา (โอที)', 'ดอกเบี้ย', 'มีคนให้', ...(state.incomeSources || [])]), 'อื่น ๆ'];

function entryForm() {
  const old = state.tx.find((t) => t.id === editing);
  const type = select([{ id: 'out', name: 'รายจ่าย' }, { id: 'in', name: 'รายรับ' }, ...MOVES], (old?.type === 'move' ? (isMove(old.cat) ? old.cat : 'move') : old?.type) || 'out');
  const amount = h('input', { id: 'entry-amount', inputmode: 'decimal', placeholder: '0', value: old ? String(old.amount) : '' });
  const cat = select(state.cats, old?.cat || 'other');
  // หมวดที่ผู้ใช้เลือกเองแล้ว แอปจะไม่เดาทับ
  let catTouched = Boolean(old);
  cat.addEventListener('change', () => { catTouched = true; });
  const note = h('input', {
    placeholder: 'เช่น ข้าวมันไก่ หรือชื่อร้าน', value: old?.note || '',
    onchange: () => {
      const known = state.shops[note.value.trim()];
      const guess = known?.cat || state.cats.find((c) => c.name === Parse.parseSpoken(note.value).category)?.id;
      if (guess && guess !== 'other' && !catTouched) cat.value = guess;
    },
  });
  // พูดหรือพิมพ์ทีเดียว เช่น "ข้าวมันไก่ 60" แล้วแอปเติมยอด รายการ และหมวดให้
  const quickHint = h('small');
  const quick = old ? null : h('input', {
    id: 'entry-quick', placeholder: 'เช่น ข้าวมันไก่ 60', autocomplete: 'off',
    oninput: () => {
      const text = quick.value.trim();
      if (!text) { quickHint.textContent = 'แตะช่องนี้ แล้วกดไมค์บนแป้นพิมพ์เพื่อพูด หรือพิมพ์เอง'; return; }
      const r = Parse.parseSpoken(text);
      if (r.amount) { amount.value = String(r.amount); amount.dispatchEvent(new Event('input')); }
      note.value = r.name;
      const known = state.shops[r.name.trim()];
      const guess = known?.cat || state.cats.find((c) => c.name === r.category)?.id;
      if (guess && guess !== 'other' && !catTouched) cat.value = guess;
      quickHint.textContent = r.amount
        ? `ได้ ${r.name || 'ไม่มีชื่อรายการ'} ${baht(r.amount)} บาท · ${catName(cat.value)} ตรวจแล้วกดบันทึก`
        : 'ยังไม่พบยอดเงิน ใส่ตัวเลขต่อท้าย เช่น 60';
    },
  });
  quickHint.textContent = 'แตะช่องนี้ แล้วกดไมค์บนแป้นพิมพ์เพื่อพูด หรือพิมพ์เอง';
  const wallet = select(state.wallets, old?.wallet || 'cash');
  const date = h('input', { type: 'date', value: old?.date || addDate || today() });
  // ปุ่ม Reset ในตัวเลือกวันที่ของไอโฟนทำให้ช่องว่าง ให้กลายเป็นวันปัจจุบันแทน
  // ปฏิทินของไอโฟนไม่วาดเดือนใหม่ถ้าเลื่อนไปไกลมาก (เกิน 12 เดือน) กรณีนั้นจึงปิดหน้าต่างให้ เปิดใหม่จะเป็นเดือนปัจจุบัน
  let lastDate = date.value;
  const monthNo = (d) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7));
  const fillDate = () => {
    if (date.value) { lastDate = date.value; return; }
    const far = Boolean(lastDate) && Math.abs(monthNo(lastDate) - monthNo(today())) > 12;
    date.value = lastDate = today();
    date.dispatchEvent(new Event('change'));
    if (far && date.parentNode) {
      const { parentNode, nextSibling } = date;
      date.blur();
      date.remove();
      parentNode.insertBefore(date, nextSibling);
    }
  };
  for (const name of ['input', 'change', 'blur']) date.addEventListener(name, fillDate);
  const dayNote = h('div', { className: 'next-money' });
  const dateToday = h('button', { className: 'soft', type: 'button', onclick: () => { date.value = today(); date.dispatchEvent(new Event('change')); } }, 'วันนี้');
  const to = select(state.wallets, old?.to || 'cash');
  const sources = incomeSources();
  const source = select(sources.map((name) => ({ id: name, name })), old?.source || sources[0]);
  const sourceField = field('หมวดรายรับ (ถ้าเลือกอื่น ๆ พิมพ์บอกช่องถัดไป)', source);
  const catField = field('หมวด', cat);
  const toField = field('ไปกระเป๋า', to);
  const walletField = field('กระเป๋า', wallet);
  const plan = h('input', { type: 'checkbox' });
  const months = h('input', { inputmode: 'numeric', placeholder: 'เช่น 10' });
  const rate = h('input', { inputmode: 'decimal', value: '0' });
  const number = h('input', { inputmode: 'numeric', value: '1' });
  const billed = h('input', { type: 'date', value: old?.date || today() });
  const preview = h('p', { className: 'good' });
  const planFields = h('div', null, field('จำนวนเดือนทั้งหมด', months), field('ดอกเบี้ยต่อเดือน (%) ถ้าไม่มีใส่ 0', rate),
    field('งวดถัดไปคืองวดที่', number), field('วันที่งวดนั้นขึ้นในใบแจ้งหนี้', billed), preview);
  const planBox = h('div', null, h('label', null, plan, old ? ' เปลี่ยนรายการนี้เป็นผ่อนชำระ (แทนการจ่ายเต็ม)' : ' ผ่อนชำระ (ยอดเงินด้านบนคือราคาเต็ม)'), planFields);
  // ช่องที่ใช้ไม่บ่อยพับไว้ หัวข้อบอกค่าที่ตั้งอยู่
  const moreText = h('small');
  const more = h('details', { className: 'more' }, h('summary', null, 'เพิ่มเติม', moreText), walletField, toField, field('วันที่', date), dateToday, planBox);
  const sync = () => {
    catField.hidden = type.value !== 'out';
    sourceField.hidden = type.value !== 'in';
    toField.hidden = !isMove(type.value);
    walletField.firstChild.textContent = isMove(type.value) ? 'จากกระเป๋า' : 'กระเป๋า';
    if (isMove(type.value)) more.open = true;
    const when = date.value === today() ? 'วันนี้' : date.value ? thai(date.value) : 'ยังไม่ใส่วันที่';
    dayNote.hidden = Boolean(old) || !addDate || !date.value || date.value === today();
    dayNote.textContent = dayNote.hidden ? '' : `จะจดลงวันที่ ${thai(date.value)}`;
    moreText.textContent = [isMove(type.value) ? `${walletName(wallet.value)} ไป ${walletName(to.value)}` : walletName(wallet.value), when, plan.checked && !planBox.hidden ? 'ผ่อน' : null].filter(Boolean).join(' · ');
  };
  type.onchange = () => {
    if (isMove(type.value) && !old) { wallet.value = 'bank'; to.value = moveTarget(type.value) || 'cash'; }
    sync();
  };
  for (const el of [wallet, to, date, plan]) el.addEventListener('change', sync);
  const isCard = () => Boolean(state.wallets.find((w) => w.id === wallet.value)?.card);
  const readPlan = () => {
    const price = toAmount(amount.value);
    const [n, k, percent] = [Number(months.value), Number(number.value), Number(rate.value || 0)];
    const ok = price && Number.isInteger(n) && n >= 2 && n <= 120 && Number.isInteger(k) && k >= 1 && k <= n && percent >= 0 && percent < 10 && billed.value;
    return ok ? { price, months: n, no: k, rate: percent } : null;
  };
  const showPlan = () => {
    // รายการที่จดแล้วเปลี่ยนเป็นผ่อนได้เฉพาะรายจ่ายบัตรที่ไม่ใช่รายการเกิดซ้ำ
    planBox.hidden = type.value !== 'out' || Boolean(old && (old.recurring || !isCard()));
    planFields.hidden = !plan.checked;
    const v = readPlan();
    if (!v) { preview.textContent = 'ใส่ราคา จำนวนเดือน และงวดให้ครบ'; return; }
    const x = Store.installment(v.price, v.months, v.rate);
    const lastDate = Store.addMonth(billed.value, v.months - v.no, Number(billed.value.slice(8)));
    preview.textContent = `เดือนละ ${baht(x.amount)} บาท (เงินต้น ${baht(x.principal)} ดอกเบี้ย ${baht(x.interest)}) ดอกเบี้ยรวม ${baht(Store.round(x.interest * v.months))} งวดสุดท้าย ${thai(lastDate)}`;
  };
  for (const el of [plan, amount, months, rate, number, billed]) el.addEventListener('input', showPlan);
  type.addEventListener('change', showPlan);
  wallet.addEventListener('change', showPlan);
  showPlan();
  sync();
  const back = () => { editing = null; go(editFrom); };
  const submit = () => {
    const value = toAmount(amount.value);
    if (!value) return showError(quick && !amount.value ? quick : amount, quick && !amount.value ? 'ใส่ยอดเงิน เช่น ข้าวมันไก่ 60' : 'ใส่ยอดเงินมากกว่า 0');
    if (!date.value) { more.open = true; return showError(date, 'ใส่วันที่'); }
    const move = isMove(type.value);
    if (move && wallet.value === to.value) return showError(to, 'เลือกกระเป๋าต้นทางกับปลายทางให้ต่างกัน');
    if (type.value === 'hold' && !state.wallets.some((w) => w.id === to.value && w.kind === 'save')) return showError(to, 'เลือกกระเป๋าปลายทางเป็นเงินออม');
    if (type.value === 'paycard' && !state.wallets.some((w) => w.id === to.value && (w.card || w.kind === 'card'))) return showError(to, 'เลือกกระเป๋าปลายทางเป็นบัตรเครดิต');
    const t = { type: move ? 'move' : type.value, to: move ? to.value : null, amount: value, cat: move ? type.value : type.value === 'in' ? 'income' : cat.value, note: note.value.trim(), wallet: wallet.value, date: date.value };
    if (t.type === 'in') { t.source = source.value; t.note ||= source.value; }
    if (t.type === 'out' && plan.checked && !planBox.hidden) {
      const v = readPlan();
      if (!v) { more.open = true; return showError(months, 'ใส่จำนวนเดือน งวด และอัตราดอกเบี้ยให้ถูกต้อง'); }
      if (!state.wallets.find((w) => w.id === t.wallet)?.card) { more.open = true; return showError(wallet, 'ผ่อนชำระต้องเลือกกระเป๋าบัตรเครดิตที่บันทึกรอบบัตรแล้ว'); }
      if (t.note) state.shops[t.note] = { cat: t.cat };
      const x = Store.toInstallment(state, old ? Object.assign(old, { cat: t.cat, wallet: t.wallet }) : t, v, billed.value, t.note || catName(t.cat), today());
      save();
      toast(`ตั้งผ่อน ${v.months} เดือนแล้ว เดือนละ ${baht(x.amount)} บาท`);
      editing = null;
      return go('home');
    }
    if (t.note && t.type === 'out') state.shops[t.note] = { cat: t.cat };
    if (old) {
      // แก้รายการเดิม เก็บของเดิมไว้ให้เลิกทำได้
      const before = { ...old };
      Object.assign(old, t);
      if (old.type === 'out' && old.date > today()) old.planned = true;
      save();
      toast(`แก้รายการแล้ว ${baht(value)} บาท`, { undo: () => { state.tx[state.tx.indexOf(old)] = before; save(); render(); } });
      return back();
    }
    // จดใหม่ อยู่หน้าเดิม ล้างฟอร์มพร้อมจดรายการถัดไป
    const added = addTx(t);
    addDate = '';
    toast(`บันทึก ${baht(value)} บาทแล้ว`, { undo: undoAdd(added) });
    go('add', 'entry-quick');
  };
  const remove = () => {
    if (!confirm('ลบรายการนี้?')) return;
    const i = state.tx.indexOf(old);
    state.tx.splice(i, 1);
    save();
    toast('ลบรายการแล้ว', { undo: () => { state.tx.splice(Math.min(i, state.tx.length), 0, old); save(); render(); } });
    back();
  };
  return card(old ? 'แก้รายการ' : 'จดเอง',
    dayNote,
    quick && field('พูดหรือพิมพ์ทีเดียว', quick), quick && quickHint,
    field('ประเภท', type), field('ยอดเงิน (บาท)', amount), sourceField, field('รายการ', note), catField,
    more,
    h('div', { className: 'row save-bar' },
      h('button', { onclick: submit }, 'บันทึก'),
      old && h('button', { className: 'soft', type: 'button', onclick: back }, 'ยกเลิก'),
      old && h('button', { className: 'danger', type: 'button', onclick: remove }, 'ลบ')));
}

async function readSlips(files) {
  const list = [...files];
  for (let i = 0; i < list.length; i++) {
    reading = `กำลังอ่านใบที่ ${i + 1} จาก ${list.length}`;
    if (tab === 'add') render();
    const draft = { url: URL.createObjectURL(list[i]), amount: '', date: today(), type: 'out', cat: '', wallet: 'bank', to: 'cash', note: '', payee: '', warn: '' };
    try {
      const text = await readWithModel(await toPixels(list[i]));
      const slip = Parse.parseSlip(text);
      draft.payee = Store.payee(text);
      const known = draft.payee ? state.shops[draft.payee] : null;
      if (slip.amount) draft.amount = String(slip.amount);
      else draft.warn = 'อ่านยอดไม่ได้ ใส่เอง';
      if (slip.date) draft.date = slip.date;
      else draft.warn += ' อ่านวันที่ไม่ได้ ตรวจวันที่';
      draft.cat = known?.cat || '';
      draft.note = known?.note || draft.payee;
      draft.read = { amount: slip.amount ? String(slip.amount) : '', date: slip.date || '' };
    } catch (e) {
      draft.warn = 'อ่านภาพไม่สำเร็จ ใส่เอง: ' + e.message;
      draft.read = { amount: '', date: '', failed: true };
    }
    drafts.push(draft);
  }
  reading = '';
  if (tab === 'add') render();
}

function drop(draft) {
  URL.revokeObjectURL(draft.url);
  drafts = drafts.filter((d) => d !== draft);
  render();
}

function slipCard(draft) {
  const dup = h('div', { className: 'bad' }, 'อาจซ้ำ: จดยอดนี้ของวันนี้ไว้แล้ว ตรวจก่อนบันทึก');
  const catField = h('div');
  const toField = h('div');
  const sync = () => {
    dup.hidden = !Store.isDuplicate(state, toAmount(draft.amount), draft.date);
    catField.hidden = draft.type !== 'out';
    toField.hidden = !isMove(draft.type);
  };
  const bind = (key, el) => { el.oninput = () => { draft[key] = el.value; sync(); }; return el; };
  const catSelect = bind('cat', select([{ id: '', name: 'เลือกก่อนบันทึก' }, ...state.cats], draft.cat));
  catField.append(field('ใช้กับอะไร', catSelect));
  const amountInput = bind('amount', h('input', { inputmode: 'decimal', value: draft.amount }));
  const dateInput = bind('date', h('input', { type: 'date', value: draft.date }));
  const target = select(state.wallets, draft.to);
  toField.append(field('ไปกระเป๋า', bind('to', target)));
  const typeSelect = bind('type', select([{ id: 'out', name: 'รายจ่าย' }, ...MOVES], draft.type));
  typeSelect.addEventListener('input', () => { if (isMove(typeSelect.value)) { target.value = moveTarget(typeSelect.value) || 'cash'; draft.to = target.value; } });
  sync();
  return card(null,
    h('img', { src: draft.url, className: 'slip', alt: 'สลิป' }),
    draft.warn && h('div', { className: 'bad' }, draft.warn),
    dup,
    field('ประเภท', typeSelect),
    field('ยอดเงิน (ตรวจกับภาพ)', amountInput),
    field('วันที่', dateInput),
    field('รายการ', bind('note', h('input', { value: draft.note }))),
    catField,
    field('จากกระเป๋า', bind('wallet', select(state.wallets, draft.wallet))),
    toField,
    h('div', { className: 'row' },
      h('button', {
        onclick: () => {
          const value = toAmount(draft.amount);
          if (!value) return showError(amountInput, 'ใส่ยอดเงินมากกว่า 0');
          if (!draft.date) return showError(dateInput, 'ใส่วันที่');
          const note = draft.note.trim();
          const move = isMove(draft.type);
          if (draft.type === 'hold' && !state.wallets.some((w) => w.id === draft.to && w.kind === 'save')) return showError(target, 'เลือกกระเป๋าปลายทางเป็นเงินออม');
          if (draft.type === 'paycard' && !state.wallets.some((w) => w.id === draft.to && (w.card || w.kind === 'card'))) return showError(target, 'เลือกกระเป๋าปลายทางเป็นบัตรเครดิต');
          if (!move && !draft.cat) return showError(catSelect, 'เลือกว่าใช้กับอะไรก่อนบันทึก');
          if (move && draft.wallet === draft.to) return showError(target, 'เลือกกระเป๋าต้นทางกับปลายทางให้ต่างกัน');
          if (Store.isDuplicate(state, value, draft.date) && !confirm('มีรายการยอดและวันที่นี้แล้ว บันทึกซ้ำหรือไม่')) return;
          if (!move) {
            if (draft.payee) {
              state.shops[draft.payee] = { cat: draft.cat, note };
              // ใบอื่นของร้านเดียวกันที่ยังไม่ได้เลือก ใช้หมวดเดียวกัน
              drafts.forEach((d) => { if (d.payee === draft.payee && !d.cat) d.cat = draft.cat; });
            }
            if (note) state.shops[note] = { cat: draft.cat };
          }
          Store.logSlip(state, today(), draft.read, { amount: value, date: draft.date });
          const added = addTx({ date: draft.date, amount: value, type: move ? 'move' : draft.type, to: move ? draft.to : null, cat: move ? draft.type : draft.cat, wallet: draft.wallet, note });
          toast(`บันทึกสลิป ${baht(value)} บาทแล้ว`, { undo: undoAdd(added) });
          drop(draft);
        },
      }, 'ตรวจแล้ว บันทึก'),
      h('button', { className: 'danger', onclick: () => drop(draft) }, 'ทิ้ง')));
}

function add() {
  if (editing) return [entryForm()];
  const picker = h('input', { type: 'file', accept: 'image/*', multiple: '', onchange: (e) => readSlips(e.target.files) });
  if (reading) picker.disabled = true;
  // จดเองอยู่บนสุด สลิปอยู่ถัดลงมา ใบที่อ่านแล้วแสดงใต้ปุ่มเลือกสลิป
  return [
    entryForm(),
    card('จากสลิป', reading ? h('p', null, reading) : filePicker('เลือกสลิป (หลายใบได้)', picker),
      h('small', null, 'อ่านในเครื่อง ครั้งแรกโหลดตัวอ่านประมาณ 20 เมกะไบต์ ต้องกดตรวจแล้วบันทึกทีละใบ')),
    ...drafts.map(slipCard),
  ];
}

function wallets() {
  const name = h('input', { placeholder: 'ชื่อกระเป๋าใหม่' });
  const kind = select([{ id: '', name: 'เลือกประเภท' }, { id: 'bank', name: 'บัญชีธนาคาร' }, { id: 'card', name: 'บัตรเครดิต' }], '');
  const total = state.wallets.reduce((t, w) => t + Store.balance(state, w), 0);
  return [
    card('รวมทุกกระเป๋า', bigMoney(Store.round(total), total < 0 ? 'bad' : '')),
    ...state.wallets.map((w, i) => card(w.name,
      bigMoney(Store.balance(state, w), Store.balance(state, w) < 0 ? 'bad' : ''),
      field('ยอดจริงตอนนี้ (ถ้าเป็นหนี้ กดปุ่ม ± ให้ติดลบ)', signed(h('input', {
        id: i === 0 ? 'wallet-first' : `wallet-${w.id}`,
        value: String(Store.balance(state, w)),
        onchange: (e) => {
          const actual = Number(e.target.value.replace(/,/g, ''));
          if (!e.target.value.trim() || !Number.isFinite(actual)) return rerender();
          // ปรับยอดตั้งต้นให้ยอดคงเหลือเท่ากับยอดจริง รายการที่จดไว้แล้วจึงไม่ถูกหักซ้ำ
          w.opening = Store.round(actual - (Store.balance(state, w) - w.opening));
          save();
          rerender();
        },
      }))),
      w.kind === 'save' && Store.parked(state, today()) ? h('small', null, `ในนี้เป็นเงินพักจ่ายบัตร ${baht(Store.parked(state, today()))} บาท`) : null,
      cardSettings(w),
      h('details', null, h('summary', null, 'แก้ชื่อกระเป๋า'), field('ชื่อใหม่ (พิมพ์แล้วแตะที่ว่าง)', h('input', {
        value: w.name,
        onchange: (e) => { if (e.target.value.trim()) { w.name = e.target.value.trim(); save(); } rerender(); },
      }))),
      !['cash', 'bank'].includes(w.id) && w.kind !== 'save' && !state.tx.some((t) => t.wallet === w.id || t.to === w.id) && h('button', {
        className: 'danger', onclick: () => { state.wallets = state.wallets.filter((x) => x !== w); save(); render(); },
      }, 'ลบกระเป๋า'))),
    card('เพิ่มกระเป๋า', field('ประเภท', kind), field('ชื่อกระเป๋า', name), h('div', { className: 'row' }, h('button', {
      onclick: () => {
        if (!kind.value) return showError(kind, 'เลือกประเภทก่อน');
        if (!name.value.trim()) return showError(name, 'พิมพ์ชื่อกระเป๋าก่อน');
        state.wallets.push({ id: Store.newId(), name: name.value.trim(), kind: kind.value, opening: 0 });
        save();
        render();
      },
    }, 'เพิ่ม'))),
  ];
}

function itemForm(withDay) {
  const name = h('input', { id: withDay ? 'recurring-name' : 'quick-name', placeholder: withDay ? 'เช่น ค่าเน็ต' : 'เช่น ค่าข้าว' });
  const amount = h('input', { inputmode: 'decimal' });
  const cat = select(state.cats, 'other');
  const saveWallet = state.wallets.find((w) => w.kind === 'save');
  const wallet = select(state.wallets.filter((w) => w !== saveWallet || !withDay), withDay ? 'bank' : 'cash');
  const date = h('input', { type: 'date', value: today() });
  // รายการเกิดซ้ำเป็นเงินออมได้ = โอนเข้ากระเป๋าเงินออม ไม่หักงบ
  const kind = withDay && saveWallet ? select([{ id: 'out', name: 'รายจ่าย' }, { id: 'save', name: 'เงินออม (โอนเข้ากระเป๋าเงินออม ไม่หักงบ)' }], 'out', {
    onchange: () => { catField.hidden = kind.value === 'save'; },
  }) : null;
  const catField = field('หมวด', cat);
  return [field('ชื่อ', name), field('ยอดเงิน', amount), kind && field('ประเภท', kind), catField, field(kind ? 'จากกระเป๋า' : 'กระเป๋า', wallet),
    withDay ? field('ครบกำหนดครั้งถัดไป (จากนั้นลงให้ทุกเดือน)', date) : null,
    h('button', {
      onclick: () => {
        const value = toAmount(amount.value);
        if (!name.value.trim()) return showError(name, 'ใส่ชื่อก่อน');
        if (!value) return showError(amount, 'ใส่ยอดเงินมากกว่า 0');
        if (withDay && !date.value) return showError(date, 'ใส่วันที่');
        const item = { id: Store.newId(), name: name.value.trim(), amount: value, cat: cat.value, wallet: wallet.value };
        if (withDay) {
          const saving = kind?.value === 'save' ? { type: 'move', cat: 'save', to: saveWallet.id } : { type: 'out' };
          state.recurring.push({ ...item, ...saving, next: date.value, day: Number(date.value.slice(8)) });
          Store.postRecurring(state, today());
        } else state.quick.push(item);
        save();
        render();
      },
    }, 'เพิ่ม')];
}

const removable = (key, label) => state[key].map((item) => h('div', { className: 'row' }, h('span', null, label(item)),
  h('button', { className: 'danger', onclick: () => { if (confirm(`ลบ ${item.name}?`)) { state[key] = state[key].filter((x) => x !== item); save(); render(); } } }, 'ลบ')));

async function backup() {
  const file = new File([JSON.stringify(state)], `money-backup-${today()}.json`, { type: 'application/json' });
  const done = () => { localStorage.setItem(BACKUP_KEY, today()); toast('สำรองข้อมูลแล้ว เก็บไฟล์ไว้ในที่ส่วนตัว'); render(); };
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); done(); } catch (e) { if (e.name !== 'AbortError') toast('สำรองไม่สำเร็จ: ' + e.message, { bad: true }); }
    return;
  }
  h('a', { href: URL.createObjectURL(file), download: file.name }).click();
  done();
}

function proposalCard() {
  const s = Store.summary(state, today());
  const incomeHint = s.income ? overText(s) : 'ยังไม่ได้จดรายรับของรอบนี้ จึงยังเตือนเรื่องงบเกินรายรับไม่ได้';
  const hint = incomeHint ? h('div', { className: s.overIncome ? 'bad' : '' }, incomeHint) : null;
  if (!proposal) {
    return card('เสนองบจากการใช้จริง', hint, h('button', {
      onclick: () => {
        const found = Store.suggestBudgets(state, today());
        if (!found.ready) return toast(`ต้องจดรายจ่ายอย่างน้อย 14 วันก่อน ตอนนี้มี ${found.have} วัน`, { bad: true });
        if (!Object.keys(found.amounts).length) return toast('ยังไม่มีรายจ่ายพอให้เสนองบ', { bad: true });
        proposal = found;
        render();
      },
    }, 'ดูงบที่แนะนำ'));
  }
  const average = Store.round(Object.values(proposal.amounts).reduce((a, b) => a + b, 0));
  const capped = proposal.usable !== null && average > proposal.usable;
  const suggested = capped ? proposal.usable : average;
  const amount = h('input', { inputmode: 'decimal', 'aria-label': 'งบที่แนะนำ', value: String(suggested) });
  const warn = h('div', { className: 'bad' });
  const sync = () => {
    const budget = toAmount(amount.value) || 0;
    warn.textContent = proposal.usable !== null && budget > proposal.usable ? `เกินเงินที่มีของรอบนี้ ${baht(Store.round(budget - proposal.usable))} บาท` : '';
  };
  amount.oninput = sync;
  sync();
  return card('งบที่แนะนำ',
    h('small', null, proposal.cycles ? `เฉลี่ยจาก ${proposal.cycles} รอบที่จดครบ` : `ประมาณจากข้อมูล ${proposal.have} วัน ยังคลาดได้มาก โดยเฉพาะถ้ามีของชิ้นใหญ่`),
    capped ? h('div', { className: 'bad' }, `ที่ผ่านมาใช้ราว ${baht(average)} บาทต่อรอบ แต่รอบนี้มีเงิน ${baht(proposal.usable)} บาท จึงเสนอเท่าที่มี ต้องใช้น้อยลง ${baht(Store.round(average - proposal.usable))} บาท`) : null,
    field(`งบรอบนี้ (งบเดิม ${baht(s.budget)})`, amount), warn,
    h('div', { className: 'row' }, h('button', {
      onclick: () => {
        const value = toAmount(amount.value);
        if (!value) return showError(amount, 'ใส่ยอดงบก่อน');
        editBudget(value);
        toast(`ตั้งงบรอบนี้ ${baht(value)} บาทแล้ว`);
        proposal = null;
        render();
      },
    }, 'ยืนยันใช้งบนี้'), h('button', { className: 'soft', onclick: () => { proposal = null; render(); } }, 'ยกเลิก')));
}

function slipLogCard() {
  if (!state.ocrCount) return null;
  const text = h('textarea', { rows: '6', readonly: '' });
  text.value = Store.slipReport(state);
  const copy = h('button', {
    onclick: async () => {
      try { await navigator.clipboard.writeText(text.value); copy.textContent = 'คัดลอกแล้ว'; }
      catch (e) { text.select(); toast('คัดลอกอัตโนมัติไม่ได้ ให้กดค้างที่ข้อความแล้วคัดลอกเอง', { bad: true }); }
    },
  }, 'คัดลอกบันทึก');
  return card('บันทึกการอ่านสลิป',
    h('small', null, 'มีเฉพาะยอดเงินและวันที่ ไม่มีภาพหรือชื่อ คัดลอกไปวางในแชตกับ Claude เพื่อปรับปรุงตัวอ่าน'),
    text, h('div', { className: 'row' }, copy));
}

function settings() {
  const dates = h('textarea', { id: 'paydays', rows: '3', placeholder: '24/1/2573 22/2/2573 ...' });
  const last = localStorage.getItem(BACKUP_KEY);
  const newCat = h('input', { placeholder: 'ชื่อหมวดใหม่' });
  const newSource = h('input', { placeholder: 'ชื่อหมวดรายรับใหม่' });
  return [
    card('วันเงินเดือนเข้า',
      state.paydays.length ? h('div', { className: 'chips' }, [...state.paydays].sort().map((d) => h('button', {
        className: 'soft', onclick: () => { if (confirm(`ลบวันที่ ${thai(d)}?`)) { state.paydays = state.paydays.filter((x) => x !== d); save(); render(); } },
      }, thai(d)))) : h('small', null, 'ยังไม่มี'),
      field('วางหรือพิมพ์วัน (ใส่ทีเดียวหลายวันได้) แตะวันด้านบนเพื่อลบ', dates),
      h('button', {
        onclick: () => {
          const found = Store.parseDates(dates.value);
          if (!found.length) return showError(dates, 'ไม่พบวันที่ ตัวอย่าง 24/1/2573');
          state.paydays = [...new Set([...state.paydays, ...found])].sort();
          save();
          toast(`เพิ่มวันเงินเดือนเข้า ${found.length} วันแล้ว`);
          render();
        },
      }, 'เพิ่มวัน')),
    proposalCard(),
    card('งบต่อรอบ',
      field('งบใช้จ่ายทั้งหมดต่อรอบ (รวมเงินสด โอน บัตรเครดิต และงวดผ่อน)', h('input', {
        inputmode: 'decimal', value: Store.summary(state, today()).budget ? String(Store.summary(state, today()).budget) : '',
        onchange: (e) => { editBudget(toAmount(e.target.value) || 0); rerender(); },
      }))),
    card('หมวดรายจ่าย',
      h('small', null, state.cats.map((c) => c.name).join(', ')),
      h('div', { className: 'row', style: 'align-items:flex-end' }, field('ชื่อหมวดใหม่', newCat), h('button', {
        onclick: () => { if (newCat.value.trim()) { state.cats.push({ id: Store.newId(), name: newCat.value.trim(), budget: 0 }); save(); render(); } },
      }, 'เพิ่ม'))),
    card('หมวดรายรับ',
      h('small', null, incomeSources().join(', ')),
      h('div', { className: 'row', style: 'align-items:flex-end' }, field('ชื่อหมวดรายรับใหม่', newSource), h('button', {
        onclick: () => {
          const name = newSource.value.trim();
          if (!name) return;
          if (incomeSources().includes(name)) return showError(newSource, 'มีหมวดนี้แล้ว');
          state.incomeSources = [...(state.incomeSources || []), name];
          save();
          render();
        },
      }, 'เพิ่ม'))),
    card('ปุ่มจดด่วน', removable('quick', (q) => `${q.name} ${baht(q.amount)}`), itemForm(false)),
    card('รายการที่เกิดซ้ำทุกเดือน', removable('recurring', (r) => `${r.name} ${baht(r.amount)}${r.type === 'move' ? ' โอนเข้าเงินออม' : ''} (${r.months ? `งวด ${r.no}/${r.months} สุดท้าย ${thai(Store.addMonth(r.next, r.months - r.no, r.day))} ` : ''}ครั้งถัดไป ${thai(r.next)})`), itemForm(true)),
    card('สำรองและกู้ข้อมูล',
      h('small', null, 'ข้อมูลอยู่ในเครื่องนี้เท่านั้น ควรสำรองเป็นประจำ ไฟล์สำรองมีข้อมูลการเงินของคุณ เก็บในที่ส่วนตัว'),
      h('div', { className: last && daysSince(last) <= 7 ? 'good' : 'bad' }, last ? `สำรองล่าสุด ${thai(last)}` : 'ยังไม่เคยสำรองข้อมูล'),
      h('div', { className: 'row' }, h('button', { onclick: backup }, 'สำรองข้อมูล')),
      h('small', null, 'กู้จากไฟล์สำรอง จะแทนข้อมูลปัจจุบันทั้งหมด'),
      filePicker('เลือกไฟล์สำรอง', h('input', {
        type: 'file', accept: '.json,application/json',
        onchange: async (e) => {
          try {
            const data = Store.restore(await e.target.files[0].text());
            if (!confirm(`แทนข้อมูลปัจจุบันด้วยไฟล์นี้ (${data.tx.length} รายการ)?`)) return;
            state = data;
            loadError = '';
            save();
            toast(`กู้ข้อมูลแล้ว ${data.tx.length} รายการ`);
            render();
          } catch (err) { toast('กู้ไม่สำเร็จ: ' + err.message, { bad: true }); }
        },
      }))),
    slipLogCard(),
  ];
}

const TABS = [['home', 'หน้าหลัก', home], ['overview', 'ภาพรวม', overview], ['add', 'จด', add], ['items', 'ปฏิทิน', calendarPage], ['wallets', 'กระเป๋า', wallets], ['settings', 'ตั้งค่า', settings]];

// วาดหน้าใหม่หลังแก้ตัวเลขในช่อง โดยไม่ทำให้ช่องหรือปุ่มที่ผู้ใช้แตะต่อหายไป
// ถ้าผู้ใช้แตะช่องกรอกถัดไป รอวาดตอนออกจากช่องกรอก แป้นพิมพ์จึงไม่หุบ
// ถ้าแตะปุ่ม รอให้ปุ่มทำงานก่อนแล้วจึงวาด
const FIELD = '#view input, #view select, #view textarea';
let pendingRender = false;
function rerender() {
  pendingRender = true;
  setTimeout(() => {
    if (!pendingRender) return;
    const a = document.activeElement;
    if (a?.matches(FIELD)) return;
    if (a?.matches('#view button, #view summary, #tabs button')) {
      let done = false;
      const finish = () => { if (done) return; done = true; document.removeEventListener('click', after, true); if (pendingRender) render(); };
      const after = () => setTimeout(finish, 0);
      document.addEventListener('click', after, true);
      setTimeout(finish, 800);
      return;
    }
    render();
  }, 0);
}
document.addEventListener('focusout', () => {
  if (!pendingRender) return;
  setTimeout(() => { if (pendingRender && !document.activeElement?.matches(FIELD)) rerender(); }, 0);
});

function render() {
  pendingRender = false;
  const view = document.getElementById('view');
  view.replaceChildren(h('h1', null, TABS.find((t) => t[0] === tab)[1]));
  if (loadError) view.append(card(null, h('div', { className: 'bad' }, 'อ่านข้อมูลเดิมไม่ได้: ' + loadError)));
  view.append(...TABS.find((t) => t[0] === tab)[2]().flat().filter(Boolean));
  // แตะแท็บจด เปิดแป้นตัวเลขที่ช่องยอดเงินทันที
  document.getElementById('tabs').replaceChildren(...TABS.map(([id, name]) => h('button', {
    className: id === tab ? 'on' : '', 'aria-current': id === tab ? 'page' : 'false',
    onclick: () => { editing = null; planEditing = null; addDate = ''; go(id, id === 'add' && !drafts.length ? 'entry-quick' : ''); },
  }, name)));
}
// ไปหน้าที่เลือก ถ้าระบุช่อง จะเลื่อนไปและวางเคอร์เซอร์ที่ช่องนั้น
function go(id, focusId = '') {
  if (id !== 'add') addDate = '';
  tab = id;
  render();
  window.scrollTo(0, 0);
  const el = focusId && document.getElementById(focusId);
  if (el) {
    if (el.getBoundingClientRect().top > window.innerHeight * 0.6) el.scrollIntoView({ block: 'center' });
    el.focus({ preventScroll: true });
  }
}

function refresh() {
  if (!loadError && Store.postRecurring(state, today())) save();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && tab === 'home') { refresh(); render(); } });
// เปิดแอปค้างไว้ข้ามเที่ยงคืน ตัวเลขและตัวนับวันต้องเปลี่ยนเอง
let shownDay = today();
setInterval(() => {
  if (today() !== shownDay && tab === 'home') { shownDay = today(); refresh(); render(); }
}, 30000);
navigator.storage?.persist?.();
refresh();
if (state.totalBudget && !state.budgetCycle) setBudget(state.totalBudget);
render();
