import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  familiaDaBiblioteca,
  fasesDosPolosDoModulo,
  ID_QUADRO_ELETRICO,
  resultadoFiacaoDoQuadro,
  type CircuitoEletrico,
  type Component,
  type Familia,
} from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { aplicarValorDeParametro } from '../componentPropAcoes.ts';
import { colocarCircuito, colocarPeca, gravarChegada, ligarFaltantes } from './acoes.ts';
import { montarEsquema } from './esquema.ts';

/* A ponta de cada fio encosta no borne, e a saída diz a fase de verdade do circuito. */

type Fases = 2 | 3;
const ok = (r: { ok: boolean; erro?: string }): void => expect(r.ok, r.erro).toBe(true);

function montar(fases: Fases, modulosDIN: number, n: number): void {
  const p = createEmptyProject('pt');
  const familia = structuredClone(familiaDaBiblioteca(ID_QUADRO_ELETRICO) as Familia);
  p.componentFamilies = { [familia.id]: familia };
  p.elements.qd = {
    id: 'qd', kind: 'component', familyId: familia.id, typeId: null, levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1', values: { modulosDIN: 18 },
  };
  p.circuitosEletricos = Object.fromEntries(Array.from({ length: n }, (_, i): [string, CircuitoEletrico] => [`c${i}`, {
    id: `c${i}`, nome: `Tomadas ${i + 1}`, quadroId: 'qd', cor: '#1c7ed6', tipo: 'tomadas_uso_geral', tensao: 127, pontos: [{ componenteId: `p${i}`, potenciaVA: 900 }],
  }]));
  editor.load(p, 'pontas.hestia.json');
  ok(aplicarValorDeParametro(editor.store, ['qd'], 'modulosDIN', modulosDIN));
  ok(gravarChegada(editor.store, 'qd', { lado: 'cima', fases, tensaoFaseNeutro: 127, secaoFaseMm2: 25, secaoNeutroMm2: 25, secaoTerraMm2: 16 }));
  for (const peca of ['geral', 'dps-1p', 'dr-2p'] as const) ok(colocarPeca(editor.store, 'qd', peca));
  for (let i = 0; i < n; i += 1) { const r = colocarCircuito(editor.store, "qd", `c${i}`); expect(r.ok, `c${i}: ${JSON.stringify(quadro().modulos!.map((m) => [m.tipo, m.circuitoId]))}`).toBe(true); }
  ligarFaltantes(editor.store, 'qd');
}

const quadro = (): Component => editor.store.project.elements.qd as Component;

describe('pontas dos fios e fase das saídas', () => {
  for (const [fases, din, n] of [[2, 24, 6], [3, 24, 8], [2, 54, 30]] as const) {
    it(`${fases} fases, ${din} módulos: as duas pontas de cada fio encostam nos bornes`, () => {
      montar(fases, din, n);
      const res = resultadoFiacaoDoQuadro(editor.store.project, quadro());
      expect(res.fios.length).toBeGreaterThanOrEqual(n * 3);
      for (const fio of res.fios) {
        const rota = res.rotas.get(fio.id!)!;
        const borne = res.pontas.get(fio.id!)!;
        for (const [ponta, alvo, qual] of [[rota.pontos[0]!, borne.de.posicao, 'origem'], [rota.pontos.at(-1)!, borne.para.posicao, 'destino']] as const) {
          expect(Math.hypot(ponta[0] - alvo[0], ponta[1] - alvo[1], ponta[2] - alvo[2]), `${fio.id} ${qual}`).toBeLessThanOrEqual(1);
        }
      }
    });

    it(`${fases} fases, ${din} módulos: o borne da saída diz a fase do disjuntor do circuito`, () => {
      montar(fases, din, n);
      const esquema = montarEsquema(editor.store.project, quadro());
      const vistas = new Set<string>();
      for (const m of quadro().modulos!.filter((x) => x.circuitoId !== undefined && fasesDosPolosDoModulo(x).filter((f) => f !== 'N').length === 1)) {
        const esperada = `L${'RST'.indexOf(fasesDosPolosDoModulo(m).find((f) => f !== 'N')!) + 1}`;
        const saidas = [...esquema.terminais.values()].filter((t) => t.categoria === 'circuito' && t.circuitoId === m.circuitoId && t.papel === 'fase');
        expect(saidas.map((t) => t.rotulo), m.circuitoId).toEqual([esperada]);
        vistas.add(esperada);
      }
      expect([...vistas].sort()).toEqual(fases === 3 ? ['L1', 'L2', 'L3'] : ['L1', 'L2']);
    });
  }
});
