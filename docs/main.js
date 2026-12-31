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
let day = today();
let drafts = [];
let reading = '';
let proposal = null;
let message = '';

function save() {
  if (loadError) return alert('อ่านข้อมูลเดิมไม่ได้ จึงยังไม่บันทึกทับ กรุณากู้จากไฟล์สำรองในหน้าตั้งค่า');
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { alert('บันทึกไม่สำเร็จ: ' + e.message); }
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
const MOVES = [{ id: 'move', name: 'โอนระหว่างกระเป๋า' }, { id: 'paycard', name: 'จ่ายบิลบัตรเครดิต' }, { id: 'save', name: 'เงินออม' }];
const isMove = (id) => MOVES.some((m) => m.id === id);
// ปลายทางที่เลือกให้ก่อน ตามชนิดการโอน
const moveTarget = (id) => (id === 'paycard' ? state.wallets.find((w) => w.card || w.kind === 'card') : id === 'save' ? state.wallets.find((w) => w.kind === 'save') : state.wallets.find((w) => w.id === 'cash'))?.id;
const catName = (id) => state.cats.find((c) => c.id === id)?.name || MOVES.find((m) => m.id === id)?.name || (id === 'income' ? 'รายรับ' : 'ไม่มีหมวด');
const walletName = (id) => state.wallets.find((w) => w.id === id)?.name || '-';
const toAmount = (v) => { const n = Store.round(Number(String(v).replace(/,/g, ''))); return Number.isFinite(n) && n > 0 ? n : null; };

function addTx(t) {
  state.tx.push({ id: Store.newId(), ...t });
  save();
}

function txList(list, empty) {
  if (!list.length) return h('small', null, empty);
  return [...list].sort((a, b) => b.date.localeCompare(a.date)).map((t) => h('div', { className: 'row' },
    h('div', null, t.note || catName(t.cat), h('small', null, `${thai(t.date)} · ${t.type === 'move' ? `${catName(t.cat)} จาก ${walletName(t.wallet)} ไป ${walletName(t.to)}` : catName(t.cat)}`)),
    h('button', { className: 'soft', onclick: () => { editing = t.id; tab = 'add'; render(); } },
      `${{ in: '+', out: '−', move: '⇄ ' }[t.type]}${baht(t.amount)}`)));
}

const overText = (s) => s.overIncome
  ? `งบรวม ${baht(s.budget)} เกินรายรับที่จดในรอบนี้ (${baht(s.income)}) อยู่ ${baht(s.overIncome)} บาท` : '';

const SURVIVAL_TEXT = {
  late: 'เลยวันครบกำหนดบัตรแล้วและยังมียอดค้างในแอป ถ้ายังไม่จ่ายให้จ่ายทันที ถ้าจ่ายแล้วให้จดเป็นรายการโอนเข้าบัตร',
  debt: 'เงินที่มีไม่พอจ่ายบิลบัตรเต็มยอด หยุดรูดบัตรก่อน',
  short: 'จ่ายบิลบัตรแล้ว เงินจะไม่พอรายการประจำก่อนเงินออก ควรงดรายจ่ายที่เลื่อนได้',
  next: 'ยอดรูดที่จองเงินเดือนรอบหน้าไว้ สูงกว่ารายรับที่จดรอบนี้ หยุดรูดบัตรก่อน',
  budget: 'เงินจริงมีน้อยกว่างบที่เหลือ ให้ยึดตัวเลขในแผงนี้แทนงบ',
  ok: 'จ่ายบิลรอบนี้ได้เต็มยอด ถ้าใช้ไม่เกินตัวเลขนี้',
};

function survivalCard() {
  const v = Store.survival(state, today());
  if (!v.ready) return card('อยู่รอดถึงเงินออก', h('small', null, 'ใส่ยอดจริงของเงินสด บัญชี และบัตรเครดิต (ใส่ติดลบ) ที่หน้ากระเป๋าก่อน'));
  const line = (label, value) => h('div', { className: 'row' }, label, h('b', null, baht(value)));
  return card('อยู่รอดถึงเงินออก',
    line('เงินที่มี', v.money),
    line(v.due ? `หักบิลบัตร (จ่ายภายใน ${thai(v.due)})` : 'หักบิลบัตรที่ต้องจ่ายก่อนเงินออก', v.bill),
    line('หักรายการประจำที่จะถึง', v.upcoming),
    v.cardFixed ? line('หักรายการประจำบนบัตรของรอบนี้', v.cardFixed) : null, line('เงินจริงที่เหลือ', v.real),
    v.real > 0 ? h('p', null, `ใช้ได้เฉลี่ยวันละ ${baht(v.perDay)} บาท อีก ${v.daysLeft} วัน`) : null,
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
        if (![c, d].every((n) => Number.isInteger(n) && n >= 1 && n <= 31)) return alert('ใส่วันที่ 1 ถึง 31 ทั้งสองช่อง');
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
      onchange: (e) => { w.card.limit = toAmount(e.target.value) || 0; save(); render(); },
    })),
    h('p', null, `ใบแจ้งหนี้ตัดรอบ ${thai(status.closed)} จ่ายภายใน ${thai(status.due)} ยังค้าง ${baht(status.remaining)} รูดหลังตัดรอบ ${baht(status.unbilled)}`),
    h('small', { className: status.confirmed ? 'good' : 'bad' }, status.confirmed ? 'ยืนยันยอดใบแจ้งหนี้แล้ว' : 'ยังไม่ได้ยืนยัน ตอนนี้ใช้ยอดที่แอปคิดจากรายการที่จด'),
    field('ยอดตามใบแจ้งหนี้ (ก่อนหักที่จ่าย)', amount),
    h('button', {
      onclick: () => {
        const value = Store.round(Number(amount.value.replace(/,/g, '')));
        if (!Number.isFinite(value) || value < 0 || !amount.value.trim()) return alert('ใส่ยอดตามใบแจ้งหนี้');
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
        if (!value) return alert('ใส่ยอดงบก่อน');
        editBudget(value);
        message = `ตั้งงบรอบนี้ ${baht(value)} บาทแล้ว`;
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
        if (!value) return alert('ใส่ยอดงบก่อน');
        setBudget(value, carry.checked ? calc().free : 0);
        message = `ตั้งงบรอบนี้ ${baht(value)} บาทแล้ว`;
        render();
      },
    }, 'ยืนยันงบ'));
}

