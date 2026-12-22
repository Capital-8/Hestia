import { describe, expect, it } from 'vitest';
import {
  FAMILIA_QUADRO_ELETRICO,
  ID_QUADRO_ELETRICO,
  corposDaFiacaoDoQuadro,
  createEmptyProject,
  destaqueDaFiacao3d,
  diametroExternoDoFio,
  dimensoesBasicasDoQuadro,
  esquemaDeMontagemDoQuadro,
  fiosEfetivosDoQuadro,
  fiosEmDestaqueDoQuadro,
  inicializarInteriorDoQuadroNovo,
  ligarAutomaticamenteQuadro,
  portasDosCircuitosDoQuadro,
  resultadoFiacaoDoQuadro,
  vistaFrontalDaFiacao,
  type CircuitoEletrico,
  type Component,
  type ModuloQuadro,
  type Project,
  type RotaFioFisico,
} from './index.ts';

/*
 * Aceite do desenho dos cabos (ficha quadro-medidas-rotas): cada condutor é uma peça de seção constante, em curvas
 * contínuas, sem voltar sobre si nem dar nó, em feixes paralelos (diagonal só para acomodar), poucos cruzamentos, e o
 * pente no lugar dos condutores repetidos até os disjuntores.
 */

function lotado(posicoes: 8 | 12 | 24 | 54): { p: Project; c: Component } {
  const p = createEmptyProject(`tracado-${posicoes}`);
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

type P3 = readonly [number, number, number];
const d3 = (a: P3, b: P3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const planoDe = (r: RotaFioFisico): number => r.pontos2d.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - r.pontos2d[i]![0], q[1] - r.pontos2d[i]![1]), 0);

/** Pontos do condutor a cada 2 mm. */
function passos(r: RotaFioFisico): P3[] {
  const out: P3[] = [];
  for (let i = 0; i + 1 < r.pontos.length; i++) {
    const a = r.pontos[i]!;
    const b = r.pontos[i + 1]!;
    const n = Math.max(1, Math.ceil(d3(a, b) / 2));
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n, a[2] + ((b[2] - a[2]) * k) / n]);
  }
  out.push(r.pontos[r.pontos.length - 1]!);
  return out;
}

/** Teto de cruzamentos vistos de frente: o que o traçado em feixes com pente consegue hoje, com pequena folga. */
const TETO_DE_CRUZAMENTOS = { 8: 70, 12: 105, 24: 385, 54: 680 } as const;
/** Os feixes somam ao menor caminho o lugar de cada fio dentro deles. */
const FOLGA_DO_FEIXE_MM = 60;

