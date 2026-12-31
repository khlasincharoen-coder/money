// แยกข้อความเป็น ชื่อรายการ ยอดเงิน หมวด และวันที่
(function (root) {
  const CATEGORIES = [
    ['อาหารและเครื่องดื่ม', /ข้าว|ก๋วยเตี๋ยว|กาแฟ|ชา|น้ำดื่ม|ส้มตำ|หมู|ไก่|ขนม|นม|อาหาร/],
    ['น้ำมัน', /น้ำมัน|ปั๊ม/],
    ['การเดินทาง', /รถ|แท็กซี่|วิน|ทางด่วน|ตั๋ว|เดินทาง/],
    ['สุขภาพ', /ยา|หมอ|คลินิก|โรงพยาบาล/],
    ['ช้อปปิ้ง', /เสื้อ|กางเกง|รองเท้า|กระเป๋า/],
    ['บันเทิง', /หนัง|เกม|เพลง/],
  ];
  const MONTHS = ['ม.ค', 'ก.พ', 'มี.ค', 'เม.ย', 'พ.ค', 'มิ.ย', 'ก.ค', 'ส.ค', 'ก.ย', 'ต.ค', 'พ.ย', 'ธ.ค'];

  const toArabic = (s) => s.replace(/[๐-๙]/g, (d) => d.charCodeAt(0) - 0x0e50);
  const toNumber = (s) => Number(s.replace(/,/g, ''));
  const NUMBER = /\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g;

  function category(name) {
    const hit = CATEGORIES.find(([, re]) => re.test(name));
    return hit ? hit[0] : 'อื่น ๆ';
  }

  function parseSpoken(input) {
    const text = toArabic(String(input)).trim();
    const found = [...text.matchAll(NUMBER)];
    if (!found.length) return { name: text, amount: null, category: category(text) };
    const last = found[found.length - 1];
    const name = (text.slice(0, last.index) + text.slice(last.index + last[0].length))
      .replace(/บาท/g, '').replace(/\s+/g, ' ').trim();
    return { name, amount: toNumber(last[0]), category: category(name) };
  }

  // ตัวอ่านภาพมักแทรกช่องว่างระหว่างตัวอักษรไทย จึงเทียบคำโดยตัดช่องว่างออก
  function parseSlip(input) {
    // ตัวอ่านภาพให้สระอำเป็นสองอักขระ (นิคหิตกับสระอา) จึงรวมกลับก่อน
    const lines = toArabic(String(input)).replace(/\u0e4d\s*\u0e32/g, '\u0e33').split('\n').map((l) => l.trim()).filter(Boolean);
    const tight = lines.map((l) => l.replace(/\s+/g, ''));
    const money = /(\d{1,3}(?:,\d{3})+|\d+)\.\d{2}(?!\d)/g;
    const amountsIn = (i) => ((lines[i] || '').replace(/(\d)\s*([.,])\s*(\d)/g, '$1$2$3').match(money) || []).map(toNumber);
    const isFee = (i) => /ธรรมเนียม|fee/i.test(tight[i] || '');

    let amount = null;
    for (let i = 0; i < lines.length && amount === null; i++) {
      if (!/จำนวน|ยอดเงิน|ยอดชำระ|amount/i.test(tight[i]) || isFee(i)) continue;
      const near = amountsIn(i).concat(isFee(i + 1) ? [] : amountsIn(i + 1)).filter((n) => n > 0);
      if (near.length) amount = near[0];
    }
    if (amount === null) {
      const all = lines.flatMap((_, i) => (isFee(i) ? [] : amountsIn(i))).filter((n) => n > 0);
      if (all.length) amount = Math.max(...all);
    }

    let date = null;
    for (const line of lines) {
      for (let m = 0; m < 12 && !date; m++) {
        const month = [...MONTHS[m].replace(/\./g, '')].join('\\s*\\.?\\s*');
        const hit = line.match(new RegExp('(\\d{1,2})\\s*' + month + '\\s*\\.?\\s*(\\d{4}|\\d{2})(?!\\d)'));
        if (!hit) continue;
        let year = Number(hit[2]);
        if (year < 100) year += 2500;
        if (year > 2400) year -= 543;
        date = `${year}-${String(m + 1).padStart(2, '0')}-${hit[1].padStart(2, '0')}`;
      }
      if (date) break;
    }
    return { amount, date };
  }

  const api = { parseSpoken, parseSlip };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Parse = api;
})(this);