function home() {
  const s = Store.summary(state, today());
  const quick = state.quick.map((q) => h('button', {
    className: 'soft',
    onclick: () => {
      addTx({ date: today(), amount: q.amount, type: 'out', cat: q.cat, wallet: q.wallet, note: q.name });
      message = `จด ${q.name} ${baht(q.amount)} บาทแล้ว (แตะยอดในรายการล่าสุดเพื่อแก้หรือลบ)`;
      render();
    },
  }, `${q.name} ${baht(q.amount)}`));
  const head = s.todayLeft === null
    ? [h('p', null, 'ยังไม่ได้ตั้งงบของรอบนี้'), s.income ? null : h('small', null, 'จดเงินที่เข้าบัญชีจริงเป็นรายรับ แล้วแอปจะเสนองบให้'), budgetEditor(0)]
    : [h('div', null, 'วันนี้ใช้ได้อีก'), h('div', { className: 'big ' + (s.todayLeft < 0 ? 'bad' : 'good') }, baht(s.todayLeft) + ' บาท'),
      h('div', null, `เฉลี่ยจากงบ ใช้ได้วันละ ${baht(s.perDay)} บาท ถึง ${thai(s.end)}`),
      h('small', null, `เหลือ ${baht(s.left)} บาท สำหรับ ${s.daysLeft} วัน` + (s.reserved ? ` (กันรายการที่จะถึงกำหนด ${baht(s.reserved)} แล้ว)` : '')),
      budgetEditor(s.budget)];
  const note = { none: 'ยังไม่ได้ใส่วันเงินออก จึงนับตามเดือนปฏิทิน', start: 'วันเริ่มรอบเป็นค่าประมาณ ใส่วันเงินออกครั้งก่อนได้ที่หน้าตั้งค่า', end: 'หมดรายการวันเงินออกแล้ว ใส่วันของปีใหม่ที่หน้าตั้งค่า' }[s.guessed];
  return [
    card(null, head, h('small', null, `รอบ ${thai(s.start)} ถึง ${thai(s.end)}`), note && h('small', { className: 'bad' }, note), s.overIncome ? h('div', { className: 'bad' }, overText(s)) : null),
    budgetCard(),
    survivalCard(),
    card('จดด่วน', quick.length ? h('div', { className: 'chips' }, quick) : h('small', null, 'เพิ่มปุ่มได้ที่หน้าตั้งค่า')),
    Store.insights(state, today()).ready && card(null, h('button', { className: 'soft', onclick: () => go('overview') }, 'สรุปรูปแบบการใช้ 30 วันพร้อมแล้ว')),
    message && card(null, h('div', { className: 'good' }, message)),
    card('ล่าสุด', txList(state.tx.slice(-8), 'ยังไม่มีรายการ')),
  ];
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
      catch (e) { text.select(); alert('คัดลอกอัตโนมัติไม่ได้ ให้กดค้างที่ข้อความแล้วคัดลอกเอง'); }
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
  const months = h('input', { inputmode: 'numeric', value: '3' });
  const rate = h('input', { inputmode: 'decimal', value: '0' });
  const which = h('div');
  const buy = h('p');
  const sync = () => {
    const [n, percent] = [Number(months.value), Number(rate.value || 0)];
    if (!(Number.isInteger(n) && n >= 2 && percent >= 0 && percent < 10)) {
      which.textContent = 'ใส่จำนวนเดือนตั้งแต่ 2 ขึ้นไป';
      buy.textContent = '';
      return;
    }
    if (found.free >= 0) which.replaceChildren(h('div', { className: 'good' }, 'ยอดบัตรที่รูดแล้ว ยังไม่จำเป็นต้องผ่อน จ่ายเต็มได้'));
    else {
      const x = Store.pickInstallments(found.items, -found.free, n, percent);
      which.replaceChildren(h('div', { className: 'bad' }, `เงินรอบหน้าจะขาดราว ${baht(-found.free)} บาท`),
        ...x.picked.map((t) => h('div', { className: 'row' }, h('span', null, t.note || catName(t.cat), h('small', null, `${thai(t.date)} เต็ม ${baht(t.amount)}`)), h('b', null, `${baht(t.monthly)}/เดือน`))),
        h('small', null, x.picked.length ? `ถ้าผ่อนรายการข้างบน ดอกเบี้ยรวม ${baht(x.interest)} บาท${x.short ? ` และยังขาดอีก ${baht(x.short)} บาท ต้องลดรายจ่ายอื่นด้วย` : ''}` : 'ไม่มีรายการบัตรที่ยังเปลี่ยนเป็นผ่อนได้ ต้องลดรายจ่าย'));
    }
    const value = toAmount(price.value);
    if (!value) { buy.textContent = ''; return; }
    const j = Store.judge(found, value, n, percent);
    buy.className = j.choice === 'no' ? 'bad' : 'good';
    buy.textContent = {
      full: `จ่ายเต็มได้${j.interest ? ` ประหยัดดอกเบี้ย ${baht(j.interest)} บาท` : ''}`,
      split: `จ่ายเต็มไม่ไหว ผ่อนได้ เดือนละ ${baht(j.monthly)} บาท ดอกเบี้ยรวม ${baht(j.interest)} บาท`,
      no: 'ยังไม่ควรซื้อ',
    }[j.choice];
  };
  for (const el of [price, months, rate]) el.oninput = sync;
  sync();
  return card('ตัวช่วยเรื่องผ่อน',
    h('div', { className: 'row' }, 'เงินรอบหน้าที่ยังว่าง', h('b', { className: found.free < 0 ? 'bad' : '' }, baht(found.free))),
    h('small', null, `คิดจากรายรับรอบนี้ ${baht(found.income)} หักบัตรที่รูดแล้ว ${baht(found.booked)} รายการประจำ ${baht(found.fixed)} และค่าใช้จ่ายสด ${baht(found.living)} (${found.source === 'records' ? 'จากที่จดจริง' : 'ประมาณจากงบ'})`),
    field('จำนวนเดือนที่จะผ่อน', months), field('ดอกเบี้ยต่อเดือน (%)', rate), which,
    h('h2', null, 'กำลังจะซื้อของใหม่'), field('ราคา', price), buy);
}

