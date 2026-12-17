import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  defaultUnits,
  makeEspalhamento,
  makePlanta,
  makeTerrain,
  makeTerrainRegion,
} from '@hestia/model';
import { buildVegetacaoSchedule, vegetacaoScheduleToCsv } from './vegetacaoSchedule.ts';
import { quantitativoVegetacao } from './vegetacao.ts';

function projeto() {
  const s = new ProjectStore(createEmptyProject('Paisagismo'));
  s.exec({ type: 'addPlanta', planta: makePlanta({ id: 'p1', levelId: 'lv_0', especieId: 'ipe_amarelo', at: { x: 0, y: 0 }, altura: 8, copa: 6 }) });
  s.exec({ type: 'addPlanta', planta: makePlanta({ id: 'p2', levelId: 'lv_0', especieId: 'ipe_amarelo', at: { x: 5, y: 0 }, altura: 6, copa: 4 }) });
  s.exec({ type: 'addPlanta', planta: makePlanta({ id: 'p3', levelId: 'lv_0', especieId: 'clusia', at: { x: 8, y: 0 }, altura: 1.2, copa: 1 }) });
  s.exec({
    type: 'addEspalhamento',
    espalhamento: makeEspalhamento({
      id: 'e1',
      levelId: 'lv_0',
      forma: 'regiao',
      tracado: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }],
      mistura: [{ especieId: 'grama_amendoim', peso: 1, altura: 0.2, copa: 0.3 }],
      densidade: 0.01,
      distanciaMinima: 0.3,
      variacaoEscala: 0,
      variacaoGiro: 0,
      semente: 4,
    }),
  });
  s.exec({
    type: 'addTerrain',
    terrain: makeTerrain({ id: 'tn1', levelId: 'lv_0', borda: [0, 0, 20, 0, 20, 20, 0, 20], materialId: 'mat_grama' }),
  });
  s.exec({
    type: 'addTerrainRegion',
    regiao: makeTerrainRegion({
      id: 'r1',
      levelId: 'lv_0',
      terrenoId: 'tn1',
      contorno: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }, { x: 0, y: 5 }],
      papel: 'plataforma',
      materialId: 'mat_brita',
    }),
  });
  return s.project;
}

describe('quantitativo de vegetação: tabela por espécie e áreas', () => {
  it('soma quantidade, porte e medidas médias por espécie e calcula forração e grama em m²', () => {
    const q = quantitativoVegetacao(projeto());
    expect(q.total).toBe(4);
    expect(q.linhas).toEqual([
      { especieId: 'clusia', quantidade: 1, porte: 'pequeno', alturaMedia: 1.2, copaMedia: 1 },
      { especieId: 'grama_amendoim', quantidade: 1, porte: 'pequeno', alturaMedia: 0.2, copaMedia: 0.3 },
      { especieId: 'ipe_amarelo', quantidade: 2, porte: 'grande', alturaMedia: 7, copaMedia: 5 },
    ]);
    expect(q.areaForracao).toBeCloseTo(100, 6);
    // Terreno de 20 x 20 m com material de grama, menos a plataforma de 5 x 5 m de brita.
    expect(q.areaGrama).toBeCloseTo(375, 6);
  });

  it('a grama soma regiões de grama em terreno de outro material', () => {
    const s = new ProjectStore(createEmptyProject('Paisagismo'));
    s.exec({ type: 'addTerrain', terrain: makeTerrain({ id: 'tn2', levelId: 'lv_0', borda: [0, 0, 10, 0, 10, 10, 0, 10], materialId: 'mat_brita' }) });
    s.exec({
      type: 'addTerrainRegion',
      regiao: makeTerrainRegion({
        id: 'r2',
        levelId: 'lv_0',
        terrenoId: 'tn2',
        contorno: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }],
        papel: 'subdivisao',
        materialId: 'mat_grama',
      }),
    });
    expect(quantitativoVegetacao(s.project).areaGrama).toBeCloseTo(16, 6);
  });

  it('a tabela do quantitativo e o CSV trazem as linhas, o total e as áreas', () => {
    const sch = buildVegetacaoSchedule(projeto());
    expect(sch.rows).toHaveLength(3);
    expect(sch.total).toBe(4);
    expect(sch.areaForracao).toBeCloseTo(100, 6);
    expect(sch.areaGrama).toBeCloseTo(375, 6);
    const csv = vegetacaoScheduleToCsv(
      sch,
      defaultUnits('pt'),
      {
        especie: 'Espécie',
        quantidade: 'Quantidade',
        porte: 'Porte',
        altura: 'Altura média',
        copa: 'Copa média',
        total: 'Total de plantas',
        areaForracao: 'Área de forração',
        areaGrama: 'Área de grama',
        portes: { pequeno: 'Pequeno', medio: 'Médio', grande: 'Grande' },
        nomeEspecie: (id) => (id === 'ipe_amarelo' ? 'Ipê-amarelo' : id),
      },
      'pt',
    );
    expect(csv).toContain('Ipê-amarelo;2;Grande;7,00;5,00');
    expect(csv).toContain('Total de plantas;4');
    expect(csv).toContain('Área de forração;100,00');
    expect(csv).toContain('Área de grama;375,00');
  });
});
