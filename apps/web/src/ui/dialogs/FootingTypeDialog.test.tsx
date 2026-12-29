import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  DEFAULT_PILE_TYPES,
  ProjectStore,
  createEmptyProject,
  footingTypeMap,
  pileTypeMap,
  type FootingType,
  type PileType,
} from '@hestia/model';
import {
  deletePileType,
  duplicatePileType,
  footingTypeError,
  layoutEstacasPreset,
  persistFootingWithPiles,
  pileTypeDeleteBlock,
} from '../../editor/structuralTypeActions.ts';
import { SecaoEstacas } from '../SecaoEstacas.tsx';
import { TypePreview } from '../TypePreview.tsx';

const store = (): ProjectStore => new ProjectStore(createEmptyProject());
const baseFooting = (): FootingType => structuredClone(Object.values(footingTypeMap(createEmptyProject()))[0]!);

const bloco = (patch: Partial<FootingType> = {}): FootingType => ({
  ...baseFooting(),
  id: 'ft_bloco',
  name: 'Bloco sob estaca',
  width: 0.8,
  length: 0.8,
  thickness: 0.6,
  shape: 'blocoEstaca',
  ...patch,
});

describe('layoutEstacasPreset', () => {
  it('gera 1 estaca central, 4 nos cantos internos, 5 com centro e 6 em grade 3×2', () => {
    expect(layoutEstacasPreset(1, 1.0, 1.0, 0.2)).toEqual([{ x: 0, y: 0 }]);

    const quatro = layoutEstacasPreset(4, 1.0, 0.8, 0.2);
    expect(quatro).toHaveLength(4);
    expect(new Set(quatro.map((pt) => `${pt.x},${pt.y}`)).size).toBe(4);
    for (const pt of quatro) {
      expect(Math.abs(pt.x)).toBeCloseTo(0.3);
      expect(Math.abs(pt.y)).toBeCloseTo(0.2);
    }

    const cinco = layoutEstacasPreset(5, 1.0, 0.8, 0.2);
    expect(cinco).toHaveLength(5);
    expect(cinco).toContainEqual({ x: 0, y: 0 });

    const seis = layoutEstacasPreset(6, 1.2, 0.8, 0.2);
    expect(seis).toHaveLength(6);
    expect(new Set(seis.map((pt) => Math.round(pt.x * 1e9) / 1e9))).toEqual(new Set([-0.4, 0, 0.4]));
    expect(new Set(seis.map((pt) => Math.round(pt.y * 1e9) / 1e9))).toEqual(new Set([-0.2, 0.2]));
  });

  it('respeita o limite interno e não sai do centro se o bloco for pequeno demais', () => {
    const pequeno = layoutEstacasPreset(4, 0.2, 0.2, 0.2);
    expect(pequeno).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ]);
    expect(layoutEstacasPreset(0, 1, 1, 0.2)).toEqual([]);
  });
});

describe('footingTypeError', () => {
  it('valida o modelo piramidal (topo maior que zero e não maior que a base; base reta menor que a espessura)', () => {
    const piramidal: FootingType = { ...baseFooting(), shape: 'piramidal', width: 1, length: 1.2, thickness: 0.4 };
    expect(footingTypeError(piramidal)).toBeNull();
    expect(footingTypeError({ ...piramidal, topWidth: 1, topLength: 1.2, baseHeight: 0.2 })).toBeNull();
    expect(footingTypeError({ ...piramidal, topWidth: 0 })).toContain('topo');
    expect(footingTypeError({ ...piramidal, topWidth: 1.1 })).toContain('topo');
    expect(footingTypeError({ ...piramidal, topLength: 1.3 })).toContain('topo');
    expect(footingTypeError({ ...piramidal, baseHeight: -0.01 })).toContain('topo');
    expect(footingTypeError({ ...piramidal, baseHeight: 0.4 })).toContain('topo');
  });

  it('valida estacas do bloco: geometria, penetração, trecho abaixo, limites e sobreposição', () => {
    const pileTypes = pileTypeMap(createEmptyProject());
    const pl = { pileTypeId: 'pt_conc_30', x: 0, y: 0, penetracaoM: 0.08, trechoAbaixoM: 4 };
    expect(footingTypeError(bloco(), { pileTypes })).toBeNull();
    expect(footingTypeError(bloco({ piles: [] }), { pileTypes })).toBeNull();
    expect(footingTypeError(bloco({ piles: [pl] }), { pileTypes })).toBeNull();

    // Raio 0,15: bloco 0,8×0,8 → centro aceita até |x| = 0,25.
    expect(footingTypeError(bloco({ piles: [{ ...pl, x: 0.25 }] }), { pileTypes })).toBeNull();
    expect(footingTypeError(bloco({ piles: [{ ...pl, x: 0.26 }] }), { pileTypes })).toContain('estacas');
    expect(footingTypeError(bloco({ piles: [{ ...pl, y: 0.26 }] }), { pileTypes })).toContain('estacas');
    expect(footingTypeError(bloco({ piles: [{ ...pl, penetracaoM: 0.7 }] }), { pileTypes })).toContain('estacas');
    expect(footingTypeError(bloco({ piles: [{ ...pl, penetracaoM: -0.1 }] }), { pileTypes })).toContain('estacas');
    expect(footingTypeError(bloco({ piles: [{ ...pl, trechoAbaixoM: 0 }] }), { pileTypes })).toContain('estacas');
    expect(footingTypeError(bloco({ piles: [{ ...pl, pileTypeId: 'inexistente' }] }), { pileTypes })).toContain('estacas');

    // Duas estacas no mesmo centro se sobrepõem.
    expect(footingTypeError(bloco({ piles: [pl, { ...pl }] }), { pileTypes })).toContain('estacas');
    // 2 estacas afastadas dentro do bloco são válidas.
    expect(footingTypeError(bloco({ piles: [{ ...pl, x: -0.2 }, { ...pl, x: 0.2 }] }), { pileTypes })).toBeNull();
    // Raio zero é recusado mesmo com posição válida.
    const semRaio: Record<string, PileType> = { ...pileTypes, pt_conc_30: { ...pileTypes['pt_conc_30']!, radiusM: 0 } };
    expect(footingTypeError(bloco({ piles: [pl] }), { pileTypes: semRaio })).toContain('estacas');
  });
});