function overview() {
  const now = today();
  const s = Store.summary(state, now);
  const cats = s.cats.filter((c) => c.used).sort((a, b) => b.used - a.used)
    .map((c) => h('div', { className: 'row' }, h('span', null, c.name), h('span', null, baht(c.used))));
  const [y, m] = month.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells = Array.from({ length: first }, () => h('span'));
  for (let i = 1; i <= count; i++) {
    const date = `${month}-${String(i).padStart(2, '0')}`;
    const total = state.tx.filter((t) => t.date === date && t.type === 'out').reduce((a, t) => a + t.amount, 0);
    cells.push(h('button', { className: 'soft' + (date === day ? ' on' : ''), onclick: () => { day = date; render(); } },
      String(i), h('small', null, total ? baht(Math.round(total)) : state.paydays.includes(date) ? 'เงินออก' : ' ')));
  }
  const move = (n) => () => { month = Store.addMonth(month + '-01', n).slice(0, 7); day = month + '-01'; render(); };
  return [
    card('รอบนี้',
      h('div', { className: 'row' }, 'ใช้ไปแล้ว', h('b', null, baht(s.spent))),
      h('div', { className: 'row' }, 'งบรอบนี้', h('b', null, baht(s.budget))),
      s.budget ? h('div', { className: 'bar' }, h('i', { className: s.spent > s.budget ? 'over' : '', style: `width:${Math.min(100, (s.spent / s.budget) * 100)}%` })) : null,
      h('div', { className: 'row' }, 'คาดว่าสิ้นรอบใช้รวม', h('b', { className: s.budget && s.forecast > s.budget ? 'bad' : '' }, baht(s.forecast))),
      s.budget ? h('div', { className: 'row' }, `เฉลี่ยใช้ได้วันละ (ถึง ${thai(s.end)})`, h('b', { className: s.perDay < 0 ? 'bad' : '' }, baht(s.perDay))) : null,
      s.overIncome ? h('div', { className: 'bad' }, overText(s)) : null,
      h('small', null, 'ยอดคาดการณ์คิดจากค่าเฉลี่ยต่อวันที่ใช้มา รวมรายการที่เกิดซ้ำ ช่วงต้นรอบอาจคลาดมาก')),
    plannerCard(),
    insightCard(),
    card('ใช้ไปกับอะไร', cats.length ? cats : h('small', null, 'ยังไม่มีข้อมูล')),
    card('ปฏิทิน',
      h('div', { className: 'row' }, h('button', { className: 'soft', onclick: move(-1) }, '‹'),
        h('b', null, new Date(y, m - 1, 1).toLocaleDateString('th-TH', { month: 'long', year: 'numeric' })),
        h('button', { className: 'soft', onclick: move(1) }, '›')),
      h('div', { className: 'cal' }, ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'].map((d) => h('small', null, d)), cells),
      h('h2', null, thai(day)), txList(state.tx.filter((t) => t.date === day), 'ไม่มีรายการ')),
  ];
}

function entryForm() {
  const old = state.tx.find((t) => t.id === editing);
  const type = select([{ id: 'out', name: 'รายจ่าย' }, { id: 'in', name: 'รายรับ' }, ...MOVES], (old?.type === 'move' ? (isMove(old.cat) ? old.cat : 'move') : old?.type) || 'out');
  const amount = h('input', { inputmode: 'decimal', placeholder: '0', value: old ? String(old.amount) : '' });
  const cat = select(state.cats, old?.cat || 'other');
  const note = h('input', {
    placeholder: 'เช่น ข้าวมันไก่ หรือชื่อร้าน', value: old?.note || '',
    onchange: () => {
      const known = state.shops[note.value.trim()];
      const guess = known?.cat || state.cats.find((c) => c.name === Parse.parseSpoken(note.value).category)?.id;
      if (guess && !old) cat.value = guess;
    },
  });
  const wallet = select(state.wallets, old?.wallet || 'cash');
  const date = h('input', { type: 'date', value: old?.date || today() });
  const to = select(state.wallets, old?.to || 'cash');
  const sources = ['เงินเดือน', 'เบี้ยประชุม', 'ค่าล่วงเวลา (โอที)', 'มีคนให้', 'อื่น ๆ'];
  const source = select(sources.map((name) => ({ id: name, name })), old?.source || sources[0]);
  const sourceField = field('ที่มาของรายรับ (ถ้าเลือกอื่น ๆ พิมพ์บอกช่องถัดไป)', source);
  const catField = field('หมวด', cat);
  const toField = field('ไปกระเป๋า', to);
  const walletField = field('กระเป๋า', wallet);
  const sync = () => {
    catField.hidden = type.value !== 'out';
    sourceField.hidden = type.value !== 'in';
    toField.hidden = !isMove(type.value);
    walletField.firstChild.textContent = isMove(type.value) ? 'จากกระเป๋า' : 'กระเป๋า';
  };
  type.onchange = () => {
    if (isMove(type.value) && !old) { wallet.value = 'bank'; to.value = moveTarget(type.value) || 'cash'; }
    sync();
  };
  sync();
  const plan = h('input', { type: 'checkbox', style: 'width:auto' });
  const months = h('input', { inputmode: 'numeric', placeholder: 'เช่น 10' });
  const rate = h('input', { inputmode: 'decimal', value: '0' });
  const number = h('input', { inputmode: 'numeric', value: '1' });
  const billed = h('input', { type: 'date', value: old?.date || today() });
  const preview = h('p', { className: 'good' });
  const planFields = h('div', null, field('จำนวนเดือนทั้งหมด', months), field('ดอกเบี้ยต่อเดือน (%) ถ้าไม่มีใส่ 0', rate),
    field('งวดถัดไปคืองวดที่', number), field('วันที่งวดนั้นขึ้นในใบแจ้งหนี้', billed), preview);
  const planBox = h('div', null, h('label', null, plan, old ? ' เปลี่ยนรายการนี้เป็นผ่อนชำระ (แทนการจ่ายเต็ม)' : ' ผ่อนชำระ (ยอดเงินด้านบนคือราคาเต็ม)'), planFields);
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
  const submit = () => {
    const value = toAmount(amount.value);
    if (!value || !date.value) return alert('ใส่ยอดเงินและวันที่ก่อน');
    const move = isMove(type.value);
    if (move && wallet.value === to.value) return alert('เลือกกระเป๋าต้นทางกับปลายทางให้ต่างกัน');
    if (type.value === 'paycard' && !state.wallets.some((w) => w.id === to.value && (w.card || w.kind === 'card'))) return alert('เลือกกระเป๋าปลายทางเป็นบัตรเครดิต');
    const t = { type: move ? 'move' : type.value, to: move ? to.value : null, amount: value, cat: move ? type.value : type.value === 'in' ? 'income' : cat.value, note: note.value.trim(), wallet: wallet.value, date: date.value };
    if (t.type === 'in') { t.source = source.value; t.note ||= source.value; }
    if (t.note && t.type === 'out') state.shops[t.note] = { cat: t.cat };
    if (t.type === 'out' && plan.checked && !planBox.hidden) {
      const v = readPlan();
      if (!v) return alert('ใส่จำนวนเดือน งวด และอัตราดอกเบี้ยให้ถูกต้อง');
      if (!state.wallets.find((w) => w.id === t.wallet)?.card) return alert('ผ่อนชำระต้องเลือกกระเป๋าบัตรเครดิตที่บันทึกรอบบัตรแล้ว');
      const x = Store.installment(v.price, v.months, v.rate);
      if (old) state.tx = state.tx.filter((x) => x !== old);
      state.recurring.push({ id: Store.newId(), name: t.note || catName(t.cat), type: 'out', cat: t.cat, wallet: t.wallet, ...v, amount: x.amount, next: billed.value, day: Number(billed.value.slice(8)) });
      Store.postRecurring(state, today());
      save();
      message = `ตั้งผ่อน ${v.months} เดือนแล้ว เดือนละ ${baht(x.amount)} บาท`;
      return go('home');
    }
    if (old) { Object.assign(old, t); save(); } else addTx(t);
    message = `บันทึก ${baht(value)} บาทแล้ว`;
    editing = null;
    go('home');
  };
  return card(old ? 'แก้รายการ' : 'จดเอง',
    field('ประเภท', type), field('ยอดเงิน (บาท)', amount), sourceField, field('รายการ', note), catField,
    walletField, toField, field('วันที่', date), planBox,
    h('div', { className: 'row' }, h('button', { onclick: submit }, 'บันทึก'),
      old && h('button', {
        className: 'soft',
        onclick: () => { if (confirm('ลบรายการนี้?')) { state.tx = state.tx.filter((t) => t !== old); save(); editing = null; go('home'); } },
      }, 'ลบ')));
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
  catField.append(field('ใช้กับอะไร', bind('cat', select([{ id: '', name: 'เลือกก่อนบันทึก' }, ...state.cats], draft.cat))));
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
    field('ยอดเงิน (ตรวจกับภาพ)', bind('amount', h('input', { inputmode: 'decimal', value: draft.amount }))),
    field('วันที่', bind('date', h('input', { type: 'date', value: draft.date }))),
    field('รายการ', bind('note', h('input', { value: draft.note }))),
    catField,
    field('จากกระเป๋า', bind('wallet', select(state.wallets, draft.wallet))),
    toField,
    h('div', { className: 'row' },
      h('button', {
        onclick: () => {
          const value = toAmount(draft.amount);
          if (!value || !draft.date) return alert('ใส่ยอดเงินและวันที่ก่อน');
          const note = draft.note.trim();
          const move = isMove(draft.type);
          if (draft.type === 'paycard' && !state.wallets.some((w) => w.id === draft.to && (w.card || w.kind === 'card'))) return alert('เลือกกระเป๋าปลายทางเป็นบัตรเครดิต');
          if (!move && !draft.cat) return alert('เลือกว่าใช้กับอะไรก่อนบันทึก');
          if (move && draft.wallet === draft.to) return alert('เลือกกระเป๋าต้นทางกับปลายทางให้ต่างกัน');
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
          addTx({ date: draft.date, amount: value, type: move ? 'move' : draft.type, to: move ? draft.to : null, cat: move ? draft.type : draft.cat, wallet: draft.wallet, note });
          drop(draft);
        },
      }, 'ตรวจแล้ว บันทึก'),
      h('button', { className: 'soft', onclick: () => drop(draft) }, 'ทิ้ง')));
}

