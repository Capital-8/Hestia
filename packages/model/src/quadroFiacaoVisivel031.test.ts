import { describe, expect, it } from 'vitest';
import {
  FAMILIA_QUADRO_ELETRICO,
  ID_QUADRO_ELETRICO,
  corposDaFiacaoDoQuadro,
  createEmptyProject,
  destaqueDaFiacao3d,
  diagnosticoFiacao3d,
  dimensoesBasicasDoQuadro,
  diagnosticoFiacaoQuadro,
  esquemaDeMontagemDoQuadro,
  fiosEmDestaqueDoQuadro,
  inicializarInteriorDoQuadroNovo,
  layoutDosModulosDoQuadro,
  ligarAutomaticamenteQuadro,
  limparCacheFiacaoQuadro,
  portasDosCircuitosDoQuadro,
  resultadoFiacaoDoQuadro,
  retanguloDoModuloDisposto,
  trilhosDoQuadro,
  vistaFrontalDaFiacao,
  type CircuitoEletrico,
  type Component,
  type ModuloQuadro,
  type Project,
  type ResultadoFiacaoQuadro,
  type RetanguloQuadro,
} from './index.ts';

/*
 * Aceite da ficha quadro-ligacoes-visiveis: com 8, 12, 24 e 54 posições lotadas, na vista de frente nenhum par de cabos
 * passa do teto de encobrimento (correm em feixes e se separam na profundidade), nenhum cabo some atrás de módulo nem
 * do aro, as duas pontas aparecem com o número do circuito, e escolher um cabo ou redesenhar não roteia de novo.
 */

/** Largura do aro que fica na frente do interior aberto (mm). */
const ARO_MM = 11;
/** Quanto um condutor pode entrar no módulo para chegar ao próprio borne (mm). */
const ENTRADA_NO_BORNE_MM = 7;
/** Teto da parte do desenho encoberta por outro condutor (vãos laterais lotados; o de 54 inclui a barra de neutro do DR). */
const TETO_ENCOBERTO = { 8: 0.25, 12: 0.3, 24: 0.4, 54: 0.4 } as const;

function lotado(posicoes: 8 | 12 | 24 | 54): { p: Project; c: Component } {
  const p = createEmptyProject(`visivel-${posicoes}`);
  const fam = structuredClone(FAMILIA_QUADRO_ELETRICO);
  p.componentFamilies = { [fam.id]: fam };
  const grande = posicoes > 8;
  const modulos: ModuloQuadro[] = [
    { id: 'g', tipo: 'GERAL', polos: grande ? 3 : 1, corrente: 63 },
    { id: 'dps', tipo: 'DPS', polos: grande ? 3 : 1, corrente: 20 },
    { id: 'dr', tipo: 'DR2P', polos: 2, corrente: 40, circuitoId: 'c1', circuitosIds: ['c2'] },
  ] as ModuloQuadro[];
  const circuitos: Record<string, CircuitoEletrico> = {};
  let usados = modulos.reduce((s, m) => s + m.polos, 0);
  for (let n = 1; usados < posicoes; n++) {
    const polos = n % 7 === 0 && usados + 2 <= posicoes ? 2 : 1;
    const cid = `c${n}`;
    modulos.push({ id: `m${n}`, tipo: polos === 2 ? '2P' : '1P', polos, corrente: n % 5 === 0 ? 32 : 16, circuitoId: cid } as ModuloQuadro);
    circuitos[cid] = { id: cid, nome: `Circuito ${n}`, tipo: 'tomadas_uso_geral', quadroId: 'qd', tensao: 127, cor: '#1c7ed6', pontos: [] };
    usados += polos;
  }
  p.circuitosEletricos = circuitos;
  const base: Component = {
    id: 'qd', kind: 'component', familyId: ID_QUADRO_ELETRICO, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 1.2, rotation: 0, mirrored: false, mark: 'QD1',
    values: { modulosDIN: posicoes, mostrarInterior: true }, modulos,
  };
  const dim = dimensoesBasicasDoQuadro(p, base);
  base.values = { ...base.values, L: dim.L, A: dim.A, P: dim.P };
  p.elements.qd = base;
  const com = inicializarInteriorDoQuadroNovo(p, base) as Component;
  const lig = ligarAutomaticamenteQuadro(p, com);
  const c: Component = { ...com, barramentosQuadro: lig.barramentos, ligacoesQuadro: lig.ligacoes };
  p.elements.qd = c;
  return { p, c };
}

