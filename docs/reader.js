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