function add() {
  if (editing) return [entryForm()];
  const picker = h('input', { type: 'file', accept: 'image/*', multiple: '', onchange: (e) => readSlips(e.target.files) });
  if (reading) picker.disabled = true;
  return [
    card('จากสลิป (เลือกหลายใบได้)', picker,
      h('small', null, reading || 'อ่านในเครื่อง ครั้งแรกโหลดตัวอ่านประมาณ 20 เมกะไบต์ ต้องกดตรวจแล้วบันทึกทีละใบ')),
    ...drafts.map(slipCard),
    entryForm(),
  ];
}

function wallets() {
  const name = h('input', { placeholder: 'ชื่อกระเป๋าใหม่' });
  const kind = select([{ id: '', name: 'เลือกประเภท' }, { id: 'bank', name: 'บัญชีธนาคาร' }, { id: 'card', name: 'บัตรเครดิต' }], '');
  const total = state.wallets.reduce((t, w) => t + Store.balance(state, w), 0);
  return [
    card('รวมทุกกระเป๋า', h('div', { className: 'big' }, baht(Store.round(total)))),
    ...state.wallets.map((w) => card(w.name,
      h('div', { className: 'big' }, baht(Store.balance(state, w))),
      field('ยอดจริงตอนนี้ (ถ้าเป็นหนี้ กดปุ่ม ± ให้ติดลบ)', signed(h('input', {
        value: String(Store.balance(state, w)),
        onchange: (e) => {
          const actual = Number(e.target.value.replace(/,/g, ''));
          if (!e.target.value.trim() || !Number.isFinite(actual)) return render();
          // ปรับยอดตั้งต้นให้ยอดคงเหลือเท่ากับยอดจริง รายการที่จดไว้แล้วจึงไม่ถูกหักซ้ำ
          w.opening = Store.round(actual - (Store.balance(state, w) - w.opening));
          save();
          render();
        },
      }))),
      cardSettings(w),
      h('details', null, h('summary', null, 'แก้ชื่อกระเป๋า'), field('ชื่อใหม่ (พิมพ์แล้วแตะที่ว่าง)', h('input', {
        value: w.name,
        onchange: (e) => { if (e.target.value.trim()) { w.name = e.target.value.trim(); save(); } render(); },
      }))),
      !['cash', 'bank'].includes(w.id) && w.kind !== 'save' && !state.tx.some((t) => t.wallet === w.id || t.to === w.id) && h('button', {
        className: 'soft', onclick: () => { state.wallets = state.wallets.filter((x) => x !== w); save(); render(); },
      }, 'ลบกระเป๋า'))),
    card('เพิ่มกระเป๋า', field('ประเภท', kind), name, h('div', { className: 'row' }, h('button', {
      onclick: () => {
        if (!kind.value || !name.value.trim()) return alert('เลือกประเภทและพิมพ์ชื่อก่อน');
        state.wallets.push({ id: Store.newId(), name: name.value.trim(), kind: kind.value, opening: 0 });
        save();
        render();
      },
    }, 'เพิ่ม'))),
  ];
}

