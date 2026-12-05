// Baixa o modelo da voz natural do Hugging Face, numa versão fixa, e confere cada arquivo antes de usar.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const BASE = process.env.NEURODECK_VOZ_URL || 'https://huggingface.co/ResembleAI/chatterbox-turbo-ONNX/resolve/d21799bd0354adb85e348b8a0442a8405110a2cf/';
export const ARQUIVOS = [
  ['tokenizer_config.json', 414, '0d637373c70a54c3c7202c0c12b40ff4f346c329960283f5a88031717d73c66f'],
  ['tokenizer.json', 3562272, '3f04e34bea22f9144d1a19151154095bc9ce0430bf421304f5797e716288a906'],
  ['onnx/embed_tokens_fp16.onnx', 1754, 'f7a7a83e91337e10add2fad054544421f9080e27b72af1aef27f339a1a66776c'],
  ['onnx/embed_tokens_fp16.onnx_data', 116406272, 'cdda886a9e58ad39059fe8f6cf5a3a628994a1a2dfc1a8b58502c252fec70327'],
  ['onnx/language_model_q4.onnx', 274572, 'b39d03d3f8b943b9e60c6fce3fb41191dbc1df4589f913291db1e214eef669b1'],
  ['onnx/language_model_q4.onnx_data', 204456572, '2c029dc0acf48752473d8c74c72b5ceaaad76b9886fe106eaf2022142d5b5d5e'],
  ['onnx/conditional_decoder_fp16.onnx', 2104016, 'cbdc0281548eb90a02fa2430647237df63fa0cb695e42b91c10b860b9b6d2230'],
  ['onnx/conditional_decoder_fp16.onnx_data', 384019328, 'c6c3e79e6ff86bc41f77381a3d67b8edaa16b13e43a2700ca8159d0894bd594a'],
].map(([rota, tam, hash]) => ({ rota, tam, hash, nome: path.posix.basename(rota) }));
const TOTAL = ARQUIVOS.reduce((a, f) => a + f.tam, 0);

export function criarBaixador(pasta) {
  let parar = null, feito = 0, falha = '';
  // Um arquivo só recebe o nome final depois de conferido, então existir com o tamanho certo basta.
  const tem = f => fs.statSync(path.join(pasta, f.nome), { throwIfNoEntry: false })?.size === f.tam;
  let completa = ARQUIVOS.every(tem);
  async function baixar() {
    if (parar || completa) return;
    const meu = parar = new AbortController();
    feito = 0; falha = '';
    try {
      fs.mkdirSync(pasta, { recursive: true });
      const { bavail, bsize } = fs.statfsSync(pasta);
      if (bavail * bsize < TOTAL * 1.2) throw new Error('Falta espaço no disco');
      for (const f of ARQUIVOS) {
        if (tem(f)) { feito += f.tam; continue; }
        const parte = path.join(pasta, f.nome + '.parte'), conta = crypto.createHash('sha256');
        const r = await fetch(BASE + f.rota, { signal: meu.signal });
        if (!r.ok) throw new Error('O download falhou');
        // Sem dados por 30 segundos, desiste.
        let vigia = setTimeout(() => meu.abort(new Error('A internet parou')), 30000);
        const medir = new Transform({ transform(b, _, ok) { conta.update(b); feito += b.length; vigia.refresh(); ok(null, b); } });
        try { await pipeline(Readable.fromWeb(r.body), medir, fs.createWriteStream(parte), { signal: meu.signal }); } finally { clearTimeout(vigia); }
        if (conta.digest('hex') !== f.hash) { fs.rmSync(parte, { force: true }); throw new Error('Arquivo corrompido'); }
        fs.renameSync(parte, path.join(pasta, f.nome));
      }
      completa = true;
    } catch (e) {
      const m = meu.signal.aborted ? meu.signal.reason?.message : e.message;
      falha = meu.signal.reason === 'usuario' ? '' : /^(Falta|O down|A inter|Arquivo)/.test(m) ? m : 'Sem conexão';
      console.error('baixar voz', e.message);
    } finally { parar = null; }
  }
  return {
    get completa() { return completa; },
    baixar,
    parar() { parar?.abort('usuario'); },
    status: () => ({ instalada: completa, baixando: !!parar, feito, total: TOTAL, falha }),
  };
}
