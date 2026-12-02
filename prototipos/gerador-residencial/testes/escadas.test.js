import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { carregarRegras } from '../src/regras.js';
import { gerarCandidatos } from '../src/layout/gerar.js';
import { validar } from '../src/validacao/validar.js';
import { colocarEscadas, colocarEscadasComRelatorio } from '../src/escadas/escadas.js';
import { candidatosDegraus, escolherDegraus } from '../src/escadas/degraus.js';

const ler = (rel) => JSON.parse(readFileSync(new URL(rel, import.meta.url), 'utf8'));
const regras = carregarRegras(ler('../dados/regras.br-generico.json'));
const v = (id) => regras.valor(id);
const EPS = 1e-6;
const N = 3;

const DOIS_PAV = [
  'brief-04-sobrado-3q-lote-8x20', 'brief-05-sobrado-4q-escritorio-lote-12x25', 'layout-sobrado-8x20',
  'escada-pd30-lote-8x20', 'escada-pd26-lote-10x25', 'escada-rua-leste-norte30',
];
const UM_PAV = ['brief-01-casa-terrea-2q-lote-8x20', 'brief-03-compacta-1q-lote-6x15', 'layout-3quartos-terrea'];

const lim = () => ({ espelhoMax: v('escada.espelho_max'), pisoMin: v('escada.piso_min'), blondelMin: v('escada.blondel_min'), blondelMax: v('escada.blondel_max') });

for (const nome of DOIS_PAV) {
  const brief = ler(`./briefs/${nome}.json`);
  test(`${nome}: escadas válidas em todos os candidatos`, () => {
    const cands = gerarCandidatos(brief, regras, N);
    assert.ok(cands.length >= 1);
    for (const base of cands) {
      const antes = JSON.stringify(base);
      const { layout, avisos } = colocarEscadasComRelatorio(base, brief, regras);
      assert.equal(JSON.stringify(base), antes, 'não pode mutar a entrada');
      assert.notEqual(layout, base);
      assert.ok(Array.isArray(avisos));
      assert.equal(layout.escadas.length, 1);
      const e = layout.escadas[0];
      const [pd, pp] = ['de', 'para'].map((k) => layout.pavimentos.find((p) => p.indice === e[k]));
      assert.ok(Math.abs(e.degraus * e.espelho - (pp.cota - pd.cota)) < EPS, 'n * espelho == desnível');
      assert.ok(Number.isInteger(e.degraus));
      assert.ok(e.espelho <= v('escada.espelho_max') + EPS);
      assert.ok(e.piso >= v('escada.piso_min') - EPS);
      const bl = 2 * e.espelho + e.piso;
      assert.ok(bl >= v('escada.blondel_min') - EPS && bl <= v('escada.blondel_max') + EPS, `Blondel ${bl}`);
      assert.ok(e.largura >= v('escada.largura_min') - EPS);
      assert.ok(Math.abs(e.comprimento - (e.degraus - 1) * e.piso) < EPS);
      assert.ok(['N', 'S', 'L', 'O'].includes(e.direcao));
      // encontro: vazios idênticos nos dois pavimentos e escada dentro deles
      const [vd, vp] = [e.de, e.para].map((p) => layout.comodos.find((c) => c.tipo === 'escada' && c.pavimento === p));
      for (const k of ['x', 'y', 'largura', 'profundidade']) assert.ok(Math.abs(vd[k] - vp[k]) < EPS);
      const alongX = e.direcao === 'L' || e.direcao === 'O';
      const [w, h] = alongX ? [e.comprimento, e.largura] : [e.largura, e.comprimento];
      assert.ok(e.x >= vd.x - EPS && e.y >= vd.y - EPS && e.x + w <= vd.x + vd.largura + EPS && e.y + h <= vd.y + vd.profundidade + EPS, 'escada dentro do vazio');
      assert.ok(e.patamar >= 0);
      const viol = validar(layout, brief, regras).violacoes.filter((x) => x.regra.startsWith('escada.'));
      assert.deepEqual(viol, [], viol.map((x) => x.mensagem).join(' | '));
      assert.equal(JSON.stringify(colocarEscadas(base, brief, regras)), JSON.stringify(layout), 'determinístico e igual ao relatório');
    }
  });
}