function itemForm(withDay) {
  const name = h('input', { placeholder: withDay ? 'เช่น ค่าเน็ต' : 'เช่น ค่าข้าว' });
  const amount = h('input', { inputmode: 'decimal' });
  const cat = select(state.cats, 'other');
  const wallet = select(state.wallets, withDay ? 'bank' : 'cash');
  const date = h('input', { type: 'date', value: today() });
  return [field('ชื่อ', name), field('ยอดเงิน', amount), field('หมวด', cat), field('กระเป๋า', wallet),
    withDay ? field('ครบกำหนดครั้งถัดไป (จากนั้นลงให้ทุกเดือน)', date) : null,
    h('button', {
      onclick: () => {
        const value = toAmount(amount.value);
        if (!name.value.trim() || !value || (withDay && !date.value)) return alert('ใส่ชื่อ ยอดเงิน และวันที่ให้ครบ');
        const item = { id: Store.newId(), name: name.value.trim(), amount: value, cat: cat.value, wallet: wallet.value };
        if (withDay) {
          state.recurring.push({ ...item, type: 'out', next: date.value, day: Number(date.value.slice(8)) });
          Store.postRecurring(state, today());
        } else state.quick.push(item);
        save();
        render();
      },
    }, 'เพิ่ม')];
}

const removable = (key, label) => state[key].map((item) => h('div', { className: 'row' }, h('span', null, label(item)),
  h('button', { className: 'soft', onclick: () => { if (confirm(`ลบ ${item.name}?`)) { state[key] = state[key].filter((x) => x !== item); save(); render(); } } }, 'ลบ')));

