import { describe, expect, it } from 'vitest';
import {
  FAMILIA_QUADRO_ELETRICO,
  ID_QUADRO_ELETRICO,
  createEmptyProject,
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
 * Aceite da ficha quadro-ligacoes-visiveis: com 8, 24 e 54 posições lotadas, na vista de frente nenhum par de cabos
 * corre um em cima do outro, nenhum cabo some atrás de módulo nem do aro, as duas pontas aparecem com o número do
 * circuito, e escolher um cabo ou redesenhar não roteia de novo.
 */

/** Largura do aro que fica na frente do interior aberto (mm). */
const ARO_MM = 9;
/** Quanto um condutor pode entrar no módulo para chegar ao próprio borne (mm). */
const ENTRADA_NO_BORNE_MM = 7;

function lotado(posicoes: 8 | 24 | 54): { p: Project; c: Component } {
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

interface Trecho {
  fio: string;
  vertical: boolean;
  fixo: number;
  de: number;
  ate: number;
  diametro: number;
  ponta: boolean;
}

function trechos(res: ResultadoFiacaoQuadro): Trecho[] {
  const out: Trecho[] = [];
  for (const rota of res.roteamento.lista) {
    const pts = rota.pontos2d;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = pts[i]!;
      const [bx, bz] = pts[i + 1]!;
      const vertical = Math.abs(ax - bx) < 1e-4;
      expect(vertical || Math.abs(az - bz) < 1e-4, `${rota.fioId} trecho ${i} na horizontal ou na vertical`).toBe(true);
      out.push({
        fio: rota.fioId, vertical, fixo: vertical ? ax : az,
        de: vertical ? Math.min(az, bz) : Math.min(ax, bx), ate: vertical ? Math.max(az, bz) : Math.max(ax, bx),
        diametro: rota.espessuras2d![i]!, ponta: i === 0 || i === pts.length - 2,
      });
    }
  }
  return out;
}

/** Comprimento do trecho dentro do retângulo (o trecho é horizontal ou vertical). */
function dentroDe(t: Trecho, r: RetanguloQuadro, margem = 0.5): number {
  const [f0, f1, v0, v1] = t.vertical
    ? [r.x + margem, r.x + r.largura - margem, r.z + margem, r.z + r.altura - margem]
    : [r.z + margem, r.z + r.altura - margem, r.x + margem, r.x + r.largura - margem];
  if (t.fixo <= f0 || t.fixo >= f1) return 0;
  return Math.max(0, Math.min(t.ate, v1) - Math.max(t.de, v0));
}

describe('quadro lotado: fiação toda visível de frente', () => {
  for (const posicoes of [8, 24, 54] as const) {
    it(`${posicoes} posições: nenhum trecho coincidente, nenhum cabo atrás de módulo ou do aro, pontas numeradas`, () => {
      const { p, c } = lotado(posicoes);
      const portas = portasDosCircuitosDoQuadro(p, c);
      const res = resultadoFiacaoDoQuadro(p, c, portas);
      expect((c.modulos ?? []).reduce((s, m) => s + m.polos, 0)).toBe(posicoes);
      expect(res.fios.length).toBeGreaterThan(posicoes);
      expect(res.roteamento.lista.length).toBe(res.fios.length);
      expect(res.roteamento.lista.filter((r) => r.semRota)).toEqual([]);
      const todos = trechos(res);

      // 1. Trechos coincidentes: paralelos, lado a lado por mais de 1 mm e mais perto que um terço da soma dos diâmetros.
      // Os ramos de um mesmo pente são um condutor só e compartilham o tronco.
      const fios = new Map(res.fios.map((f) => [f.id, f] as const));
      const mesmoPente = (a: string, b: string): boolean => {
        const x = fios.get(a)!;
        const y = fios.get(b)!;
        return x.de === y.de && x.para.startsWith('borne_entrada_') && y.para.startsWith('borne_entrada_');
      };
      const coincidentes: string[] = [];
      for (let i = 0; i < todos.length; i++) {
        const a = todos[i]!;
        for (let j = i + 1; j < todos.length; j++) {
          const b = todos[j]!;
          if (a.fio === b.fio || a.vertical !== b.vertical || mesmoPente(a.fio, b.fio)) continue;
          const lado = Math.min(a.ate, b.ate) - Math.max(a.de, b.de);
          if (lado <= 1) continue;
          const vao = Math.abs(a.fixo - b.fixo);
          if (vao < (a.diametro + b.diametro) / 3) coincidentes.push(`${a.fio} × ${b.fio} (${vao.toFixed(2)} mm em ${lado.toFixed(0)} mm)`);
        }
      }
      expect(coincidentes).toEqual([]);

      // 2. Nada atrás de módulo: só a chegada ao próprio borne entra, e pouco.
      const dim = dimensoesBasicasDoQuadro(p, c);
      const modulos = layoutDosModulosDoQuadro(c.modulos ?? [], dim, trilhosDoQuadro(p, c))
        .map((d) => ({ id: d.moduloId, r: retanguloDoModuloDisposto(d) }));
      const ocultos: string[] = [];
      for (const t of todos) {
        const fio = fios.get(t.fio)!;
        for (const m of modulos) {
          const comprimento = dentroDe(t, m.r);
          if (comprimento <= 0) continue;
          const doProprio = res.pontos.get(fio.de)?.moduloId === m.id || res.pontos.get(fio.para)?.moduloId === m.id;
          if (!(t.ponta && doProprio && comprimento <= ENTRADA_NO_BORNE_MM)) {
            ocultos.push(`${t.fio} atrás de ${m.id} (${comprimento.toFixed(1)} mm)`);
          }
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
    expect([...destaque].sort()).toEqual([...doCircuito].sort());
    expect(destaque.size).toBeGreaterThanOrEqual(2);
  });
});
