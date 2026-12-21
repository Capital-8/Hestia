import { describe, expect, it } from 'vitest';
import {
  FAMILIA_QUADRO_ELETRICO,
  ID_QUADRO_ELETRICO,
  chaveDeLayoutDaFiacao,
  configuracaoFiacaoDoQuadro,
  corDoFioQuadro,
  corEfetivaDoFio,
  corposDaFiacaoDoQuadro,
  createEmptyProject,
  diagnosticoFiacao3d,
  diagnosticoFiacaoQuadro,
  dimensoesBasicasDoQuadro,
  fiosDasLigacoesDoQuadro,
  gerarAutoMontagem,
  layoutDosModulosDoQuadro,
  ligarAutomaticamenteQuadro,
  limparCacheFiacao3d,
  limparCacheFiacaoQuadro,
  materialDoIsolamentoDoFio,
  pontosDeConexaoDoQuadro,
  resultadoFiacaoDoQuadro,
  retanguloDoModuloDisposto,
  trilhosDoQuadro,
  type CircuitoEletrico,
  type Component,
  type ModuloQuadro,
  type Project,
} from './index.ts';

/*
 * Conferência automática dos ramais e da organização da fiação do quadro (ficha elet-quadro-ramais): nos quadros
 * de 12 DIN, 24 DIN com 10 circuitos e 54 DIN lotado, todo fio visível termina no centro (0,5 mm) do borne da sua
 * função, todos os trechos são ortogonais, nenhum atravessa módulo, os vértices internos respeitam a margem de
 * borda (raio da curva + 2 mm), as pistas paralelas mantêm o passo mínimo em 3D, cada função tem cor própria e os
 * cruzamentos são contados. Também prova o cache por assinatura (repetir o desenho não recalcula; mudar um quadro
 * não recalcula os outros). Valores de referência literais em mm.
 */

const CIRCUITOS_10: ReadonlyArray<readonly [string, string, CircuitoEletrico['tipo'], number, number]> = [
  ['c1', 'Iluminação sala', 'iluminacao', 127, 600],
  ['c2', 'Iluminação quartos', 'iluminacao', 127, 500],
  ['c3', 'Iluminação externa', 'iluminacao', 127, 400],
  ['c4', 'Tomadas sala', 'tomadas_uso_geral', 127, 1500],
  ['c5', 'Tomadas quartos', 'tomadas_uso_geral', 127, 1500],
  ['c6', 'Tomadas cozinha', 'tomadas_uso_geral', 127, 2000],
  ['c7', 'Chuveiro banho', 'tomadas_uso_especifico', 220, 5500],
  ['c8', 'Ar condicionado', 'tomadas_uso_especifico', 220, 2200],
  ['c9', 'Alarme', 'alarme', 127, 100],
  ['c10', 'Bomba trifásica', 'tomadas_uso_especifico', 380, 4000],
];

function projetoBase(nome: string, din: number, L: number, A: number, P = 95): { p: Project; c: Component } {
  const p = createEmptyProject(nome);
  const fam = structuredClone(FAMILIA_QUADRO_ELETRICO);
  p.componentFamilies = { [fam.id]: fam };
  const c: Component = {
    id: 'qd', kind: 'component', familyId: ID_QUADRO_ELETRICO, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1',
    values: { modulosDIN: din, montagem: 'embutir', L, A, P, posicoes: din, mostrarInterior: true },
  };
  p.elements.qd = c;
  return { p, c };
}

function addCircuitos(p: Project, lista: ReadonlyArray<readonly [string, string, CircuitoEletrico['tipo'], number, number]>): void {
  p.circuitosEletricos = {};
  for (const [id, nome, tipo, tensao, va] of lista) {
    p.circuitosEletricos[id] = {
      id, nome, tipo, quadroId: 'qd', tensao, cor: '#1c7ed6',
      pontos: [{ componenteId: `p_${id}`, potenciaVA: va }],
    };
  }
}

