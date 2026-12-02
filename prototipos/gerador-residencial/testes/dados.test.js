// Validação estrutural dos dados: regras e briefs de teste.
// Sem biblioteca. Os enums vêm dos contratos em contratos/, não são copiados aqui.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const raiz = new URL('../', import.meta.url);
const ler = (rel) => JSON.parse(readFileSync(new URL(rel, raiz), 'utf8'));

const schemaRegras = ler('contratos/regras.schema.json');
const schemaBrief = ler('contratos/brief.schema.json');
const regras = ler('dados/regras.br-generico.json');

const TIPOS = schemaBrief.$defs.comodo.properties.tipo.enum;
const RUAS = schemaBrief.properties.lote.properties.rua.enum;
const ADJ_TIPOS = schemaBrief.properties.adjacencias.items.properties.tipo.enum;
const ADJ_FORCAS = schemaBrief.properties.adjacencias.items.properties.forca.enum;
const ORIENTACOES = schemaBrief.$defs.comodo.properties.orientacao_preferida.items.enum;
const ESTILO = schemaBrief.$defs.estilo_fachada.properties;

const GRUPOS = schemaRegras.properties.regras.items.properties.grupo.enum;
const UNIDADES = schemaRegras.properties.regras.items.properties.unidade.enum;
const DUREZAS = schemaRegras.properties.regras.items.properties.dureza.enum;
const ITEM_REGRA = schemaRegras.properties.regras.items;

const ehNumero = (v) => typeof v === 'number' && Number.isFinite(v);
const naoVazio = (v) => typeof v === 'string' && v.trim() !== '';
const campos = (obj, permitidos, onde) =>
  Object.keys(obj)
    .filter((k) => !permitidos.includes(k))
    .map((k) => `${onde}: campo desconhecido "${k}"`);
const faltam = (obj, obrigatorios, onde) =>
  obrigatorios.filter((c) => obj[c] === undefined).map((c) => `${onde}: falta "${c}"`);
const enumErro = (v, lista, onde, nome) =>
  v === undefined || lista.includes(v) ? [] : [`${onde}: ${nome} inválido "${v}"`];

// ---------- regras ----------

function validarRegras(j) {
  const e = [];
  e.push(...campos(j, Object.keys(schemaRegras.properties), 'raiz'));
  e.push(...faltam(j, schemaRegras.required, 'raiz'));
  if (j.schema !== schemaRegras.properties.schema.const) e.push('raiz: schema inválido');
  if (!naoVazio(j.pacote)) e.push('raiz: pacote vazio');
  if (!Array.isArray(j.regras)) return [...e, 'raiz: regras não é array'];

  const ids = new Set();
  const campoPermitido = Object.keys(ITEM_REGRA.properties);
  j.regras.forEach((r, i) => {
    const onde = `regras[${i}] (${r.id ?? '?'})`;
    e.push(...campos(r, campoPermitido, onde));
    e.push(...faltam(r, ITEM_REGRA.required, onde));
    if (typeof r.id !== 'string' || !new RegExp(ITEM_REGRA.properties.id.pattern).test(r.id)) {
      e.push(`${onde}: id com formato inválido`);
    }
    if (ids.has(r.id)) e.push(`${onde}: id duplicado`);
    ids.add(r.id);

    e.push(...enumErro(r.grupo, GRUPOS, onde, 'grupo'));
    e.push(...enumErro(r.unidade, UNIDADES, onde, 'unidade'));
    e.push(...enumErro(r.dureza, DUREZAS, onde, 'dureza'));
    if (r.aplica_a !== undefined) e.push(...enumErro(r.aplica_a, TIPOS, onde, 'aplica_a'));

    if (!(ehNumero(r.valor) || typeof r.valor === 'boolean')) e.push(`${onde}: valor ausente ou não numérico/booleano`);
    if (r.dureza === 'suave' && !ehNumero(r.peso)) e.push(`${onde}: regra suave sem "peso"`);
    if (r.min !== undefined && !ehNumero(r.min)) e.push(`${onde}: min não numérico`);
    if (r.max !== undefined && !ehNumero(r.max)) e.push(`${onde}: max não numérico`);
    if (ehNumero(r.min) && ehNumero(r.max) && r.min > r.max) e.push(`${onde}: min maior que max`);
    if (ehNumero(r.valor)) {
      if (ehNumero(r.min) && r.valor < r.min) e.push(`${onde}: valor abaixo de min`);
      if (ehNumero(r.max) && r.valor > r.max) e.push(`${onde}: valor acima de max`);
    }
    if (!naoVazio(r.porque)) e.push(`${onde}: "porque" vazio`);
    if (r.fonte !== undefined && !naoVazio(r.fonte)) e.push(`${onde}: "fonte" vazia`);
    if (r.revisada !== false) e.push(`${onde}: "revisada" deve ser false (nenhuma regra revisada por profissional)`);
  });
  return e;
}

