import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { carregarRegras } from '../src/regras.js';
import { gerarFachada } from '../src/fachada/fachada.js';

const ler = (caminho) => JSON.parse(readFileSync(new URL(caminho, import.meta.url), 'utf8'));
const regras = carregarRegras(ler('../dados/regras.br-generico.json'));
const casa = ler('../contratos/exemplos/layout.casa-pequena.json');
const briefCasa = ler('../contratos/exemplos/brief.casa-pequena.json');
const duplo = ler('./fixtures/layout.duas-pavimentos.json');
const briefDuplo = { ...briefCasa, pavimentos: { quantidade: 2 } };
const tol = regras.valor('fachada.janela_alinhamento_tol');

const comprimentoFace = (layout, face) => {
  const ps = layout.paredes.filter((p) => p.papel === 'externa' && p.orientacao === face);
  const horiz = ps.every((p) => p.a[1] === p.b[1]);
  const vs = ps.flatMap((p) => (horiz ? [p.a[0], p.b[0]] : [p.a[1], p.b[1]]));
  return [Math.min(...vs), Math.max(...vs)];
};
// Eixos da face cujo valor cai dentro do trecho do cômodo ao longo da face.
const eixosNoComodo = (layout, c, face) => {
  const horiz = face === 'N' || face === 'S';
  const [i, f] = horiz ? [c.x, c.x + c.largura] : [c.y, c.y + c.profundidade];
  return layout.fachadas.eixos.filter((e) => e.face === face && e.posicao >= i && e.posicao <= f);
};
const tocaFace = (layout, c, face) => {
  const p = layout.paredes.find((w) => w.pavimento === c.pavimento && w.papel === 'externa' && w.orientacao === face);
  const horiz = p.a[1] === p.b[1];
  const borda = horiz ? [c.y, c.y + c.profundidade] : [c.x, c.x + c.largura];
  const linha = horiz ? p.a[1] : p.a[0];
  return borda.some((b) => Math.abs(b - linha) <= p.espessura / 2 + tol);
};

test('exemplo: eixos existem para toda face externa com cômodo e ficam dentro da face', () => {
  const r = gerarFachada(casa, briefCasa, regras);
  for (const face of ['N', 'S', 'L', 'O']) {
    const eixos = r.fachadas.eixos.filter((e) => e.face === face);
    assert.ok(eixos.length > 0, `face ${face} sem eixos`);
    const [i, f] = comprimentoFace(r, face);
    for (const e of eixos) assert.ok(e.posicao >= i && e.posicao <= f, `${e.id} fora da face`);
  }
  assert.deepEqual(r.fachadas.eixos.filter((e) => e.face === 'S').map((e) => e.id), ['S1', 'S2']);
});

test('todo cômodo que exige janela e encosta na face tem um eixo no seu trecho', () => {
  for (const [layout, brief] of [[casa, briefCasa], [duplo, briefDuplo]]) {
    const r = gerarFachada(layout, brief, regras);
    for (const c of r.comodos.filter((x) => x.tipo !== 'escada')) {
      for (const face of ['N', 'S', 'L', 'O']) {
        if (tocaFace(r, c, face)) assert.ok(eixosNoComodo(r, c, face).length > 0, `${c.id} sem eixo em ${face}`);
      }
    }
  }
});

test('dois pavimentos: cômodos sobrepostos compartilham o mesmo eixo', () => {
  const r = gerarFachada(duplo, briefDuplo, regras);
  const ids = (nome) => eixosNoComodo(r, r.comodos.find((c) => c.id === nome), 'S').map((e) => e.id);
  assert.equal(r.fachadas.eixos.filter((e) => e.face === 'S').length, 2);
  const comum = (a, b) => ids(a).filter((i) => ids(b).includes(i));
  assert.ok(comum('sala', 'quarto1').length > 0);
  assert.ok(comum('cozinha', 'quarto2').length > 0);
  // mesmo eixo => mesma posição nos dois pavimentos (diferença 0 <= tolerância)
  for (const id of comum('sala', 'quarto1')) {
    const e = r.fachadas.eixos.find((x) => x.id === id);
    for (const nome of ['sala', 'quarto1']) {
      const c = r.comodos.find((x) => x.id === nome);
      assert.ok(e.posicao >= c.x - tol && e.posicao <= c.x + c.largura + tol);
    }
  }
  // ids únicos e posições crescentes por face
  const s = r.fachadas.eixos.filter((e) => e.face === 'S');
  assert.ok(s[0].posicao < s[1].posicao);
});

test('desalinhamento menor que a tolerância não cria eixo extra', () => {
  const l = structuredClone(duplo);
  for (const c of l.comodos.filter((x) => x.pavimento === 1)) { c.x += tol * 0.6; }
  const r = gerarFachada(l, briefDuplo, regras);
  assert.equal(r.fachadas.eixos.filter((e) => e.face === 'S').length, 2);
});

test('posições regularizadas no módulo de ritmo quando cabem no trecho', () => {
  const r = gerarFachada(duplo, briefDuplo, regras);
  for (const e of r.fachadas.eixos.filter((x) => x.face === 'S')) {
    const k = (e.posicao - 1) / 0.5;
    assert.ok(Math.abs(k - Math.round(k)) < 1e-6, `${e.id}=${e.posicao} fora do módulo`);
  }
});

