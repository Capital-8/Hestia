import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { pedidoParaBrief, validarBrief, construirSistema } from '../src/ia/index.js';

const raiz = new URL('../', import.meta.url);
const ler = (rel) => JSON.parse(readFileSync(new URL(rel, raiz), 'utf8'));
const schema = ler('contratos/brief.schema.json');
const arquivos = readdirSync(new URL('testes/briefs/', raiz)).filter((f) => /^brief-\d{2}-.+\.json$/.test(f)).sort();
const briefOk = ler('testes/briefs/' + arquivos[0]);
const CHAVE = 'sk-ant-SEGREDO-123';

const resposta = (brief, id = 'toolu_1') => ({
  ok: true, status: 200,
  json: async () => ({ content: [{ type: 'tool_use', id, name: 'emitir_brief', input: brief }], usage: { input_tokens: 10, output_tokens: 5 } }),
});
function falso(respostas) {
  const chamadas = [];
  const f = async (url, init) => {
    chamadas.push({ url, init, corpo: JSON.parse(init.body) });
    const r = respostas[Math.min(chamadas.length - 1, respostas.length - 1)];
    return typeof r === 'function' ? r() : r;
  };
  f.chamadas = chamadas;
  return f;
}
const args = (fetch, extra = {}) => ({ pedido: 'casa de 2 quartos', chave: CHAVE, fetch, schema, ...extra });

test('caminho feliz', async () => {
  const f = falso([resposta(briefOk)]);
  const r = await pedidoParaBrief(args(f));
  assert.deepEqual(r.brief, briefOk);
  assert.equal(r.tentativas, 1);
  assert.deepEqual(r.uso, { input_tokens: 10, output_tokens: 5 });
  assert.equal(f.chamadas.length, 1);
});

test('reparo: primeira inválida, segunda válida', async () => {
  const ruim = structuredClone(briefOk);
  ruim.comodos[2].tipo = 'quartos';
  const f = falso([resposta(ruim), resposta(briefOk, 'toolu_2')]);
  const r = await pedidoParaBrief(args(f));
  assert.equal(r.tentativas, 2);
  assert.equal(f.chamadas.length, 2);
  const msgs = f.chamadas[1].corpo.messages;
  const texto = JSON.stringify(msgs);
  assert.match(texto, /\/comodos\/2\/tipo: valor inválido 'quartos'/);
  assert.ok(msgs.some((m) => Array.isArray(m.content) && m.content.some((b) => b.type === 'tool_result' && b.tool_use_id === 'toolu_1')));
});

test('esgota tentativas e lança', async () => {
  const ruim = structuredClone(briefOk);
  ruim.lote.rua = 'X';
  const f = falso([resposta(ruim)]);
  await assert.rejects(pedidoParaBrief(args(f, { maxTentativas: 2 })), (e) => {
    assert.match(e.message, /2 tentativa/);
    assert.match(e.message, /\/lote\/rua/);
    assert.ok(!e.message.includes(CHAVE));
    return true;
  });
  assert.equal(f.chamadas.length, 2);
});

test('401 vira mensagem sem a chave', async () => {
  const f = falso([{ ok: false, status: 401, json: async () => ({ error: { message: `bad key ${CHAVE}` } }) }]);
  await assert.rejects(pedidoParaBrief(args(f)), (e) => {
    assert.match(e.message, /Chave de API inválida/);
    assert.ok(!e.message.includes(CHAVE));
    return true;
  });
});

test('erro de rede, 429 e 500 em português sem a chave', async () => {
  for (const [f, re] of [
    [async () => { throw new Error(`falhou ${CHAVE}`); }, /rede/],
    [falso([{ ok: false, status: 429, json: async () => ({}) }]), /Limite/],
    [falso([{ ok: false, status: 503, json: async () => ({}) }]), /problemas/],
  ]) {
    await assert.rejects(pedidoParaBrief(args(f)), (e) => { assert.match(e.message, re); assert.ok(!e.message.includes(CHAVE)); return true; });
  }
});

test('requisição: headers, corpo e chave só no header', async () => {
  const f = falso([resposta(briefOk)]);
  await pedidoParaBrief(args(f));
  const { url, init, corpo } = f.chamadas[0];
  assert.equal(url, 'https://api.anthropic.com/v1/messages');
  assert.equal(init.method, 'POST');
  assert.equal(init.headers['x-api-key'], CHAVE);
  assert.equal(init.headers['anthropic-version'], '2023-06-01');
  assert.equal(init.headers['content-type'], 'application/json');
  assert.equal(init.headers['anthropic-dangerous-direct-browser-access'], 'true');
  assert.equal(corpo.model, 'claude-sonnet-5-5');
  assert.ok(corpo.max_tokens > 0);
  assert.equal(corpo.system, construirSistema());
  assert.deepEqual(corpo.tool_choice, { type: 'tool', name: 'emitir_brief' });
  assert.equal(corpo.tools[0].name, 'emitir_brief');
  assert.equal(corpo.tools[0].input_schema.required.includes('comodos'), true);
  assert.equal(corpo.messages[0].role, 'user');
  assert.ok(!init.body.includes(CHAVE));
  const outros = Object.entries(init.headers).filter(([k, v]) => String(v).includes(CHAVE) && k !== 'x-api-key');
  assert.deepEqual(outros, []);
});

test('alteração com histórico envia o brief atual', async () => {
  const f = falso([resposta(briefOk)]);
  await pedidoParaBrief(args(f, { pedido: 'troque para 4 quartos', historico: [{ pedido: 'x', brief: briefOk }], modelo: 'claude-haiku-5-5' }));
  const c = f.chamadas[0].corpo;
  assert.equal(c.model, 'claude-haiku-5-5');
  assert.match(c.messages[0].content, /Brief atual/);
  assert.match(c.messages[0].content, new RegExp(`"semente":${briefOk.semente}`));
  assert.match(c.messages[0].content, /troque para 4 quartos/);
});

test('validarBrief aceita todos os briefs de teste', () => {
  assert.ok(arquivos.length >= 12);
  for (const a of arquivos) {
    const r = validarBrief(ler('testes/briefs/' + a));
    assert.deepEqual(r.erros, [], a);
    assert.equal(r.ok, true);
  }
});

test('validarBrief rejeita variações inválidas', () => {
  const v = (mut) => { const b = structuredClone(briefOk); mut(b); return validarBrief(b); };
  let r = v((b) => { b.lote.rua = 'X'; });
  assert.equal(r.ok, false); assert.match(r.erros.join('|'), /\/lote\/rua: valor inválido 'X'/);
  r = v((b) => { b.pavimentos.quantidade = 3; });
  assert.match(r.erros.join('|'), /\/pavimentos\/quantidade/);
  r = v((b) => { b.adjacencias.push({ a: 'sala', b: 'fantasma', tipo: 'contato' }); });
  assert.match(r.erros.join('|'), /inexistente 'fantasma'/);
  r = v((b) => { b.comodos[1].id = b.comodos[0].id; });
  assert.match(r.erros.join('|'), /id duplicado/);
  r = v((b) => { b.comodos[0].id = 'Sala 1'; });
  assert.match(r.erros.join('|'), /formato inválido/);
  r = v((b) => { b.comodos[0].area_alvo = 500; });
  assert.match(r.erros.join('|'), /excede/);
  r = v((b) => { b.comodos[0].area_alvo = -1; });
  assert.match(r.erros.join('|'), /area_alvo/);
  assert.equal(validarBrief(null).ok, false);
});