describe('ações de tipo de estaca', () => {
  it('protege o tipo padrão, duplica com nome de cópia e exclui apenas tipos customizados livres', () => {
    const s = store();
    expect(pileTypeDeleteBlock(s.project, DEFAULT_PILE_TYPES[0]!.id)).toContain('padrão');
    expect(deletePileType(s, DEFAULT_PILE_TYPES[0]!.id).ok).toBe(false);

    const id = duplicatePileType(s, DEFAULT_PILE_TYPES[0]!.id);
    expect(id).toBeTruthy();
    expect(pileTypeMap(s.project)[id!]!.name).toContain('(cópia)');
    expect(pileTypeDeleteBlock(s.project, id!)).toBeNull();
    expect(deletePileType(s, id!).ok).toBe(true);
    expect(pileTypeMap(s.project)[id!]).toBeUndefined();
  });

  it('bloqueia exclusão de tipo de estaca em uso por um bloco sob estaca', () => {
    const s = store();
    const base = pileTypeMap(s.project)['pt_conc_30']!;
    const custom: PileType = { ...base, id: 'pt_custom', name: 'Estaca custom' };
    s.exec({ type: 'upsertPileType', pileType: custom });
    const tipo = bloco({
      piles: [{ pileTypeId: 'pt_custom', x: 0, y: 0, penetracaoM: 0.08, trechoAbaixoM: 4 }],
    });
    expect(pileTypeDeleteBlock(s.project, 'pt_custom', tipo)).toContain('uso');
    s.exec({ type: 'upsertFootingType', footingType: tipo });
    expect(pileTypeDeleteBlock(s.project, 'pt_custom')).toContain('uso');
    expect(deletePileType(s, 'pt_custom').ok).toBe(false);

    // Removendo as estacas do rascunho atual, o tipo deixa de estar em uso e pode ser excluído.
    expect(pileTypeDeleteBlock(s.project, 'pt_custom', { ...tipo, piles: [] })).toBeNull();
  });

  it('persiste apenas tipos de estaca tocados que mudaram e salva o tipo de sapata no mesmo passo', () => {
    const s = store();
    const tipo = bloco({
      piles: [{ pileTypeId: 'pt_conc_30', x: 0, y: 0, penetracaoM: 0.08, trechoAbaixoM: 4 }],
    });
    const map = structuredClone(pileTypeMap(s.project));
    map['pt_conc_30'] = { ...map['pt_conc_30']!, radiusM: 0.2 };
    map['pt_novo'] = {
      id: 'pt_novo',
      name: 'Estaca nova',
      code: 'ES-99',
      description: '',
      radiusM: 0.15,
      materialId: 'mat_concreto',
      secaoArmadura: 'circular',
    };
    persistFootingWithPiles(s, tipo, {
      map,
      touched: new Set(['pt_conc_30', 'pt_novo']),
      deleted: new Set(),
    });
    expect(s.project.footingTypes!['ft_bloco']!.shape).toBe('blocoEstaca');
    expect(s.project.pileTypes!['pt_conc_30']!.radiusM).toBe(0.2);
    expect(s.project.pileTypes!['pt_novo']!.name).toBe('Estaca nova');
  });

  it('não grava override de tipo padrão inalterado', () => {
    const s = store();
    persistFootingWithPiles(s, bloco({ id: 'ft_bloco_2', piles: [] }), {
      map: structuredClone(pileTypeMap(s.project)),
      touched: new Set(['pt_conc_30']),
      deleted: new Set(),
    });
    expect(s.project.pileTypes).toBeUndefined();
  });

  it('exclui tipo customizado removido do rascunho mesmo quando a sapata antiga ainda o referenciava', () => {
    const s = store();
    const base = pileTypeMap(s.project)['pt_conc_30']!;
    s.exec({ type: 'upsertPileType', pileType: { ...base, id: 'pt_custom', name: 'Estaca custom' } });
    const tipo = bloco({
      piles: [{ pileTypeId: 'pt_custom', x: 0, y: 0, penetracaoM: 0.08, trechoAbaixoM: 4 }],
    });
    s.exec({ type: 'upsertFootingType', footingType: tipo });
    persistFootingWithPiles(s, { ...tipo, piles: [] }, {
      map: structuredClone(pileTypeMap(s.project)),
      touched: new Set(),
      deleted: new Set(['pt_custom']),
    });
    expect(s.project.pileTypes?.['pt_custom']).toBeUndefined();
    expect(s.project.footingTypes!['ft_bloco']!.piles).toEqual([]);
  });
});