function fiar(p: Project, c: Component): Component {
  const lig = ligarAutomaticamenteQuadro(p, c);
  const comLig: Component = { ...c, barramentosQuadro: lig.barramentos, ligacoesQuadro: lig.ligacoes };
  const fios = fiosDasLigacoesDoQuadro(p, comLig);
  const comFios: Component = { ...comLig, fiosQuadro: fios };
  p.elements.qd = comFios;
  return comFios;
}

function quadro24DezCircuitos(): { p: Project; c: Component } {
  const { p, c } = projetoBase('ramais-24', 24, 330, 360);
  addCircuitos(p, CIRCUITOS_10);
  const auto = gerarAutoMontagem(p, c.id);
  const comMods: Component = { ...c, modulos: auto.modulos };
  p.elements.qd = comMods;
  return { p, c: fiar(p, comMods) };
}

function quadro12(): { p: Project; c: Component } {
  const { p, c } = projetoBase('ramais-12', 12, 275, 210);
  const modulos: ModuloQuadro[] = [
    { id: 'g', tipo: 'GERAL', polos: 3, corrente: 40, curva: 'C', ligado: true, fase: 'R', trilho: 1, slot: 0 },
    { id: 'dr', tipo: 'DR2P', polos: 2, corrente: 32, curva: 'C', ligado: true, fase: 'R', trilho: 1, slot: 3 },
    { id: 'm1', tipo: '1P', polos: 1, corrente: 16, curva: 'C', ligado: true, fase: 'R', circuitoId: 'c1', trilho: 1, slot: 5 },
    { id: 'm2', tipo: '1P', polos: 1, corrente: 16, curva: 'C', ligado: true, fase: 'S', circuitoId: 'c2', trilho: 1, slot: 6 },
    { id: 'm3', tipo: '1P', polos: 1, corrente: 16, curva: 'C', ligado: true, fase: 'T', circuitoId: 'c3', trilho: 1, slot: 7 },
    { id: 'dps', tipo: 'DPS', polos: 1, corrente: 20, curva: 'C', ligado: true, fase: 'R', trilho: 1, slot: 8 },
    { id: 'm4', tipo: '2P', polos: 2, corrente: 25, curva: 'C', ligado: true, fase: 'S', circuitoId: 'c4', trilho: 1, slot: 9 },
    { id: 'cego', tipo: 'CEGO', polos: 1, corrente: 16, curva: 'C', ligado: true, trilho: 1, slot: 11 },
  ];
  addCircuitos(p, [
    ['c1', 'Luz 1', 'iluminacao', 127, 600],
    ['c2', 'Luz 2', 'iluminacao', 127, 500],
    ['c3', 'Luz 3', 'iluminacao', 127, 400],
    ['c4', 'Tomada', 'tomadas_uso_geral', 220, 2000],
  ]);
  const comMods: Component = { ...c, modulos };
  p.elements.qd = comMods;
  return { p, c: fiar(p, comMods) };
}

