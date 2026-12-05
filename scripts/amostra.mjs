import fs from 'node:fs/promises';
import { abrirMotor, lerVoz, wav, TAXA } from '../chatterbox.js';
const [modelo, voz, saida, op, texto] = process.argv.slice(2);
const r = () => Math.round(process.memoryUsage().rss / 1e6) + ' MB';
let t = performance.now();
const m = await abrirMotor(modelo, JSON.parse(op));
console.log('abrir', Math.round(performance.now() - t), 'ms', r());
const v = await lerVoz(voz);
for (let k = 0; k < 2; k++) {
  t = performance.now(); const c = process.cpuUsage();
  const g = await m.gerar(texto, v); const ms = performance.now() - t, u = process.cpuUsage(c);
  let soma = 0, pico = 0; for (const x of g.som) { soma += x * x; pico = Math.max(pico, Math.abs(x)); }
  console.log(Math.round(ms), 'ms p/', (g.som.length / TAXA).toFixed(1), 's de fala; tokens', g.tokens, g.acabou, 'rms', Math.sqrt(soma / g.som.length).toFixed(3), 'pico', pico.toFixed(2), 'cpu', ((u.user + u.system) / 1000 / ms / 24 * 100).toFixed(0) + '%', r());
  await fs.writeFile(saida, wav(g.som));
}
