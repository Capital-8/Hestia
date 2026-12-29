import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../defaults.ts';
import type { Component, Project } from '../../types.ts';
import type { Familia } from '../tipos.ts';
import { BIBLIOTECA_MEP } from './index.ts';
import {
  estatisticasLegendaEletrica,
  legendaDaVista,
  legendaEletricaTexto,
  zerarEstatisticasLegendaEletrica,
} from './legendaEletrica.ts';

const TOMADA = 'fam_tomada_2p_t';
const TOMADA_DUPLA = 'fam_tomada_dupla';

function familia(id: string): Familia {
  const f = BIBLIOTECA_MEP.find((x) => x.id === id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return structuredClone(f);
}

function projetoCom(ids: string[]): Project {
  const p = createEmptyProject('legenda');
  p.componentFamilies = {};
  for (const id of ids) p.componentFamilies[id] = familia(id);
  return p;
}

let ordem = 0;
function componente(p: Project, id: string, familyId: string, values?: Component['values'], levelId = 'lv_0'): Component {
  const c: Component = {
    id, kind: 'component', familyId, typeId: null, levelId, order: ++ordem,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: id, ...(values ? { values } : {}),
  };
  p.elements[id] = c;
  return c;
}

describe('legenda elétrica por variante de tomada', () => {
  beforeEach(() => zerarEstatisticasLegendaEletrica());

  it('uma linha por variante usada, com nome da variante e altura, só na vista pedida', () => {
    const p = projetoCom([TOMADA, TOMADA_DUPLA]);
    componente(p, 'b1', TOMADA, { hInst: 300 });
    componente(p, 'b2', TOMADA, { hInst: 800 });
    componente(p, 'm1', TOMADA, { hInst: 1200 });
    componente(p, 'a1', TOMADA, { hInst: 2000 });
    componente(p, 'd1', TOMADA_DUPLA, { hInst: 300 });
    componente(p, 'a2', TOMADA, { hInst: 2000 }, 'lv_1');
    const itens = legendaDaVista(p, 'lv_0');
    expect(itens.map((i) => i.chave)).toEqual([
      'fam_tomada_2p_t#baixa',
      'fam_tomada_2p_t#media',
      'fam_tomada_2p_t#alta',
      'fam_tomada_dupla#baixa',
    ]);
    expect(itens.map((i) => i.rotulo)).toEqual([
      'Tomada baixa',
      'Tomada média',
      'Tomada alta',
      'Tomada dupla baixa',
    ]);
    expect(itens.map((i) => i.variante)).toEqual(['baixa', 'media', 'alta', 'baixa']);
    expect(itens.map((i) => i.alturaMm)).toEqual([300, 1200, 2000, 300]);
    // Baixa usada em 300 e 800 mm numa linha só, com as duas alturas ordenadas.
    expect(itens[0]!.alturasMm).toEqual([300, 800]);
    expect(itens[1]!.alturasMm).toEqual([1200]);
    expect(legendaEletricaTexto(itens)).toBe(
      'TOM - Tomada baixa (0,30 m / 0,80 m)\nTOM - Tomada média (1,20 m)\nTOM - Tomada alta (2,00 m)\nTOM2 - Tomada dupla baixa (0,30 m)',
    );
  });

  it('sem hInst explícito usa o tipo padrão da família (300 mm = baixa)', () => {
    const p = projetoCom([TOMADA]);
    componente(p, 't1', TOMADA);
    const itens = legendaDaVista(p, 'lv_0');
    expect(itens).toHaveLength(1);
    expect(itens[0]).toMatchObject({ chave: 'fam_tomada_2p_t#baixa', variante: 'baixa', alturaMm: 300 });
  });

  it('tipos de altura diferentes mudam a variante da mesma família', () => {
    const p = projetoCom([TOMADA]);
    const f = p.componentFamilies![TOMADA]!;
    f.tipos = [
      { id: 'baixo', nome: 'Tomada baixa', valores: { hInst: 300 } },
      { id: 'alto', nome: 'Tomada alta', valores: { hInst: 2000 } },
    ];
    const c1 = componente(p, 't1', TOMADA);
    c1.typeId = 'baixo';
    const c2 = componente(p, 't2', TOMADA);
    c2.typeId = 'alto';
    expect(legendaDaVista(p, 'lv_0').map((i) => i.variante)).toEqual(['baixa', 'alta']);
  });

  it('500 pontos: a legenda calcula uma vez e devolve o mesmo resultado em cache a cada quadro', () => {
    const p = projetoCom([TOMADA, TOMADA_DUPLA]);
    const alturas = [300, 1200, 2000];
    for (let i = 0; i < 500; i++) {
      const id = i % 7 === 0 ? TOMADA_DUPLA : TOMADA;
      componente(p, `t${i}`, id, { hInst: alturas[i % 3]! });
    }
    zerarEstatisticasLegendaEletrica();
    const t0 = performance.now();
    const primeiro = legendaDaVista(p, 'lv_0');
    const frio = performance.now() - t0;
    expect(primeiro).toHaveLength(6);
    expect(estatisticasLegendaEletrica()).toEqual({ calculos: 1, acertos: 0 });
    const t1 = performance.now();
    for (let i = 0; i < 60; i++) {
      const outro = legendaDaVista(p, 'lv_0');
      expect(outro).toBe(primeiro);
    }
    const quente = performance.now() - t1;
    expect(estatisticasLegendaEletrica()).toEqual({ calculos: 1, acertos: 60 });
    console.log(`[fluidez] legenda 500 pontos: frio ${frio.toFixed(1)} ms, 60 quadros ${quente.toFixed(1)} ms`);
    expect(frio).toBeLessThan(500);
    expect(quente).toBeLessThan(100);
    // Editar o modelo troca `elements` e recalcula a legenda uma vez.
    const p2: Project = { ...p, elements: { ...p.elements } };
    legendaDaVista(p2, 'lv_0');
    expect(estatisticasLegendaEletrica()).toEqual({ calculos: 2, acertos: 60 });
  });
});
