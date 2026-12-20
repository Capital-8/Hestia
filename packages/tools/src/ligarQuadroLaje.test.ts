import { createEmptyProject, familiaDaBiblioteca, makeLevel, makeWall, type CircuitoEletrico, type Component, type Id, type Opening } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { caixasAberturasDoNivel, diagnosticarRede, planejarLigacaoDeTodos, planejarLigacaoDoCircuito } from '@hestia/engine';
import { makeEnv } from './testEnv.ts';
import { gravarLigacoes } from './ligarQuadro.ts';
import { extremosDoTubo } from './tuboGeometria.ts';

const ERROS_CRITICOS = new Set(['conexao_afastada', 'incompativel', 'ligacao_incompativel', 'conexoes_coladas', 'conexao_invalida']);

const comp = (id: Id, familyId: string, x: number, y: number, z: number, extra: Partial<Component> = {}): Omit<Component, 'order'> => ({
  id, kind: 'component', familyId, typeId: null, levelId: 'lv_0', x, y, z, rotation: 0, mirrored: false, mark: id, ...extra,
});

function montarCenaM54(comAbertura = false, famCaixa = 'fam_eletrica_caixa_4x4') {
  const { store } = makeEnv();
  const fams = ['fam_quadro_distribuicao_eletrico', 'fam_eletrica_tubo_corte', famCaixa, 'fam_tomada_2p_t'];
  for (const id of fams) store.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca(id)!) });
  store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 }) });
  store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Superior', elevation: 3.0 }) });
  store.exec({ type: 'setNotaProjeto', chave: 'eletroduto.descontoLaje', valor: 250 }); // cotaM = 2.75 m

  // Junção elet-hosp (hInst): a altura de instalação vem do parâmetro da família (o quadro usa o centro em 1,50 m; as caixas e
  // tomadas ficam com a base em 0,40 m). A caixa antiga do catálogo não tem `hInst` e mantém a cota no próprio z.
  store.exec({ type: 'addComponent', component: comp('qd', 'fam_quadro_distribuicao_eletrico', 0, 2, 0, { values: { hInst: 1500 } }) });
  const caixaEm = (id: Id, x: number, y: number) => (famCaixa === 'fam_caixa_4x4'
    ? comp(id, famCaixa, x, y, 0, { values: { hInst: 400 } })
    : comp(id, famCaixa, x, y, 0.4));
  store.exec({ type: 'addComponent', component: caixaEm('cx1', 6, 2) });
  store.exec({ type: 'addComponent', component: comp('tom1', 'fam_tomada_2p_t', 6, 2, 0, { caixaId: 'cx1', values: { hInst: 400 } }) });
  store.exec({ type: 'addComponent', component: caixaEm('cx2', 6, 6) });
  store.exec({ type: 'addComponent', component: comp('tom2', 'fam_tomada_2p_t', 6, 6, 0, { caixaId: 'cx2', values: { hInst: 400 } }) });

  if (comAbertura) {
    const parede = makeWall({ id: 'w_div', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 3, y: 0 }, b: { x: 3, y: 8 } });
    store.exec({ type: 'addWall', wall: parede });
    const doorType = Object.values(store.project.openingTypes).find((t) => t.kind === 'door')!;
    const porta: Opening = {
      id: 'op_porta', kind: 'door', typeId: doorType.id, hostId: 'w_div', offset: 2.0,
      flipHand: false, flipFacing: false, sillOverride: null, mark: '',
    };
    store.exec({ type: 'addOpening', opening: porta });
  }

  const addCir = (c: CircuitoEletrico) => store.exec({ type: 'addCircuitoEletrico', circuito: c });
  addCir({ id: 'C1', nome: 'C1', tipo: 'tomadas_uso_geral', quadroId: 'qd', tensao: 127, cor: '#1c7ed6', pontos: [{ componenteId: 'tom1', potenciaVA: 600 }] });
  addCir({ id: 'C2', nome: 'C2', tipo: 'tomadas_uso_geral', quadroId: 'qd', tensao: 127, cor: '#e8590c', pontos: [{ componenteId: 'tom2', potenciaVA: 600 }] });
  return store;
}

