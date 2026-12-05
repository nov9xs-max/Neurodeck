// Prepara vozes a partir de gravações de referência: node scripts/voz.mjs <pasta do modelo> <saída> <gravação.wav>...
import fs from 'node:fs/promises';
import path from 'node:path';
import ort from 'onnxruntime-node';
import { salvarVoz, TAXA } from '../chatterbox.js';

const [modelo, saida, ...gravacoes] = process.argv.slice(2);
function lerWav(b) {
  let o = 12, taxa = 0, canais = 1;
  while (o < b.length) {
    const id = b.toString('latin1', o, o + 4), n = b.readUInt32LE(o + 4);
    if (id === 'fmt ') { canais = b.readUInt16LE(o + 10); taxa = b.readUInt32LE(o + 12); }
    if (id === 'data') { const s = new Float32Array(Math.min(n, b.length - o - 8) / 2 / canais); for (let i = 0; i < s.length; i++) s[i] = b.readInt16LE(o + 8 + i * 2 * canais) / 32768; return { s, taxa }; }
    o += 8 + n + (n & 1);
  }
  throw new Error('WAV sem áudio');
}
// Reamostra com filtro sinc em janela.
function reamostrar(s, de, para) {
  const r = para / de, corte = Math.min(1, r), L = 32, fora = new Float32Array(Math.floor(s.length * r));
  for (let i = 0; i < fora.length; i++) {
    const c = i / r;
    let v = 0;
    for (let k = Math.ceil(c - L); k <= c + L; k++) {
      const x = c - k, y = Math.PI * x * corte;
      v += (s[k] || 0) * corte * (y ? Math.sin(y) / y : 1) * (0.5 + 0.5 * Math.cos(Math.PI * x / L));
    }
    fora[i] = v;
  }
  return fora;
}
const enc = await ort.InferenceSession.create(path.join(modelo, 'speech_encoder_fp16.onnx'), { logSeverityLevel: 3 });
console.log(enc.inputNames, enc.outputNames);
await fs.mkdir(saida, { recursive: true });
for (const g of gravacoes) {
  const { s, taxa } = lerWav(await fs.readFile(g));
  const a = reamostrar(s, taxa, TAXA);
  const r = await enc.run({ [enc.inputNames[0]]: new ort.Tensor('float32', a, [1, a.length]) });
  const [cond, prompt, falante, tracos] = enc.outputNames.map(n => r[n]);
  await salvarVoz(path.join(saida, path.basename(g, '.wav') + '.voz'), { cond, prompt, falante, tracos });
  console.log(path.basename(g), (a.length / TAXA).toFixed(1) + ' s', [cond, prompt, falante, tracos].map(t => t.type + t.dims).join(' '));
}
