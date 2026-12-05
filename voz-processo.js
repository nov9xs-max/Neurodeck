// Processo separado da voz: carrega o modelo, gera uma fala por vez e devolve o WAV.
import os from 'node:os';
import path from 'node:path';
import { abrirMotor, lerVoz, wav, TAXA } from './chatterbox.js';

try { os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* segue na prioridade normal */ }
const [modelo, vozes] = process.argv.slice(2);
const motor = abrirMotor(modelo, { fios: Math.max(2, Math.min(8, Math.floor(os.availableParallelism() / 3))) });
motor.then(() => process.send({ aberto: true }), e => { console.error('voz', e.message); process.exit(1); });
const prontas = new Map(), cancelados = new Set();
let fila = Promise.resolve();

// Tira o silêncio das pontas e iguala o volume.
function acabar(som) {
  const alto = v => Math.abs(v) > 0.012;
  let a = som.findIndex(alto), b = som.findLastIndex(alto);
  if (a < 0) throw new Error('A voz veio muda');
  a = Math.max(0, a - TAXA * 0.05 | 0); b = Math.min(som.length, b + TAXA * 0.15 | 0);
  const s = som.slice(a, b);
  let e = 0, n = 0, pico = 0;
  for (const v of s) { if (alto(v)) { e += v * v; n++; } pico = Math.max(pico, Math.abs(v)); }
  const g = Math.min(0.12 / Math.sqrt(e / n), 0.97 / pico);
  return s.map(v => v * g);
}
async function atender({ n, texto, voz }) {
  try {
    const m = await motor;
    if (!prontas.has(voz)) prontas.set(voz, lerVoz(path.join(vozes, voz + '.voz')));
    const v = await prontas.get(voz), letras = texto.replace(/\[[a-z ]+\]/g, '').length;
    // Se a fala não terminar ou sair com duração estranha, tenta mais uma vez.
    for (let k = 0; k < 2; k++) {
      if (cancelados.has(n)) throw new Error('cancelada');
      const g = await m.gerar(texto, v, { maximo: Math.min(900, 80 + letras * 4), parar: () => cancelados.has(n) });
      const som = g.acabou && acabar(g.som), ritmo = som && letras / (som.length / TAXA);
      if (som && ritmo > 5 && ritmo < 30) return process.send({ n, wav: wav(som) });
    }
    throw new Error('A fala saiu irregular');
  } catch (e) { process.send({ n, erro: e.message }); }
  finally { cancelados.delete(n); }
}
process.on('message', p => { if (p.cancelar) cancelados.add(p.cancelar); else fila = fila.then(() => atender(p)); });
process.on('disconnect', () => process.exit());
