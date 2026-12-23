import { describe, expect, it } from 'vitest';
import {
  capacidadeDoBorne,
  condutoresNoBorne,
  contextoDeCapacidade,
  createEmptyProject,
  familiaDaBiblioteca,
  ID_QUADRO_ELETRICO,
  necessidadesDoQuadro,
  pontosDeConexaoDoQuadro,
  type CircuitoEletrico,
  type Component,
  type Familia,
} from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { adicionarBarramentoDoQuadro } from '../quadroInteriorAcoes.ts';
import { colocarCircuito, colocarPeca, dimensionamentoDoQuadro, gravarChegada, ligarBornes, ligarFaltantes, removerPeca } from './acoes.ts';

const circuito = (id: string, nome: string, tipo: CircuitoEletrico['tipo'], tensao: number, va: number): CircuitoEletrico => (
  { id, nome, tipo, quadroId: 'qd', tensao, cor: '#1c7ed6', pontos: [{ componenteId: `p_${id}`, potenciaVA: va }] }
);

function quadroVazio(): void {
  const p = createEmptyProject('pt');
  const familia = structuredClone(familiaDaBiblioteca(ID_QUADRO_ELETRICO) as Familia);
  p.componentFamilies = { [familia.id]: familia };
  p.elements.qd = {
    id: 'qd', kind: 'component', familyId: familia.id, typeId: null, levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1', values: { modulosDIN: 18 },
  };
  p.circuitosEletricos = {
    c1: circuito('c1', 'Iluminação', 'iluminacao', 127, 600),
    c2: circuito('c2', 'Tomadas cozinha', 'tomadas_uso_geral', 127, 1800),
    c3: circuito('c3', 'Chuveiro', 'tomadas_uso_especifico', 220, 5500),
  };
  editor.load(p, 'janela.hestia.json');
}

const quadro = (): Component => editor.store.project.elements.qd as Component;
const ok = <T extends { ok: boolean; erro?: string }>(r: T): T => {
  expect(r.erro).toBeUndefined();
  return r;
};

describe('ações da janela Montar quadro', () => {
  it('dimensiona pela carga declarada mesmo sem a peça no desenho', () => {
    quadroVazio();
    const d = dimensionamentoDoQuadro(editor.store.project);
    expect(d.c2!.disjuntorA).toBeGreaterThanOrEqual(1800 / 127);
    expect(d.c3!.disjuntorA).toBeGreaterThanOrEqual(25);
  });

  it('monta do zero: cada fio novo leva o cabo do circuito ou a bitola da chegada', () => {
    quadroVazio();
    const s = editor.store;
    ok(gravarChegada(s, 'qd', { lado: 'cima', fases: 2, tensaoFaseNeutro: 127, secaoFaseMm2: 16, secaoNeutroMm2: 16, secaoTerraMm2: 10 }));
    for (const peca of ['geral', 'dps-1p', 'dr-2p']) ok(colocarPeca(s, 'qd', peca));
    for (const id of ['c1', 'c2', 'c3']) ok(colocarCircuito(s, 'qd', id));
    ok(ligarFaltantes(s, 'qd'));
    const c = quadro();
    expect(necessidadesDoQuadro(s.project, c).filter((n) => !n.atendida)).toEqual([]);
    const d = dimensionamentoDoQuadro(s.project);
    const pontos = new Map(pontosDeConexaoDoQuadro(s.project, c).map((x) => [x.id, x]));
    for (const l of c.ligacoesQuadro!) {
      for (const id of [l.origem, l.destino]) {
        const pt = pontos.get(id)!;
        if (pt.categoria === 'circuito') expect(l.secaoMm2, id).toBeGreaterThanOrEqual(d[pt.circuitoId!]!.secaoMm2!);
        if (pt.categoria === 'entrada_geral') expect([16, 10], id).toContain(l.secaoMm2);
      }
    }
    const ctx = contextoDeCapacidade(s.project, c, [...pontos.values()]);
    expect([...pontos.values()].filter((pt) => condutoresNoBorne(ctx, pt, c.ligacoesQuadro!) > capacidadeDoBorne(ctx, pt)).map((pt) => pt.id)).toEqual([]);
    // O bifásico fica em R e S; nada sai da terceira fase numa chegada de duas.
    expect(c.modulos!.find((m) => m.circuitoId === 'c3')).toMatchObject({ polos: 2, fase: 'R' });
    expect(c.ligacoesQuadro!.some((l) => l.origem === 'entrada_geral_L3' || l.destino === 'entrada_geral_L3')).toBe(false);
  });

  it('liga borne a borne, o disjuntor assume a fase de quem chegou, e remover a peça leva só os fios dela', () => {
    quadroVazio();
    const s = editor.store;
    ok(gravarChegada(s, 'qd', { lado: 'cima', fases: 2, tensaoFaseNeutro: 127, secaoFaseMm2: 10, secaoNeutroMm2: 10, secaoTerraMm2: 10 }));
    ok(colocarPeca(s, 'qd', 'geral'));
    ok(colocarCircuito(s, 'qd', 'c1'));
    const [geral, disjuntor] = [quadro().modulos![0]!, quadro().modulos![1]!];
    ok(ligarBornes(s, 'qd', 'entrada_geral', `borne_entrada_${geral.id}`));
    ok(ligarBornes(s, 'qd', `borne_saida_${geral.id}_p2`, `borne_entrada_${disjuntor.id}`));
    expect(quadro().modulos!.find((m) => m.id === disjuntor.id)!.fase).toBe('S');
    // A ponta da chegada já está no geral: não há como levar o mesmo condutor a outro borne.
    expect(ligarBornes(s, 'qd', 'entrada_geral', `borne_entrada_${disjuntor.id}`).ok).toBe(false);
    expect(quadro().ligacoesQuadro).toHaveLength(2);
    ok(removerPeca(s, 'qd', disjuntor.id));
    expect(quadro().ligacoesQuadro!.map((l) => [l.origem, l.destino])).toEqual([['entrada_geral', `borne_entrada_${geral.id}`]]);
    s.undo();
    expect(quadro().modulos).toHaveLength(2);
    expect(quadro().ligacoesQuadro).toHaveLength(2);
  });

  it('da carcaça à barra de terra vai a bitola do terra que chega, ligando à mão', () => {
    quadroVazio();
    const s = editor.store;
    ok(gravarChegada(s, 'qd', { lado: 'cima', fases: 2, tensaoFaseNeutro: 127, secaoFaseMm2: 16, secaoNeutroMm2: 16, secaoTerraMm2: 10 }));
    ok(adicionarBarramentoDoQuadro(s, 'qd', 'terra', 'base') as { ok: boolean; erro?: string });
    const barra = pontosDeConexaoDoQuadro(s.project, quadro()).find((x) => x.categoria === 'barramento_entrada' && x.papel === 'terra')!;
    ok(ligarBornes(s, 'qd', 'terra_carcaca', barra.id));
    expect(quadro().ligacoesQuadro!.at(-1)!.secaoMm2).toBe(10);
  });
});
