/* อ่านภาพนอกเธรดหลัก หน้าจอจะได้ไม่ค้าง */
importScripts('vendor/ort/ort.wasm.min.js', 'ocr-core.js');
ort.env.wasm.wasmPaths = new URL('vendor/ort/', self.location.href).href;
ort.env.wasm.numThreads = 1;

let ready;
const load = async () => {
  const dir = 'vendor/openthai/';
  const dict = await (await fetch(dir + 'rec_dict.txt')).text();
  const models = {};
  for (const name of ['det', 'rec', 'rec2']) models[name] = await ort.InferenceSession.create(dir + name + '.onnx');
  return { models, chars: ['', ...dict.split('\n').filter(Boolean), ' '] };
};

self.onmessage = async ({ data }) => {
  try {
    ready ||= load().catch((e) => { ready = null; throw e; });
    const { models, chars } = await ready;
    const result = await OcrCore.read(data, models, chars, ort);
    self.postMessage({ text: result.text });
  } catch (e) {
    self.postMessage({ error: e.message || String(e) });
  }
};
