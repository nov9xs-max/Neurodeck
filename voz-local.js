// Liga o processo da voz quando preciso e o desliga depois de um tempo parado, para devolver a memória.
import path from 'node:path';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { criarBaixador } from './voz-baixar.js';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const PARADO = 4 * 60e3, LIMITE = 90e3;

export function criarVozLocal({ pasta }) {
  const modelo = process.env.NEURODECK_VOZ || path.join(pasta, 'voz');
  const arquivos = criarBaixador(modelo);
  const pedidos = new Map();
  let proc = null, n = 0, relogio = null;
  const descansar = () => { clearTimeout(relogio); if (!pedidos.size) relogio = setTimeout(() => proc?.kill(), PARADO); };
  function ligar() {
    if (proc) return;
    const p = proc = fork(path.join(AQUI, 'voz-processo.js'), [modelo, path.join(AQUI, 'vozes')], { serialization: 'advanced', windowsHide: true });
    p.on('message', m => {
      const q = pedidos.get(m.n);
      if (!q) return;
      pedidos.delete(m.n); clearTimeout(q.limite); descansar();
      if (m.erro) q.nao(new Error(m.erro)); else q.sim(Buffer.from(m.wav));
    });
    const caiu = () => { if (proc !== p) return; proc = null; for (const q of pedidos.values()) { clearTimeout(q.limite); q.nao(new Error('O processo da voz parou')); } pedidos.clear(); };
    p.on('exit', caiu); p.on('error', caiu);
  }
  return {
    arquivos,
    aquecer() { if (arquivos.completa) { ligar(); descansar(); } },
    falar(texto, voz, sinal) {
      if (!arquivos.completa) return Promise.reject(new Error('A voz local não está instalada'));
      if (sinal?.aborted) return Promise.reject(new Error('cancelada'));
      ligar(); clearTimeout(relogio);
      const meu = ++n;
      return new Promise((sim, nao) => {
        const limite = setTimeout(() => { pedidos.delete(meu); proc?.kill(); nao(new Error('A voz demorou demais')); }, LIMITE);
        pedidos.set(meu, { sim, nao, limite });
        sinal?.addEventListener('abort', () => proc?.connected && pedidos.has(meu) && proc.send({ cancelar: meu }));
        proc.send({ n: meu, texto, voz });
      });
    },
  };
}
