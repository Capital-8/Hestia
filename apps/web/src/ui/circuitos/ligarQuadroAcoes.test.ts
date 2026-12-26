import { createEmptyProject, familiaDaBiblioteca, makeColumn, ProjectStore, type Component, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { ligarCircuitoAoQuadro, ligarTodosAoQuadro } from './ligarQuadroAcoes.ts';
import { novoCircuitoComSelecao } from './circuitosAcoes.ts';

/*
 * Ficha M54: o resumo traz uma linha por circuito, o desfazer volta ao projeto de antes e nada é gravado sem circuitos. O desenho
 * exato dos trechos é do motor do Eletroduto (testado em packages/tools).
 */

const comp = (id: string, familyId: string, x: number, y: number, extra: Partial<Component> = {}): Component =>
  ({ id, kind: 'component', familyId, typeId: null, levelId: 'lv_0', order: 0, x, y, z: 1, rotation: 0, mirrored: false, mark: id, ...extra }) as Component;

function loja(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('t') as Project);
  for (const f of ['fam_quadro_distribuicao_eletrico', 'fam_caixa_4x4', 'fam_tomada_2p_t']) s.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca(f)!) });
  s.exec({ type: 'addComponent', component: comp('qd', 'fam_quadro_distribuicao_eletrico', 0, 0) });
  s.exec({ type: 'addComponent', component: comp('cx1', 'fam_caixa_4x4', 5, 0) });
  s.exec({ type: 'addComponent', component: comp('t1', 'fam_tomada_2p_t', 5, 0, { caixaId: 'cx1' }) });
  return s;
}

describe('M54: ligar ao quadro', () => {
  it('sem circuitos nada é gravado e o resumo vem vazio', () => {
    const s = loja();
    const antes = JSON.stringify(s.project);
    expect(ligarTodosAoQuadro(s)).toEqual({ gravados: 0, linhas: [] });
    expect(JSON.stringify(s.project)).toBe(antes);
  });

  it('um circuito: uma linha no resumo e um Ctrl+Z volta ao projeto de antes', () => {
    const s = loja();
    const c = novoCircuitoComSelecao(s, 'tomadas_uso_geral', ['t1']).circuitoId;
    const antes = JSON.stringify(s.project);
    const r = ligarTodosAoQuadro(s);
    expect(r.linhas).toHaveLength(1);
    expect(r.linhas[0]!.circuitoId).toBe(c);
    expect(r.linhas[0]!.irPara).toBe('t1');
    if (r.gravados > 0) {
      s.undo();
      expect(JSON.stringify(s.project)).toBe(antes);
    }
  });

  it('rota que passa por dentro de pilar é gravada e o resumo avisa', () => {
    const s = loja();
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'p1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 5, y: 0 }, height: 3 }) });
    novoCircuitoComSelecao(s, 'tomadas_uso_geral', ['t1']);
    const r = ligarTodosAoQuadro(s);
    expect(r.gravados).toBeGreaterThan(0);
    const aviso = r.linhas.find((l) => l.circuitoId === 'cruzamentos');
    expect(aviso?.texto).toContain('viga ou pilar');
    expect(aviso?.irPara).toBeDefined();
  });

  it('ligar um circuito inexistente lança', () => {
    expect(() => ligarCircuitoAoQuadro('nada', loja())).toThrow(/inexistente/);
  });
});