describe('M54 — traçado pela laje com rota automática M12', () => {
  it('sobe até topo da laje menos desconto (2,75 m), corre na laje e desce ao quadro sem erros críticos; 1 Ctrl+Z desfaz', () => {
    const store = montarCenaM54(false);
    const antes = JSON.stringify(store.project);
    const plano = planejarLigacaoDoCircuito(store.project, 'C1');
    expect(plano.cotaM).toBeCloseTo(2.75, 5);

    const res = gravarLigacoes(store, 'lv_0', [plano]);
    expect(res.recusados).toEqual([]);
    expect(res.gravados).toBeGreaterThanOrEqual(3);

    const trechos = Object.values(store.project.elements)
      .filter((e): e is Component => e.kind === 'component' && e.familyId === 'fam_eletrica_tubo_corte')
      .map((c) => extremosDoTubo(store.project, c)!)
      .filter(Boolean);
    expect(trechos.some((t) => Math.abs(t.a[2] - 2.75) < 0.03 && Math.abs(t.b[2] - 2.75) < 0.03)).toBe(true);

    const erros = diagnosticarRede(store.project).filter((d) => ERROS_CRITICOS.has(d.codigo));
    expect(erros).toEqual([]);

    store.undo();
    expect(JSON.stringify(store.project)).toBe(antes);
  });

  it('desvia de porta no caminho horizontal e liga todos os circuitos compartilhando a rede', () => {
    const store = montarCenaM54(true);
    const caixas = caixasAberturasDoNivel(store.project, 'lv_0');
    expect(caixas).toHaveLength(1);
    const portaBox = caixas[0]!;

    const planos = planejarLigacaoDeTodos(store.project);
    const res = gravarLigacoes(store, 'lv_0', planos);
    expect(res.recusados).toEqual([]);
    expect(res.gravados).toBeGreaterThanOrEqual(4);

    // Nenhum trecho horizontal na cota da laje atravessa a projeção XY da porta
    const horizNaLaje = Object.values(store.project.elements)
      .filter((e): e is Component => e.kind === 'component' && e.familyId === 'fam_eletrica_tubo_corte')
      .map((c) => extremosDoTubo(store.project, c)!)
      .filter((t) => Math.abs(t.a[2] - 2.75) < 0.03 && Math.abs(t.b[2] - 2.75) < 0.03);
    expect(horizNaLaje.length).toBeGreaterThanOrEqual(2);
    for (const seg of horizNaLaje) {
      const minX = Math.min(seg.a[0], seg.b[0]);
      const maxX = Math.max(seg.a[0], seg.b[0]);
      const minY = Math.min(seg.a[1], seg.b[1]);
      const maxY = Math.max(seg.a[1], seg.b[1]);
      const cruza = maxX > portaBox.minX + 1e-3 && minX < portaBox.maxX - 1e-3 && maxY > portaBox.minY + 1e-3 && minY < portaBox.maxY - 1e-3;
      expect(cruza).toBe(false);
    }

    const erros = diagnosticarRede(store.project).filter((d) => ERROS_CRITICOS.has(d.codigo));
    expect(erros).toEqual([]);
    expect(diagnosticarRede(store.project).some((d) => d.codigo === 'ponto_sem_eletroduto')).toBe(false);
  });

  it('também traça pela laje com a caixa genérica de parede (fam_caixa_4x4) em 1 Ctrl+Z', () => {
    const store = montarCenaM54(false, 'fam_caixa_4x4');
    const antes = JSON.stringify(store.project);
    const planos = planejarLigacaoDeTodos(store.project);
    const res = gravarLigacoes(store, 'lv_0', planos);
    expect(res.recusados).toEqual([]);
    expect(res.gravados).toBeGreaterThanOrEqual(4);
    store.undo();
    expect(JSON.stringify(store.project)).toBe(antes);
  });
});

void createEmptyProject;