describe('SecaoEstacas e prévia', () => {
  it('renderiza o seletor de tipo, campos da estaca e posições do bloco', () => {
    const projeto = createEmptyProject();
    const tipo = bloco({
      piles: [{ id: 'pl1', pileTypeId: 'pt_conc_30', x: 0, y: 0, penetracaoM: 0.08, trechoAbaixoM: 4 }],
    });
    const html = renderToStaticMarkup(
      createElement(SecaoEstacas, {
        p: projeto,
        footing: tipo,
        onFootingChange: () => {},
        pileTypes: structuredClone(pileTypeMap(projeto)),
        selectedPileId: 'pt_conc_30',
        onSelectPile: () => {},
        onPileTypesChange: () => {},
        onRequestDeletePile: () => {},
        niveis: [],
      }),
    );
    expect(html).toContain('id="ft-pile-type"');
    expect(html).toContain('id="ft-pile-0-tipo"');
    expect(html).toContain('id="ft-pile-0-x"');
    expect(html).toContain('id="ft-pile-0-y"');
    expect(html).toContain('id="ft-pile-0-pen"');
    expect(html).toContain('id="ft-pile-0-abaixo"');
    expect(html).toContain('data-tipo="column"');
  });

  it('mostra o estado vazio quando não há estacas posicionadas', () => {
    const projeto = createEmptyProject();
    const html = renderToStaticMarkup(
      createElement(SecaoEstacas, {
        p: projeto,
        footing: bloco({ piles: [] }),
        onFootingChange: () => {},
        pileTypes: structuredClone(pileTypeMap(projeto)),
        selectedPileId: 'pt_conc_30',
        onSelectPile: () => {},
        onPileTypesChange: () => {},
        onRequestDeletePile: () => {},
        niveis: [],
      }),
    );
    expect(html).toContain('Nenhuma estaca configurada');
  });

  it('desenha os círculos das estacas na prévia do bloco e o topo proporcional na piramidal', () => {
    const htmlBloco = renderToStaticMarkup(
      createElement(TypePreview, {
        subject: {
          kind: 'footing',
          type: bloco({
            piles: [
              { pileTypeId: 'pt_conc_30', x: -0.2, y: 0, penetracaoM: 0.08, trechoAbaixoM: 4 },
              { pileTypeId: 'pt_conc_30', x: 0.2, y: 0, penetracaoM: 0.08, trechoAbaixoM: 4 },
            ],
          }),
        },
      }),
    );
    expect((htmlBloco.match(/<circle/g) ?? []).length).toBe(2);

    const htmlPira = renderToStaticMarkup(
      createElement(TypePreview, {
        subject: {
          kind: 'footing',
          type: { ...baseFooting(), shape: 'piramidal', width: 1, length: 1, thickness: 0.4, topWidth: 0.5, topLength: 0.5 },
        },
      }),
    );
    expect(htmlPira).toContain('<rect');
    expect(htmlPira).not.toContain('<circle');
  });
});
