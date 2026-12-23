import { describe, expect, it } from 'vitest';
import { createActionRegistry, type ActionContext, type ActionResult, type ProjectSnapshot } from '@hestia/action-api';
import {
  ProjectStore,
  createEmptyProject,
  isComponent,
  validateProject,
  type Command,
  type Project,
} from '@hestia/model';
import { bibliotecaActions, familiasDaBiblioteca } from './index.ts';
import { libraryActions } from '../library/index.ts';

const registry = createActionRegistry([...bibliotecaActions, ...libraryActions]);

function cenario(project: Project = createEmptyProject('biblioteca')) {
  let seq = 0;
  const store = new ProjectStore(project);
  const rodar = async (id: string, params: Record<string, unknown> = {}): Promise<ActionResult> => {
    const ctx: ActionContext = {
      sessionId: 'teste',
      pluginId: null,
      rev: 1,
      read: () => store.project as unknown as ProjectSnapshot,
      newId: (prefixo) => `${prefixo}_${++seq}`,
    };
    return registry.run(id, params, ctx);
  };
  const aplicar = (r: ActionResult): void => {
    const cmds = (r.commands ?? []) as readonly Command[];
    if (cmds.length === 0) return;
    store.transaction('teste', () => {
      for (const c of cmds) store.exec(c);
    });
  };
  return { store, rodar, aplicar };
}

describe('biblioteca: catálogo único', () => {
  it('lista todas as famílias da biblioteca e permite carregar cada uma no projeto sem código por item', async () => {
    const c = cenario();
    const lista = await c.rodar('familia.listar');
    const familias = (lista.result as { familias: Array<{ id: string; noProjeto: boolean }> }).familias;
    const ids = familias.map((f) => f.id);
    expect(ids).toEqual([...new Set(ids)].sort((a, b) => a.localeCompare(b)));
    expect(ids.length).toBe(familiasDaBiblioteca().length);
    expect(ids).toContain('fam_vaso_sanitario');
    expect(ids).toContain('fam_tubo_gas');
    expect(ids).toContain('fam_tomada_2p_t');
    expect(familias.every((f) => f.noProjeto === false)).toBe(true);

    for (const id of ids) {
      const r = await c.rodar('familia.inserir', { familiaId: id });
      expect((r.result as { id: string }).id, id).toBe(id);
      c.aplicar(r);
      expect(c.store.project.componentFamilies?.[id], id).toBeDefined();
    }
    const depois = await c.rodar('familia.listar');
    expect((depois.result as { familias: Array<{ noProjeto: boolean }> }).familias.every((f) => f.noProjeto)).toBe(true);
    expect(validateProject(c.store.project).filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('lista peças das famílias e materiais da biblioteca', async () => {
    const c = cenario();
    const pecas = await c.rodar('peca.listar', { familiaId: 'fam_vaso_sanitario' });
    expect((pecas.result as { pecas: Array<{ familiaId: string; id: string }> }).pecas.map((p) => p.id)).toEqual(['bacia', 'assento', 'caixa']);
    const materiais = await c.rodar('material.listar', { origem: 'biblioteca' });
    const lista = (materiais.result as { materials: Array<{ id: string; origem: string }> }).materials;
    expect(lista.length).toBeGreaterThan(0);
    expect(lista.every((m) => m.origem === 'biblioteca')).toBe(true);
    const escolhido = lista.find((m) => m.id === 'mat_pvc_branco') ?? lista[0]!;
    const r = await c.rodar('material.inserir', { id: escolhido.id });
    c.aplicar(r);
    expect(c.store.project.materials[escolhido.id]).toBeDefined();
  });

  it('insere uma instância de família da biblioteca pelo mesmo motor de componentes', async () => {
    const c = cenario();
    const r = await c.rodar('componente.inserir', { familyId: 'fam_vaso_sanitario', levelId: 'lv_0', x: 1, y: 2 });
    c.aplicar(r);
    const id = (r.result as { id: string }).id;
    const e = c.store.project.elements[id];
    expect(isComponent(e) && e.familyId).toBe('fam_vaso_sanitario');
  });

  it('percorre TODAS as famílias e insere uma instância de cada (ou registra exceção explícita)', async () => {
    const falhas: string[] = [];
    for (const f of familiasDaBiblioteca()) {
      const c = cenario();
      try {
        const r = await c.rodar('componente.inserir', { familyId: f.id, levelId: 'lv_0', x: 1, y: 1 });
        c.aplicar(r);
        const id = (r.result as { id: string }).id;
        const e = c.store.project.elements[id];
        if (!isComponent(e) || e.familyId !== f.id) falhas.push(`${f.id}: não criou a instância`);
      } catch (e) {
        falhas.push(`${f.id}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    expect(falhas).toEqual([]);
  }, 120_000);
});
