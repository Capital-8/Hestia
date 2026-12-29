import { describe, expect, it, vi } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  familiaDaBiblioteca,
  isComponent,
  makeLevel,
  type Component,
  type Familia,
  type Id,
  type Project,
} from '@hestia/model';
import { resolverComponente } from '@hestia/engine';
import {
  alvoComponente3D,
  calcularNovaMedidaGizmoMm,
  compensarPosicaoAoAlterarMedida,
} from './gizmoComponenteOps.ts';

const espiao = vi.hoisted(() => ({ resolucoes: 0, resolvidos: [] as string[] }));
vi.mock('@hestia/engine', async (orig) => {
  const m = await orig<typeof import('@hestia/engine')>();
  return {
    ...m,
    resolverComponente: (...a: Parameters<typeof m.resolverComponente>) => {
      espiao.resolucoes++;
      const c = a[1] as { id?: string } | undefined;
      if (typeof c?.id === 'string') espiao.resolvidos.push(c.id);
      return m.resolverComponente(...a);
    },
  };
});

/*
 * Escala/redimensionamento de componente na aba Modificar: o botão "Escala" da faixa ainda é um marcador
 * desabilitado (sem comando), então o caminho existente de escala de instância é o gizmo (L/A/P em mm) que grava
 * por `updateComponent`. Este teste cobre esse caminho em cena de 500 pontos elétricos nos 3 níveis e prova que
 * escalar um alvo não recalcula os outros 499 nem estoura o orçamento de 250 ms de CPU.
 */

const FAMILIAS = [
  'fam_tomada_2p_t', 'fam_tomada_piso', 'fam_interruptor_simples', 'fam_interruptor_paralelo',
  'fam_interruptor_tomada', 'fam_tomada_tv', 'fam_tomada_dados', 'fam_tomada_telefone',
] as const;
const ORCAMENTO_MS = 250;

function cenario(): { store: ProjectStore; ids: Id[] } {
  const p = createEmptyProject('estresse-escala');
  p.levels = [
    makeLevel({ id: 'lv_0', name: 'Pavimento 1', elevation: 0 }),
    makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3.2 }),
    makeLevel({ id: 'lv_2', name: 'Pavimento 3', elevation: 6.4 }),
  ];
  const fams: Record<string, Familia> = {};
  for (const id of FAMILIAS) fams[id] = structuredClone(familiaDaBiblioteca(id)!);
  p.componentFamilies = fams;
  const ids: Id[] = [];
  let order = 1;
  for (let i = 0; i < 500; i++) {
    const id = `p${i}`;
    const k = Math.floor(i / 3);
    p.elements[id] = {
      id, kind: 'component', familyId: FAMILIAS[i % FAMILIAS.length]!, typeId: null,
      levelId: `lv_${i % 3}`, order: order++, x: 1 + (k % 25) * 1.5, y: 1 + Math.floor(k / 25) * 1.5,
      z: 0, rotation: 0, mirrored: false, mark: id,
    };
    ids.push(id);
  }
  return { store: new ProjectStore(p), ids };
}

const comp = (p: Project, id: Id): Component => {
  const c = p.elements[id];
  if (!isComponent(c)) throw new Error(`não é componente: ${id}`);
  return c;
};

describe('escala de componente em cena elétrica de 500 elementos (3 níveis)', () => {
  it('redimensionar pelo gizmo (L/P) não recalcula os outros 499 e fica abaixo de 250 ms', () => {
    const { store, ids } = cenario();
    const p0 = comp(store.project, 'p0');
    p0.values = { ...(p0.values ?? {}), L: 100, A: 50, P: 50 };
    store.exec({ type: 'updateComponent', id: 'p0', patch: { values: { ...(p0.values ?? {}), L: 100, A: 50, P: 50 } } });
    const refs = new Map(ids.slice(1).map((id) => [id, resolverComponente(store.project, comp(store.project, id))] as const));
    const outrosAntes = new Map(ids.slice(1).map((id) => [id, comp(store.project, id)] as const));

    const alvo = alvoComponente3D(store.project, 'p0')!;
    expect(alvo.editavelL || alvo.editavelP).toBe(true);
    espiao.resolucoes = 0;
    espiao.resolvidos = [];
    const medir = (): number => {
      const t0 = performance.now();
      const novaMm = calcularNovaMedidaGizmoMm(
        alvo,
        'dim_L',
        { x: alvo.x, y: alvo.y, z: alvo.z },
        { x: alvo.x + 0.1, y: alvo.y, z: alvo.z },
        alvo.Lmm ?? 100,
        1,
        6000,
        10,
      );
      const pos = compensarPosicaoAoAlterarMedida(alvo, 'dim_P', alvo.Pmm ?? 50, (alvo.Pmm ?? 50) + 10);
      store.exec({
        type: 'updateComponent',
        id: 'p0',
        patch: { x: pos.x, y: pos.y, values: { ...(comp(store.project, 'p0').values ?? {}), L: novaMm, P: (alvo.Pmm ?? 50) + 10 } },
      });
      return performance.now() - t0;
    };
    const amostras: number[] = [];
    for (let r = 0; r < 3; r++) {
      amostras.push(medir());
      store.undo();
    }
    // Confere a alteração num passo final e volta ao estado inicial.
    medir();
    expect(comp(store.project, 'p0').values?.L).toBeGreaterThan(100);
    expect(comp(store.project, 'p0').values?.P).toBe(60);
    expect(espiao.resolvidos.filter((id) => id !== 'p0')).toEqual([]);
    for (const id of ids.slice(1)) {
      expect(store.project.elements[id], id).toBe(outrosAntes.get(id));
      expect(resolverComponente(store.project, comp(store.project, id)), id).toBe(refs.get(id));
    }
    store.undo();
    const mediana = [...amostras].sort((a, b) => a - b)[1]!;
    // units-ok: diagnóstico de desempenho (ms)
    console.log(`[estresse-escala] alvo p0 em cena de 500: mediana ${mediana.toFixed(2)} ms; outros 499 intactos`);
    expect(mediana).toBeLessThan(ORCAMENTO_MS);
  }, 60_000);
});