test('regras: estrutura confere com regras.schema.json', () => {
  assert.deepEqual(validarRegras(regras), []);
});

test('regras: não há ids repetidos e há regras de cada grupo usado', () => {
  const ids = regras.regras.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.length >= 51, `esperadas ao menos 51 regras, há ${ids.length}`);
});

// ---------- briefs ----------

const COMODO_CAMPOS = Object.keys(schemaBrief.$defs.comodo.properties);
const ADJ_CAMPOS = Object.keys(schemaBrief.properties.adjacencias.items.properties);
const TRAVA_CAMPOS = Object.keys(schemaBrief.properties.preferencias.properties.travas.items.properties);
const PREF_CAMPOS = Object.keys(schemaBrief.properties.preferencias.properties);
const LOTE_CAMPOS = Object.keys(schemaBrief.properties.lote.properties);

function validarBrief(b) {
  const e = [];
  e.push(...campos(b, Object.keys(schemaBrief.properties), 'raiz'));
  e.push(...faltam(b, schemaBrief.required, 'raiz'));
  if (b.schema !== schemaBrief.properties.schema.const) e.push('raiz: schema inválido');
  if (b.semente !== undefined && !Number.isInteger(b.semente)) e.push('raiz: semente não inteira');

  // lote
  const lote = b.lote ?? {};
  e.push(...campos(lote, LOTE_CAMPOS, 'lote'));
  e.push(...faltam(lote, schemaBrief.properties.lote.required, 'lote'));
  if (!(ehNumero(lote.largura) && lote.largura > 0)) e.push('lote: largura deve ser > 0');
  if (!(ehNumero(lote.profundidade) && lote.profundidade > 0)) e.push('lote: profundidade deve ser > 0');
  e.push(...enumErro(lote.rua, RUAS, 'lote', 'rua'));
  if (lote.norte_graus !== undefined && !ehNumero(lote.norte_graus)) e.push('lote: norte_graus não numérico');
  if (lote.recuos !== undefined) {
    const rec = ['frente', 'fundos', 'laterais'];
    e.push(...campos(lote.recuos, rec, 'lote.recuos'));
    for (const k of Object.keys(lote.recuos)) {
      if (!(ehNumero(lote.recuos[k]) && lote.recuos[k] >= 0)) e.push(`lote.recuos.${k}: deve ser >= 0`);
    }
  }
  if (lote.taxa_ocupacao_max !== undefined && !(ehNumero(lote.taxa_ocupacao_max) && lote.taxa_ocupacao_max > 0 && lote.taxa_ocupacao_max <= 1)) {
    e.push('lote: taxa_ocupacao_max fora de (0, 1]');
  }

  // pavimentos
  const pav = b.pavimentos ?? {};
  e.push(...campos(pav, Object.keys(schemaBrief.properties.pavimentos.properties), 'pavimentos'));
  e.push(...faltam(pav, schemaBrief.properties.pavimentos.required, 'pavimentos'));
  const quantidade = pav.quantidade;
  if (![1, 2].includes(quantidade)) e.push('pavimentos: quantidade deve ser 1 ou 2');
  if (pav.pe_direito !== undefined && !(ehNumero(pav.pe_direito) && pav.pe_direito >= 2.5 && pav.pe_direito <= 4)) {
    e.push('pavimentos: pe_direito fora de [2,5; 4,0]');
  }

  // cômodos
  const comodos = b.comodos ?? [];
  if (!Array.isArray(comodos) || comodos.length === 0) e.push('comodos: lista vazia ou inválida');
  const ids = new Set();
  for (const c of comodos) {
    const onde = `comodo "${c.id ?? '?'}"`;
    e.push(...campos(c, COMODO_CAMPOS, onde));
    e.push(...faltam(c, schemaBrief.$defs.comodo.required, onde));
    if (typeof c.id !== 'string' || !/^[a-z0-9_]+$/.test(c.id)) e.push(`${onde}: id com formato inválido`);
    if (ids.has(c.id)) e.push(`${onde}: id duplicado`);
    ids.add(c.id);
    e.push(...enumErro(c.tipo, TIPOS, onde, 'tipo'));
    if (c.area_alvo !== undefined && !(ehNumero(c.area_alvo) && c.area_alvo > 0)) e.push(`${onde}: area_alvo deve ser > 0`);
    if (c.area_min !== undefined && !(ehNumero(c.area_min) && c.area_min > 0)) e.push(`${onde}: area_min deve ser > 0`);
    if (c.pavimento !== undefined && !(Number.isInteger(c.pavimento) && c.pavimento >= 0 && c.pavimento < quantidade)) {
      e.push(`${onde}: pavimento ${c.pavimento} fora de 0..${quantidade - 1}`);
    }
    for (const o of c.orientacao_preferida ?? []) e.push(...enumErro(o, ORIENTACOES, onde, 'orientação'));
    if (c.exige_janela !== undefined && typeof c.exige_janela !== 'boolean') e.push(`${onde}: exige_janela não booleano`);
  }

  // adjacências
  for (const [i, a] of (b.adjacencias ?? []).entries()) {
    const onde = `adjacencias[${i}]`;
    e.push(...campos(a, ADJ_CAMPOS, onde));
    e.push(...faltam(a, ['a', 'b', 'tipo'], onde));
    if (!ids.has(a.a)) e.push(`${onde}: "a" cita id inexistente "${a.a}"`);
    if (!ids.has(a.b)) e.push(`${onde}: "b" cita id inexistente "${a.b}"`);
    if (a.a === a.b) e.push(`${onde}: cômodo ligado a si mesmo`);
    e.push(...enumErro(a.tipo, ADJ_TIPOS, onde, 'tipo'));
    e.push(...enumErro(a.forca, ADJ_FORCAS, onde, 'forca'));
  }

  // estilo de fachada
  if (b.estilo_fachada !== undefined) {
    e.push(...campos(b.estilo_fachada, Object.keys(ESTILO), 'estilo_fachada'));
    for (const [k, prop] of Object.entries(ESTILO)) {
      e.push(...enumErro(b.estilo_fachada[k], prop.enum, 'estilo_fachada', k));
    }
  }

  // preferências e travas
  if (b.preferencias !== undefined) {
    const p = b.preferencias;
    e.push(...campos(p, PREF_CAMPOS, 'preferencias'));
    for (const [i, t] of (p.travas ?? []).entries()) {
      const onde = `preferencias.travas[${i}]`;
      e.push(...campos(t, TRAVA_CAMPOS, onde));
      e.push(...faltam(t, ['comodo'], onde));
      if (!ids.has(t.comodo)) e.push(`${onde}: cita cômodo inexistente "${t.comodo}"`);
      for (const k of ['x', 'y', 'largura', 'profundidade']) {
        if (t[k] !== undefined && !ehNumero(t[k])) e.push(`${onde}: ${k} não numérico`);
      }
    }
  }

  return e;
}

