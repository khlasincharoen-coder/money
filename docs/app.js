const $ = (id) => document.getElementById(id);
const showSpoken = (r) => `ชื่อ: ${r.name || '-'}\nยอด: ${r.amount ?? 'ไม่พบ'}\nหมวด: ${r.category}`;
const showSlip = (r) => `ยอด: ${r.amount ?? 'ไม่พบ'}\nวันที่: ${r.date ?? 'ไม่พบ'}`;

const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
$('mode').textContent = standalone ? 'กำลังเปิดจากหน้าจอโฮม' : 'กำลังเปิดในเบราว์เซอร์ (ลองจากหน้าจอโฮมด้วย)';

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
$('talk').onclick = () => {
  if (!Recognition) { $('talkOut').textContent = 'ใช้ไม่ได้: เครื่องนี้ไม่เปิดให้หน้าเว็บรับเสียง'; return; }
  const rec = new Recognition();
  rec.lang = 'th-TH';
  let done = false;
  const finish = (message) => { done = true; clearTimeout(timer); $('talkOut').textContent = message; };
  const timer = setTimeout(() => { finish('ใช้ไม่ได้: รอ 12 วินาทีแล้วไม่ได้ข้อความ'); rec.abort(); }, 12000);
  rec.onresult = (e) => {
    const heard = e.results[0][0].transcript;
    finish(`ได้ยิน: ${heard}\n${showSpoken(Parse.parseSpoken(heard))}`);
  };
  rec.onerror = (e) => { if (!done) finish(`ใช้ไม่ได้: ${e.error}`); };
  rec.onend = () => { if (!done) finish('ใช้ไม่ได้: จบโดยไม่ได้ข้อความ'); };
  $('talkOut').textContent = 'กำลังฟัง...';
  try { rec.start(); } catch (e) { finish(`ใช้ไม่ได้: ${e.message}`); }
};

$('typed').oninput = (e) => { $('typedOut').textContent = showSpoken(Parse.parseSpoken(e.target.value)); };
$('pasted').oninput = (e) => { $('pastedOut').textContent = showSlip(Parse.parseSlip(e.target.value)); };

let workerPromise;
const getWorker = () => (workerPromise ||= Tesseract.createWorker(['tha', 'eng'], 1, {
  workerPath: new URL('vendor/worker.min.js', location.href).href,
  corePath: new URL('vendor', location.href).href,
  langPath: new URL('vendor/lang', location.href).href,
  workerBlobURL: false,
}).catch((e) => { workerPromise = null; throw e; }));

$('slip').onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  $('slipOut').textContent = 'กำลังอ่าน...';
  $('slipRaw').textContent = '';
  const start = Date.now();
  try {
    const worker = await getWorker();
    const { data } = await worker.recognize(file);
    $('slipRaw').textContent = data.text;
    $('slipOut').textContent = `${showSlip(Parse.parseSlip(data.text))}\nใช้เวลา ${((Date.now() - start) / 1000).toFixed(1)} วินาที`;
  } catch (err) {
    $('slipOut').textContent = `อ่านไม่สำเร็จ: ${err.message || err}`;
  }
  e.target.value = '';
};

// ภาพจากไฟล์ -> BGR บนพื้นขาว ย่อด้านยาวไม่เกิน 2800 จุดเพื่อไม่ให้หน่วยความจำมือถือเต็ม
async function toPixels(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 2800 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data;
  const data = new Uint8ClampedArray(canvas.width * canvas.height * 3);
  for (let i = 0; i < canvas.width * canvas.height; i++) {
    data[i * 3] = rgba[i * 4 + 2];
    data[i * 3 + 1] = rgba[i * 4 + 1];
    data[i * 3 + 2] = rgba[i * 4];
  }
  return { data, w: canvas.width, h: canvas.height, c: 3 };
}

let ocrWorker;
function readWithModel(pixels) {
  ocrWorker ||= new Worker('ocr-worker.js');
  return new Promise((resolve, reject) => {
    const fail = (message) => { ocrWorker.terminate(); ocrWorker = null; reject(new Error(message)); };
    ocrWorker.onmessage = ({ data }) => (data.error ? fail(data.error) : resolve(data.text));
    ocrWorker.onerror = (e) => fail(e.message || 'ตัวอ่านหยุดทำงาน');
    ocrWorker.postMessage(pixels, [pixels.data.buffer]);
  });
}

$('slip2').onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  e.target.disabled = true;
  $('slip2Out').textContent = 'กำลังอ่าน...';
  $('slip2Raw').textContent = '';
  const start = Date.now();
  try {
    const text = await readWithModel(await toPixels(file));
    $('slip2Raw').textContent = text;
    $('slip2Out').textContent = `${showSlip(Parse.parseSlip(text))}\nใช้เวลา ${((Date.now() - start) / 1000).toFixed(1)} วินาที`;
  } catch (err) {
    $('slip2Out').textContent = `อ่านไม่สำเร็จ: ${err.message || err}`;
  }
  e.target.disabled = false;
  e.target.value = '';
};
