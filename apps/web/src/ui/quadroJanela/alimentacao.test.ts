import { describe, expect, it } from 'vitest';
import {
  barramentosDoQuadro,
  conferirQuadro,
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
import { aplicarValorDeParametro } from '../componentPropAcoes.ts';
import { adicionarBarramentoDoQuadro } from '../quadroInteriorAcoes.ts';
import { arrumarTrilhos, colocarCircuito, colocarPeca, dimensionamentoDoQuadro, gravarChegada, ligarBornes, ligarFaltantes } from './acoes.ts';

/* Ligar o que falta e a conferência seguem o caminho desde a chegada do medidor: fio sem origem não vale. */

const circuito = (id: string, nome: string, tipo: CircuitoEletrico['tipo'], tensao: number, va: number): CircuitoEletrico => (
  { id, nome, tipo, quadroId: 'qd', tensao, cor: '#1c7ed6', pontos: [{ componenteId: `p_${id}`, potenciaVA: va }] }
);

const quadro = (): Component => editor.store.project.elements.qd as Component;
const ok = <T extends { ok: boolean; erro?: string }>(r: T): T => {
  expect(r.erro).toBeUndefined();
  return r;
};
const erros = () => conferirQuadro(editor.store.project, quadro(), dimensionamentoDoQuadro(editor.store.project)).filter((x) => x.severidade === 'erro');

/** O mesmo quadro da prova pela interface: 24 posições, geral, DPS, DR e seis circuitos, um deles fora do DR. */
function montar(fases: 2 | 3): void {
  const p = createEmptyProject('pt');
  const familia = structuredClone(familiaDaBiblioteca(ID_QUADRO_ELETRICO) as Familia);
  p.componentFamilies = { [familia.id]: familia };
  p.elements.qd = {
    id: 'qd', kind: 'component', familyId: familia.id, typeId: null, levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1', values: { modulosDIN: 18 },
  };
  p.circuitosEletricos = Object.fromEntries([
    circuito('c1', 'Iluminação', 'iluminacao', 127, 600),
    circuito('c2', 'Tomadas sala', 'tomadas_uso_geral', 127, 1200),
    circuito('c3', 'Tomadas cozinha', 'tomadas_uso_geral', 127, 1800),
    circuito('c4', 'Banheiro', 'tomadas_uso_geral', 127, 600),
    circuito('c5', 'Chuveiro', 'tomadas_uso_especifico', 220, 5500),
    circuito('c6', 'Ar condicionado', 'tomadas_uso_especifico', 220, 1400),
  ].map((c) => [c.id, c]));
  editor.load(p, 'alimentacao.hestia.json');
  const s = editor.store;
  ok(aplicarValorDeParametro(s, ['qd'], 'modulosDIN', 24) as { ok: boolean; erro?: string });
  ok(gravarChegada(s, 'qd', { lado: 'cima', fases, tensaoFaseNeutro: 127, secaoFaseMm2: 16, secaoNeutroMm2: 16, secaoTerraMm2: 16 }));
  for (const peca of ['geral', 'dps-1p', 'dr-2p']) ok(colocarPeca(s, 'qd', peca));
  ok(colocarCircuito(s, 'qd', 'c5', { trilho: 2, slot: 3 }));
  for (const id of ['c6', 'c4', 'c1', 'c3', 'c2']) ok(colocarCircuito(s, 'qd', id));
  ok(arrumarTrilhos(s, 'qd'));
}

/** Conferência independente: percorre só os fios, as barras e o interior de cada polo a partir da chegada. */
function bornesSemCaminho(fases: number): string[] {
  const s = editor.store;
  const c = quadro();
  const pontos = pontosDeConexaoDoQuadro(s.project, c);
  const fontes = ['entrada_geral', 'entrada_geral_L2', 'entrada_geral_L3'].slice(0, fases);
  const vivos = new Set([...fontes, 'entrada_geral_neutro', 'entrada_geral_terra']);
  const pares: [string, string][] = (c.ligacoesQuadro ?? []).map((l) => [l.origem, l.destino]);
  for (const a of pontos) {
    for (const b of pontos) if (a.barramentoId !== undefined && a.barramentoId === b.barramentoId) pares.push([a.id, b.id]);
    if (a.categoria === 'modulo_saida') pares.push([a.id, a.id.replace('borne_neutro_saida_', 'borne_neutro_').replace('borne_saida_', 'borne_entrada_')]);
  }
  for (let antes = 0; antes !== vivos.size;) {
    antes = vivos.size;
    for (const [a, b] of pares) if (vivos.has(a) || vivos.has(b)) { vivos.add(a); vivos.add(b); }
  }
  return necessidadesDoQuadro(s.project, c).map((n) => n.pontoId).filter((id) => !vivos.has(id));
}

/** Os fios feitos à mão antes de pedir o resto: chegada no geral, nas barras e geral no DR. */
function fiosAMao(): void {
  const s = editor.store;
  for (const funcao of ['neutro', 'terra'] as const) ok(adicionarBarramentoDoQuadro(s, 'qd', funcao, 'base'));
  const g = quadro().modulos!.find((m) => m.tipo === 'GERAL')!.id;
  const dr = quadro().modulos!.find((m) => m.tipo.startsWith('DR'))!.id;
  const bn = barramentosDoQuadro(quadro()).find((b) => b.funcao === 'neutro' && !b.origemDrId)!.id;
  const bt = barramentosDoQuadro(quadro()).find((b) => b.funcao === 'terra')!.id;
  for (const [a, b] of [
    ['entrada_geral', `borne_entrada_${g}`], ['entrada_geral_L2', `borne_entrada_${g}_p2`], ['entrada_geral_neutro', `bus_${bn}_entrada`],
    ['entrada_geral_terra', 'terra_carcaca'], ['terra_carcaca', `bus_${bt}_entrada`],
    [`borne_saida_${g}`, `borne_entrada_${dr}`], [`borne_saida_${g}_p2`, `borne_entrada_${dr}_p2`],
  ]) ok(ligarBornes(s, 'qd', a!, b!));
}

describe('alimentação desde a chegada do medidor', () => {
  for (const fases of [2, 3] as const) {
    for (const aMao of [true, false]) {
      it(`${fases} fases${aMao ? ' com fios à mão' : ''}: ligar o que falta alimenta cada fase através do DR`, () => {
        montar(fases);
        if (aMao) fiosAMao();
        const r = ok(ligarFaltantes(editor.store, 'qd'));
        expect(r.ok && r.valor.semSolucao).toBe(0);
        expect(bornesSemCaminho(fases)).toEqual([]);
        expect(erros()).toEqual([]);
      });
    }
  }

  it('bornes unidos só entre si são erro, e ligar o que falta leva a fase até eles sem apagar nada', () => {
    montar(2);
    ok(ligarFaltantes(editor.store, 'qd'));
    const c = quadro();
    const dr = c.modulos!.find((m) => m.tipo.startsWith('DR'))!.id;
    // Tira a saída da segunda fase do DR: o que vinha dela fica unido entre si, sem origem.
    const sobram = c.ligacoesQuadro!.filter((l) => l.origem !== `borne_saida_${dr}_p2`);
    expect(sobram.length).toBeLessThan(c.ligacoesQuadro!.length);
    editor.store.exec({ type: 'setLigacoesQuadro', quadroId: 'qd', ligacoes: sobram });
    const soltos = bornesSemCaminho(2);
    expect(soltos.length).toBeGreaterThan(0);
    expect(erros().map((x) => x.codigo)).toContain('sem_alimentacao');
    expect(necessidadesDoQuadro(editor.store.project, quadro()).filter((n) => !n.atendida).map((n) => n.pontoId).sort()).toEqual(soltos.sort());

    ok(ligarFaltantes(editor.store, 'qd'));
    expect(bornesSemCaminho(2)).toEqual([]);
    expect(erros()).toEqual([]);
    const ids = new Set(quadro().ligacoesQuadro!.map((l) => `${l.origem}>${l.destino}`));
    expect(sobram.filter((l) => !ids.has(`${l.origem}>${l.destino}`))).toEqual([]);
  });
});
