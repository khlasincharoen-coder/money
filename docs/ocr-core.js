// แปลงบางส่วนจาก runtime/line_engine.py และ thai_norm.py ของ OpenThai2.2-OCR-Text (iApp, Apache-2.0)
// รองรับเฉพาะภาพตั้งตรง เช่น ภาพหน้าจอสลิป: ไม่มีการแก้ภาพเอียง กลับหัว โค้ง หรือแยกหลายคอลัมน์
// ภาพทุกภาพในไฟล์นี้คือ { data, w, h, c } โดย c คือจำนวนช่องสีต่อจุด
(function (root) {
  // ย่อขยายแบบเดียวกับ cv2.resize (bilinear, จุดกึ่งกลางพิกเซล) เฉพาะส่วน rect ของภาพต้นทาง
  function resize(src, rect, w, h) {
    const { c } = src;
    const out = new Uint8ClampedArray(w * h * c);
    const axis = (n, start, size) => Array.from({ length: n }, (_, i) => {
      const p = Math.min(Math.max((i + 0.5) * size / n - 0.5, 0), size - 1);
      const a = Math.floor(p);
      return [start + a, start + Math.min(a + 1, size - 1), p - a];
    });
    const xs = axis(w, rect.x0, rect.x1 - rect.x0);
    const ys = axis(h, rect.y0, rect.y1 - rect.y0);
    for (let y = 0; y < h; y++) {
      const [y0, y1, fy] = ys[y];
      for (let x = 0; x < w; x++) {
        const [x0, x1, fx] = xs[x];
        for (let k = 0; k < c; k++) {
          const at = (yy, xx) => src.data[(yy * src.w + xx) * c + k];
          const top = at(y0, x0) * (1 - fx) + at(y0, x1) * fx;
          const bottom = at(y1, x0) * (1 - fx) + at(y1, x1) * fx;
          out[(y * w + x) * c + k] = top * (1 - fy) + bottom * fy;
        }
      }
    }
    return { data: out, w, h, c };
  }

  function median(values) {
    const s = Array.from(values).sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }

  // ภาพ BGR ของหนึ่งบรรทัด -> ตัวหนังสือเข้มบนพื้นขาว ไม่ว่าพื้นเดิมสีอะไร (ภาพเทา 1 ช่อง)
  function flatten(img) {
    const { data, w, h } = img;
    const gray = new Uint8ClampedArray(w * h);
    for (let i = 0; i < w * h; i++) gray[i] = 0.114 * data[i * 3] + 0.587 * data[i * 3 + 1] + 0.299 * data[i * 3 + 2];
    const k = Math.max(2, Math.floor(h / 6));
    const bg = new Float32Array(w);
    const column = [];
    for (let x = 0; x < w; x++) {
      column.length = 0;
      for (let y = 0; y < k; y++) column.push(gray[y * w + x], gray[(h - 1 - y) * w + x]);
      bg[x] = Math.floor(median(column));
    }
    const half = Math.max(3, Math.min(h | 1, 255)) >> 1;
    const smooth = new Float32Array(w);
    for (let x = 0; x < w; x++) {
      const win = [];
      for (let d = -half; d <= half; d++) win.push(bg[Math.min(Math.max(x + d, 0), w - 1)]);
      smooth[x] = median(win);
    }
    const diff = new Float32Array(w * h);
    const hist = new Array(256).fill(0);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const d = Math.abs(gray[y * w + x] - smooth[x]);
        diff[y * w + x] = d;
        hist[Math.floor(d)]++;
      }
    }
    let seen = 0, hi = 0;
    while (hi < 255 && (seen += hist[hi]) < 0.98 * w * h) hi++;
    hi = Math.max(hi, 24);
    const out = new Uint8ClampedArray(w * h);
    for (let i = 0; i < w * h; i++) out[i] = Math.floor(255 - Math.min(diff[i] * 255 / hi, 255));
    return { data: out, w, h, c: 1 };
  }

  // แผนที่ความน่าจะเป็นจากตัวหาบรรทัด -> กรอบสี่เหลี่ยมตั้งตรง (พิกัดบนแผนที่)
  function findBoxes(prob, w, h, opt) {
    const seen = new Uint8Array(w * h);
    const boxes = [];
    for (let start = 0; start < w * h; start++) {
      if (seen[start] || !(prob[start] > opt.thresh)) continue;
      let x0 = w, y0 = h, x1 = 0, y1 = 0, sum = 0, n = 0;
      const stack = [start];
      seen[start] = 1;
      while (stack.length) {
        const i = stack.pop();
        const x = i % w, y = (i - x) / w;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        sum += prob[i]; n++;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx, yy = y + dy, j = yy * w + xx;
            if (xx < 0 || yy < 0 || xx >= w || yy >= h || seen[j] || !(prob[j] > opt.thresh)) continue;
            seen[j] = 1;
            stack.push(j);
          }
        }
      }
      const bw = x1 - x0, bh = y1 - y0;
      if (Math.min(bw, bh) < 3 || sum / n < opt.boxThresh) continue;
      const grow = (bw * bh * opt.unclip) / (2 * (bw + bh));
      boxes.push({ x0: x0 - grow, y0: y0 - grow, x1: x1 + grow, y1: y1 + grow });
    }
    return boxes;
  }

  // ตัดกรอบที่มีช่องว่างยาว (เช่น ป้ายด้านซ้ายกับตัวเลขด้านขวา) เป็นสองกรอบ
  function splitBox(img, box, ratio) {
    const w = box.x1 - box.x0, h = box.y1 - box.y0;
    if (w < 4 * h || h < 4) return [box];
    const g = flatten(resize(img, box, w, h));
    const segments = [];
    let start = null, blank = 0;
    for (let x = 0; x < w; x++) {
      let ink = false;
      for (let y = 0; y < h && !ink; y++) ink = g.data[y * w + x] < 128;
      if (ink) {
        if (start === null) start = x;
        else if (blank >= ratio * h) { segments.push([start, x - blank]); start = x; }
        blank = 0;
      } else if (start !== null) blank++;
    }
    if (start !== null) segments.push([start, w - blank]);
    if (!segments.length || (segments.length === 1 && segments[0][0] < ratio * h && w - segments[0][1] < ratio * h)) return [box];
    const pad = 0.15 * h;
    return segments.map(([a, b]) => ({
      ...box,
      x0: box.x0 + Math.max(0, Math.floor(a - pad)),
      x1: box.x0 + Math.min(w, Math.ceil(b + pad)),
    }));
  }

  function decode(probs, steps, classes, chars) {
    let text = '', sum = 0, n = 0, previous = -1;
    for (let t = 0; t < steps; t++) {
      let best = 0;
      for (let k = 1; k < classes; k++) if (probs[t * classes + k] > probs[t * classes + best]) best = k;
      if (best !== previous && best !== 0) {
        text += chars[best] || '';
        sum += probs[t * classes + best];
        n++;
      }
      previous = best;
    }
    return { text, confidence: n ? sum / n : 0 };
  }

  function canonical(text) {
    const vowel = 'ัิีึืฺุู็', tone = '่้๊๋์๎', nikhahit = 'ํ';
    const rank = (c) => (vowel.includes(c) ? 0 : tone.includes(c) ? 1 : 2);
    return text.normalize('NFC')
      .replace(new RegExp('[' + vowel + tone + nikhahit + ']{2,}', 'g'), (run) => [...new Set([...run].sort((a, b) => rank(a) - rank(b)))].join(''))
      .replace(/([่-๋]?)ํ([่-๋]?)า/g, '$1$2ำ')
      .replace(/เเ/g, 'แ')
      .replace(/(?<![\d.,])(\d{1,3}(?:,\d{3})*),(\d{2})(?![\d.,])/g, '$1.$2')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // จำนวนคำที่มีทั้งอักษรไทยและละตินปนกัน (อาการของฟอนต์ไม่มีหัว)
  const mixed = (text) => text.split(' ')
    .filter((word) => /[ก-๛]/.test(word))
    .reduce((n, word) => n + (word.match(/[A-Za-z]/g) || []).length, 0);

  function keep({ text, confidence }, height, lineHeight) {
    if (!text) return false;
    if (confidence < 0.8) return false;
    if (text.replace(/ /g, '').length >= 2) return true;
    return /^[0-9๐-๙A-Za-z]$/.test(text) && height >= 0.62 * lineHeight;
  }

  // เรียงกรอบจากบนลงล่าง กรอบที่อยู่ระดับเดียวกันรวมเป็นแถวเดียว เรียงซ้ายไปขวา
  function toRows(lines) {
    const rows = [];
    for (const line of [...lines].sort((a, b) => a.box.y0 + a.box.y1 - b.box.y0 - b.box.y1)) {
      const centre = (line.box.y0 + line.box.y1) / 2;
      const row = rows[rows.length - 1];
      if (row && centre < row.bottom) row.lines.push(line);
      else rows.push({ bottom: line.box.y1, lines: [line] });
    }
    return rows.map((r) => r.lines.sort((a, b) => a.box.x0 - b.box.x0).map((l) => l.text).join(' '));
  }

  // img: ภาพ BGR, models: { det, rec, rec2 } คือ InferenceSession, chars: รายการตัวอักษรของตัวอ่าน
  async function read(img, models, chars, ort) {
    const run = async (session, data, dims) => {
      const result = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', data, dims) });
      return result[session.outputNames[0]];
    };

    // หาบรรทัด: เติมขอบขาว ย่อด้านยาวเหลือ 1280 และปรับให้หารด้วย 32 ลงตัว
    const pad = Math.max(8, Math.floor(0.05 * Math.min(img.w, img.h)));
    const W = img.w + 2 * pad, H = img.h + 2 * pad;
    const framed = { data: new Uint8ClampedArray(W * H * 3).fill(255), w: W, h: H, c: 3 };
    for (let y = 0; y < img.h; y++) framed.data.set(img.data.subarray(y * img.w * 3, (y + 1) * img.w * 3), ((y + pad) * W + pad) * 3);
    const scale = Math.min(1280 / Math.max(W, H), 4);
    const rw = Math.max(32, Math.round(W * scale / 32) * 32), rh = Math.max(32, Math.round(H * scale / 32) * 32);
    const small = resize(framed, { x0: 0, y0: 0, x1: W, y1: H }, rw, rh);
    const mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
    const input = new Float32Array(3 * rw * rh);
    for (let k = 0; k < 3; k++) for (let i = 0; i < rw * rh; i++) input[k * rw * rh + i] = (small.data[i * 3 + k] / 255 - mean[k]) / std[k];
    const map = await run(models.det, input, [1, 3, rh, rw]);
    const [mh, mw] = map.dims.slice(-2);
    const sx = W / mw, sy = H / mh;
    const clamp = (v, max) => Math.round(Math.min(Math.max(v, 0), max));
    const boxes = findBoxes(map.data, mw, mh, { thresh: 0.2, boxThresh: 0.4, unclip: 1.4 })
      .map((b) => ({ x0: clamp(b.x0 * sx - pad, img.w), x1: clamp(b.x1 * sx - pad, img.w), y0: clamp(b.y0 * sy - pad, img.h), y1: clamp(b.y1 * sy - pad, img.h) }))
      .filter((b) => b.x1 - b.x0 >= 2 && b.y1 - b.y0 >= 2)
      .flatMap((b) => splitBox(img, b, 1.2));

    // อ่านทีละบรรทัดที่ความสูง 48 จุด
    const recognize = async (session, line) => {
      const data = new Float32Array(3 * 48 * line.w);
      for (let i = 0; i < 48 * line.w; i++) data[i] = data[i + 48 * line.w] = data[i + 96 * line.w] = line.data[i] / 127.5 - 1;
      const out = await run(session, data, [1, 3, 48, line.w]);
      const [steps, classes] = out.dims.slice(-2);
      const result = decode(out.data, steps, classes, chars);
      return { text: canonical(result.text), confidence: result.confidence };
    };
    const heights = boxes.filter((b) => b.x1 - b.x0 >= 2 * (b.y1 - b.y0)).map((b) => b.y1 - b.y0);
    const lineHeight = heights.length ? median(heights) : 1;
    const lines = [];
    for (const box of boxes) {
      const width = Math.min(3200, Math.max(16, Math.ceil(48 * (box.x1 - box.x0) / (box.y1 - box.y0))));
      const line = flatten(resize(img, box, width, 48));
      let result = await recognize(models.rec, line);
      if (mixed(result.text) >= 1) {
        const second = await recognize(models.rec2, line);
        if (mixed(second.text) < mixed(result.text)) result = second;
      }
      if (keep(result, box.y1 - box.y0, lineHeight)) lines.push({ ...result, box });
    }
    return { text: toRows(lines).join('\n'), lines };
  }

  const api = { read, canonical, findBoxes, decode, toRows };
  if (typeof module !== 'undefined') module.exports = api;
  else root.OcrCore = api;
})(this);
