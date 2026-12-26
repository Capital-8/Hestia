import { fiacaoDoProjeto } from '@hestia/engine';
import { createEmptyProject, familiaDaBiblioteca, type Component, type Project, conjuntoPadraoDoPrograma } from '@hestia/model';
import { beforeEach, describe, expect, it } from 'vitest';
import { componentsPlanOps } from './planComponents.ts';
import { estatisticasLayoutEletrico, layoutEletrico, MAX_CIRCUITOS_NA_CHAMADA, zerarEstatisticasLayoutEletrico } from './planFiacao.ts';
import { desenharGrupos, numeroDoCircuito } from './planFiacaoGrupos.ts';
import { notasDaFiacao } from '../sheet/tabelaFiacao.ts';
import type { PlanTheme } from './types.ts';

/* Fiação fora do eletroduto: uma chamada por percurso, número no círculo quando cheio, textos sem sobreposição e cache. */

const tema = { bg: '#ffffff', ink: '#111111', inkSoft: '#555555' } as unknown as PlanTheme;
const comp = (id: string, familyId: string, extra: Partial<Component> = {}): Component => ({
  id, kind: 'component', familyId, typeId: null, levelId: 'lv_0', order: 0, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
});
const FAMILIAS = ['fam_quadro_distribuicao_eletrico', 'fam_eletroduto_rigido', 'fam_caixa_octogonal', 'fam_luz_plafon', 'fam_interruptor_simples'];

const tubo = (id: string, x: number, dn = 'dn20'): Component => comp(id, 'fam_eletroduto_rigido', { typeId: dn, x, values: { L: 3000 }, inclinacao: [Math.PI / 2, 0] });

/** Quadro, dois tubos emendados (um percurso), caixa, um terceiro tubo com outro diâmetro e outra caixa; `n` circuitos. */
function cena(n = 2): Project {
  const els: Component[] = [
    comp('qd', 'fam_quadro_distribuicao_eletrico', { x: -0.5 }),
    tubo('t1', 0),
    tubo('t2', 3),
    comp('cx', 'fam_caixa_octogonal', { x: 6 }),
    tubo('t3', 6, 'dn25'),
    comp('cx2', 'fam_caixa_octogonal', { x: 9 }),
    comp('int', 'fam_interruptor_simples', { x: 9, y: 2 }),
  ];
  const por = new Map(els.map((e) => [e.id, e]));
  const lig = (a: string, la: string, b: string, lb: string): void => {
    por.get(a)!.ligacoes = { ...(por.get(a)!.ligacoes ?? {}), [la]: { componenteId: b, ligacaoId: lb } };
    por.get(b)!.ligacoes = { ...(por.get(b)!.ligacoes ?? {}), [lb]: { componenteId: a, ligacaoId: la } };
  };
  lig('qd', 'a', 't1', 'a');
  lig('t1', 'b', 't2', 'a');
  lig('t2', 'b', 'cx', 'a');
  lig('cx', 'b', 't3', 'a');
  lig('t3', 'b', 'cx2', 'a');
  const circuitos: NonNullable<Project['circuitosEletricos']> = {};
  for (let i = 1; i <= n; i++) {
    els.push(comp(`lamp${i}`, 'fam_luz_plafon', { x: 9, y: -0.6 * i, caixaId: 'cx2' }));
    circuitos[`c${i}`] = { id: `c${i}`, nome: `C${i}`, tipo: 'iluminacao', quadroId: 'qd', tensao: 127, cor: '#d9480f', pontos: [{ componenteId: `lamp${i}`, potenciaVA: 100 }] };
  }
  return {
    ...createEmptyProject('t'),
    componentFamilies: Object.fromEntries(FAMILIAS.map((id) => [id, structuredClone(familiaDaBiblioteca(id)!)])),
    elements: Object.fromEntries(els.map((e) => [e.id, e])),
    circuitosEletricos: circuitos,
    comandosEletricos: { m1: { id: 'm1', interruptorId: 'int', luminariaIds: ['lamp1'], tipo: 'simples' } },
  };
}

const layout = (p: Project, escala = 50, hidden?: Set<string>) => layoutEletrico(p, 'lv_0', hidden, escala, tema, { pontos: true, lang: 'pt' });
const cruzam = (a: { x0: number; y0: number; x1: number; y1: number }, b: typeof a): boolean => a.x0 < b.x1 - 0.01 && b.x0 < a.x1 - 0.01 && a.y0 < b.y1 - 0.01 && b.y0 < a.y1 - 0.01;

