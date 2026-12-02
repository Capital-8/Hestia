import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { carregarRegras } from '../src/regras.js';
import { gerarCandidatos } from '../src/layout/gerar.js';

const ler = (rel) => JSON.parse(readFileSync(new URL(rel, import.meta.url), 'utf8'));
const regras = carregarRegras(ler('../dados/regras.br-generico.json'));
const BRIEFS = {
  'casa-pequena': ler('../contratos/exemplos/brief.casa-pequena.json'),
  '3quartos-terrea': ler('./briefs/layout-3quartos-terrea.json'),
  'sobrado-8x20': ler('./briefs/layout-sobrado-8x20.json'),
  'terrea-travada': ler('./briefs/layout-terrea-travada.json'),
};
const EPS = 1e-3;
const N = 4;

function retanguloUtil(brief) {
  const { lote } = brief;
  const rec = lote.recuos ?? {};
  const f = rec.frente ?? regras.valor('lote.recuo_frente');
  const b = rec.fundos ?? 1.5;
  const l = rec.laterais ?? 0;
  const L = lote.largura;
  const P = lote.profundidade;
  return {
    S: { x0: l, x1: L - l, y0: f, y1: P - b },
    N: { x0: l, x1: L - l, y0: b, y1: P - f },
    L: { x0: b, x1: L - f, y0: l, y1: P - l },
    O: { x0: f, x1: L - b, y0: l, y1: P - l },
  }[lote.rua];
}
const caixa = (c) => ({ x0: c.x, y0: c.y, x1: c.x + c.largura, y1: c.y + c.profundidade });
const sobrepoe = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > EPS && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > EPS;

/** Comprimento da parede comum (face interna) entre dois cômodos do mesmo pavimento. */
function paredeComum(a, b) {
  const A = caixa(a);
  const B = caixa(b);
  const gap = regras.valor('estrutura.espessura_externa') + EPS;
  const oy = Math.min(A.y1, B.y1) - Math.max(A.y0, B.y0);
  const ox = Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0);
  const gx = Math.min(Math.abs(B.x0 - A.x1), Math.abs(A.x0 - B.x1));
  const gy = Math.min(Math.abs(B.y0 - A.y1), Math.abs(A.y0 - B.y1));
  if (oy > EPS && gx <= gap) return oy;
  if (ox > EPS && gy <= gap) return ox;
  return 0;
}

const porta = regras.valor('porta.largura_min') + 2 * regras.valor('porta.folga_canto');
const portaBanho = regras.valor('porta.largura_min_banheiro') + 2 * regras.valor('porta.folga_canto');