const arquivosBrief = readdirSync(new URL('testes/briefs/', raiz))
  .filter((f) => /^brief-\d{2}-.+\.json$/.test(f))
  .sort();

test('briefs: há ao menos 12 arquivos de teste com nome brief-NN-descricao.json', () => {
  assert.ok(arquivosBrief.length >= 12, `encontrados ${arquivosBrief.length}`);
});

const sementes = new Set();
for (const arq of arquivosBrief) {
  const b = JSON.parse(readFileSync(new URL(`testes/briefs/${arq}`, raiz), 'utf8'));

  test(`brief ${arq}: estrutura confere com brief.schema.json`, () => {
    assert.deepEqual(validarBrief(b), []);
  });

  test(`brief ${arq}: semente única`, () => {
    assert.ok(!sementes.has(b.semente), `semente ${b.semente} repetida`);
    sementes.add(b.semente);
  });

  test(`brief ${arq}: soma das áreas cabe no lote útil (por pavimento)`, () => {
    const util = loteUtil(b.lote);
    const porPavimento = new Map();
    for (const c of b.comodos) {
      const p = c.pavimento ?? 0;
      porPavimento.set(p, (porPavimento.get(p) ?? 0) + (c.area_alvo ?? 0));
    }
    for (const [p, soma] of porPavimento) {
      assert.ok(soma <= util, `pavimento ${p}: soma ${soma.toFixed(2)} m² > lote útil ${util.toFixed(2)} m²`);
    }
  });

  test(`brief ${arq}: soma das áreas fica em até 60% do lote útil (meta de planejamento)`, () => {
    const util = loteUtil(b.lote);
    const porPavimento = new Map();
    for (const c of b.comodos) {
      const p = c.pavimento ?? 0;
      porPavimento.set(p, (porPavimento.get(p) ?? 0) + (c.area_alvo ?? 0));
    }
    for (const [p, soma] of porPavimento) {
      assert.ok(soma <= 0.6 * util, `pavimento ${p}: ${(soma / util * 100).toFixed(0)}% do lote útil`);
    }
  });
}

// Lote útil: descontados os recuos. Rua S ou N: frente e fundos reduzem a profundidade.
// Rua L ou O: frente e fundos reduzem a largura. Laterais reduzem o lado oposto à rua.
function loteUtil(lote) {
  const r = { frente: 4.0, fundos: 1.5, laterais: 0, ...(lote.recuos ?? {}) };
  const { largura: L, profundidade: P, rua } = lote;
  if (rua === 'S' || rua === 'N') return (L - 2 * r.laterais) * (P - r.frente - r.fundos);
  return (L - r.frente - r.fundos) * (P - 2 * r.laterais);
}