function quadro54Lotado(): { p: Project; c: Component } {
  const { p, c } = projetoBase('ramais-54', 54, 380, 460);
  const modulos: ModuloQuadro[] = [
    { id: 'g', tipo: 'GERAL', polos: 3, corrente: 63, curva: 'C', ligado: true, fase: 'R', trilho: 1, slot: 0 },
    { id: 'sec', tipo: 'SECCIONADOR', polos: 2, corrente: 63, curva: 'C', ligado: true, fase: 'R', trilho: 1, slot: 3 },
    { id: 'dps3', tipo: 'DPS', polos: 3, corrente: 20, curva: 'C', ligado: true, fase: 'R', trilho: 1, slot: 5 },
    { id: 'dr4', tipo: 'DR4P', polos: 4, corrente: 40, curva: 'C', ligado: true, trilho: 1, slot: 8 },
    { id: 'dr2', tipo: 'DR2P', polos: 2, corrente: 25, curva: 'C', ligado: true, fase: 'R', trilho: 1, slot: 12 },
    { id: 'm1', tipo: '1P', polos: 1, corrente: 16, curva: 'C', ligado: true, fase: 'R', circuitoId: 'c1', trilho: 1, slot: 14 },
    { id: 'm2', tipo: '1P', polos: 1, corrente: 16, curva: 'C', ligado: true, fase: 'S', circuitoId: 'c2', trilho: 1, slot: 15 },
    { id: 'm3', tipo: '1P', polos: 1, corrente: 16, curva: 'C', ligado: true, fase: 'T', circuitoId: 'c3', trilho: 1, slot: 16 },
    { id: 'm4', tipo: '1P', polos: 1, corrente: 16, curva: 'C', ligado: true, fase: 'R', circuitoId: 'c4', trilho: 1, slot: 17 },
    { id: 'm5', tipo: '2P', polos: 2, corrente: 25, curva: 'C', ligado: true, fase: 'S', circuitoId: 'c5', trilho: 2, slot: 0 },
    { id: 'm6', tipo: '2P', polos: 2, corrente: 25, curva: 'C', ligado: true, fase: 'T', circuitoId: 'c6', trilho: 2, slot: 2 },
    { id: 'm7', tipo: '3P', polos: 3, corrente: 32, curva: 'C', ligado: true, fase: 'R', circuitoId: 'c7', trilho: 2, slot: 4 },
    { id: 'm8', tipo: '3P', polos: 3, corrente: 32, curva: 'C', ligado: true, fase: 'R', circuitoId: 'c8', trilho: 2, slot: 7 },
    { id: 'ct', tipo: 'CONTATOR', polos: 3, corrente: 32, curva: 'C', ligado: true, trilho: 2, slot: 10 },
    { id: 'rl', tipo: 'RELE_IMPULSO', polos: 1, corrente: 16, curva: 'C', ligado: true, trilho: 2, slot: 13 },
    { id: 'tom', tipo: 'TOMADA_DIN', polos: 1, corrente: 16, curva: 'C', ligado: true, trilho: 2, slot: 14 },
    { id: 'cego1', tipo: 'CEGO', polos: 1, corrente: 16, curva: 'C', ligado: true, trilho: 2, slot: 15 },
    { id: 'cego2', tipo: 'CEGO', polos: 1, corrente: 16, curva: 'C', ligado: true, trilho: 2, slot: 16 },
    { id: 'dps1', tipo: 'DPS', polos: 1, corrente: 20, curva: 'C', ligado: true, fase: 'R', trilho: 2, slot: 17 },
    { id: 'm9', tipo: '1P', polos: 1, corrente: 16, curva: 'C', ligado: true, fase: 'R', circuitoId: 'c9', trilho: 3, slot: 0 },
  ];
  addCircuitos(p, [
    ['c1', 'Luz sala', 'iluminacao', 127, 600],
    ['c2', 'Luz quartos', 'iluminacao', 127, 500],
    ['c3', 'Luz externa', 'iluminacao', 127, 400],
    ['c4', 'Luz corredor', 'iluminacao', 127, 300],
    ['c5', 'Tomadas sala', 'tomadas_uso_geral', 220, 2000],
    ['c6', 'Tomadas cozinha', 'tomadas_uso_geral', 220, 2000],
    ['c7', 'Máquina 1', 'tomadas_uso_especifico', 380, 4000],
    ['c8', 'Máquina 2', 'tomadas_uso_especifico', 380, 3000],
    ['c9', 'Alarme', 'alarme', 127, 100],
  ]);
  const comMods: Component = { ...c, modulos };
  p.elements.qd = comMods;
  return { p, c: fiar(p, comMods) };
}