for (const [nome, brief] of Object.entries(BRIEFS)) {
  test(`${nome}: candidatos válidos, diferentes e geometricamente corretos`, () => {
    const cands = gerarCandidatos(brief, regras, N);
    assert.ok(cands.length >= 1, 'nunca lista vazia');
    const rect = retanguloUtil(brief);
    const npav = brief.pavimentos.quantidade;
    const assinaturas = new Set();
    for (const l of cands) {
      assert.equal(l.schema, 'hestia-layout/1');
      assert.deepEqual(l.aberturas, []);
      assert.deepEqual(l.escadas, []);
      assert.deepEqual(l.fachadas.eixos, []);
      assert.equal(l.pavimentos.length, npav);
      assert.equal(typeof l.meta.pontuacao, 'number');
      assert.equal(l.meta.violacoes, undefined, `candidato com violações: ${JSON.stringify(l.meta.violacoes)}`);
      for (const a of l.meta.avisos) assert.ok(a.regra && a.mensagem && regras.tem(a.regra) || a.regra.startsWith('layout.'), `aviso sem regra: ${a.regra}`);
      assinaturas.add(JSON.stringify(l.comodos));

      // todos os cômodos do brief presentes
      for (const c of brief.comodos) assert.ok(l.comodos.find((q) => q.id === c.id), `falta ${c.id}`);

      // sem sobreposição e dentro do retângulo útil (inclui espessura da parede externa)
      const te = regras.valor('estrutura.espessura_externa');
      for (const c of l.comodos) {
        const b = caixa(c);
        assert.ok(b.x0 - te >= rect.x0 - EPS && b.x1 + te <= rect.x1 + EPS, `${c.id} fora em x`);
        assert.ok(b.y0 - te >= rect.y0 - EPS && b.y1 + te <= rect.y1 + EPS, `${c.id} fora em y`);
      }
      for (let i = 0; i < l.comodos.length; i++) {
        for (let j = i + 1; j < l.comodos.length; j++) {
          const a = l.comodos[i];
          const b = l.comodos[j];
          if (a.pavimento === b.pavimento) assert.ok(!sobrepoe(caixa(a), caixa(b)), `${a.id} sobrepõe ${b.id}`);
        }
      }

      // áreas e lados mínimos
      for (const c of l.comodos.filter((q) => q.tipo !== 'escada')) {
        const dado = brief.comodos.find((q) => q.id === c.id);
        const idRegra = `comodo.${c.tipo}.area_min`;
        const min = Math.max(dado.area_min ?? 0, regras.tem(idRegra) ? regras.valor(idRegra) : 0);
        assert.ok(c.largura * c.profundidade >= min - EPS, `${c.id} abaixo da área mínima`);
        assert.ok(Math.min(c.largura, c.profundidade) >= 1.2 - EPS, `${c.id} com lado curto demais`);
      }

      // adjacências obrigatórias com parede comum suficiente
      for (const adj of (brief.adjacencias ?? []).filter((a) => a.forca === 'obrigatoria' && a.tipo !== 'separado')) {
        const a = l.comodos.find((q) => q.id === adj.a);
        const b = l.comodos.find((q) => q.id === adj.b);
        if (a.pavimento !== b.pavimento) continue;
        const banho = ['banheiro', 'lavabo'].includes(a.tipo) || ['banheiro', 'lavabo'].includes(b.tipo);
        assert.ok(paredeComum(a, b) >= (banho ? portaBanho : porta) - EPS, `${adj.a}/${adj.b} sem parede comum suficiente`);
      }

      // paredes ortogonais com espessura vinda das regras
      for (const w of l.paredes) {
        assert.ok(Math.abs(w.a[0] - w.b[0]) < EPS || Math.abs(w.a[1] - w.b[1]) < EPS, `parede ${w.id} não ortogonal`);
        assert.equal(w.espessura, regras.valor(w.papel === 'externa' ? 'estrutura.espessura_externa' : 'estrutura.espessura_interna'));
      }
      assert.ok(l.paredes.some((w) => w.papel === 'externa' && ['N', 'S', 'L', 'O'].includes(w.orientacao)));
    }
    if (cands.length > 1) assert.equal(assinaturas.size, cands.length, 'candidatos iguais entre si');
    if (nome !== 'terrea-travada') assert.ok(cands.length >= 2, 'esperava ao menos 2 candidatos distintos');
    const ordenado = cands.every((l, i) => i === 0 || cands[i - 1].meta.pontuacao <= l.meta.pontuacao + EPS);
    assert.ok(ordenado, 'candidatos fora de ordem de pontuação');
  });

  test(`${nome}: determinismo (mesma semente, mesmo resultado)`, () => {
    const a = gerarCandidatos(brief, regras, 3);
    const b = gerarCandidatos(structuredClone(brief), regras, 3);
    assert.deepEqual(a, b);
  });
}

test('sobrado: vazio da escada alinhado e pavimento superior dentro da projeção do térreo', () => {
  const brief = BRIEFS['sobrado-8x20'];
  const cands = gerarCandidatos(brief, regras, N);
  for (const l of cands) {
    const e0 = l.comodos.find((c) => c.id === 'escada_p0');
    const e1 = l.comodos.find((c) => c.id === 'escada_p1');
    assert.equal(e0.tipo, 'escada');
    assert.equal(e0.pavimento, 0);
    assert.equal(e1.pavimento, 1);
    for (const k of ['x', 'y', 'largura', 'profundidade']) assert.equal(e0[k], e1[k], `escada desalinhada em ${k}`);
    assert.ok(Math.min(e0.largura, e0.profundidade) >= regras.valor('escada.largura_min') - EPS);
    // comprimento cobre a subida (Blondel) mais o patamar
    const H = (brief.pavimentos.pe_direito ?? 2.8) + (brief.pavimentos.espessura_laje ?? 0.15);
    const n = Math.ceil(H / regras.valor('escada.espelho_max') - 1e-9);
    const piso = Math.max(0.64 - (2 * H) / n, regras.valor('escada.piso_min'));
    assert.ok(Math.max(e0.largura, e0.profundidade) >= (n - 1) * piso - EPS);
    // projeção
    const terreo = l.comodos.filter((c) => c.pavimento === 0);
    for (const c of l.comodos.filter((q) => q.pavimento === 1)) {
      const b = caixa(c);
      const cobre = terreo.reduce((s, t) => {
        const T = caixa(t);
        const w = Math.min(b.x1, T.x1 + 0.1) - Math.max(b.x0, T.x0 - 0.1);
        const h = Math.min(b.y1, T.y1 + 0.1) - Math.max(b.y0, T.y0 - 0.1);
        return s + (w > 0 && h > 0 ? Math.min(w, caixa(c).x1 - caixa(c).x0) * Math.min(h, caixa(c).y1 - caixa(c).y0) : 0);
      }, 0);
      assert.ok(cobre >= c.largura * c.profundidade - EPS, `${c.id} fora da projeção do térreo`);
    }
    // pavimentos explícitos do brief respeitados
    for (const c of brief.comodos.filter((q) => q.pavimento != null)) assert.equal(l.comodos.find((q) => q.id === c.id).pavimento, c.pavimento);
  }
});