/** Amostra de 2 mm do desenho de frente: posição e direção. */
interface Amostra {
  x: number;
  z: number;
  tx: number;
  tz: number;
}

function amostras(pontos: ReadonlyArray<readonly [number, number]>): Amostra[] {
  const out: Amostra[] = [];
  for (let i = 0; i + 1 < pontos.length; i++) {
    const [ax, az] = pontos[i]!;
    const [bx, bz] = pontos[i + 1]!;
    const d = Math.hypot(bx - ax, bz - az);
    if (d < 1e-6) continue;
    const n = Math.max(1, Math.ceil(d / 2));
    for (let k = 0; k < n; k++) out.push({ x: ax + ((bx - ax) * (k + 0.5)) / n, z: az + ((bz - az) * (k + 0.5)) / n, tx: (bx - ax) / d, tz: (bz - az) / d });
  }
  return out;
}

/** Comprimento (aprox.) do desenho dentro do retângulo, menos a margem, e se está só nas pontas. */
function dentroDe(a: readonly Amostra[], r: RetanguloQuadro, margem = 0.5): number {
  let n = 0;
  for (const q of a) if (q.x > r.x + margem && q.x < r.x + r.largura - margem && q.z > r.z + margem && q.z < r.z + r.altura - margem) n += 1;
  return n * 2;
}

/**
 * Parte do comprimento que corre encoberta, de frente, por outro condutor paralelo (os dois se separam na
 * profundidade). Fios do mesmo borne e o trecho junto das pontas não contam.
 */
function parteEncoberta(res: ResultadoFiacaoQuadro): number {
  const fios = new Map(res.fios.map((f) => [f.id, f] as const));
  const lista = res.roteamento.lista.map((r) => ({ r, f: fios.get(r.fioId)!, a: amostras(r.pontos2d) }));
  let encoberto = 0;
  let total = 0;
  for (const u of lista) {
    const pontas = [u.r.pontos2d[0]!, u.r.pontos2d[u.r.pontos2d.length - 1]!];
    for (const q of u.a) {
      total += 1;
      if (pontas.some(([x, z]) => Math.hypot(x - q.x, z - q.z) < 14)) continue;
      const junto = lista.some((v) => {
        if (v === u || [u.f.de, u.f.para].some((t) => t === v.f.de || t === v.f.para)) return false;
        const lim = (u.r.diametroMm + v.r.diametroMm) / 3;
        return v.a.some((w) => Math.abs(w.x - q.x) < lim && Math.abs(w.z - q.z) < lim && Math.hypot(w.x - q.x, w.z - q.z) < lim && Math.abs(w.tx * q.tx + w.tz * q.tz) > 0.95);
      });
      if (junto) encoberto += 1;
    }
  }
  return encoberto / total;
}

