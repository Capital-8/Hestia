import { describe, expect, it, beforeEach } from 'vitest';
import {
  BIBLIOTECA_MEP,
  ETIQUETAS_MEP_PADRAO,
  createEmptyProject,
  familiaDaBiblioteca,
  type Component,
  type EtiquetasMep,
  type Familia,
  type Project,
} from '@hestia/model';
import { componentsPlanOps } from './planComponents.ts';
import { LIGHT } from './types.ts';
import {
  estatisticasTrechosSemRotulo,
  trechosSemRotuloDoPercurso,
  zerarEstatisticasTrechosSemRotulo,
} from './planTubosPercursos.ts';

/*
 * Item 2: um rótulo por trecho contínuo de mesmo diâmetro/sistema/material; a conexão não leva o texto; prumada e
 * trecho inclinado preservam a anotação de queda. Item 3: a decisão fica em cache pelo conteúdo do pavimento.
 */

const AGUA = 'fam_pvc_soldavel_tubo_corte';
const ESGOTO = 'fam_pvc_esgoto_tubo_corte';
const TE_ESGOTO = 'fam_pvc_esgoto_te';
const ELETRODUTO = 'fam_eletrica_tubo_corte';
const TOMADA = 'fam_tomada_2p_t';
const H = { inclinacao: [Math.PI / 2, 0] as [number, number] };

function familia(id: string): Familia {
  const f = BIBLIOTECA_MEP.find((x) => x.id === id) ?? familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return structuredClone(f);
}

function base(ids: string[]): Project {
  const p = createEmptyProject('tubos-percursos-031');
  p.componentFamilies = {};
  for (const id of ids) p.componentFamilies[id] = familia(id);
  return p;
}

let seq = 0;
function peca(p: Project, id: string, familyId: string, extra: Partial<Component> = {}, values: Record<string, number> = {}): Component {
  const c: Component = {
    id, kind: 'component', familyId, typeId: null, levelId: p.levels[0]!.id, order: ++seq,
    x: 0, y: 0, z: 0.3, rotation: 0, mirrored: false, mark: id, ...extra,
    ...(Object.keys(values).length ? { values: { ...(extra.values ?? {}), ...values } } : {}),
  } as Component;
  p.elements[id] = c;
  return c;
}

function ligar(p: Project, a: string, b: string): void {
  const ca = p.elements[a] as Component;
  const cb = p.elements[b] as Component;
  const la = { ...(ca.ligacoes ?? {}), [`l_${b}`]: { componenteId: b, ligacaoId: 'x' } };
  const lb = { ...(cb.ligacoes ?? {}), [`l_${a}`]: { componenteId: a, ligacaoId: 'x' } };
  p.elements[a] = { ...ca, ligacoes: la } as Component;
  p.elements[b] = { ...cb, ligacoes: lb } as Component;
}

const etqDn: EtiquetasMep = { ...ETIQUETAS_MEP_PADRAO, tuboDn: true };
const ops = (p: Project, etiquetas: EtiquetasMep = etqDn) =>
  componentsPlanOps(p, p.levels[0]!.id, LIGHT, undefined, false, 'medium', false, { zoom: 100, etiquetas, escala: 50 });
const textos = (p: Project, etiquetas: EtiquetasMep = etqDn): string[] => ops(p, etiquetas).labels.map((l) => l.text);

