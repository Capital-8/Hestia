import { describe, expect, it } from 'vitest';
import {
  FAMILIA_QUADRO_ELETRICO,
  ID_QUADRO_ELETRICO,
  corEfetivaDoFio,
  createEmptyProject,
  dimensoesBasicasDoQuadro,
  diagnosticoFiacaoQuadro,
  fiosDasLigacoesDoQuadro,
  gerarAutoMontagem,
  layoutDosModulosDoQuadro,
  ligarAutomaticamenteQuadro,
  limparCacheFiacaoQuadro,
  pontosDeConexaoDoQuadro,
  resultadoFiacaoDoQuadro,
  retanguloDoModuloDisposto,
  trilhosDoQuadro,
  type CircuitoEletrico,
  type Component,
  type ModuloQuadro,
  type Project,
  type RetanguloQuadro,
} from './index.ts';

/*
 * Conferência da fiação do quadro por ramais (ficha elet-quadro-ramais): pontas nos bornes, trechos ortogonais, margem
 * de borda >= raio da curva + 2 mm, sem atravessar módulo, cor por função, passo entre pistas paralelas e cruzamentos
 * reportados nos quadros de 12 DIN (manual mono/bi/tri), 24 DIN (10 circuitos) e 54 DIN (10 circuitos).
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

function quadro(din: number, L: number, A: number): { p: Project; c: Component } {
  const p = createEmptyProject(`ramais-${din}`);
  const fam = structuredClone(FAMILIA_QUADRO_ELETRICO);
  p.componentFamilies = { [fam.id]: fam };
  const c: Component = {
    id: 'qd', kind: 'component', familyId: ID_QUADRO_ELETRICO, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1',
    values: { modulosDIN: din, montagem: 'embutir', L, A, P: 95, posicoes: din, mostrarInterior: true },
  };
  p.elements.qd = c;
  return { p, c };
}

function addCircuitos(p: Project, lista: ReadonlyArray<readonly [string, string, CircuitoEletrico['tipo'], number, number]>): void {
  p.circuitosEletricos = {};
  for (const [id, nome, tipo, tensao, va] of lista) {
    p.circuitosEletricos[id] = { id, nome, tipo, quadroId: 'qd', tensao, cor: '#1c7ed6', pontos: [{ componenteId: `p_${id}`, potenciaVA: va }] };
  }
}

function montar(din: 12 | 24 | 54, L: number, A: number): { p: Project; c: Component } {
  const q = quadro(din, L, A);
  if (din === 12) {
    const modulos: ModuloQuadro[] = [
      { id: 'g', tipo: 'GERAL', polos: 3, corrente: 40, fase: 'R', trilho: 1, slot: 0 },
      { id: 'dps', tipo: 'DPS', polos: 2, corrente: 20, fase: 'R', trilho: 1, slot: 3 },
      { id: 'm1', tipo: '1P', polos: 1, corrente: 16, fase: 'R', circuitoId: 'c1', trilho: 1, slot: 5 },
      { id: 'm2', tipo: '2P', polos: 2, corrente: 25, fase: 'S', circuitoId: 'c2', trilho: 1, slot: 6 },
      { id: 'm3', tipo: '3P', polos: 3, corrente: 32, fase: 'R', circuitoId: 'c3', trilho: 1, slot: 8 },
    ];
    q.c.modulos = modulos;
    q.p.elements.qd = q.c;
    addCircuitos(q.p, [
      ['c1', 'Mono', 'iluminacao', 127, 600],
      ['c2', 'Bi', 'tomadas_uso_especifico', 220, 2000],
      ['c3', 'Tri', 'tomadas_uso_especifico', 380, 3000],
    ]);
  } else {
    addCircuitos(q.p, CIRCUITOS_10);
    const r = gerarAutoMontagem(q.p, q.c.id);
    q.c.modulos = r.modulos;
    q.p.elements.qd = q.c;
  }
  const lig = ligarAutomaticamenteQuadro(q.p, q.c);
  const comLig = { ...q.c, barramentosQuadro: lig.barramentos, ligacoesQuadro: lig.ligacoes };
  const fios = fiosDasLigacoesDoQuadro(q.p, comLig);
  const comFios = { ...comLig, fiosQuadro: fios };
  q.p.elements.qd = comFios;
  return { p: q.p, c: comFios };
}

function segmentoEntraNoRetangulo(a: readonly [number, number], b: readonly [number, number], r: RetanguloQuadro, margem = 1e-4): boolean {
  const xmin = r.x + margem, xmax = r.x + r.largura - margem;
  const zmin = r.z + margem, zmax = r.z + r.altura - margem;
  if (xmax <= xmin || zmax <= zmin) return false;
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  let t0 = 0, t1 = 1;
  const p = [-dx, dx, -dz, dz];
  const q = [a[0] - xmin, xmax - a[0], a[1] - zmin, zmax - a[1]];
  for (let i = 0; i < 4; i += 1) {
    if (Math.abs(p[i]!) < 1e-12) {
      if (q[i]! < 0) return false;
    } else {
      const t = q[i]! / p[i]!;
      if (p[i]! < 0) t0 = Math.max(t0, t);
      else t1 = Math.min(t1, t);
      if (t0 > t1) return false;
    }
  }
  return t1 - t0 > 1e-7;
}

const CORES_ESPERADAS: Readonly<Record<string, string>> = {
  faseR: 'vermelho',
  faseS: 'branco',
  faseT: 'marrom',
  neutro: 'azul',
  terra: 'verdeAmarelo',
  comando: 'preto',
  sinal: 'cinza',
};

describe('fiação do quadro por ramais: critérios nos quadros de 12, 24 e 54 DIN', () => {
  for (const [din, L, A] of [[12, 275, 210], [24, 330, 360], [54, 380, 460]] as const) {
    it(`${din} DIN: pontas nos bornes, ortogonal, margem da curva, fora dos módulos, cor por função, pistas e cruzamentos`, () => {
      const { p, c } = montar(din, L, A);
      const res = resultadoFiacaoDoQuadro(p, c);
      const pontos = new Map(pontosDeConexaoDoQuadro(p, c).map((pt) => [pt.id, pt] as const));
      const dim = dimensoesBasicasDoQuadro(p, c);
      expect(res.L).toBe(L);
      expect(res.A).toBe(A);
      expect(dim.L).toBe(L);
      expect(res.fios.length).toBeGreaterThan(0);
      expect(res.roteamento.lista.length).toBe(res.fios.length);

      const fiosPorId = new Map(res.fios.map((f) => [f.id, f] as const));
      const coresPorFuncao = new Map<string, string>();
      for (const fio of res.fios) {
        const pontoDe = pontos.get(fio.de);
        const pontoPara = pontos.get(fio.para);
        expect(pontoDe, `ponto de origem de ${fio.id}`).toBeDefined();
        expect(pontoPara, `ponto de destino de ${fio.id}`).toBeDefined();
        const rota = res.rotas.get(fio.id);
        expect(rota, `rota de ${fio.id}`).toBeDefined();
        if (!rota || !pontoDe || !pontoPara) continue;
        // A rota vai até a ponta física: o borne ou o lugar do condutor na boca do eletroduto.
        const fisica = res.pontas.get(fio.id)!;
        expect(rota.semRota, `${fio.id} sem rota`).toBe(false);
        expect(pontoDe.funcao, `${fio.id} origem ${fio.de}`).toBe(fio.funcao);
        expect(pontoPara.funcao, `${fio.id} destino ${fio.para}`).toBe(fio.funcao);
        expect(rota.diametroMm).toBeGreaterThan(0);
        const ini = rota.pontos[0]!;
        const fim = rota.pontos[rota.pontos.length - 1]!;
        expect(Math.abs(ini[0] - fisica.de.posicao[0]), `${fio.id} origem dentro do borne (x)`).toBeLessThanOrEqual(8);
        expect(Math.hypot(ini[1] - fisica.de.posicao[1], ini[2] - fisica.de.posicao[2]), `${fio.id} origem no borne (y, z)`).toBeLessThanOrEqual(0.5);
        expect(Math.abs(fim[0] - fisica.para.posicao[0]), `${fio.id} destino dentro do borne (x)`).toBeLessThanOrEqual(8);
        expect(Math.hypot(fim[1] - fisica.para.posicao[1], fim[2] - fisica.para.posicao[2]), `${fio.id} destino no borne (y, z)`).toBeLessThanOrEqual(0.5);

        const cor = corEfetivaDoFio(fio, res.config);
        const esperada = CORES_ESPERADAS[fio.funcao];
        expect(cor, `cor de ${fio.funcao}`).toBe(esperada);
        const anterior = coresPorFuncao.get(fio.funcao);
        if (anterior !== undefined) expect(cor, `cor única de ${fio.funcao}`).toBe(anterior);
        else coresPorFuncao.set(fio.funcao, cor);

        // Todo trecho do plano é horizontal ou vertical; todo trecho 3D é reto em um único eixo.
        for (let i = 0; i + 1 < rota.pontos2d.length; i += 1) {
          const a = rota.pontos2d[i]!;
          const b = rota.pontos2d[i + 1]!;
          expect(Math.hypot(b[0] - a[0], b[1] - a[1]), `${fio.id} trecho 2D ${i} ortogonal`).toBeGreaterThan(0);
          expect(Math.abs(b[0] - a[0]) < 1e-4 || Math.abs(b[1] - a[1]) < 1e-4, `${fio.id} trecho 2D ${i} H/V`).toBe(true);
        }
        for (let i = 0; i + 1 < rota.pontos.length; i += 1) {
          const a = rota.pontos[i]!;
          const b = rota.pontos[i + 1]!;
          const mudancas = [0, 1, 2].filter((k) => Math.abs(a[k]! - b[k]!) > 1e-6).length;
          expect(mudancas, `${fio.id} trecho 3D ${i} em um eixo`).toBeLessThanOrEqual(1);
        }

        // Margem de borda >= raio da curva + 2 mm nos pontos internos da rota (as pontas ficam nos bornes/entradas).
        const maiorRaio = Math.max(0, ...rota.raios);
        for (const [px, pz] of rota.pontos2d) {
          expect(px, `${fio.id} x dentro da caixa`).toBeGreaterThanOrEqual(-1e-6);
          expect(px, `${fio.id} x dentro da caixa (dir.)`).toBeLessThanOrEqual(L + 1e-6);
          expect(pz, `${fio.id} z dentro da caixa`).toBeGreaterThanOrEqual(-1e-6);
          expect(pz, `${fio.id} z dentro da caixa (topo)`).toBeLessThanOrEqual(A + 1e-6);
        }
        for (const [px, pz] of rota.pontos2d.slice(1, -1)) {
          expect(px, `${fio.id} x margem esquerda`).toBeGreaterThanOrEqual(maiorRaio + 2 - 1e-3);
          expect(L - px, `${fio.id} x margem direita`).toBeGreaterThanOrEqual(maiorRaio + 2 - 1e-3);
          expect(pz, `${fio.id} z margem inferior`).toBeGreaterThanOrEqual(maiorRaio + 2 - 1e-3);
          expect(A - pz, `${fio.id} z margem superior`).toBeGreaterThanOrEqual(maiorRaio + 2 - 1e-3);
        }

        // Nenhum trecho atravessa o corpo de um módulo.
        const layout = layoutDosModulosDoQuadro(c.modulos ?? [], dim, trilhosDoQuadro(p, c));
        const modulos = layout.map((d) => retanguloDoModuloDisposto(d));
        for (let i = 0; i + 1 < rota.pontos2d.length; i += 1) {
          const a = rota.pontos2d[i]!;
          const b = rota.pontos2d[i + 1]!;
          for (const r of modulos) expect(segmentoEntraNoRetangulo(a, b, r), `${fio.id} trecho ${i} cruza módulo`).toBe(false);
        }

        // Pistas paralelas (coordenadas diferentes) mantêm passo >= diâmetro externo + folga.
        const ativoA = rota;
        for (const outro of res.roteamento.lista) {
          if (outro.fioId <= ativoA.fioId || outro.semRota) continue;
          expect(fiosPorId.has(outro.fioId)).toBe(true);
          // Ramos do mesmo pente são o mesmo condutor: saem juntos do borne de origem.
          const fa = fiosPorId.get(ativoA.fioId)!;
          const fb = fiosPorId.get(outro.fioId)!;
          if (fa.de === fb.de && fa.para.startsWith('borne_entrada_') && fb.para.startsWith('borne_entrada_')) continue;
          // Vão livre: a folga, ou dois terços do diâmetro quando o condutor desenhado é mais fino que isso.
          const passoMin = (ativoA.diametroMm + outro.diametroMm) / 2 + Math.min(0.5, (ativoA.diametroMm + outro.diametroMm) / 3);
          const ay = ativoA.pontos[1]?.[1] ?? 0;
          const by = outro.pontos[1]?.[1] ?? 0;
          for (const sa of ativoA.trechos) {
            const ah = Math.abs(sa.z1 - sa.z2) < 1e-4;
            const av = Math.abs(sa.x1 - sa.x2) < 1e-4;
            for (const sb of outro.trechos) {
              const bh = Math.abs(sb.z1 - sb.z2) < 1e-4;
              const bv = Math.abs(sb.x1 - sb.x2) < 1e-4;
              if (ah && bh) {
                const dz = Math.abs(sa.z1 - sb.z1);
                const ov = Math.min(Math.max(sa.x1, sa.x2), Math.max(sb.x1, sb.x2)) - Math.max(Math.min(sa.x1, sa.x2), Math.min(sb.x1, sb.x2));
                if (ov > 0.5 && dz > 1e-4) expect(Math.hypot(dz, ay - by), `${ativoA.fioId}×${outro.fioId} pistas H`).toBeGreaterThanOrEqual(passoMin - 1e-3);
              } else if (av && bv) {
                const dx = Math.abs(sa.x1 - sb.x1);
                const ov = Math.min(Math.max(sa.z1, sa.z2), Math.max(sb.z1, sb.z2)) - Math.max(Math.min(sa.z1, sa.z2), Math.min(sb.z1, sb.z2));
                if (ov > 0.5 && dx > 1e-4) expect(Math.hypot(dx, ay - by), `${ativoA.fioId}×${outro.fioId} pistas V`).toBeGreaterThanOrEqual(passoMin - 1e-3);
              }
            }
          }
        }
      }

      // Cruzamentos reportados de forma consistente com a contagem por rota.
      const cruzamentos = res.roteamento.cruzamentos;
      expect(Array.isArray(cruzamentos)).toBe(true);
      const somaRotas = res.roteamento.lista.reduce((soma, r) => soma + r.cruzamentos, 0);
      expect(somaRotas).toBe(cruzamentos.length * 2);
      for (const r of res.roteamento.lista) expect(Number.isInteger(r.cruzamentos) && r.cruzamentos >= 0).toBe(true);
    });
  }

  it('resultadoFiacaoDoQuadro reaproveita o cache pela assinatura do layout sem recalcular', () => {
    const { p, c } = montar(24, 330, 360);
    limparCacheFiacaoQuadro();
    diagnosticoFiacaoQuadro.reset();
    const r1 = resultadoFiacaoDoQuadro(p, c);
    const r2 = resultadoFiacaoDoQuadro(p, c);
    expect(r1).toBe(r2);
    expect(diagnosticoFiacaoQuadro.calculos).toBe(1);
    expect(diagnosticoFiacaoQuadro.roteamentos).toBe(1);
    expect(diagnosticoFiacaoQuadro.acertos).toBe(1);
  });
});