describe('quadro lotado: fiação toda visível de frente', () => {
  for (const posicoes of [8, 12, 24, 54] as const) {
    it(`${posicoes} posições: pouco cabo encoberto por outro, nenhum cabo atrás de módulo ou do aro, pontas numeradas`, () => {
      const { p, c } = lotado(posicoes);
      const portas = portasDosCircuitosDoQuadro(p, c);
      const res = resultadoFiacaoDoQuadro(p, c, portas);
      expect((c.modulos ?? []).reduce((s, m) => s + m.polos, 0)).toBe(posicoes);
      expect(res.fios.length).toBeGreaterThan(posicoes);
      expect(res.roteamento.lista.length).toBe(res.fios.length);
      expect(res.roteamento.lista.filter((r) => r.semRota)).toEqual([]);
      const fios = new Map(res.fios.map((f) => [f.id, f] as const));

      // 1. Os feixes correm lado a lado; só nos vãos lotados um condutor encobre outro, e separado na profundidade.
      expect(parteEncoberta(res)).toBeLessThan(TETO_ENCOBERTO[posicoes]);

      // 2. Nada atrás de módulo: só a chegada ao próprio borne entra, e pouco.
      const dim = dimensoesBasicasDoQuadro(p, c);
      const modulos = layoutDosModulosDoQuadro(c.modulos ?? [], dim, trilhosDoQuadro(p, c))
        .map((d) => ({ id: d.moduloId, r: retanguloDoModuloDisposto(d) }));
      const ocultos: string[] = [];
      for (const rota of res.roteamento.lista) {
        const fio = fios.get(rota.fioId)!;
        const a = amostras(rota.pontos2d);
        for (const m of modulos) {
          const comprimento = dentroDe(a, m.r);
          if (comprimento <= 0) continue;
          const doProprio = res.pontos.get(fio.de)?.moduloId === m.id || res.pontos.get(fio.para)?.moduloId === m.id;
          if (!(doProprio && comprimento <= ENTRADA_NO_BORNE_MM + 1)) ocultos.push(`${rota.fioId} atrás de ${m.id} (${comprimento.toFixed(1)} mm)`);
        }
      }
      expect(ocultos).toEqual([]);

      // 3. Nada atrás do aro da caixa.
      for (const rota of res.roteamento.lista) {
        for (const [x, z] of rota.pontos2d) {
          expect(Math.min(x, res.L - x, z, res.A - z), `${rota.fioId} atrás do aro`).toBeGreaterThanOrEqual(ARO_MM - 1e-3);
        }
      }

      // 4. Número do circuito nas duas pontas de cada condutor de circuito; tocos de entrada/saída e de alimentação.
      const vista = vistaFrontalDaFiacao(p, c, portas);
      const anilhas = new Map<string, number>();
      for (const a of vista.anilhas) anilhas.set(a.fioId, (anilhas.get(a.fioId) ?? 0) + 1);
      expect(anilhas.size).toBeGreaterThan(0);
      // Duas por condutor; o ramo de um pente leva a dele só no módulo (a origem é um condutor comum).
      for (const [id, n] of anilhas) {
        const fio = fios.get(id)!;
        const ramo = res.fios.filter((f) => f.de === fio.de && f.para.startsWith('borne_entrada_')).length >= 2 && fio.para.startsWith('borne_entrada_');
        expect(n, `${id} anilhas`).toBe(ramo ? 1 : 2);
      }
      expect(vista.tocos.some((t) => t.alimentacao)).toBe(true);
      const nosTocos = new Set(vista.tocos.flatMap((t) => t.circuitos));
      for (const m of c.modulos ?? []) {
        if (m.circuitoId !== undefined) expect(nosTocos.has(m.circuitoId), `${m.circuitoId} sai por um toco`).toBe(true);
      }
      expect(esquemaDeMontagemDoQuadro(p, c).fios).toHaveLength(res.fios.length);
    });
  }

  it('54 posições: redesenhar e destacar não roteiam de novo; destacar pega o circuito inteiro', () => {
    const { p, c } = lotado(54);
    limparCacheFiacaoQuadro();
    diagnosticoFiacaoQuadro.reset();
    const portas = portasDosCircuitosDoQuadro(p, c);
    const vista = vistaFrontalDaFiacao(p, c, portas);
    const fase = vista.anilhas.find((a) => a.circuitoId === 'c3')!;
    const destaque = fiosEmDestaqueDoQuadro(p, c, { fioId: fase.fioId }, portas);
    for (let i = 0; i < 20; i++) fiosEmDestaqueDoQuadro(p, c, { fioId: fase.fioId }, portas);
    vistaFrontalDaFiacao(p, c, portas);
    expect(diagnosticoFiacaoQuadro.roteamentos).toBe(1);
    const doCircuito = new Set(vista.anilhas.filter((a) => a.circuitoId === 'c3').map((a) => a.fioId));
    // Fio de entrada, pente, disjuntor e saída: o pente que tem dente do circuito e o condutor que o alimenta entram.
    for (const pente of resultadoFiacaoDoQuadro(p, c, portas).pentes.filter((q) => q.dentes.some((d) => d.circuitoId === 'c3'))) {
      doCircuito.add(pente.id);
      doCircuito.add(pente.alimentador);
    }
    expect([...destaque].sort()).toEqual([...doCircuito].sort());
    expect(destaque.size).toBeGreaterThanOrEqual(4);
  });
});

