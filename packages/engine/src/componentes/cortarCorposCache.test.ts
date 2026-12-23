import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyCommand,
  createEmptyProject,
  FAMILIA_FORMATO,
  FAMILIA_VERSAO,
  type Component,
  type Familia,
  type Project,
} from '@hestia/model';
import { corposNoCorte, estatisticasCacheCorte, limparCacheCorteCorpos } from './cortarCorpos.ts';
import type { SectionLine } from '../sectionGeom.ts';

function familiaBloco(): Familia {
  return {
    formato: FAMILIA_FORMATO,
    versao: FAMILIA_VERSAO,
    id: 'fam_teste_cache_corte',
    nome: 'Bloco Teste',
    categoria: 'equipamento',
    unidade: 'mm',
    hospedagem: 'nivel',
    origem: 'centro',
    parametros: [
      { id: 'L', nome: 'Largura', tipo: 'comprimento', escopo: 'instancia', padrao: 800 },
      { id: 'P', nome: 'Profundidade', tipo: 'comprimento', escopo: 'instancia', padrao: 800 },
      { id: 'A', nome: 'Altura', tipo: 'comprimento', escopo: 'instancia', padrao: 1200 },
    ],
    planos: [],
    pecas: [],
    aninhados: [],
    ferragens: [],
    tipos: [{ id: 'p', nome: 'Padrão', valores: {} }],
    corpos: [
      {
        id: 'c1',
        nome: 'Bloco',
        papel: 'corpo',
        quadro: { origem: ['-400', '-400', '0'] },
        material: 'mat_concreto',
        forma: {
          tipo: 'extrusao',
          perfil: { tipo: 'retangulo', largura: '800', altura: '800' },
          comprimento: '1200',
        },
      },
    ],
  } as unknown as Familia;
}

function projetoComComponentes(qtd = 4): Project {
  const p = createEmptyProject('cache-corte');
  const fam = familiaBloco();
  applyCommand(p, { type: 'upsertFamily', family: fam });
  const levelId = p.levels[0]!.id;
  for (let i = 0; i < qtd; i++) {
    const c: Component = {
      id: `c_${i}`,
      kind: 'component',
      familyId: fam.id,
      typeId: 'p',
      levelId,
      order: i + 1,
      x: 1 + i * 2,
      y: 2,
      z: 0,
      rotation: 0,
      mirrored: false,
      mark: `C${i}`,
    };
    p.elements[c.id] = c;
  }
  return p;
}

const LINHA: SectionLine = { a: { x: 0, y: 2 }, b: { x: 10, y: 2 }, depth: 5 };

describe('cache por elemento e plano em corposNoCorte', () => {
  beforeEach(() => limparCacheCorteCorpos());

  it('reaproveita após structuredClone (worker/reabertura) e invalida só o elemento alterado', () => {
    const p = projetoComComponentes(4);
    const r1 = corposNoCorte(p, LINHA);
    expect(r1.cut.length + r1.beyond.length).toBeGreaterThan(0);
    expect(estatisticasCacheCorte().misses).toBe(4);
    expect(estatisticasCacheCorte().hits).toBe(0);

    // Simula ida ao worker (novas referências para todos os objetos).
    const clone = structuredClone(p);
    const r2 = corposNoCorte(clone, structuredClone(LINHA));
    expect(r2.cut.length).toBe(r1.cut.length);
    expect(r2.beyond.length).toBe(r1.beyond.length);
    expect(estatisticasCacheCorte().hits).toBe(4);
    expect(estatisticasCacheCorte().misses).toBe(4);

    // Move apenas c_0: só c_0 recalcula (1 miss, 3 hits).
    const movido: Project = {
      ...clone,
      elements: {
        ...clone.elements,
        c_0: { ...(clone.elements['c_0'] as Component), x: 1.5 },
      },
    };
    corposNoCorte(movido, LINHA);
    expect(estatisticasCacheCorte().misses).toBe(5);
    expect(estatisticasCacheCorte().hits).toBe(7);

    // Mudar um material não utilizado pelo componente mantém hit.
    const outroMat: Project = {
      ...movido,
      materials: {
        ...movido.materials,
        mat_nao_usado_xyz: {
          id: 'mat_nao_usado_xyz',
          name: 'Outro',
          color: '#112233',
          hatch: 'none',
          gloss: 0.1,
          opacity: 1,
          cost: 0,
          unit: 'm2',
        },
      },
    };
    corposNoCorte(outroMat, LINHA);
    expect(estatisticasCacheCorte().misses).toBe(5);
    expect(estatisticasCacheCorte().hits).toBe(11);

    // Mudar a cota do nível dos componentes invalida os componentes daquele nível.
    const novoNivel: Project = {
      ...outroMat,
      levels: outroMat.levels.map((l, i) => (i === 0 ? { ...l, elevation: l.elevation + 0.5 } : l)),
    };
    corposNoCorte(novoNivel, LINHA);
    expect(estatisticasCacheCorte().misses).toBe(9);

    // Mudar o plano de corte invalida todos para o novo plano.
    const outraLinha: SectionLine = { a: { x: 0, y: 2.2 }, b: { x: 10, y: 2.2 }, depth: 5 };
    corposNoCorte(novoNivel, outraLinha);
    expect(estatisticasCacheCorte().misses).toBe(13);
  });
});