test('face oeste respeita a razão máxima de vidro, mesmo envidraçada', () => {
  const max = regras.valor('fachada.vidro_max_oeste');
  for (const dens of ['fechada', 'equilibrada', 'envidracada']) {
    const brief = { ...briefCasa, estilo_fachada: { ...briefCasa.estilo_fachada, densidade_aberturas: dens } };
    const r = gerarFachada(casa, brief, regras);
    const v = r.fachadas.elementos.filter((e) => e.tipo === 'vidro_alvo');
    assert.ok(v.find((e) => e.face === 'O').razao <= max);
  }
  const env = gerarFachada(casa, { ...briefCasa, estilo_fachada: { densidade_aberturas: 'envidracada' } }, regras);
  const razao = (f) => env.fachadas.elementos.find((e) => e.tipo === 'vidro_alvo' && e.face === f).razao;
  assert.equal(razao('O'), max);
  assert.ok(razao('S') > razao('N'), 'rua (S) deve ter mais vidro que fundos (N)');
});

test('proteção solar: N e O recebem mais que S (hemisfério sul)', () => {
  const brief = { ...briefCasa, estilo_fachada: { protecao_solar: 'brise_vertical' } };
  const r = gerarFachada(casa, brief, regras);
  const p = r.fachadas.elementos.filter((e) => e.grupo === 'protecao_solar');
  assert.deepEqual(p.map((e) => e.face).sort(), ['L', 'N', 'O']);
  assert.ok(p.find((e) => e.face === 'N').profundidade > p.find((e) => e.face === 'L').profundidade);
  const nenhuma = gerarFachada(casa, { ...briefCasa, estilo_fachada: { protecao_solar: 'nenhuma' } }, regras);
  assert.equal(nenhuma.fachadas.elementos.filter((e) => e.grupo === 'protecao_solar').length, 0);
});

test('norte_graus gira a face da rua; entrada e painel acompanham', () => {
  const normal = gerarFachada(casa, briefCasa, regras);
  const ent = normal.fachadas.elementos.find((e) => e.tipo === 'entrada');
  assert.equal(ent.face, 'S');
  assert.equal(ent.comodo, 'sala');
  assert.ok(ent.posicao >= ent.trecho[0] && ent.posicao <= ent.trecho[1]);
  const painel = normal.fachadas.elementos.find((e) => e.tipo === 'painel_destaque');
  assert.equal(painel.face, 'S');
  assert.equal(painel.material, 'ripado');
  const girado = gerarFachada(casa, { ...briefCasa, lote: { ...briefCasa.lote, norte_graus: 90 } }, regras);
  assert.equal(girado.fachadas.elementos.find((e) => e.tipo === 'hierarquia' && e.papel === 'rua').face, 'L');
});

test('cobertura e volumetria viram elementos; caixa não gera recuo', () => {
  const r = gerarFachada(casa, { ...briefCasa, estilo_fachada: { cobertura: 'borboleta', volumetria: 'dois_volumes' } }, regras);
  assert.equal(r.fachadas.elementos.filter((e) => e.grupo === 'cobertura' && e.tipo === 'borboleta').length, 4);
  const vol = r.fachadas.elementos.find((e) => e.grupo === 'volumetria');
  assert.equal(vol.tipo, 'dois_volumes');
  assert.equal(vol.aplicado_na_geometria, false);
  assert.equal(gerarFachada(casa, briefCasa, regras).fachadas.elementos.find((e) => e.grupo === 'volumetria'), undefined);
});

test('estilo resolvido recebe padrões', () => {
  const r = gerarFachada(casa, { ...briefCasa, estilo_fachada: undefined }, regras);
  assert.deepEqual(r.fachadas.estilo, {
    volumetria: 'caixa', cobertura: 'platibanda', material_dominante: 'reboco',
    material_destaque: 'nenhum', densidade_aberturas: 'equilibrada', protecao_solar: 'beiral',
  });
});

test('determinismo e não mutação da entrada', () => {
  const copia = structuredClone(duplo);
  const a = gerarFachada(duplo, briefDuplo, regras);
  const b = gerarFachada(duplo, briefDuplo, regras);
  assert.deepEqual(a, b);
  assert.deepEqual(duplo, copia);
  assert.notEqual(a, duplo);
});

test('fachadas.eixos inválido ou ausente na entrada não quebra', () => {
  for (const lixo of [undefined, null, { eixos: 'x' }, { eixos: [{ id: 1 }] }]) {
    const l = structuredClone(casa);
    if (lixo === undefined) delete l.fachadas; else l.fachadas = lixo;
    const r = gerarFachada(l, briefCasa, regras);
    assert.ok(r.fachadas.eixos.length > 0);
  }
});

test('entradas inválidas lançam Error em português', () => {
  assert.throws(() => gerarFachada(null, briefCasa, regras), /layout inválido/);
  assert.throws(() => gerarFachada({ ...casa, paredes: 3 }, briefCasa, regras), /paredes/);
  assert.throws(() => gerarFachada(casa, null, regras), /brief inválido/);
  assert.throws(() => gerarFachada(casa, { ...briefCasa, estilo_fachada: { cobertura: 'xis' } }, regras), /cobertura/);
  assert.throws(() => gerarFachada(casa, { ...briefCasa, lote: { ...briefCasa.lote, rua: 'Q' } }, regras), /lote\.rua/);
  const diag = structuredClone(casa); diag.paredes[0].b = [9, 5];
  assert.throws(() => gerarFachada(diag, briefCasa, regras), /ortogonal/);
});
