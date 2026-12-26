import { describe, expect, it } from 'vitest';
import { makeBeam, makeColumn, makeWall, migrateProject, type Project } from '@hestia/model';
import { comandosDoPlano, diagnosticarRede, estatisticasCruzamentos, reiniciarEstatisticasCruzamentos, fiacaoDoProjeto, ligacaoNoMundo, planejarLigacaoDeTodos, planejarPontoNaParede, resolverComponente } from '@hestia/engine';
import { eletrodutos, montarCenaLaje } from './cenaLajeEletrica.testutil.ts';
import { gravarLigacoes } from './ligarQuadro.ts';
import { opcoesEletroduto } from './eletrodutoTool.ts';

/* Duas salas com laje, vigas sobre as paredes e pilares nos cantos: o eletroduto que cruza viga ou pilar é avisado. */

const FLEXIVEL = 'fam_eletroduto_corrugado_amarelo';
const CANTOS = [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 4 }, { x: 0, y: 4 }];

function montar() {
  const { store } = montarCenaLaje();
  store.exec({ type: 'addWall', wall: makeWall({ id: 'divisa', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 3.8, y: 0 }, b: { x: 3.8, y: 4 } }) });
  const interruptor = planejarPontoNaParede(store.project, { paredeId: 'divisa', posicaoAoLongo: 1, nivelId: 'lv_0', lado: 'direita', familiaId: 'fam_interruptor_simples', agrupar: false });
  if (!interruptor.ok) throw new Error(interruptor.motivo);
  for (const c of comandosDoPlano(interruptor)) store.exec(c);
  store.exec({ type: 'assignPontoCircuito', circuitoId: 'C1', ponto: { componenteId: interruptor.dispositivoId!, potenciaVA: 0 } });
  return store;
}

type Store = ReturnType<typeof montar>;

function estrutura(store: Store): void {
  CANTOS.forEach((a, i) => {
    store.exec({ type: 'addBeam', beam: makeBeam({ id: `v${i}`, typeId: 'bt_conc_15x40', levelId: 'lv_1', a, b: CANTOS[(i + 1) % 4]! }) });
    store.exec({ type: 'addColumn', column: makeColumn({ id: `p${i}`, typeId: 'ct_conc_20x40', levelId: 'lv_0', at: a, height: 3.1 }) });
  });
}

function ligar(store: Store) {
  const antes = opcoesEletroduto.familiaId;
  opcoesEletroduto.familiaId = FLEXIVEL;
  try {
    return gravarLigacoes(store, 'lv_0', planejarLigacaoDeTodos(store.project));
  } finally {
    opcoesEletroduto.familiaId = antes;
  }
}

const cruzamentos = (p: Project) => diagnosticarRede(p).filter((d) => d.codigo === 'cruza_viga' || d.codigo === 'cruza_pilar');

describe('eletroduto em projeto pequeno com vigas e pilares', () => {
  it('sem estrutura no caminho: liga tudo, sem aviso, desfaz, salva e reabre', () => {
    const store = montar();
    const antes = store.project;
    expect(ligar(store).recusados).toEqual([]);
    expect(eletrodutos(store.project).length).toBeGreaterThan(0);
    expect(fiacaoDoProjeto(store.project).semCaminho).toEqual([]);
    expect(cruzamentos(store.project)).toEqual([]);
    const fios = fiacaoDoProjeto(store.project);
    const reaberto = migrateProject(JSON.parse(JSON.stringify(store.project)));
    expect(eletrodutos(reaberto).map((c) => c.id)).toEqual(eletrodutos(store.project).map((c) => c.id));
    expect(fiacaoDoProjeto(reaberto)).toEqual(fios);
    store.undo();
    expect(eletrodutos(store.project)).toEqual([]);
    expect(Object.keys(store.project.elements)).toEqual(Object.keys(antes.elements));
  });

  it('com vigas sobre as paredes: a descida que fura a viga é avisada, uma vez por percurso e viga', () => {
    const store = montar();
    estrutura(store);
    expect(cruzamentos(store.project)).toEqual([]);
    expect(ligar(store).recusados).toEqual([]);
    expect(fiacaoDoProjeto(store.project).semCaminho).toEqual([]);
    const avisos = cruzamentos(store.project);
    expect(avisos.some((d) => d.codigo === 'cruza_viga')).toBe(true);
    const chaves = avisos.map((d) => `${d.elementId} ${d.outroId}`);
    expect(new Set(chaves).size).toBe(chaves.length);
    const reaberto = migrateProject(JSON.parse(JSON.stringify(store.project)));
    expect(cruzamentos(reaberto)).toEqual(avisos);
  });

  it('pilar no caminho é avisado', () => {
    const store = montar();
    // No ponto da tomada (parede x = 6, meio): a descida dela passa por dentro do pilar.
    store.exec({ type: 'addColumn', column: makeColumn({ id: 'meio', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 6, y: 2 }, height: 3.1 }) });
    ligar(store);
    expect(cruzamentos(store.project).map((d) => `${d.codigo} ${d.outroId}`)).toContain('cruza_pilar meio');
  });

  it('cruzar a viga de través dentro da laje não avisa', () => {
    const store = montar();
    store.exec({ type: 'addBeam', beam: makeBeam({ id: 'travessa', typeId: 'bt_conc_15x40', levelId: 'lv_1', a: { x: 2.4, y: 0 }, b: { x: 2.4, y: 4 } }) });
    ligar(store);
    const passam = eletrodutos(store.project).filter((c) => {
      const xs = (resolverComponente(store.project, c).ligacoes ?? []).map((l) => ligacaoNoMundo(l, c).posicaoMundo[0]);
      return Math.min(...xs) < 2.4 && Math.max(...xs) > 2.4;
    });
    expect(passam.length).toBeGreaterThan(0);
    expect(cruzamentos(store.project)).toEqual([]);
  });

  it('uma edição fora da rede e da estrutura não refaz a conferência dos trechos', () => {
    const store = montar();
    estrutura(store);
    ligar(store);
    const avisos = cruzamentos(store.project);
    reiniciarEstatisticasCruzamentos();
    store.exec({ type: 'addWall', wall: makeWall({ id: 'outra', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 9, y: 0 }, b: { x: 9, y: 4 } }) });
    expect(cruzamentos(store.project)).toEqual(avisos);
    expect(estatisticasCruzamentos().trechos).toBe(0);
  });
});