type Ponto = readonly [number, number];

/** Menor caminho em ângulo reto entre dois pontos contornando os módulos (grade das bordas + Dijkstra). */
function menorCaminho(a: Ponto, b: Ponto, obstaculos: readonly RetanguloQuadro[], L: number, A: number): number {
  const dentro = (x: number, z: number): RetanguloQuadro | undefined =>
    obstaculos.find((r) => x > r.x + 1e-6 && x < r.x + r.largura - 1e-6 && z > r.z + 1e-6 && z < r.z + r.altura - 1e-6);
  // Uma ponta dentro de um módulo sai pela face mais próxima, somando o que andou.
  const sair = (p: Ponto): { p: Ponto; andou: number } => {
    const r = dentro(p[0], p[1]);
    if (!r) return { p, andou: 0 };
    const z = r.z + r.altura - p[1] < p[1] - r.z ? r.z + r.altura : r.z;
    const s = sair([p[0], z]);
    return { p: s.p, andou: s.andou + Math.abs(z - p[1]) };
  };
  const de = sair(a);
  const para = sair(b);
  const unicos = (v: number[]): number[] => [...new Set(v.map((n) => Math.round(n * 1000) / 1000))].sort((m, n) => m - n);
  const xs = unicos([9, L - 9, de.p[0], para.p[0], ...obstaculos.flatMap((r) => [r.x, r.x + r.largura])]);
  const zs = unicos([9, A - 9, de.p[1], para.p[1], ...obstaculos.flatMap((r) => [r.z, r.z + r.altura])]);
  const nx = xs.length;
  const indice = (v: number, lista: number[]): number => lista.findIndex((q) => Math.abs(q - v) < 1e-2);
  const inicio = indice(de.p[1], zs) * nx + indice(de.p[0], xs);
  const fim = indice(para.p[1], zs) * nx + indice(para.p[0], xs);
  const dist = new Float64Array(nx * zs.length).fill(Infinity);
  dist[inicio] = 0;
  const fila: Array<[number, number]> = [[0, inicio]];
  while (fila.length > 0) {
    let menor = 0;
    for (let i = 1; i < fila.length; i++) if (fila[i]![0] < fila[menor]![0]) menor = i;
    const [d, u] = fila[menor]!;
    fila[menor] = fila[fila.length - 1]!;
    fila.pop();
    if (u === fim) break;
    if (d > dist[u]!) continue;
    const i = u % nx;
    const k = (u - i) / nx;
    for (const [di, dk] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const j = i + di;
      const l = k + dk;
      if (j < 0 || l < 0 || j >= nx || l >= zs.length) continue;
      if (dentro((xs[i]! + xs[j]!) / 2, (zs[k]! + zs[l]!) / 2)) continue;
      const nd = d + Math.abs(xs[j]! - xs[i]!) + Math.abs(zs[l]! - zs[k]!);
      if (nd < dist[l * nx + j]!) {
        dist[l * nx + j] = nd;
        fila.push([nd, l * nx + j]);
      }
    }
  }
  return dist[fim]! + de.andou + para.andou;
}

