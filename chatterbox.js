// Voz da Judy gerada neste PC com o Chatterbox Turbo (Resemble AI, licença MIT).
import fs from 'node:fs/promises';
import path from 'node:path';
import ort from 'onnxruntime-node';
import { Tokenizer } from '@huggingface/tokenizers';

export const TAXA = 24000;
const INICIO = 6561, FIM = 6562, SILENCIO = 4299, CABECAS = 16, TAM_CABECA = 64;
const i64 = (l, dims) => new ort.Tensor('int64', BigInt64Array.from(l, BigInt), dims);

// Sorteia o próximo pedaço de som: é o que dá variação de entonação à fala.
function sortear(logits, usados, { temperatura, topK, topP, repete }) {
  const l = Float32Array.from(logits);
  for (const t of usados) l[t] = l[t] < 0 ? l[t] * repete : l[t] / repete;
  const ordem = Array.from(l.keys()).sort((a, b) => l[b] - l[a]).slice(0, topK);
  const maior = l[ordem[0]], p = ordem.map(i => Math.exp((l[i] - maior) / temperatura));
  const total = p.reduce((a, b) => a + b, 0);
  let soma = 0, n = 0;
  while (n < p.length && soma < topP * total) soma += p[n++];
  let r = Math.random() * soma;
  for (let i = 0; i < n; i++) if ((r -= p[i]) <= 0) return ordem[i];
  return ordem[0];
}

export async function abrirMotor(pasta, { lm = 'language_model_q4', decodificador = 'conditional_decoder_fp16', ondeLm = ['cpu'], ondeDec = ['cpu'], fios = 6 } = {}) {
  const abrir = (n, onde) => ort.InferenceSession.create(path.join(pasta, n + '.onnx'), { executionProviders: onde, intraOpNumThreads: fios, logSeverityLevel: 3, ...(onde[0] === 'dml' && { enableMemPattern: false, executionMode: 'sequential' }) });
  const ler = async n => JSON.parse(await fs.readFile(path.join(pasta, n), 'utf8'));
  const tok = new Tokenizer(await ler('tokenizer.json'), await ler('tokenizer_config.json'));
  const [emb, modelo, dec] = await Promise.all([abrir('embed_tokens_fp16', ['cpu']), abrir(lm, ondeLm), abrir(decodificador, ondeDec)]);
  const embutir = async ids => Object.values(await emb.run({ [emb.inputNames[0]]: i64(ids, [1, ids.length]) }))[0];
  const passados = modelo.inputNames.filter(n => n.startsWith('past_key_values'));
  const tipo = n => modelo.inputMetadata.find(m => m.name === n)?.type ?? 'float32';

  // voz: { cond, prompt, falante, tracos } gerados uma vez a partir da gravação de referência.
  async function gerar(texto, voz, { temperatura = 0.8, topK = 1000, topP = 0.95, repete = 1.2, maximo = 900, parar } = {}) {
    const ids = tok.encode(texto).ids;
    const t = await embutir(ids), dim = t.dims[2];
    const junto = new Float32Array(voz.cond.data.length + t.data.length);
    junto.set(voz.cond.data); junto.set(t.data, voz.cond.data.length);
    let entrada = new ort.Tensor('float32', junto, [1, junto.length / dim, dim]);
    let visto = entrada.dims[1], posicoes = Array.from({ length: visto }, (_, i) => i);
    let memoria = Object.fromEntries(passados.map(n => [n, new ort.Tensor(tipo(n), tipo(n) === 'float16' ? new Uint16Array(0) : new Float32Array(0), [1, CABECAS, 0, TAM_CABECA])]));
    const fala = [], usados = new Set([INICIO]);
    let acabou = false;
    while (fala.length < maximo) {
      if (parar?.()) throw new Error('cancelada');
      const s = await modelo.run({ inputs_embeds: entrada, attention_mask: i64(Array(visto).fill(1), [1, visto]), position_ids: i64(posicoes, [1, posicoes.length]), ...memoria });
      const g = s[modelo.outputNames[0]], v = g.dims[2];
      const prox = sortear(g.data.subarray(g.data.length - v), usados, { temperatura, topK, topP, repete });
      if (prox === FIM) { acabou = true; break; }
      fala.push(prox); usados.add(prox);
      memoria = Object.fromEntries(passados.map((n, i) => [n, s[modelo.outputNames[i + 1]]]));
      posicoes = [visto++];
      entrada = await embutir([prox]);
    }
    const tudo = [...Array.from(voz.prompt.data, Number), ...fala, SILENCIO, SILENCIO, SILENCIO];
    const som = await dec.run({ speech_tokens: i64(tudo, [1, tudo.length]), speaker_embeddings: voz.falante, speaker_features: voz.tracos });
    return { som: Object.values(som)[0].data, acabou, tokens: fala.length };
  }
  const fechar = () => Promise.all([emb, modelo, dec].map(s => s.release()));
  return { gerar, fechar };
}

/* ---------- vozes prontas em arquivo ---------- */
const PARTES = ['cond', 'prompt', 'falante', 'tracos'];
export async function salvarVoz(arquivo, voz) {
  const topo = [], dados = [];
  for (const p of PARTES) {
    const { type, dims, data } = voz[p], b = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    topo.push({ p, type, dims, n: b.length }); dados.push(b);
  }
  const t = Buffer.from(JSON.stringify(topo)), n = Buffer.alloc(4);
  n.writeUInt32LE(t.length);
  await fs.writeFile(arquivo, Buffer.concat([n, t, ...dados]));
}
export async function lerVoz(arquivo) {
  const b = await fs.readFile(arquivo), n = b.readUInt32LE(0), voz = {};
  let o = 4 + n;
  for (const { p, type, dims, n: tam } of JSON.parse(b.subarray(4, o).toString())) {
    const copia = new Uint8Array(b.subarray(o, o += tam)).buffer;
    voz[p] = new ort.Tensor(type, type === 'int64' ? new BigInt64Array(copia) : new Float32Array(copia), dims);
  }
  return voz;
}

export function wav(som) {
  const b = Buffer.alloc(44 + som.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + som.length * 2, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(TAXA, 24); b.writeUInt32LE(TAXA * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(som.length * 2, 40);
  som.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  return b;
}