async function backup() {
  const file = new File([JSON.stringify(state)], `money-backup-${today()}.json`, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); } catch (e) { if (e.name !== 'AbortError') alert('สำรองไม่สำเร็จ: ' + e.message); }
    return;
  }
  h('a', { href: URL.createObjectURL(file), download: file.name }).click();
}

function proposalCard() {
  const s = Store.summary(state, today());
  const incomeHint = s.income ? overText(s) : 'ยังไม่ได้จดรายรับของรอบนี้ จึงยังเตือนเรื่องงบเกินรายรับไม่ได้';
  const hint = incomeHint ? h('div', { className: s.overIncome ? 'bad' : '' }, incomeHint) : null;
  if (!proposal) {
    return card('เสนองบจากการใช้จริง', hint, h('button', {
      onclick: () => {
        const found = Store.suggestBudgets(state, today());
        if (!found.ready) return alert(`ต้องจดรายจ่ายอย่างน้อย 14 วันก่อน ตอนนี้มี ${found.have} วัน`);
        if (!Object.keys(found.amounts).length) return alert('ยังไม่มีรายจ่ายพอให้เสนองบ');
        proposal = found;
        render();
      },
    }, 'ดูงบที่แนะนำ'));
  }
  const suggested = Store.round(Object.values(proposal.amounts).reduce((a, b) => a + b, 0));
  const amount = h('input', { inputmode: 'decimal', 'aria-label': 'งบที่แนะนำ', value: String(suggested) });
  const warn = h('div', { className: 'bad' });
  const sync = () => {
    const budget = toAmount(amount.value) || 0;
    warn.textContent = s.income && budget > s.income ? `เกินรายรับที่จดในรอบนี้ ${baht(Store.round(budget - s.income))} บาท` : '';
  };
  amount.oninput = sync;
  sync();
  return card('งบที่แนะนำ',
    h('small', null, proposal.cycles ? `เฉลี่ยจาก ${proposal.cycles} รอบที่จดครบ` : `ประมาณจากข้อมูล ${proposal.have} วัน ยังคลาดได้มาก โดยเฉพาะถ้ามีของชิ้นใหญ่`),
    field(`งบรอบนี้ (งบเดิม ${baht(s.budget)})`, amount), warn,
    h('div', { className: 'row' }, h('button', {
      onclick: () => {
        const value = toAmount(amount.value);
        if (!value) return alert('ใส่ยอดงบก่อน');
        setBudget(value);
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
      catch (e) { text.select(); alert('คัดลอกอัตโนมัติไม่ได้ ให้กดค้างที่ข้อความแล้วคัดลอกเอง'); }
    },
  }, 'คัดลอกบันทึก');
  return card('บันทึกการอ่านสลิป',
    h('small', null, 'มีเฉพาะยอดเงินและวันที่ ไม่มีภาพหรือชื่อ คัดลอกไปวางในแชตกับ Claude เพื่อปรับปรุงตัวอ่าน'),
    text, h('div', { className: 'row' }, copy));
}

function settings() {
  const dates = h('textarea', { rows: '4', placeholder: '24/1/2573 22/2/2573 ...' });
  const newCat = h('input', { placeholder: 'ชื่อหมวดใหม่' });
  return [
    card('วันเงินออก',
      state.paydays.length ? h('div', { className: 'chips' }, [...state.paydays].sort().map((d) => h('button', {
        className: 'soft', onclick: () => { if (confirm(`ลบวันที่ ${thai(d)}?`)) { state.paydays = state.paydays.filter((x) => x !== d); save(); render(); } },
      }, thai(d)))) : h('small', null, 'ยังไม่มี'),
      field('วางหรือพิมพ์วัน (ใส่ทีเดียวหลายวันได้) แตะวันด้านบนเพื่อลบ', dates),
      h('button', {
        onclick: () => {
          const found = Store.parseDates(dates.value);
          if (!found.length) return alert('ไม่พบวันที่ ตัวอย่าง 24/1/2573');
          state.paydays = [...new Set([...state.paydays, ...found])].sort();
          save();
          render();
        },
      }, 'เพิ่มวัน')),
    proposalCard(),
    card('งบต่อรอบ',
      field('งบใช้จ่ายทั้งหมดต่อรอบ (รวมเงินสด โอน บัตรเครดิต และงวดผ่อน)', h('input', {
        inputmode: 'decimal', value: Store.summary(state, today()).budget ? String(Store.summary(state, today()).budget) : '',
        onchange: (e) => { editBudget(toAmount(e.target.value) || 0); render(); },
      }))),
    card('หมวด',
      h('small', null, state.cats.map((c) => c.name).join(', ')),
      h('div', { className: 'row' }, newCat, h('button', {
        onclick: () => { if (newCat.value.trim()) { state.cats.push({ id: Store.newId(), name: newCat.value.trim(), budget: 0 }); save(); render(); } },
      }, 'เพิ่ม'))),
    card('ปุ่มจดด่วน', removable('quick', (q) => `${q.name} ${baht(q.amount)}`), itemForm(false)),
    card('รายการที่เกิดซ้ำทุกเดือน', removable('recurring', (r) => `${r.name} ${baht(r.amount)} (${r.months ? `งวด ${r.no}/${r.months} สุดท้าย ${thai(Store.addMonth(r.next, r.months - r.no, r.day))} ` : ''}ครั้งถัดไป ${thai(r.next)})`), itemForm(true)),
    card('สำรองและกู้ข้อมูล',
      h('small', null, 'ข้อมูลอยู่ในเครื่องนี้เท่านั้น ควรสำรองเป็นประจำ ไฟล์สำรองมีข้อมูลการเงินของคุณ เก็บในที่ส่วนตัว'),
      h('button', { onclick: backup }, 'สำรองข้อมูล'),
      field('กู้จากไฟล์สำรอง (แทนข้อมูลปัจจุบันทั้งหมด)', h('input', {
        type: 'file', accept: '.json,application/json',
        onchange: async (e) => {
          try {
            const data = Store.restore(await e.target.files[0].text());
            if (!confirm(`แทนข้อมูลปัจจุบันด้วยไฟล์นี้ (${data.tx.length} รายการ)?`)) return;
            state = data;
            loadError = '';
            save();
            render();
          } catch (err) { alert('กู้ไม่สำเร็จ: ' + err.message); }
        },
      }))),
    slipLogCard(),
    card(null, h('a', { href: 'lab.html' }, 'หน้าทดลองเสียงและสลิป')),
  ];
}

const TABS = [['home', 'หน้าหลัก', home], ['overview', 'ภาพรวม', overview], ['add', 'จด', add], ['wallets', 'กระเป๋า', wallets], ['settings', 'ตั้งค่า', settings]];

function render() {
  const view = document.getElementById('view');
  view.replaceChildren(h('h1', null, TABS.find((t) => t[0] === tab)[1]));
  if (loadError) view.append(card(null, h('div', { className: 'bad' }, 'อ่านข้อมูลเดิมไม่ได้: ' + loadError)));
  view.append(...TABS.find((t) => t[0] === tab)[2]().flat().filter(Boolean));
  document.getElementById('tabs').replaceChildren(...TABS.map(([id, name]) => h('button', { className: id === tab ? 'on' : '', onclick: () => { editing = null; message = ''; go(id); } }, name)));
}
function go(id) { tab = id; render(); window.scrollTo(0, 0); }

function refresh() {
  if (!loadError && Store.postRecurring(state, today())) save();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && tab === 'home') { refresh(); render(); } });
navigator.storage?.persist?.();
refresh();
if (state.totalBudget && !state.budgetCycle) setBudget(state.totalBudget);
render();