/** Folga entre a ponta do condutor e o centro do próprio borne (dois fios no mesmo borne se abrem ao lado). */
const FOLGA_NO_BORNE_MM = 7;
/**
 * Teto de condutores acima de 1,3 × o menor caminho (desvios para não correr um em cima do outro). Inclui o salto curto
 * do geral de trilho ao vizinho, que contorna a ponta da fileira: o menor caminho da medida não tem raio de curva.
 */
const TETO_DE_DESVIOS = { 8: 2, 12: 2, 24: 5, 54: 9 } as const;

describe('quadro lotado: fio por fio', () => {
  for (const posicoes of [8, 12, 24, 54] as const) {
    it(`${posicoes} posições: cada condutor vai inteiro do borne certo ao borne certo, sem volta`, () => {
      const { p, c } = lotado(posicoes);
      const portas = portasDosCircuitosDoQuadro(p, c);
      const res = resultadoFiacaoDoQuadro(p, c, portas);
      const vista = vistaFrontalDaFiacao(p, c, portas);
      const fios = new Map(res.fios.map((f) => [f.id, f] as const));
      const dim = dimensoesBasicasDoQuadro(p, c);
      // 1 mm a mais de cada lado: entre dois módulos encostados não passa fio.
      const modulos = layoutDosModulosDoQuadro(c.modulos ?? [], dim, trilhosDoQuadro(p, c))
        .map(retanguloDoModuloDisposto)
        .map((r) => ({ x: r.x - 1, z: r.z - 1, largura: r.largura + 2, altura: r.altura + 2 }));
      const barras = new Map((c.barramentosQuadro ?? []).map((b) => [b.id, b.funcao] as const));
      const terminais = [...res.pontos.values()].filter((q) => q.moduloId !== undefined || q.id.startsWith('bus_'));
      const erros: string[] = [];
      let total = 0;
      let minimo = 0;
      let desvios = 0;
      for (const rota of res.roteamento.lista) {
        const fio = fios.get(rota.fioId)!;
        const pts = rota.pontos2d as unknown as Ponto[];
        const pontas = [[fio.de, pts[0]!], [fio.para, pts[pts.length - 1]!]] as const;
        for (const [id, fim] of pontas) {
          const borne = res.pontos.get(id);
          const distancia = borne ? Math.hypot(fim[0] - borne.posicao[0], fim[1] - borne.posicao[2]) : Infinity;
          if (distancia <= FOLGA_NO_BORNE_MM) {
            // É o próprio borne: nenhum outro fica mais perto da ponta.
            const trocado = terminais.find((q) => q.id !== id && Math.hypot(fim[0] - q.posicao[0], fim[1] - q.posicao[2]) < distancia - 0.5);
            if (trocado) erros.push(`${fio.id}: a ponta de ${id} está mais perto de ${trocado.id}`);
          } else {
            // Ponta que sai da caixa: tem de acabar na boca do eletroduto do circuito (ou da alimentação).
            const boca = vista.tocos.find((t) => Math.abs(fim[0] - t.x) <= t.largura / 2 + 4 && Math.abs(fim[1] - t.z) <= 4
              && (id.startsWith('entrada_') ? t.alimentacao : fio.circuitoId !== undefined && t.circuitos.includes(fio.circuitoId)));
            if (!boca) erros.push(`${fio.id}: ponta de ${id} solta em ${fim[0].toFixed(0)},${fim[1].toFixed(0)}`);
          }
          // Neutro em barra de neutro e terra em barra de terra.
          const barra = /^bus_(.+?)_(t\d+|entrada)$/.exec(id)?.[1];
          if (barra !== undefined && barras.get(barra) !== fio.funcao) erros.push(`${fio.id} (${fio.funcao}) na barra ${barras.get(barra)}`);
        }
        // O condutor do borne de um módulo com circuito leva o número desse circuito.
        const destino = (c.modulos ?? []).find((m) => fio.para === `borne_entrada_${m.id}`);
        // O alimentador de um pente é de vários circuitos: quem leva o número é o dente.
        const pente = res.pentes.find((q) => q.alimentador === fio.id);
        const circuito = pente ? pente.dentes.find((d) => d.moduloId === destino?.id)?.circuitoId : fio.circuitoId;
        if (destino?.circuitoId !== undefined && circuito !== destino.circuitoId) erros.push(`${fio.id}: circuito ${circuito}, o módulo é do ${destino.circuitoId}`);

        let comprimento = 0;
        for (let i = 0; i + 1 < pts.length; i++) {
          const dx = pts[i + 1]![0] - pts[i]![0];
          const dz = pts[i + 1]![1] - pts[i]![1];
          const passo = Math.hypot(dx, dz);
          expect(passo, `${fio.id} trecho ${i} sem comprimento`).toBeGreaterThan(1e-6);
          comprimento += passo;
          if (i > 0) {
            const ax = pts[i]![0] - pts[i - 1]![0];
            const az = pts[i]![1] - pts[i - 1]![1];
            if (ax * dx + az * dz < 0 && Math.abs(ax * dz - az * dx) < 1e-6) erros.push(`${fio.id}: volta sobre si no trecho ${i}`);
          }
        }
        const menor = menorCaminho(pts[0]!, pts[pts.length - 1]!, modulos, res.L, res.A);
        total += comprimento;
        minimo += menor;
        if (comprimento > menor * 1.3 + 10) desvios += 1;
      }
      expect(erros).toEqual([]);
      expect(total / minimo, 'excesso sobre o menor caminho').toBeLessThan(1.12);
      expect(desvios, 'condutores com desvio grande').toBeLessThanOrEqual(TETO_DE_DESVIOS[posicoes]);
      // Cada circuito sai pelo eletroduto com fase, neutro e terra.
      for (const m of c.modulos ?? []) {
        if (m.circuitoId === undefined || m.tipo === 'DR2P') continue;
        const funcoes = new Set(res.fios.filter((f) => f.circuitoId === m.circuitoId).map((f) => (f.funcao.startsWith('fase') ? 'fase' : f.funcao)));
        for (const pente of res.pentes) if (pente.dentes.some((d) => d.circuitoId === m.circuitoId)) funcoes.add('fase');
        expect([...funcoes].sort(), m.circuitoId).toEqual(['fase', 'neutro', 'terra']);
      }
    }, 60_000);
  }

  it('54 posições: destacar no 3D usa as rotas prontas e separa o circuito dos demais', () => {
    const { p, c } = lotado(54);
    limparCacheFiacaoQuadro();
    diagnosticoFiacaoQuadro.reset();
    diagnosticoFiacao3d.reset();
    const portas = portasDosCircuitosDoQuadro(p, c);
    const fios = fiosEmDestaqueDoQuadro(p, c, { circuitoId: 'c3' }, portas);
    expect(fios.size).toBeGreaterThanOrEqual(3);
    // Sem a fiação desenhada no 3D não há o que sobrepor.
    expect(destaqueDaFiacao3d(p, c, fios, portas)).toBeNull();
    corposDaFiacaoDoQuadro(p, c, [0, 0, 1000], { portas });
    const d = destaqueDaFiacao3d(p, c, fios, portas)!;
    expect(d.base).toEqual([0, 0, 1000]);
    expect(d.destacados.length).toBeGreaterThanOrEqual(3);
    expect(d.apagados.indices.length).toBeGreaterThan(d.destacados.reduce((s, x) => s + x.indices.length, 0));
    destaqueDaFiacao3d(p, c, fiosEmDestaqueDoQuadro(p, c, { circuitoId: 'c4' }, portas), portas);
    expect(diagnosticoFiacaoQuadro.roteamentos).toBe(1);
    expect(diagnosticoFiacao3d.calculos).toBe(1);
  });
});