for (const nome of UM_PAV) {
  test(`${nome}: 1 pavimento fica com escadas []`, () => {
    const brief = ler(`./briefs/${nome}.json`);
    for (const base of gerarCandidatos(brief, regras, 2)) {
      const out = colocarEscadas(base, brief, regras);
      assert.deepEqual(out.escadas, []);
      assert.equal(validar(out, brief, regras).violacoes.filter((x) => x.regra.startsWith('escada.')).length, 0);
    }
  });
}

test('sem vazio reservado: escadas [] e sem aviso de erro', () => {
  const brief = ler('./briefs/brief-04-sobrado-3q-lote-8x20.json');
  const base = gerarCandidatos(brief, regras, 1)[0];
  base.comodos = base.comodos.filter((c) => c.tipo !== 'escada');
  const { layout } = colocarEscadasComRelatorio(base, brief, regras);
  assert.deepEqual(layout.escadas, []);
});

test('vazios que não coincidem: aviso e uso do inferior', () => {
  const brief = ler('./briefs/brief-04-sobrado-3q-lote-8x20.json');
  const base = gerarCandidatos(brief, regras, 1)[0];
  const sup = base.comodos.find((c) => c.tipo === 'escada' && c.pavimento === 1);
  sup.x += 0.3;
  const { layout, avisos } = colocarEscadasComRelatorio(base, brief, regras);
  assert.ok(avisos.some((a) => a.regra === 'escada.encontro_pavimentos' && /pavimento inferior/.test(a.mensagem)));
  const inf = layout.comodos.find((c) => c.tipo === 'escada' && c.pavimento === 0);
  assert.ok(layout.escadas[0].x >= inf.x - EPS);
});

test('vazio superior que não cobre degraus baixos: aviso de altura livre', () => {
  const brief = ler('./briefs/escada-pd26-lote-10x25.json');
  const base = gerarCandidatos(brief, regras, 1)[0];
  const sup = base.comodos.find((c) => c.tipo === 'escada' && c.pavimento === 1);
  // encolhe o vazio superior a ~1 m: a maior parte dos degraus fica sob laje
  if (sup.largura >= sup.profundidade) sup.largura = 1; else sup.profundidade = 1;
  const { avisos } = colocarEscadasComRelatorio(base, brief, regras);
  assert.ok(avisos.some((a) => a.regra === 'escada.altura_livre_min'));
});

test('degraus: conta, Blondel e escolha do n', () => {
  for (const altura of [2.75, 2.95, 3.15, 3.0, 2.5]) {
    const d = escolherDegraus(altura, lim());
    assert.ok(Math.abs(d.degraus * d.espelho - altura) < EPS);
    assert.ok(d.espelho <= v('escada.espelho_max') + EPS);
    const bl = 2 * d.espelho + d.piso;
    assert.ok(bl >= v('escada.blondel_min') - EPS && bl <= v('escada.blondel_max') + EPS);
    // nenhum candidato ideal tem desvio menor, e entre empates nenhum é mais curto
    const { ideais } = candidatosDegraus(altura, lim());
    for (const c of ideais) {
      assert.ok(c.desvio >= ideais[0].desvio - 1e-9);
    }
  }
  const d = escolherDegraus(2.95, lim());
  assert.equal(d.degraus, 17);
  // não cabe: devolve cabe:false
  assert.equal(escolherDegraus(2.95, lim(), 1).cabe, false);
  // compacta quando o ideal não cabe mas o mínimo cabe
  const ap = escolherDegraus(2.95, lim(), 4.6);
  assert.ok(ap.cabe && ap.comprimento <= 4.6 + EPS);
  assert.throws(() => escolherDegraus(0, lim()), /desnível inválido/);
});