describe('fiação na planta elétrica', () => {
  beforeEach(() => zerarEstatisticasLayoutEletrico());

  it('a soma dos fios desenhados (planta e tabela) é a dos condutores de cada trecho', () => {
    for (const n of [2, 6]) {
      const p = cena(n);
      const fiacao = fiacaoDoProjeto(p);
      const l = layout(p);
      const vistos: string[] = [];
      for (const c of l.chamadas) {
        const grupos = c.modo === 'numero' ? l.tabela.find((x) => x.numero === c.numero)!.grupos : c.grupos;
        const fios = grupos.reduce((s, g) => s + g.fios.length, 0);
        for (const id of c.trechoIds) {
          vistos.push(id);
          expect(fios, `${id} com ${n} circuitos`).toBe(fiacao.trechos[id]!.condutores.length);
        }
      }
      expect(vistos.sort()).toEqual(Object.keys(fiacao.trechos).filter((id) => fiacao.trechos[id]!.condutores.length > 0).sort());
    }
  });

  it('uma chamada por percurso entre caixas, com o número do circuito sem o "C"', () => {
    const l = layout(cena());
    expect(l.chamadas.some((c) => c.trechoIds.includes('t1') && c.trechoIds.includes('t2'))).toBe(true);
    expect(l.labels.map((x) => x.text)).toEqual(expect.arrayContaining(['1', '2']));
    expect(numeroDoCircuito('C12')).toBe('12');
    expect(numeroDoCircuito('Chuveiro')).toBe('Chuveiro');
  });

  it('percurso com mais circuitos que o limite leva número no círculo, e o mesmo conjunto repete o número', () => {
    const l = layout(cena(MAX_CIRCUITOS_NA_CHAMADA + 2));
    const numeradas = l.chamadas.filter((c) => c.modo === 'numero');
    expect(numeradas.length).toBeGreaterThan(1);
    expect(l.tabela.length).toBeLessThanOrEqual(numeradas.length);
    expect(l.strokes.some((s) => s.role === 'chamada-circulo')).toBe(true);
  });

  it('o desenho leva o número em cima, a letra sob o retorno e a bitola só quando difere da usual', () => {
    const d = desenharGrupos([{ circuitoId: 'c1', numero: '1', fios: [{ papel: 'fase', cor: '#111111', secaoMm2: 4 }, { papel: 'retorno', cor: '#111111', letra: 'a', secaoMm2: 4 }] }], 2.5);
    const y = (t: string): number => d.textos.find((x) => x.texto === t)!.y;
    expect(y('1')).toBeGreaterThan(0);
    expect(y('a')).toBeLessThan(0);
    expect(y('4')).toBeLessThan(y('a'));
  });

  it('o diâmetro só é escrito quando difere do usual, e a nota diz o usual', () => {
    const l = layout(cena());
    const textos = l.labels.map((x) => x.text);
    expect(textos.filter((x) => x === 'DN 25')).toHaveLength(1);
    expect(textos).not.toContain('DN 20');
    expect(l.dnUsual).toBe('20');
    expect(notasDaFiacao(l.secaoUsual, l.dnUsual, 'pt').join(' ')).toContain('20');
  });

  it('nenhum texto cobre outro texto nem um símbolo', () => {
    const l = layout(cena(4));
    for (let i = 0; i < l.textos.length; i++) {
      for (let j = i + 1; j < l.textos.length; j++) expect(cruzam(l.textos[i]!.caixa, l.textos[j]!.caixa), `${l.textos[i]!.texto} x ${l.textos[j]!.texto}`).toBe(false);
      for (const s of l.simbolos) expect(cruzam(l.textos[i]!.caixa, s), `${l.textos[i]!.texto} sobre símbolo`).toBe(false);
    }
  });

  it('o cálculo fica em cache: peça não elétrica não refaz; escala e elétrica refazem', () => {
    const p = cena();
    layout(p);
    const movel = comp('mesa', 'fam_mesa', { x: 1, y: 3 });
    layout({ ...p, elements: { ...p.elements, mesa: movel } });
    expect(estatisticasLayoutEletrico()).toEqual({ calculos: 1, acertos: 1 });
    layout(p, 100);
    layout({ ...p, elements: { ...p.elements, lamp1: { ...(p.elements.lamp1 as Component), y: -2 } } });
    expect(estatisticasLayoutEletrico().calculos).toBe(3);
  });

  it('peça oculta, outro pavimento e fiação desligada não geram chamadas', () => {
    const p = cena();
    expect(layout(p, 50, new Set(['t1', 't2', 't3'])).chamadas).toEqual([]);
    expect(layoutEletrico(p, 'lv_1', undefined, 50, tema).chamadas).toEqual([]);
    expect(layout({ ...p, dimensionamentoEletrico: { fiacao: { marcasNaPlanta: false } } }).chamadas).toEqual([]);
    expect(layout(createEmptyProject('v')).chamadas).toEqual([]);
  });

  it('a linha de comando some na planta elétrica quando a letra identifica, e volta pela opção', () => {
    const linhas = (p: Project, eletricaLegivel: boolean): number =>
      componentsPlanOps(p, 'lv_0', tema, undefined, false, 'medium', false, { escala: 50, eletricaLegivel }).strokes.filter((s) => s.role === 'comando').length;
    const p = cena();
    expect(linhas(p, false)).toBeGreaterThan(0);
    expect(linhas(p, true)).toBe(0);
    expect(linhas({ ...p, dimensionamentoEletrico: { fiacao: { linhasDeComandoNaFolha: true } } }, true)).toBeGreaterThan(0);
  });

  it('o nome do quadro sai uma vez só junto dele', () => {
    const opc = { escala: 50, eletricaLegivel: true, conjuntoSimbolos: conjuntoPadraoDoPrograma() };
    const ops = componentsPlanOps(cena(), 'lv_0', tema, undefined, false, 'medium', false, opc);
    expect(ops.labels.filter((l) => l.text === 'qd')).toHaveLength(1);
  });
});
