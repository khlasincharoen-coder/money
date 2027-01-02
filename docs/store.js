// ข้อมูลและการคำนวณของแอป ไม่แตะหน้าจอ
(function (root) {
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  const utc = (s) => new Date(s + 'T00:00:00Z');
  const addDays = (s, n) => { const d = utc(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
  const daysBetween = (a, b) => Math.round((utc(b) - utc(a)) / 864e5);
  // เลื่อนหนึ่งเดือนโดยยึดวันที่ day ถ้าเดือนนั้นสั้นกว่าใช้วันสุดท้าย
  const addMonth = (s, n, day) => {
    const d = utc(s);
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + n;
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return iso(new Date(Date.UTC(y, m, Math.min(day || d.getUTCDate(), last))));
  };
  const round = (n) => Math.round(n * 100) / 100;
  const sum = (list) => round(list.reduce((t, x) => t + x.amount, 0));
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  function newState() {
    const cat = (id, name) => ({ id, name, budget: 0 });
    return upgrade({
      version: 1,
      wallets: [{ id: 'cash', name: 'เงินสด', opening: 0 }, { id: 'bank', name: 'บัญชีธนาคาร', opening: 0 }],
      cats: [cat('food', 'อาหารและเครื่องดื่ม'), cat('travel', 'การเดินทาง'), cat('fuel', 'น้ำมัน'),
        cat('home', 'ที่อยู่และค่าน้ำไฟเน็ต'), cat('health', 'สุขภาพ'), cat('shop', 'ช้อปปิ้ง'), cat('fun', 'บันเทิง'), cat('other', 'อื่น ๆ')],
      tx: [], quick: [], recurring: [], paydays: [], shops: {},
    });
  }

  // รอบงบ: จากวันเงินออกล่าสุด ถึงวันก่อนเงินออกครั้งถัดไป
  function cycle(paydays, today) {
    if (!paydays.length) {
      const start = today.slice(0, 8) + '01';
      return { start, end: addDays(addMonth(start, 1), -1), guessed: 'none' };
    }
    const days = [...paydays].sort();
    const past = days.filter((d) => d <= today).pop();
    const next = days.find((d) => d > today);
    if (past && next) return { start: past, end: addDays(next, -1), guessed: null };
    if (next) {
      let start = addMonth(next, -1);
      while (start > today) start = addMonth(start, -1);
      return { start, end: addDays(next, -1), guessed: 'start' };
    }
    let start = past;
    while (addMonth(start, 1) <= today) start = addMonth(start, 1);
    return { start, end: addDays(addMonth(start, 1), -1), guessed: 'end' };
  }

  // ช่วงที่ดูสรุป: ตามรอบเงินเดือน หรือตามเดือนปฏิทิน (วันที่ 1 ถึงสิ้นเดือน)
  function period(state, today, mode) {
    if (mode !== 'month') return cycle(state.paydays, today);
    const start = today.slice(0, 8) + '01';
    return { start, end: addDays(addMonth(start, 1), -1), guessed: null, mode: 'month' };
  }

  // รายการเกิดซ้ำที่โอนเข้ากระเป๋าเงินออม ไม่นับเป็นรายจ่ายและไม่หักงบ แต่กันเงินที่ใช้ได้ไว้
  const isSaving = (state, r) => r.type === 'move' && state.wallets.some((w) => w.id === r.to && w.kind === 'save');

  // งบก้อนเดียวรวมทุกช่องทางจ่าย ข้อมูลเก่าที่ตั้งงบรายหมวดไว้ใช้ผลรวมจนกว่าจะตั้งงบรวม
  const totalBudget = (state) => state.totalBudget ?? round(state.cats.reduce((t, x) => t + x.budget, 0));

  // วันครบกำหนดตั้งแต่ครั้งถัดไปถึง end รายการผ่อนนับไม่เกินงวดที่เหลือ
  function dueDates(r, end) {
    const dates = [];
    let left = r.months ? r.months - r.no + 1 : Infinity;
    for (let d = r.next; d <= end && left > 0; d = addMonth(d, 1, r.day), left--) dates.push(d);
    return dates;
  }

  // ผ่อนชำระ: เงินต้นหารเท่ากัน เศษลงงวดสุดท้าย ดอกเบี้ยคงที่ = ราคาเต็ม x อัตราต่อเดือน
  function installment(price, months, rate) {
    const principal = round(price / months);
    const interest = round((price * rate) / 100);
    return { principal, interest, amount: round(principal + interest), last: round(price - principal * (months - 1)) };
  }

  // รายการผ่อนที่ผู้ใช้แก้ดอกเบี้ยตามใบแจ้งหนี้: fee = ทุกงวดที่เหลือ, nextFee = เฉพาะงวดถัดไป (หน่วยบาท)
  function planOf(r) {
    const x = installment(r.price, r.months, r.rate);
    const interest = r.fee ?? x.interest;
    const nextInterest = r.nextFee ?? interest;
    return { ...x, interest, nextInterest, amount: round(x.principal + nextInterest) };
  }

  // แก้รายการประจำหรือรายการผ่อนที่ยังไม่ถึงกำหนด รายการที่ลงบัญชีไปแล้วไม่เปลี่ยน
  function editPlan(state, id, v) {
    const r = state.recurring.find((x) => x.id === id);
    if (!r) return null;
    const { fee, onlyNext, ...rest } = v;
    Object.assign(r, rest, { day: Number(v.next.slice(8)) });
    if (!r.months) return r;
    if (fee !== undefined) {
      if (onlyNext) r.nextFee = fee;
      else { r.fee = fee; delete r.nextFee; }
    }
    r.amount = planOf(r).amount;
    return r;
  }

  function summary(state, today, range) {
    const c = range || cycle(state.paydays, today);
    const out = state.tx.filter((t) => t.type === 'out' && t.date >= c.start && t.date <= c.end);
    const spent = sum(out.filter((t) => t.date <= today));
    const spentToday = sum(out.filter((t) => t.date === today));
    const later = sum(out.filter((t) => t.date > today));
    // รายจ่ายเกิดซ้ำที่ยังไม่ถึงกำหนดในรอบนี้ กันเงินไว้ก่อน
    let upcoming = 0;
    for (const r of state.recurring) {
      if (r.type !== 'out') continue;
      for (const d of dueDates(r, c.end)) if (d > today) upcoming += r.amount;
    }
    // งบเป็นของรอบที่ตั้งไว้ ขึ้นรอบใหม่ต้องตั้งใหม่ตามเงินที่เข้าจริง
    const budget = state.budgetCycle && state.budgetCycle !== c.start ? 0 : totalBudget(state);
    const daysLeft = daysBetween(today, c.end) + 1;
    const daysGone = daysBetween(c.start, today) + 1;
    const daily = sum(out.filter((t) => t.date <= today && !t.recurring && !t.planned)) / daysGone;
    const fixed = sum(out.filter((t) => t.date <= today && (t.recurring || t.planned)));
    const reserved = round(upcoming + later);
    const left = round(budget - spent - reserved);
    // งวดผ่อน รายการประจำ และรายจ่ายที่จดล่วงหน้าไว้ เมื่อถึงวันนี้ ไม่นับเป็นการใช้ของวันนี้ จึงถูกเฉลี่ยทั้งรอบ
    const dailyToday = sum(out.filter((t) => t.date === today && !t.recurring && !t.planned));
    // ตัวเลขของวันนี้คิดจากยอดต้นวัน จึงนิ่งทั้งวัน ส่วนที่เหลือหรือเกินไปเฉลี่ยให้วันถัดไป
    const quota = budget ? Math.floor((left + dailyToday) / daysLeft) : null;
    const todayLeft = budget ? Math.floor(quota - dailyToday) : null;
    const tomorrow = budget && daysLeft > 1 ? Math.floor(left / (daysLeft - 1)) : null;
    const forecast = round(fixed + reserved + daily * (daysGone + daysLeft - 1));
    const cats = state.cats.map((x) => {
      const used = sum(out.filter((t) => t.cat === x.id && t.date <= today));
      return { ...x, used, average: round(used / daysGone) };
    });
    const income = sum(state.tx.filter((t) => t.type === 'in' && t.date >= c.start && t.date <= c.end));
    // เตือนเฉพาะเมื่อจดรายรับของรอบนี้แล้ว
    const usable = income + (state.budgetCarry || 0);
    const overIncome = income > 0 && budget > usable ? round(budget - usable) : 0;
    return { ...c, quota, tomorrow, dailyToday, upcoming, income, overIncome, budget, spent, spentToday, reserved, left, todayLeft, daysLeft, forecast, cats };
  }

  // ตัวเลขต่อวันมีค่าเดียว: ใช้ค่าที่ต่ำกว่าระหว่างคิดจากงบ กับคิดจากเงินที่มีจริง
  function allowance(state, today) {
    const s = summary(state, today);
    if (s.quota === null) return s;
    const v = survival(state, today);
    if (!v.ready) return { ...s, byMoney: false, real: null, cardShort: 0 };
    const spendable = (id) => state.wallets.some((w) => w.id === id && !w.card && w.kind !== 'save');
    // เงินสดที่จ่ายไปวันนี้ถูกหักจากเงินจริงแล้ว บวกกลับเพื่อให้ตัวเลขของวันนี้นิ่งทั้งวัน
    const cashToday = sum(state.tx.filter((t) => t.type === 'out' && t.date === today && !t.recurring && !t.planned && spendable(t.wallet)));
    const byCash = Math.max(0, Math.floor((v.real + cashToday) / s.daysLeft));
    const byMoney = byCash < s.quota;
    const quota = byMoney ? byCash : s.quota;
    const tomorrow = s.tomorrow === null ? null : Math.min(s.tomorrow, Math.max(0, Math.floor(v.real / (s.daysLeft - 1))));
    // ยอดรูดอื่นที่รอเงินเดือนรอบหน้า เกินเงินจริงที่เหลืออยู่เท่าไร
    const cardShort = Math.max(0, round(v.booked - v.real));
    return { ...s, quota, tomorrow, todayLeft: Math.floor(quota - s.dailyToday), byMoney, real: v.real, cardShort };
  }

  // รายจ่ายที่จะถึงในช่วงที่ดู: รายการเกิดซ้ำที่ยังไม่ถึงวัน และรายจ่ายที่จดวันล่วงหน้าไว้
  // เงินออมรายเดือนแสดงด้วย แต่ไม่รวมในยอดรายจ่าย
  function upcomingList(state, today, range) {
    const p = range || cycle(state.paydays, today);
    const items = [];
    for (const r of state.recurring) {
      const save = isSaving(state, r);
      if (r.type !== 'out' && !save) continue;
      for (const d of dueDates(r, p.end)) if (d > today && d >= p.start) items.push({ date: d, name: r.name, amount: r.amount, save });
    }
    for (const t of state.tx) {
      if (t.type === 'out' && t.date > today && t.date >= p.start && t.date <= p.end) items.push({ date: t.date, name: t.note || '', amount: t.amount, save: false });
    }
    items.sort((a, b) => a.date.localeCompare(b.date));
    const paid = sum(state.tx.filter((t) => t.type === 'out' && t.date >= p.start && t.date <= today && t.date <= p.end));
    const coming = sum(items.filter((x) => !x.save));
    return { ...p, items, paid, coming, total: round(paid + coming), saving: sum(items.filter((x) => x.save)) };
  }

  // รายการประจำที่จะครบกำหนดหลังวันนี้ ในช่วงวันที่ที่ขอ ใช้แสดงบนปฏิทิน
  // วันที่ผ่านมาแล้วไม่นับ เพราะแอปลงเป็นรายการจริงไปแล้ว
  function dueOn(state, today, start, end) {
    const out = [];
    for (const r of state.recurring) {
      const save = isSaving(state, r);
      if (r.type !== 'out' && !save) continue;
      for (const d of dueDates(r, end)) if (d > today && d >= start) out.push({ date: d, name: r.name, amount: r.amount, save });
    }
    return out.sort((a, b) => a.date.localeCompare(b.date));
  }

  // เงินเดิมจ่ายบิลบัตรก่อน ขาดเท่าไรหักจากรายรับ เหลือเท่าไรรวมเข้างบได้ถ้าเลือก
  function proposeBudget(income, bill, cash, carry) {
    const shortfall = Math.max(0, round(bill - cash));
    const free = Math.max(0, round(cash - bill));
    return { shortfall, free, budget: Math.max(0, round(income - shortfall + (carry ? free : 0))) };
  }

  // นับสลิปที่บันทึกและจุดที่ต้องแก้จากที่อ่านได้ เก็บเฉพาะยอดกับวันที่ ไม่เก็บภาพหรือชื่อ
  function logSlip(state, today, read, saved) {
    state.ocrCount = (state.ocrCount || 0) + 1;
    const fixes = [];
    if (Number(read.amount || 0) !== saved.amount) fixes.push({ field: 'ยอดเงิน', read: read.amount, fixed: String(saved.amount) });
    if (read.date !== saved.date) fixes.push({ field: 'วันที่', read: read.date, fixed: saved.date });
    if (fixes.length) state.ocrLog = [...(state.ocrLog || []), { on: today, fixes, failed: Boolean(read.failed) }];
  }

  function slipReport(state) {
    const log = state.ocrLog || [];
    const rows = log.map((e) => `${e.on}${e.failed ? ' (อ่านภาพไม่สำเร็จ)' : ''}: ` + e.fixes.map((f) => `${f.field} อ่านได้ "${f.read || 'ไม่ได้เลย'}" แก้เป็น "${f.fixed}"`).join(', '));
    return [`สลิปที่บันทึก ${state.ocrCount || 0} ใบ ต้องแก้ ${log.length} ใบ`, ...rows].join('\n');
  }

  // เสนองบเมื่อจดรายรับแล้วแต่รอบนี้ยังไม่มีงบ = รายรับ ลบบิลบัตรที่ต้องจ่ายจากเงินก้อนนี้ (ทั้งที่จ่ายแล้วและยังค้าง)
  function roundMoney(state, today, s) {
    let bill = 0;
    for (const w of state.wallets) {
      if (!w.card) continue;
      bill += sum(state.tx.filter((t) => t.type === 'move' && t.to === w.id && t.date >= s.start && t.date <= today));
      const c = cardStatus(state, w, today);
      if (c.due <= s.end) bill += c.remaining;
    }
    const before = { tx: state.tx.filter((t) => t.date < s.start) };
    const cash = round(state.wallets.filter((w) => !w.card && w.kind !== 'save').reduce((n, w) => n + balance(before, w), 0));
    const have = round(cash + Math.min(parked({ wallets: state.wallets, tx: before.tx }, today), bill));
    return { start: s.start, income: s.income, bill: round(bill), cash: have, ...proposeBudget(s.income, round(bill), have, false) };
  }

  function budgetPlan(state, today) {
    const s = summary(state, today);
    return s.budget || !s.income ? null : roundMoney(state, today, s);
  }

  // งบที่แนะนำ: เฉลี่ยจากรอบที่จดครบ ไม่เกิน 3 รอบ ถ้ายังไม่มีใช้ข้อมูลอย่างน้อย 14 วันมาประมาณ ปัดขึ้นเป็นหลักร้อย
  function suggestBudgets(state, today) {
    const out = state.tx.filter((t) => t.type === 'out' && t.date <= today);
    const first = out.filter((t) => !t.recurring).map((t) => t.date).sort()[0];
    const have = first ? daysBetween(first, today) + 1 : 0;
    const current = cycle(state.paydays, today);
    const full = [];
    for (let c = current; first && full.length < 3;) {
      c = cycle(state.paydays, addDays(c.start, -1));
      if (c.start < first) break;
      full.push(c);
    }
    if (!full.length && have < 14) return { ready: false, have, amounts: {} };
    const length = daysBetween(current.start, current.end) + 1;
    const amounts = {};
    for (const { id } of state.cats) {
      const mine = out.filter((t) => t.cat === id);
      let value;
      if (full.length) {
        value = sum(mine.filter((t) => full.some((c) => t.date >= c.start && t.date <= c.end))) / full.length;
      } else {
        value = (sum(mine.filter((t) => !t.recurring)) / have) * length
          + sum(state.recurring.filter((r) => r.type === 'out' && r.cat === id));
      }
      if (value > 0) amounts[id] = Math.ceil(round(value) / 100) * 100;
    }
    // เพดานคือเงินที่มีจริงของรอบนี้ (รายรับ หักส่วนที่เงินเดิมจ่ายบิลบัตรไม่พอ บวกเงินที่เลือกยกมา) กันเสนองบเกินตัว
    const s = summary(state, today);
    const usable = s.income ? Math.floor(roundMoney(state, today, s).budget + (s.budget ? state.budgetCarry || 0 : 0)) : null;
    return { usable, ready: true, cycles: full.length, have, amounts };
  }

  // สรุปรูปแบบการใช้ 30 วันล่าสุด ใช้ได้เมื่อจดรายจ่ายมาแล้วครบ 30 วัน
  function insights(state, today) {
    const all = state.tx.filter((t) => t.type === 'out' && t.date <= today);
    const first = all.filter((t) => !t.recurring).map((t) => t.date).sort()[0];
    const have = first ? daysBetween(first, today) + 1 : 0;
    if (have < 30) return { ready: false, have };
    const from = addDays(today, -29);
    const out = all.filter((t) => t.date >= from);
    const total = sum(out);
    const share = (n) => (total ? Math.round((n / total) * 100) : 0);
    const cats = state.cats.map((c) => {
      const mine = out.filter((t) => t.cat === c.id);
      return { id: c.id, name: c.name, total: sum(mine), count: mine.length, share: share(sum(mine)) };
    }).filter((c) => c.total > 0).sort((a, b) => b.total - a.total);
    const small = out.filter((t) => !t.recurring && t.amount <= 100);
    const weekdays = Array.from({ length: 7 }, () => ({ total: 0, days: 0 }));
    for (let d = from; d <= today; d = addDays(d, 1)) weekdays[utc(d).getUTCDay()].days++;
    for (const t of out.filter((x) => !x.recurring)) weekdays[utc(t.date).getUTCDay()].total += t.amount;
    const daily = weekdays.map((w) => round(w.total / w.days));
    const peak = daily.indexOf(Math.max(...daily));
    const usual = weekdays.reduce((n, w) => n + w.total, 0) / 30;
    const income = sum(state.tx.filter((t) => t.type === 'in' && t.date >= from && t.date <= today));
    return {
      ready: true, have, total, cats,
      fixed: sum(out.filter((t) => t.recurring)),
      recordedDays: new Set(out.map((t) => t.date)).size,
      small: { count: small.length, total: sum(small) },
      peak: { day: peak, average: daily[peak], ratio: usual ? round(daily[peak] / usual) : 0 },
      spentOfIncome: income ? Math.round((total / income) * 100) : null,
    };
  }

  const WEEKDAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
  // คำแนะนำตามกฎตายตัว
  function advice(found) {
    const list = [];
    const [top] = found.cats;
    if (found.recordedDays < 20) list.push(`จดไว้เพียง ${found.recordedDays} จาก 30 วัน ผลสรุปอาจต่ำกว่าจริง`);
    const other = found.cats.find((c) => c.id === 'other');
    if (other && other.share >= 20) list.push(`หมวดอื่น ๆ มีถึง ${other.share}% ลองเพิ่มหมวดเพื่อให้เห็นว่าเงินไปไหน`);
    if (top && top.id !== 'other' && top.share >= 30) list.push(`${top.name} ใช้มากที่สุด (${top.share}%) ถ้าลดลงหนึ่งในสิบ จะเหลือเพิ่มราว ${Math.round(top.total / 10).toLocaleString('th-TH')} บาทต่อเดือน`);
    if (found.small.count >= 20) list.push(`รายจ่ายไม่เกิน 100 บาท มี ${found.small.count} ครั้ง รวม ${found.small.total.toLocaleString('th-TH')} บาท ลองดูว่าอันไหนตัดได้`);
    if (found.peak.ratio >= 1.5) list.push(`วัน${WEEKDAYS[found.peak.day]}ใช้หนักกว่าวันเฉลี่ย ${found.peak.ratio} เท่า ลองตั้งใจก่อนถึงวันนั้น`);
    if (found.spentOfIncome > 90) list.push(`ใช้ไป ${found.spentOfIncome}% ของรายรับ เหลือกันไว้น้อย`);
    return list;
  }

  // ข้อความสำหรับส่งให้ผู้ช่วยวิเคราะห์: ไม่มีชื่อร้าน ชื่อรายการ หรือจำนวนรายรับ
  function report(found) {
    return [
      'สรุปรายจ่าย 30 วันล่าสุด (บาท)',
      `รวม ${found.total} ในนี้เป็นรายการเกิดซ้ำ ${found.fixed} จดไว้ ${found.recordedDays} วัน`,
      ...found.cats.map((c) => `- ${c.name}: ${c.total} (${c.count} ครั้ง, ${c.share}%)`),
      `รายจ่ายไม่เกิน 100 บาท: ${found.small.count} ครั้ง รวม ${found.small.total}`,
      `วันที่ใช้หนักสุด: วัน${WEEKDAYS[found.peak.day]} เฉลี่ย ${found.peak.average}`,
      found.spentOfIncome === null ? 'ไม่ได้จดรายรับ' : `ใช้ ${found.spentOfIncome}% ของรายรับ`,
      'ช่วยวิเคราะห์ว่าผมควรปรับการใช้เงินและการใช้ชีวิตตรงไหน',
    ].join('\n');
  }

  // รอบบัตร: วันตัดรอบล่าสุด วันครบกำหนด ยอดตามใบแจ้งหนี้ที่ยังค้าง และยอดที่รูดหลังตัดรอบ
  function cardStatus(state, w, today) {
    const { close, due, bill } = w.card;
    const month = today.slice(0, 8) + '01';
    let closed = addMonth(month, 0, close);
    if (closed >= today) closed = addMonth(month, -1, close);
    let dueDate = addMonth(closed.slice(0, 8) + '01', 0, due);
    if (dueDate <= closed) dueDate = addMonth(closed.slice(0, 8) + '01', 1, due);
    const upTo = (date) => state.tx.filter((t) => t.date <= date);
    const owed = Math.max(0, -balance({ tx: upTo(today) }, w));
    const computed = Math.max(0, -balance({ tx: upTo(closed) }, w));
    const confirmed = bill && bill.close === closed;
    const amount = confirmed ? bill.amount : computed;
    const paid = sum(state.tx.filter((t) => t.type === 'move' && t.to === w.id && t.date > closed && t.date <= today));
    let remaining = Math.max(0, round(amount - paid));
    if (!confirmed) remaining = Math.min(remaining, owed);
    return { closed, due: dueDate, amount, confirmed, remaining, unbilled: Math.max(0, round(owed - remaining)) };
  }

  // เงินรอจ่ายบัตร: บิลที่ตัดรอบแล้วยังไม่จ่าย แยกจากยอดที่รูดสะสมหลังตัดรอบ
  // และบอกว่าเงินเดือนเข้าก่อนหรือหลังวันครบกำหนด เพื่อกันเงินจ่ายบิลก่อนใช้ส่วนอื่น
  function cardPlan(state, w, today) {
    const c = cardStatus(state, w, today);
    const nextClose = addMonth(c.closed.slice(0, 8) + '01', 1, w.card.close);
    let nextDue = addMonth(nextClose.slice(0, 8) + '01', 0, w.card.due);
    if (nextDue <= nextClose) nextDue = addMonth(nextClose.slice(0, 8) + '01', 1, w.card.due);
    const days = [...state.paydays].sort();
    const gotPay = days.filter((d) => d > c.closed && d <= today).pop() || null;
    const nextPay = days.find((d) => d > today) || null;
    let pay = null;
    if (c.remaining > 0) {
      if (c.due < today) pay = 'late';
      else if (gotPay) pay = 'got';
      else if (nextPay && nextPay <= c.due) pay = 'before';
      else pay = 'after';
    }
    return { ...c, nextClose, nextDue, late: c.remaining > 0 && c.due < today, pay, payday: pay === 'got' ? gotPay : nextPay };
  }

  // วงเงินบัตร: ราคาผ่อนใช้วงเงินตั้งแต่แรก และคืนเมื่อจ่ายบิล ดอกเบี้ยที่ยังต้องจ่ายหักด้วยเพื่อไม่ให้ดูเหลือเกินจริง
  function credit(state, w, today) {
    const c = cardStatus(state, w, today);
    const owed = round(c.remaining + c.unbilled);
    // งวดที่ลงบัตรแล้วแต่ยังไม่จ่าย: หลังตัดรอบล่าสุด และของรอบก่อนถ้าบิลยังค้าง
    const since = c.remaining > 0 ? addMonth(c.closed.slice(0, 8) + '01', -1, w.card.close) : c.closed;
    const posted = (kind) => sum(state.tx.filter((t) => t.plan === kind && t.wallet === w.id && t.date > since && t.date <= today));
    const postedPrincipal = Math.min(posted('principal'), owed);
    const postedInterest = Math.min(posted('interest'), round(owed - postedPrincipal));
    let principal = postedPrincipal;
    let interest = postedInterest;
    let later = 0;
    for (const r of state.recurring) {
      if (!r.months || r.wallet !== w.id) continue;
      const plan = planOf(r);
      const coming = round(r.price - plan.principal * (r.no - 1));
      const fee = plan.interest * (r.months - r.no) + plan.nextInterest;
      principal += coming;
      interest += fee;
      later += coming + fee;
    }
    const other = round(owed - postedPrincipal - postedInterest);
    const limit = w.card.limit || 0;
    return { limit, principal: round(principal), interest: round(interest), other, left: limit ? round(limit - owed - later) : null };
  }

  // แผงอยู่รอด: เงินที่มี ลบบิลบัตรที่ครบกำหนดก่อนเงินออก ลบรายจ่ายประจำ (ที่ไม่ได้ตัดบัตร) ก่อนเงินออก
  // เงินที่พักไว้ในกระเป๋าเงินออมเพื่อรอจ่ายบัตร: เพิ่มเมื่อโอนแบบ "พักเงินจ่ายบัตร" ลดเมื่อมีเงินออกจากกระเป๋าเงินออม
  function parked(state, until) {
    const boxes = state.wallets.filter((w) => w.kind === 'save').map((w) => w.id);
    let held = 0;
    for (const t of state.tx.filter((x) => x.date <= until).sort((a, b) => a.date.localeCompare(b.date))) {
      if (t.type === 'move' && t.cat === 'hold' && boxes.includes(t.to)) held += t.amount;
      else if (t.type !== 'in' && boxes.includes(t.wallet)) held = Math.max(0, held - t.amount);
    }
    return round(held);
  }

  function survival(state, today) {
    const s = summary(state, today);
    const isCard = (id) => state.wallets.some((w) => w.id === id && w.card);
    let money = 0;
    let bill = 0;
    let cardBill = 0;
    let next = 0;
    let late = false;
    let due = null;
    for (const w of state.wallets) {
      if (w.card) {
        const c = cardStatus(state, w, today);
        if (c.due <= s.end) {
          bill += c.remaining;
          cardBill += c.remaining;
          next += c.unbilled;
          if (c.remaining > 0) {
            if (c.due < today) late = true;
            if (!due || c.due < due) due = c.due;
          }
        } else next += c.remaining + c.unbilled;
      } else if (w.kind !== 'save') {
        const b = balance(state, w);
        if (b > 0) money += b;
        else bill -= b;
      }
    }
    let upcoming = 0;
    for (const r of state.recurring) {
      if ((r.type !== 'out' && !isSaving(state, r)) || isCard(r.wallet)) continue;
      for (const d of dueDates(r, s.end)) if (d > today) upcoming += r.amount;
    }
    // รายการประจำบนบัตรของรอบนี้ กันไว้ตั้งแต่ตอนนี้ ทั้งที่ลงบัตรแล้วรอใบแจ้งหนี้และที่ยังไม่ถึงวัน
    let cardPosted = 0;
    let cardComing = 0;
    for (const w of state.wallets.filter((x) => x.card)) {
      const c = cardStatus(state, w, today);
      const posted = sum(state.tx.filter((t) => t.recurring && t.type === 'out' && t.wallet === w.id && t.date > c.closed && t.date <= today));
      cardPosted += Math.min(posted, c.unbilled);
      for (const r of state.recurring) {
        if (r.type !== 'out' || r.wallet !== w.id) continue;
        for (const d of dueDates(r, s.end)) if (d > today) cardComing += r.amount;
      }
    }
    const cardFixed = round(cardPosted + cardComing);
    const booked = round(next - cardPosted);
    [money, bill, next, upcoming] = [money, bill, next, upcoming].map(round);
    const ready = state.wallets.some((w) => w.opening !== 0) || state.tx.some((t) => t.type === 'in');
    // เงินที่พักไว้ยังเป็นเงินสำหรับจ่ายบัตร นับได้ไม่เกินยอดบัตรที่ยังต้องจ่าย การพักเงินจึงไม่ทำให้ตัวเลขลด
    const held = round(Math.min(parked(state, today), cardBill + cardFixed + Math.max(0, booked)));
    const real = round(money + held - bill - upcoming - cardFixed);
    const perDay = Math.floor(real / s.daysLeft);
    let level = 'ok';
    if (late) level = 'late';
    else if (bill > money + held) level = 'debt';
    else if (real < 0) level = 'short';
    else if (s.income > 0 && next > s.income) level = 'next';
    else if (s.budget && real < s.left) level = 'budget';
    return { ready, money, held, bill, due, next, booked, upcoming, cardFixed, real, perDay, daysLeft: s.daysLeft, income: s.income, level };
  }

  // ตัวช่วยเรื่องผ่อน: เงินเดือนรอบหน้าเหลือว่างเท่าไร หลังหักบัตรที่รูดแล้ว รายการประจำ และค่าใช้จ่ายสด
  function planner(state, today) {
    const s = summary(state, today);
    const v = survival(state, today);
    if (!s.income) return { ready: false, reason: 'จดเงินเดือนของรอบนี้เป็นรายรับก่อน' };
    const cards = state.wallets.filter((w) => w.card);
    const isCard = (id) => cards.some((w) => w.id === id);
    let fixed = 0;
    for (const r of state.recurring) {
      if (isSaving(state, r) && !isCard(r.wallet)) { fixed += r.amount; continue; }
      if (r.type !== 'out') continue;
      if (!isCard(r.wallet)) { fixed += r.amount; continue; }
      const card = cards.find((w) => w.id === r.wallet);
      const nextClose = addMonth(cardStatus(state, card, today).closed, 1, card.card.close);
      fixed += dueDates(r, nextClose).filter((d) => d > today).length * r.amount;
    }
    const cash = state.tx.filter((t) => t.type === 'out' && !t.recurring && !isCard(t.wallet) && t.date <= today);
    const first = state.tx.filter((t) => t.type === 'out' && !t.recurring && t.date <= today).map((t) => t.date).sort()[0];
    const have = first ? daysBetween(first, today) + 1 : 0;
    let living;
    let source;
    if (have >= 14) {
      const recent = addDays(today, -59);
      living = (sum(cash.filter((t) => t.date >= recent)) / Math.min(have, 60)) * (daysBetween(s.start, s.end) + 1);
      source = 'records';
    } else if (s.budget) {
      // งบครอบคลุมบัตรด้วย จึงหักส่วนที่รูดแล้วออกไม่ให้นับซ้ำ
      // ของที่ซื้อรอบนี้แล้วเปลี่ยนเป็นผ่อน ยังใช้งบเต็มราคาไปแล้ว ส่วนที่เลื่อนไปงวดหลังจึงไม่ใช่เงินที่จะเอาไปใช้สดได้
      const deferred = state.recurring.filter((r) => r.bought >= s.start && r.bought <= today && r.no <= 2).reduce((t, r) => t + r.price - r.amount, 0);
      living = Math.max(0, s.budget - fixed - v.next - deferred);
      source = 'budget';
    } else return { ready: false, reason: 'ตั้งงบ หรือจดรายจ่ายให้ครบ 14 วันก่อน' };
    fixed = round(fixed);
    living = round(living);
    const free = round(s.income - v.next - fixed - living);
    const items = cards.flatMap((w) => {
      const { closed } = cardStatus(state, w, today);
      return state.tx.filter((t) => t.type === 'out' && !t.recurring && t.wallet === w.id && t.date > closed && t.date <= today);
    }).sort((a, b) => b.amount - a.amount);
    // ขอผ่อนได้ก่อนวันตัดยอดเท่านั้น เอาวันตัดยอดที่ใกล้สุดของบัตรที่มีรายการ days = จำนวนวันที่ยังขอได้ รวมวันนี้
    const date = cards.filter((w) => items.some((t) => t.wallet === w.id))
      .map((w) => addMonth(cardStatus(state, w, today).closed, 1, w.card.close)).sort()[0];
    const deadline = date ? { date, days: daysBetween(today, date) } : null;
    return { ready: true, income: s.income, booked: v.next, fixed, living, source, free, items, deadline, level: v.level };
  }

  // เลือกรายการใหญ่ก่อน จนภาระรอบหน้าลดพอส่วนที่ขาด
  function pickInstallments(items, shortfall, months, rate) {
    const picked = [];
    let relief = 0;
    let interest = 0;
    for (const item of items) {
      if (relief >= shortfall) break;
      const plan = installment(item.amount, months, rate);
      if (item.amount <= plan.amount) continue;
      picked.push({ ...item, monthly: plan.amount });
      relief = round(relief + item.amount - plan.amount);
      interest = round(interest + plan.interest * months);
    }
    return { picked, relief, interest, short: Math.max(0, round(shortfall - relief)) };
  }

  const TERMS = [3, 6, 10];

  // เทียบผ่อน 3/6/10 เดือน แล้วแนะนำแบบที่พอส่วนที่ขาดและเสียดอกเบี้ยรวมน้อยสุด ถ้าไม่มีแบบไหนพอ เอาแบบที่ขาดน้อยสุด
  function compareTerms(items, shortfall, rate) {
    const options = TERMS.map((months) => {
      const x = pickInstallments(items, shortfall, months, rate);
      return { months, ...x, monthly: round(x.picked.reduce((t, p) => t + p.monthly, 0)) };
    }).filter((o) => o.picked.length);
    const best = [...options].sort((a, b) => a.short - b.short || a.interest - b.interest || a.months - b.months)[0] || null;
    return { options, best };
  }

  // เปลี่ยนรายจ่ายบัตรที่จดแล้วเป็นรายการผ่อน v = { price, months, no, rate } งวดถัดไปขึ้นวันที่ billed
  function toInstallment(state, old, v, billed, name, today) {
    const x = installment(v.price, v.months, v.rate);
    state.tx = state.tx.filter((t) => t !== old);
    state.recurring.push({ id: newId(), name, type: 'out', cat: old.cat, wallet: old.wallet, ...v, amount: x.amount, next: billed, day: Number(billed.slice(8)), ...(v.no === 1 && { bought: old.date }) });
    postRecurring(state, today);
    return x;
  }

  // ของชิ้นใหม่: แนะนำจำนวนเดือนที่สั้นที่สุดที่ผ่อนไหว
  function judgeTerms(found, price, rate) {
    const all = TERMS.map((months) => ({ months, ...judge(found, price, months, rate) }));
    return all.find((j) => j.choice === 'full') || all.find((j) => j.choice === 'split') || all[0];
  }

  // ของชิ้นใหม่: จ่ายเต็ม ผ่อน หรือยังไม่ควรซื้อ
  function judge(found, price, months, rate) {
    const plan = installment(price, months, rate);
    const interest = round(plan.interest * months);
    let choice = 'no';
    if (found.level !== 'late' && found.level !== 'debt') {
      if (price <= found.free) choice = 'full';
      else if (plan.amount <= found.free) choice = 'split';
    }
    return { choice, monthly: plan.amount, interest };
  }

  function postRecurring(state, today) {
    let added = 0;
    // รายจ่ายที่จดวันล่วงหน้าถูกกันจากงบแล้ว พอถึงวันจึงต้องไม่นับเป็นการใช้ของวันนั้นซ้ำ
    for (const t of state.tx) {
      if (t.type === 'out' && t.date > today && !t.planned) { t.planned = true; added++; }
    }
    for (const r of state.recurring) {
      while (r.next <= today && !(r.months && r.no > r.months)) {
        const entry = { date: r.next, type: r.type, cat: r.cat, wallet: r.wallet, recurring: true };
        if (r.type === 'move') entry.to = r.to;
        if (r.months) {
          const plan = planOf(r);
          const label = `งวด ${r.no}/${r.months}`;
          state.tx.push({ ...entry, id: newId(), amount: r.no === r.months ? plan.last : plan.principal, note: `${r.name} ${label}`, plan: 'principal' });
          if (plan.nextInterest) state.tx.push({ ...entry, id: newId(), amount: plan.nextInterest, note: `ดอกเบี้ย ${r.name} ${label}`, plan: 'interest' });
          r.no++;
          if (r.nextFee !== undefined) { delete r.nextFee; r.amount = planOf(r).amount; }
        } else state.tx.push({ ...entry, id: newId(), amount: r.amount, note: r.name });
        r.next = addMonth(r.next, 1, r.day);
        added++;
      }
    }
    // ผ่อนครบแล้วเอาออกจากรายการ
    state.recurring = state.recurring.filter((r) => !(r.months && r.no > r.months));
    return added;
  }

  const balance = (state, w) => round(state.tx.reduce((total, t) => {
    if (t.wallet === w.id) total += t.type === 'in' ? t.amount : -t.amount;
    if (t.type === 'move' && t.to === w.id) total += t.amount;
    return total;
  }, w.opening));

  // สลิปอาจซ้ำเมื่อมีรายจ่ายหรือรายการโอนที่ยอดและวันที่ตรงกันแล้ว
  const isDuplicate = (state, amount, date) => state.tx.some((t) => t.type !== 'in' && t.date === date && t.amount === amount);

  const MONTHS = ['มค', 'กพ', 'มีค', 'เมย', 'พค', 'มิย', 'กค', 'สค', 'กย', 'ตค', 'พย', 'ธค'];
  // รับ 24/1/2573, 2030-01-24 หรือ 24 ม.ค. 2573 หลายวันคั่นด้วยอะไรก็ได้
  function parseDates(input) {
    const text = String(input).replace(/[๐-๙]/g, (d) => d.charCodeAt(0) - 0x0e50);
    const found = new Set();
    const add = (y, m, d) => {
      if (y > 2400) y -= 543;
      const s = `${y}-${pad(m)}-${pad(d)}`;
      if (y > 2000 && !Number.isNaN(utc(s).getTime()) && iso(utc(s)) === s) found.add(s);
    };
    for (const m of text.matchAll(/(\d{4})-(\d{1,2})-(\d{1,2})/g)) add(+m[1], +m[2], +m[3]);
    for (const m of text.matchAll(/(\d{1,2})\/(\d{1,2})\/(\d{4})/g)) add(+m[3], +m[2], +m[1]);
    for (const m of text.matchAll(/(\d{1,2})\s*([ก-๙.]+?)\s*(\d{4})/g)) {
      const month = MONTHS.indexOf(m[2].replace(/\./g, ''));
      if (month >= 0) add(+m[3], month + 1, +m[1]);
    }
    return [...found].sort();
  }

  // ชื่อผู้รับในสลิป: ชื่อคนหรือร้านบรรทัดสุดท้ายที่พบ
  function payee(text) {
    return String(text).split('\n').map((l) => l.trim())
      .filter((l) => /^(นาย|นาง|น\.\s?ส\.|ด\.\s?[ชญ]\.|ร้าน|บริษัท|บจ|หจก|MR\b|MRS\b|MS\b|MISS\b)/i.test(l)).pop() || '';
  }

  // ตรวจไฟล์สำรองก่อนนำมาแทนข้อมูลเดิม
  // เพิ่มหมวดบริจาคและกระเป๋าเงินออมให้ข้อมูลที่สร้างก่อนมีของสองอย่างนี้
  function upgrade(state) {
    if (!state.cats.some((c) => c.id === 'donate' || c.name === 'บริจาค')) state.cats.push({ id: 'donate', name: 'บริจาค', budget: 0 });
    if (!state.wallets.some((w) => w.kind === 'save')) state.wallets.push({ id: 'save', name: 'เงินออม', kind: 'save', opening: 0 });
    return state;
  }

  // รายการเกิดซ้ำที่ชื่อมีคำว่า "ออม" แต่ตั้งเป็นรายจ่าย แอปเดาว่าอาจเป็นเงินออม ต้องให้ผู้ใช้ยืนยันก่อนเปลี่ยน
  function savingGuesses(state) {
    const box = state.wallets.find((w) => w.kind === 'save');
    if (!box) return [];
    return state.recurring.filter((r) => r.type === 'out' && !r.months && !r.keepExpense && /ออม/.test(r.name) && r.wallet !== box.id);
  }

  // เปลี่ยนรายการเกิดซ้ำเป็นโอนเข้ากระเป๋าเงินออม พร้อมรายการที่ลงไปแล้ว
  // ยอดกระเป๋าทุกใบต้องเท่าเดิม: ยอดเงินออมที่ผู้ใช้พิมพ์ไว้รวมเงินที่โอนไปแล้ว จึงลดยอดตั้งต้นเท่ากับที่เปลี่ยน
  function makeSaving(state, id) {
    const box = state.wallets.find((w) => w.kind === 'save');
    const r = state.recurring.find((x) => x.id === id);
    if (!box || !r) return 0;
    let moved = 0;
    for (const t of state.tx) {
      if (t.recurring && t.type === 'out' && t.note === r.name && t.wallet === r.wallet) {
        Object.assign(t, { type: 'move', cat: 'save', to: box.id });
        moved += t.amount;
      }
    }
    Object.assign(r, { type: 'move', cat: 'save', to: box.id });
    box.opening = round(box.opening - moved);
    return round(moved);
  }

  // ข้อมูลที่รุ่นวันที่ 1 ม.ค. 2570 เปลี่ยนให้เองโดยไม่ได้ถาม: รายการเงินออมที่ลงไปแล้วถูกบวกเข้ากระเป๋าเงินออม
  // ถ้าผู้ใช้พิมพ์ยอดเงินออมไว้ ยอดอาจสูงเกินจริงเท่ากับยอดนี้ ให้ผู้ใช้ตรวจแล้วเลือกเอง
  function savingReview(state) {
    const box = state.wallets.find((w) => w.kind === 'save');
    if (!state.savingsMoved || state.savingsReviewed || !box || box.opening === 0) return null;
    const names = new Set(state.recurring.filter((r) => r.type === 'move' && r.to === box.id && /ออม/.test(r.name)).map((r) => r.name));
    const items = state.tx.filter((t) => t.recurring && t.type === 'move' && t.to === box.id && names.has(t.note) && t.date <= '2027-01-01');
    return items.length ? { count: items.length, total: sum(items) } : null;
  }

  function restore(text) {
    const data = JSON.parse(text);
    const lists = ['wallets', 'cats', 'tx', 'quick', 'recurring', 'paydays'];
    if (!data || data.version !== 1 || !lists.every((k) => Array.isArray(data[k])) || typeof data.shops !== 'object') {
      throw new Error('ไฟล์นี้ไม่ใช่ไฟล์สำรองของแอป');
    }
    return upgrade(data);
  }

  const api = { toInstallment, planOf, editPlan, compareTerms, judgeTerms, newState, parked, allowance, period, upcomingList, dueOn, cardPlan, savingGuesses, makeSaving, savingReview, credit, logSlip, slipReport, budgetPlan, proposeBudget, installment, cycle, summary, totalBudget, suggestBudgets, insights, advice, report, planner, pickInstallments, judge, survival, cardStatus, postRecurring, balance, isDuplicate, parseDates, payee, restore, addDays, addMonth, newId, round };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Store = api;
})(this);