function segmentoCruzaInterior(
  ax: number, az: number, bx: number, bz: number,
  r: { x: number; z: number; largura: number; altura: number },
  eps = 1e-4,
): boolean {
  const xmin = r.x + eps, xmax = r.x + r.largura - eps;
  const zmin = r.z + eps, zmax = r.z + r.altura - eps;
  if (xmax <= xmin || zmax <= zmin) return false;
  const dx = bx - ax, dz = bz - az;
  let t0 = 0, t1 = 1;
  const p = [-dx, dx, -dz, dz];
  const q = [ax - xmin, xmax - ax, az - zmin, zmax - az];
  for (let i = 0; i < 4; i++) {
    if (Math.abs(p[i]!) < 1e-12) {
      if (q[i]! < 0) return false;
    } else {
      const t = q[i]! / p[i]!;
      if (p[i]! < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
      if (t0 > t1) return false;
    }
  }
  return t1 > t0 + 1e-7;
}

function alturaInternaDaRota(r: { pontos: Array<[number, number, number]> }): number {
  const internos = r.pontos.slice(1, Math.max(1, r.pontos.length - 1));
  return internos.length > 0 ? internos[0]![1] : (r.pontos[0]?.[1] ?? 0);
}

function conferirRamais(p: Project, c: Component, rotulo: string): { fios: number; cruzamentos: number } {
  const dim = dimensoesBasicasDoQuadro(p, c);
  const config = configuracaoFiacaoDoQuadro(c);
  const pontos = pontosDeConexaoDoQuadro(p, c);
  const porId = new Map(pontos.map((pt) => [pt.id, pt] as const));
  const res = resultadoFiacaoDoQuadro(p, c);
  expect(res.fios.length, `${rotulo}: pelo menos um fio`).toBeGreaterThan(0);
  const layout = layoutDosModulosDoQuadro(c.modulos ?? [], dim, trilhosDoQuadro(p, c));
  const modulos = layout.map((d) => retanguloDoModuloDisposto(d));
  const porFio = new Map(res.fios.map((f) => [f.id, f] as const));
  const ativos = res.roteamento.lista.filter((r) => !r.semRota);

  // 1..5: pontas no centro do borne, ortogonalidade 2D/3D, margem de borda, nenhum módulo atravessado, cor própria.
  for (const fio of res.fios) {
    const rota = res.rotas.get(fio.id);
    expect(rota, `${rotulo}: rota de ${fio.id}`).toBeDefined();
    if (!rota) continue;
    expect(rota.semRota, `${rotulo}: ${fio.id} sem rota`).toBe(false);
    const de = porId.get(fio.de);
    const para = porId.get(fio.para);
    expect(de, `${rotulo}: ponto de origem ${fio.de}`).toBeDefined();
    expect(para, `${rotulo}: ponto de destino ${fio.para}`).toBeDefined();
    if (!de || !para) continue;
    // A rota vai até a ponta física: o borne ou o lugar do condutor na boca do eletroduto.
    const fisica = res.pontas.get(fio.id)!;
    expect(de.funcao, `${rotulo}: função do borne de origem ${fio.de}`).toBe(fio.funcao);
    expect(para.funcao, `${rotulo}: função do borne de destino ${fio.para}`).toBe(fio.funcao);
    const ini = rota.pontos[0]!;
    const fim = rota.pontos[rota.pontos.length - 1]!;
    expect(Math.abs(ini[0] - fisica.de.posicao[0]), `${rotulo}: ${fio.id} origem dentro do borne (x)`).toBeLessThanOrEqual(8);
    expect(Math.hypot(ini[1] - fisica.de.posicao[1], ini[2] - fisica.de.posicao[2]), `${rotulo}: ${fio.id} origem no borne (y, z)`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(fim[0] - fisica.para.posicao[0]), `${rotulo}: ${fio.id} destino dentro do borne (x)`).toBeLessThanOrEqual(8);
    expect(Math.hypot(fim[1] - fisica.para.posicao[1], fim[2] - fisica.para.posicao[2]), `${rotulo}: ${fio.id} destino no borne (y, z)`).toBeLessThanOrEqual(0.5);
    for (const seg of rota.trechos) {
      const h = Math.abs(seg.z1 - seg.z2) < 1e-4;
      const v = Math.abs(seg.x1 - seg.x2) < 1e-4;
      expect(h || v, `${rotulo}: ${fio.id} trecho ortogonal`).toBe(true);
      for (const m of modulos) {
        expect(segmentoCruzaInterior(seg.x1, seg.z1, seg.x2, seg.z2, m), `${rotulo}: ${fio.id} atravessa módulo`).toBe(false);
      }
    }
    for (let i = 1; i < rota.pontos.length; i++) {
      const a = rota.pontos[i - 1]!;
      const b = rota.pontos[i]!;
      const eixos = [0, 1, 2].filter((k) => Math.abs(a[k]! - b[k]!) > 1e-5).length;
      expect(eixos, `${rotulo}: ${fio.id} trecho 3D ${i} ortogonal`).toBeLessThanOrEqual(1);
    }
    const raioMax = Math.max(0, ...rota.raios);
    const margem = raioMax + 2;
    for (const [x, z] of rota.pontos2d.slice(1, -1)) {
      expect(x, `${rotulo}: ${fio.id} margem esquerda`).toBeGreaterThanOrEqual(margem - 1e-3);
      expect(x, `${rotulo}: ${fio.id} margem direita`).toBeLessThanOrEqual(dim.L - margem + 1e-3);
      expect(z, `${rotulo}: ${fio.id} margem base`).toBeGreaterThanOrEqual(margem - 1e-3);
      expect(z, `${rotulo}: ${fio.id} margem topo`).toBeLessThanOrEqual(dim.A - margem + 1e-3);
    }
    expect(corEfetivaDoFio(fio, config), `${rotulo}: cor própria de ${fio.funcao}`).toBe(corDoFioQuadro(fio.funcao, config));
  }

  // 6: funções diferentes têm cores diferentes; fios paralelos sobrepostos ficam em pistas 3D distintas com passo mínimo.
  const coresPorFuncao = new Map<string, string>();
  for (const fio of res.fios) {
    const cor = corEfetivaDoFio(fio, config);
    const anterior = coresPorFuncao.get(fio.funcao);
    if (anterior !== undefined) expect(cor, `${rotulo}: cor estável de ${fio.funcao}`).toBe(anterior);
    else coresPorFuncao.set(fio.funcao, cor);
  }
  expect(new Set(coresPorFuncao.values()).size, `${rotulo}: cores distintas por função`).toBe(coresPorFuncao.size);

  const folga = config.folgaMm;
  for (let i = 0; i < ativos.length; i++) {
    const a = ativos[i]!;
    const fa = porFio.get(a.fioId)?.funcao ?? '';
    const ya = alturaInternaDaRota(a);
    for (let j = i + 1; j < ativos.length; j++) {
      const b = ativos[j]!;
      // Ramos do mesmo pente são o mesmo condutor: saem juntos do borne de origem.
      const fioA = res.fios.find((f) => f.id === a.fioId)!;
      const fioB = res.fios.find((f) => f.id === b.fioId)!;
      if (fioA.de === fioB.de && fioA.para.startsWith('borne_entrada_') && fioB.para.startsWith('borne_entrada_')) continue;
      const fb = porFio.get(b.fioId)?.funcao ?? '';
      const yb = alturaInternaDaRota(b);
      // Vão livre: a folga, ou dois terços do diâmetro quando o condutor desenhado é mais fino que isso.
      const exigido = (a.diametroMm + b.diametroMm) / 2 + Math.min(folga, (a.diametroMm + b.diametroMm) / 3);
      for (const sa of a.trechos) {
        const aH = Math.abs(sa.z1 - sa.z2) < 1e-4;
        const aV = Math.abs(sa.x1 - sa.x2) < 1e-4;
        for (const sb of b.trechos) {
          const bH = Math.abs(sb.z1 - sb.z2) < 1e-4;
          const bV = Math.abs(sb.x1 - sb.x2) < 1e-4;
          if (aH && bH) {
            const overlap = Math.min(Math.max(sa.x1, sa.x2), Math.max(sb.x1, sb.x2)) - Math.max(Math.min(sa.x1, sa.x2), Math.min(sb.x1, sb.x2));
            if (overlap > 0.5) {
              const perp = Math.abs(sa.z1 - sb.z1);
              const dist = Math.hypot(perp, ya - yb);
              expect(dist, `${rotulo}: ${a.fioId}×${b.fioId} paralelos H (${fa}/${fb})`).toBeGreaterThanOrEqual(exigido - 1e-3);
              if (fa !== fb) expect(perp > 1e-4 || Math.abs(ya - yb) > 1e-4, `${rotulo}: funções em pistas diferentes`).toBe(true);
            }
          } else if (aV && bV) {
            const overlap = Math.min(Math.max(sa.z1, sa.z2), Math.max(sb.z1, sb.z2)) - Math.max(Math.min(sa.z1, sa.z2), Math.min(sb.z1, sb.z2));
            if (overlap > 0.5) {
              const perp = Math.abs(sa.x1 - sb.x1);
              const dist = Math.hypot(perp, ya - yb);
              expect(dist, `${rotulo}: ${a.fioId}×${b.fioId} paralelos V (${fa}/${fb})`).toBeGreaterThanOrEqual(exigido - 1e-3);
              if (fa !== fb) expect(perp > 1e-4 || Math.abs(ya - yb) > 1e-4, `${rotulo}: funções em pistas diferentes`).toBe(true);
            }
          }
        }
      }
    }
  }

  // 7: cruzamentos contados e coerentes nos dois fios.
  expect(res.cruzamentos).toEqual(res.roteamento.cruzamentos);
  const somaCruzamentos = ativos.reduce((soma, r) => soma + r.cruzamentos, 0);
  expect(somaCruzamentos).toBe(res.cruzamentos.length * 2);

  // 8: o corpo 3D desenha um tubo por cor e as ponteiras; repetir o desenho não recalcula (cache por assinatura).
  limparCacheFiacao3d();
  diagnosticoFiacao3d.reset();
  const corpos = corposDaFiacaoDoQuadro(p, c);
  expect(diagnosticoFiacao3d.calculos).toBe(1);
  const materiaisDasCores = new Set(res.fios.map((f) => materialDoIsolamentoDoFio(corEfetivaDoFio(f, config))));
  for (const material of materiaisDasCores) {
    const id = `qint_fios_${material.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    const corpo = corpos.find((x) => x.id === id);
    expect(corpo, `${rotulo}: corpo 3D da cor ${material}`).toBeDefined();
    if (corpo && corpo.forma.tipo === 'malha') {
      expect(corpo.forma.posicoes.length).toBeGreaterThan(0);
      expect(corpo.forma.indices.length).toBeGreaterThan(0);
    }
  }
  expect(corpos.some((x) => x.id.startsWith('qint_ponteiras_')), `${rotulo}: ponteiras 3D`).toBe(true);
  diagnosticoFiacao3d.reset();
  corposDaFiacaoDoQuadro(p, c);
  expect(diagnosticoFiacao3d.calculos, `${rotulo}: cache 3D`).toBe(0);
  expect(diagnosticoFiacao3d.acertos, `${rotulo}: cache 3D acerto`).toBe(1);

  return { fios: res.fios.length, cruzamentos: res.cruzamentos.length };
}

describe('ramais e organização da fiação do quadro em 12, 24 e 54 DIN', () => {
  it('12 DIN: bornes de cada polo, ortogonal, sem atravessar módulo, margem e pistas', () => {
    const { p, c } = quadro12();
    const r = conferirRamais(p, c, '12 DIN');
    expect(r.fios).toBeGreaterThanOrEqual(20);
    console.log(`[ramais] 12 DIN: ${r.fios} fios, ${r.cruzamentos} cruzamentos`);
  });

  it('24 DIN com 10 circuitos: bornes de cada polo, ortogonal, sem atravessar módulo, margem e pistas', () => {
    const { p, c } = quadro24DezCircuitos();
    const r = conferirRamais(p, c, '24 DIN');
    expect(r.fios).toBeGreaterThanOrEqual(40);
    console.log(`[ramais] 24 DIN/10 circuitos: ${r.fios} fios, ${r.cruzamentos} cruzamentos`);
  });

  it('54 DIN lotado (20 módulos): bornes, ortogonal, sem atravessar módulo, margem e pistas', () => {
    const { p, c } = quadro54Lotado();
    const r = conferirRamais(p, c, '54 DIN');
    expect(r.fios).toBeGreaterThanOrEqual(40);
    console.log(`[ramais] 54 DIN lotado: ${r.fios} fios, ${r.cruzamentos} cruzamentos`);
  });

  it('cache por assinatura: repetir o desenho não recalcula; mover/alterar um quadro não recalcula os outros', () => {
    limparCacheFiacaoQuadro();
    limparCacheFiacao3d();
    diagnosticoFiacaoQuadro.reset();
    diagnosticoFiacao3d.reset();
    const q24 = quadro24DezCircuitos();
    const q12 = quadro12();
    const r24 = resultadoFiacaoDoQuadro(q24.p, q24.c);
    const r12 = resultadoFiacaoDoQuadro(q12.p, q12.c);
    expect(diagnosticoFiacaoQuadro.calculos).toBe(2);
    expect(chaveDeLayoutDaFiacao(q24.p, q24.c)).not.toBe(chaveDeLayoutDaFiacao(q12.p, q12.c));

    // Repetir o desenho (seleção, pan/zoom, redesenho) usa o cache: nenhum novo roteamento.
    const t0 = performance.now();
    for (let i = 0; i < 30; i++) {
      expect(resultadoFiacaoDoQuadro(q24.p, q24.c)).toBe(r24);
      expect(resultadoFiacaoDoQuadro(q12.p, q12.c)).toBe(r12);
      corposDaFiacaoDoQuadro(q24.p, q24.c);
      corposDaFiacaoDoQuadro(q12.p, q12.c);
    }
    const ms = performance.now() - t0;
    console.log(`[ramais] cache: 60 rotas + 60 desenhos repetidos em ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(4000);
    expect(diagnosticoFiacaoQuadro.calculos).toBe(2);
    expect(diagnosticoFiacaoQuadro.acertos).toBeGreaterThanOrEqual(60);

    // Mover o quadro no mundo não muda o layout interno: continua no cache.
    const movido: Component = { ...q24.c, x: q24.c.x + 3.25, y: q24.c.y - 1.5 };
    expect(chaveDeLayoutDaFiacao(q24.p, movido)).toBe(chaveDeLayoutDaFiacao(q24.p, q24.c));
    resultadoFiacaoDoQuadro(q24.p, movido);
    expect(diagnosticoFiacaoQuadro.calculos).toBe(2);

    // Alterar só um quadro recalcula só ele; o outro continua no cache.
    const alterado: Component = { ...q24.c, modulos: (q24.c.modulos ?? []).map((m, i) => (i === 0 ? { ...m, polos: m.polos } : m)) };
    const comFioExtra: Component = { ...alterado, fiosQuadro: [...(alterado.fiosQuadro ?? []), { id: 'f_extra', de: 'borne_neutro_m4', para: 'borne_terra_m4', funcao: 'neutro', secaoMm2: 2.5 }] };
    chaveDeLayoutDaFiacao(q24.p, comFioExtra);
    const antes = diagnosticoFiacaoQuadro.calculos;
    resultadoFiacaoDoQuadro(q24.p, q12.c);
    expect(diagnosticoFiacaoQuadro.calculos).toBe(antes);
    resultadoFiacaoDoQuadro(q24.p, comFioExtra);
    expect(diagnosticoFiacaoQuadro.calculos).toBe(antes + 1);
  });
});