describe('item 2: anotação por trecho contínuo de mesmo diâmetro', () => {
  beforeEach(() => zerarEstatisticasTrechosSemRotulo());

  it('água 25 → 20: um DN 25 e um DN 20, cada trecho com a sua anotação', () => {
    const p = base([AGUA]);
    peca(p, 'a1', AGUA, { ...H, x: 0, y: 1 }, { L: 1000, DN: 25 });
    peca(p, 'a2', AGUA, { ...H, x: 1.2, y: 1 }, { L: 1000, DN: 25 });
    peca(p, 'b1', AGUA, { ...H, x: 2.4, y: 1 }, { L: 1000, DN: 20 });
    ligar(p, 'a1', 'a2');
    ligar(p, 'a2', 'b1');
    const ts = textos(p);
    expect(ts.filter((t) => t === 'DN 25')).toHaveLength(1);
    expect(ts.filter((t) => t === 'DN 20')).toHaveLength(1);
  });

  it('esgoto 100/50 com tê: DN 100 uma vez na corrida e DN 50 no ramal; o tê não leva rótulo', () => {
    const p = base([ESGOTO, TE_ESGOTO]);
    peca(p, 'tr1', ESGOTO, { ...H, x: 0, y: 1 }, { L: 1000, DN: 100 });
    peca(p, 'tr2', ESGOTO, { ...H, x: 2, y: 1 }, { L: 1000, DN: 100 });
    peca(p, 'ramo', ESGOTO, { ...H, x: 1, y: 2 }, { L: 1000, DN: 50 });
    peca(p, 'te', TE_ESGOTO, { x: 1, y: 1 }, { DN: 100 });
    ligar(p, 'tr1', 'te');
    ligar(p, 'tr2', 'te');
    ligar(p, 'ramo', 'te');
    const ts = textos(p);
    expect(ts.filter((t) => t === 'DN 100')).toHaveLength(1);
    expect(ts.filter((t) => t === 'DN 50')).toHaveLength(1);
    const sem = trechosSemRotuloDoPercurso(p, p.levels[0]!.id, undefined);
    expect(sem.has('te')).toBe(true);
  });

  it('eletroduto 20 → 25: só o diâmetro diferente do predominante é anotado, uma vez', () => {
    const p = base([ELETRODUTO]);
    peca(p, 'e1', ELETRODUTO, { ...H, x: 0, y: 1 }, { L: 1000, DN: 20 });
    peca(p, 'e2', ELETRODUTO, { ...H, x: 1.2, y: 1 }, { L: 1000, DN: 20 });
    peca(p, 'e3', ELETRODUTO, { ...H, x: 2.4, y: 1 }, { L: 1000, DN: 25 });
    ligar(p, 'e1', 'e2');
    ligar(p, 'e2', 'e3');
    const ts = textos(p);
    expect(ts.filter((t) => t === 'DN 20')).toHaveLength(0);
    expect(ts.filter((t) => t === 'DN 25')).toHaveLength(1);
  });

  it('prumada e trecho inclinado mantêm a anotação de queda', () => {
    const p = base([AGUA]);
    peca(p, 'h', AGUA, { ...H, x: 0, y: 1 }, { L: 3000, DN: 25 });
    peca(p, 'v', AGUA, { x: 3, y: 1, z: 0 }, { L: 500, DN: 25 });
    ligar(p, 'h', 'v');
    const ts = textos(p, { ...ETIQUETAS_MEP_PADRAO, tuboDn: true, tuboCota: true });
    expect(ts).toHaveLength(1);
    expect(ts[0]).toContain('DN 25');
    expect(ts[0]).toMatch(/sobe|desce/);

    const q = base([AGUA]);
    peca(q, 'r', AGUA, { ...H, x: 0, y: 1 }, { L: 3000, DN: 25 });
    peca(q, 'i', AGUA, { inclinacao: [Math.PI / 2 - 0.1, 0], x: 3, y: 1 }, { L: 500, DN: 25 });
    ligar(q, 'r', 'i');
    const ti = textos(q, { ...ETIQUETAS_MEP_PADRAO, tuboDn: true, tuboDeclividade: true });
    expect(ti).toHaveLength(1);
    expect(ti[0]).toContain('DN 25');
    expect(ti[0]).toMatch(/%/);
  });

  it('quando o usuário liga as etiquetas de propósito, a escolha é respeitada', () => {
    const p = base([AGUA]);
    p.settings.etiquetasMep = { tuboDn: true };
    peca(p, 'a1', AGUA, { ...H, x: 0, y: 1 }, { L: 1000, DN: 25 });
    peca(p, 'a2', AGUA, { ...H, x: 1.2, y: 1 }, { L: 1000, DN: 25 });
    ligar(p, 'a1', 'a2');
    expect(textos(p).filter((t) => t === 'DN 25')).toHaveLength(2);
  });
});

describe('item 3: cache dos trechos pelo conteúdo do pavimento', () => {
  beforeEach(() => zerarEstatisticasTrechosSemRotulo());

  it('60 quadros do mesmo pavimento calculam uma vez; mover tubo recalcula só ele', () => {
    const p = base([AGUA, TOMADA]);
    const lv = p.levels[0]!.id;
    for (let g = 0; g < 40; g++) {
      for (let i = 0; i < 10; i++) {
        const id = `t${g}_${i}`;
        peca(p, id, AGUA, { ...H, x: g * 3 + i * 0.2, y: 2 + (g % 8) * 0.2, order: g * 10 + i + 1 }, { L: 500, DN: 20 });
        if (i > 0) ligar(p, `t${g}_${i - 1}`, id);
      }
    }
    peca(p, 'tomada', TOMADA, { x: 50, y: 50 });
    const chamar = (): Set<string> => trechosSemRotuloDoPercurso(p, lv, undefined);
    const primeiro = chamar();
    expect(primeiro.size).toBe(360);
    for (let i = 0; i < 59; i++) expect(chamar()).toBe(primeiro);
    expect(estatisticasTrechosSemRotulo()).toEqual({ calculos: 1, acertos: 59 });

    // Mover uma peça que não é tubo não recalcula os percursos.
    const comTomadaMovida: Project = { ...p, elements: { ...p.elements, tomada: { ...(p.elements.tomada as Component), x: 60 } as Component } };
    expect(trechosSemRotuloDoPercurso(comTomadaMovida, lv, undefined)).toBe(primeiro);
    expect(estatisticasTrechosSemRotulo()).toEqual({ calculos: 1, acertos: 60 });

    // Mudar o diâmetro de um tubo recalcula o pavimento uma vez.
    const comTuboMudado: Project = {
      ...comTomadaMovida,
      elements: { ...comTomadaMovida.elements, t0_0: { ...(comTomadaMovida.elements.t0_0 as Component), values: { L: 500, DN: 25 } } as Component },
    };
    trechosSemRotuloDoPercurso(comTuboMudado, lv, undefined);
    expect(estatisticasTrechosSemRotulo()).toEqual({ calculos: 2, acertos: 60 });
  });
});
