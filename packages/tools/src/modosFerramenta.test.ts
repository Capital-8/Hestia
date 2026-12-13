import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createTool } from './index.ts';
import { ferramentaFuncionaNaVista, ferramentasDeCorte, MODOS_DAS_FERRAMENTAS, precisaAvisoNoTresD } from './modosFerramenta.ts';
import type { ToolId } from './registry.ts';
import { makeEnv } from './testEnv.ts';

const aqui = dirname(fileURLToPath(import.meta.url));
const ids = Object.keys(MODOS_DAS_FERRAMENTAS) as ToolId[];

describe('contrato de modos por ferramenta', () => {
  it('o corte aceita exatamente a lista histórica (sem regressão)', () => {
    expect([...ferramentasDeCorte()].sort()).toEqual(
      ['select', 'measure', 'level', 'dimension', 'angularDimension', 'spotElevation', 'spotCoordinate', 'text', 'detailLine', 'filledRegion', 'revisionCloud', 'northArrow', 'tag', 'align', 'move', 'copy', 'tubo', 'eletroduto', 'bandeja', 'ligar', 'pecaLinha', 'component'].sort(),
    );
  });

  it('a lista SECTION_TOOLS do controlador é a mesma do contrato (uma não diverge da outra)', () => {
    const fonte = readFileSync(join(aqui, '../../../apps/web/src/editor/controller.ts'), 'utf8');
    const linha = fonte.split('\n').find((l) => l.includes('const SECTION_TOOLS')) ?? '';
    const noControlador = [...linha.matchAll(/'([A-Za-z]+)'/g)].map((m) => m[1]!).sort();
    expect(noControlador).toEqual([...ferramentasDeCorte()].sort());
  });

  it('o declarado no 3D bate com o que a ferramenta declara em código (pick3d)', () => {
    const ctx = makeEnv();
    for (const id of ids) {
      let t;
      try {
        t = createTool(id, ctx.env);
      } catch {
        continue; // ferramenta que exige ponte (suplemento)
      }
      const m = MODOS_DAS_FERRAMENTAS[id];
      if (t.pick3d && id !== 'select') expect(m.tresD, `${id} declara pick3d: deve ser 'sim'`).toBe('sim');
      if (m.tresD === 'nao') expect(t.pick3d ?? false, `${id} está como "nao" no 3D mas declara pick3d`).toBe(false);
    }
  });

  it('desenho que ainda não existe no 3D avisa; o que já existe não', () => {
    for (const id of ['room'] as ToolId[]) {
      expect(precisaAvisoNoTresD(id), id).toBe(true);
      expect(ferramentaFuncionaNaVista(id, 'tresD'), id).toBe(false);
      expect(ferramentaFuncionaNaVista(id, 'planta'), id).toBe(true);
      expect(ferramentaFuncionaNaVista(id, 'corte'), id).toBe(false);
    }
    for (const id of ['wall', 'door', 'window', 'column', 'beam', 'footing', 'tubo', 'eletroduto', 'ligar', 'pecaLinha', 'component', 'furniture', 'select', 'stair', 'ramp', 'railing', 'stairrun'] as ToolId[]) {
      expect(precisaAvisoNoTresD(id), id).toBe(false);
      expect(ferramentaFuncionaNaVista(id, 'tresD'), id).toBe(true);
    }
    // piso/laje/forro/telhado abrem o esboço em planta: não é aviso de "não funciona"
    for (const id of ['floor', 'slab', 'ceiling', 'roof'] as ToolId[]) expect(precisaAvisoNoTresD(id), id).toBe(false);
  });
});