describe('desenho dos cabos do quadro lotado', () => {
  for (const posicoes of [8, 12, 24, 54] as const) {
    it(`${posicoes} posições: peça única, curvas contínuas, sem volta nem nó, em feixes e com poucos cruzamentos`, () => {
      const { p, c } = lotado(posicoes);
      const res = resultadoFiacaoDoQuadro(p, c, portasDosCircuitosDoQuadro(p, c));
      const fios = new Map(res.fios.map((f) => [f.id, f] as const));
      let raiosFolgados = 0;
      let reto = 0;
      let inclinado = 0;
      for (const r of res.roteamento.lista) {
        const fio = fios.get(r.fioId)!;
        const quem = `${fio.de} → ${fio.para}`;
        // Seção constante do começo ao fim.
        expect(r.diametroMm, quem).toBeCloseTo(diametroExternoDoFio(fio.secaoMm2), 3);
        expect(new Set([...r.espessuras!, ...r.espessuras2d!]), quem).toEqual(new Set([r.diametroMm]));
        // Sem quina nem retrocesso: cada passo segue quase na direção do anterior.
        const direcoes = r.pontos.slice(1).map((b, i) => {
          const a = r.pontos[i]!;
          const d = d3(a, b);
          return [(b[0] - a[0]) / d, (b[1] - a[1]) / d, (b[2] - a[2]) / d] as const;
        });
        for (let i = 1; i < direcoes.length; i++) {
          const cosseno = direcoes[i]![0] * direcoes[i - 1]![0] + direcoes[i]![1] * direcoes[i - 1]![1] + direcoes[i]![2] * direcoes[i - 1]![2];
          expect(cosseno, `${quem} no ponto ${i}`).toBeGreaterThan(Math.cos((35 * Math.PI) / 180));
        }
        // Raio de curva proporcional à bitola.
        if (r.raioMinimoMm > 0) expect(r.raioMinimoMm, quem).toBeGreaterThanOrEqual(0.8 * r.diametroMm);
        if (r.raioMinimoMm === 0 || r.raioMinimoMm >= 1.4 * r.diametroMm) raiosFolgados += 1;
        // Sem nó: trechos distantes ao longo do fio não se encostam.
        const pts = passos(r);
        const janela = Math.ceil(Math.max(14, 4 * r.diametroMm) / 2);
        let no = false;
        for (let i = 0; i < pts.length && !no; i++) {
          for (let j = i + janela; j < pts.length; j++) if (d3(pts[i]!, pts[j]!) < r.diametroMm * 0.9) { no = true; break; }
        }
        expect(no, `${quem} dá nó`).toBe(false);
        // Comprimento perto do menor caminho entre os bornes.
        expect(planoDe(r), quem).toBeLessThanOrEqual(1.25 * r.diretoMm! + FOLGA_DO_FEIXE_MM);
        for (let i = 0; i + 1 < r.pontos2d.length; i++) {
          const [ax, az] = r.pontos2d[i]!;
          const [bx, bz] = r.pontos2d[i + 1]!;
          const d = Math.hypot(bx - ax, bz - az);
          if (d <= 6) continue;
          reto += d;
          const graus = (Math.atan2(Math.abs(bz - az), Math.abs(bx - ax)) * 180) / Math.PI;
          if (graus > 12 && graus < 78) inclinado += d;
        }
      }
      expect(raiosFolgados / res.roteamento.lista.length).toBeGreaterThan(0.93);
      expect(inclinado / reto, 'parte em diagonal').toBeLessThan(0.05);
      expect(res.cruzamentos.length).toBeLessThanOrEqual(TETO_DE_CRUZAMENTOS[posicoes]);
      const total = res.roteamento.lista.reduce((s, r) => s + planoDe(r), 0);
      const direto = res.roteamento.lista.reduce((s, r) => s + r.diretoMm!, 0);
      expect(total / direto).toBeLessThan(1.08);
    }, 60_000);

    it(`${posicoes} posições: o pente substitui os fios repetidos e cada disjuntor segue alimentado`, () => {
      const { p, c } = lotado(posicoes);
      const res = resultadoFiacaoDoQuadro(p, c);
      const logicos = fiosEfetivosDoQuadro(p, c);
      expect(res.pentes.length).toBeGreaterThan(0);
      const substituidos = res.pentes.reduce((s, b) => s + b.dentes.length - 1, 0);
      expect(res.fios.length).toBe(logicos.length - substituidos);
      const porId = new Map(res.fios.map((f) => [f.id, f] as const));
      for (const b of res.pentes) {
        const alimentador = porId.get(b.alimentador)!;
        expect(alimentador, `${b.id} sem alimentador`).toBeDefined();
        expect(alimentador.circuitoId).toBeUndefined();
        expect(b.dentes.length).toBeGreaterThanOrEqual(2);
        for (const q of b.dentes) {
          const logico = logicos.find((f) => f.id === q.fioId)!;
          const borne = res.pontos.get(logico.para)!;
          // Cada dente chega no borne da ligação que substitui, na mesma fase.
          expect([q.x, q.z]).toEqual([borne.posicao[0], borne.posicao[2]]);
          expect(logico.funcao).toBe(b.funcao);
          expect(q.z).toBeLessThan(b.z);
        }
      }
      // Toda ligação lógica existe como fio ou como dente.
      const dentes = new Set(res.pentes.flatMap((b) => b.dentes.map((q) => q.fioId)));
      for (const f of logicos) expect(porId.has(f.id) || dentes.has(f.id), f.id).toBe(true);
    });
  }

  it('destacar um circuito acende o alimentador, o pente e a saída; 2D, 3D e esquema trazem o pente', () => {
    const { p, c } = lotado(24);
    const res = resultadoFiacaoDoQuadro(p, c);
    const pente = res.pentes.find((b) => b.dentes.length > 3)!;
    const dente = pente.dentes[2]!;
    const destaque = fiosEmDestaqueDoQuadro(p, c, { circuitoId: dente.circuitoId! });
    expect(destaque.has(pente.id)).toBe(true);
    expect(destaque.has(pente.alimentador)).toBe(true);
    expect(res.fios.some((f) => f.circuitoId === dente.circuitoId && f.de === `borne_saida_${dente.moduloId}` && destaque.has(f.id))).toBe(true);
    const doAlimentador = fiosEmDestaqueDoQuadro(p, c, { fioId: pente.alimentador });
    expect([...doAlimentador].sort()).toEqual([pente.alimentador, pente.id].sort());
    expect(vistaFrontalDaFiacao(p, c).pentes.map((b) => b.id)).toEqual(res.pentes.map((b) => b.id));
    expect(esquemaDeMontagemDoQuadro(p, c).pentes).toHaveLength(res.pentes.length);
    const corpos = corposDaFiacaoDoQuadro(p, c, [0, 0, 0]);
    expect(corpos.some((q) => q.id === 'qint_pentes_dentes')).toBe(true);
    const d = destaqueDaFiacao3d(p, c, destaque)!;
    expect(d.destacados.length).toBeGreaterThan(0);
  });

  it('sem pente (lista vazia) cada disjuntor volta a ter o seu fio', () => {
    const { p, c } = lotado(24);
    const sem = { ...c, pentesQuadro: [] };
    p.elements.qd = sem;
    const res = resultadoFiacaoDoQuadro(p, sem);
    expect(res.pentes).toEqual([]);
    expect(res.fios.length).toBe(fiosEfetivosDoQuadro(p, sem).length);
  });
});