test('trava: cômodo fixado mantém posição e dimensão', () => {
  const brief = BRIEFS['terrea-travada'];
  const t = brief.preferencias.travas[0];
  for (const l of gerarCandidatos(brief, regras, N)) {
    const c = l.comodos.find((q) => q.id === t.comodo);
    assert.deepEqual([c.x, c.y, c.largura, c.profundidade], [t.x, t.y, t.largura, t.profundidade]);
  }
});

test('orientação: norte_graus e rua mudam a face da parede externa', () => {
  const base = BRIEFS['casa-pequena'];
  const a = gerarCandidatos(base, regras, 1)[0];
  const b = gerarCandidatos({ ...base, lote: { ...base.lote, norte_graus: 90 } }, regras, 1)[0];
  const faces = (l) => new Set(l.paredes.filter((w) => w.papel === 'externa').map((w) => w.orientacao));
  assert.deepEqual([...faces(a)].sort(), ['L', 'N', 'O', 'S']);
  assert.deepEqual([...faces(b)].sort(), ['L', 'N', 'O', 'S']);
  const sul = (l) => l.paredes.find((w) => w.papel === 'externa' && w.orientacao === 'S');
  // com o norte girado 90 graus horário, a face de baixo do plano (y mínimo) aponta para L
  const baixoPlano = (l) => Math.min(...l.paredes.filter((w) => w.papel === 'externa').map((w) => w.a[1]));
  assert.equal(sul(a).a[1], baixoPlano(a));
  const leste = b.paredes.find((w) => w.papel === 'externa' && w.orientacao === 'L' && Math.abs(w.a[1] - baixoPlano(b)) < EPS && Math.abs(w.b[1] - baixoPlano(b)) < EPS);
  assert.ok(leste, 'parede de baixo do plano deveria apontar para L com norte a 90 graus');
});

test('inviável: devolve os menos ruins com violações, nunca vazio', () => {
  const brief = { ...BRIEFS['sobrado-8x20'], lote: { ...BRIEFS['sobrado-8x20'].lote, largura: 5, profundidade: 9 } };
  const cands = gerarCandidatos(brief, regras, 2);
  assert.ok(cands.length >= 1);
  for (const l of cands) {
    assert.ok(l.meta.violacoes.length > 0);
    for (const v of l.meta.violacoes) assert.ok(v.regra && v.mensagem);
  }
});

test('entradas fora do escopo lançam Error em português', () => {
  const b = BRIEFS['sobrado-8x20'];
  assert.throws(() => gerarCandidatos({ ...b, pavimentos: { quantidade: 3 } }, regras, 1), /fora do escopo/);
  assert.throws(() => gerarCandidatos({ ...b, lote: null }, regras, 1), /lote nulo/);
  assert.throws(() => gerarCandidatos({ ...b, lote: { ...b.lote, recuos: { frente: 30 } } }, regras, 1), /retângulo útil/);
  assert.throws(() => gerarCandidatos({ ...b, adjacencias: [{ a: 'x', b: 'sala', tipo: 'acesso' }] }, regras, 1), /inexistente/);
});

test('sem Math.random e semente diferente muda o resultado', () => {
  for (const f of readdirSync(new URL('../src/layout/', import.meta.url))) {
    assert.ok(!/Math\.random/.test(readFileSync(new URL(`../src/layout/${f}`, import.meta.url), 'utf8')), `${f} usa Math.random`);
  }
  const b = BRIEFS['3quartos-terrea'];
  const x = gerarCandidatos(b, regras, 1)[0];
  const y = gerarCandidatos({ ...b, semente: b.semente + 1 }, regras, 1)[0];
  assert.notDeepEqual(x.comodos, y.comodos);
});
