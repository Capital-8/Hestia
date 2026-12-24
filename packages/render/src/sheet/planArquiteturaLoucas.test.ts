import { beforeEach, describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  disciplineOfElement,
  emptyTitleBlock,
  familiaDaBiblioteca,
  type Component,
  type Familia,
  type Id,
  type Project,
  type Sheet,
  type SheetViewport,
} from '@hestia/model';
import { buildSheetLayers } from './build.ts';
import { cachedViewportParts, sheetCacheStats } from './partsCache.ts';
import { planPartsOf } from './viewports.ts';

/*
 * A planta de arquitetura mostra a peça pela CATEGORIA da família: louças, aparelhos e metais aparentes (categoria
 * `loucas`) entram mesmo com disciplina hidrossanitária; tubulações, conexões, ralos, caixas, registros, pontos, tomadas,
 * luminárias, quadros e peças do preventivo continuam de fora. A disciplina das famílias não muda: a hidráulica continua
 * mostrando as mesmas peças.
 */

const LV = 'lv_0';

const familia = (id: string): Familia => {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente na biblioteca: ${id}`);
  return structuredClone(f);
};

interface Item {
  id: Id;
  familia: Familia;
  x: number;
  y: number;
}

const itensDe = (ids: readonly string[]): Item[] =>
  ids.map((id, i) => ({ id: `c_${id}`, familia: familia(id), x: 0.4 + (i % 8) * 1.4, y: 0.4 + Math.floor(i / 8) * 1.4 }));

const componente = (it: Item, i: number): Component =>
  ({ id: it.id, kind: 'component', familyId: it.familia.id, typeId: null, levelId: LV, order: i + 1, x: it.x, y: it.y, z: 0, rotation: 0, mirrored: false, mark: it.id }) as Component;

const vp = (id = 'vp_arq', levelId: Id = LV): SheetViewport => ({
  id,
  view: { kind: 'plan', levelId },
  at: { x: 20, y: 20 },
  size: { w: 200, h: 150 },
  scale: 100,
});

function prancha(viewports: SheetViewport[], discipline?: string): Sheet {
  return {
    id: 'sh1',
    number: 'A-101',
    name: 'Plantas de arquitetura',
    size: 'A3',
    orientation: 'landscape',
    margin: 10,
    titleBlock: emptyTitleBlock(),
    ...(discipline === undefined ? {} : { discipline }),
    viewports,
  };
}

function projeto(itens: readonly Item[], viewports: SheetViewport[] = [vp()], discipline = 'Arquitetura'): Project {
  const s = new ProjectStore(createEmptyProject('arq-loucas'));
  const familias = new Map(itens.map((it) => [it.familia.id, it.familia]));
  for (const f of familias.values()) s.exec({ type: 'upsertFamily', family: structuredClone(f) });
  itens.forEach((it, i) => {
    const { order: _order, ...c } = componente(it, i);
    s.exec({ type: 'addComponent', component: c });
  });
  return { ...s.project, sheets: [prancha(viewports, discipline)] };
}

const assinatura = (p: Project, vpAtual: SheetViewport = vp(), ocultosExtras?: ReadonlySet<Id>): string =>
  JSON.stringify(planPartsOf(p, LV, vpAtual, 'pt', undefined, ocultosExtras));

const LOUCAS = [
  'fam_vaso_sanitario',
  'fam_lavatorio',
  'fam_banheira_embutir',
  'fam_ducha_teto',
  'fam_pia_cozinha',
  'fam_tanque_lavar',
  'fam_maquina_lavar_roupa',
  'fam_chuveiro_misturador',
  'fam_torneira_jardim',
  'fam_cuba_embutir',
] as const;

const APARELHOS = ['fam_geladeira', 'fam_fogao'] as const;

const FORA_DA_ARQUITETURA = [
  'fam_tubo_esgoto',
  'fam_pvc_soldavel_tubo',
  'fam_pvc_esgoto_joelho90',
  'fam_agua_fria_te',
  'fam_ralo_seco',
  'fam_ralo_sifonado',
  'fam_caixa_inspecao_quadrada',
  'fam_caixa_gordura_simples',
  'fam_agua_fria_registro_gaveta',
  'fam_agua_fria_registro_pressao',
  'fam_vent_terminal',
  'fam_gas_ponto',
  'fam_tomada_2p_t',
  'fam_interruptor_simples',
  'fam_luminaria_plafon_redondo',
  'fam_quadro_distribuicao_eletrico',
  'fam_inc_placa_saida',
  'fam_inc_placa_extintor',
] as const;

describe('planta de arquitetura: louças e aparelhos entram pela categoria da família', () => {
  beforeEach(() => sheetCacheStats.clear());

  it('banheiro e cozinha aparecem; tubos, conexões, ralos, caixas, registros, pontos, tomadas, luminárias, quadros e placas não', () => {
    const positivos = itensDe([...LOUCAS, ...APARELHOS]);
    const negativos = itensDe(FORA_DA_ARQUITETURA);
    const soPositivos = projeto(positivos);
    const comNegativos = projeto([...positivos, ...negativos]);

    const esperado = assinatura(soPositivos);
    expect(esperado).not.toBe(assinatura(projeto([])));
    for (const it of positivos) expect(assinatura(soPositivos, vp(), new Set([it.id])), it.id).not.toBe(esperado);
    // Os itens das outras disciplinas não acrescentam nem tiram um traço do desenho da arquitetura.
    const todos = assinatura(comNegativos);
    expect(todos).not.toBe(assinatura(projeto([])));
    expect(assinatura(comNegativos, vp(), new Set(negativos.map((it) => it.id)))).toBe(todos);
  });

  it('a decisão é pela categoria da família, inclusive numa família criada pela pessoa; a disciplina não muda', () => {
    const base = familia('fam_vaso_sanitario');
    const criada: Familia = { ...structuredClone(base), id: 'fam_usuario_1', nome: 'Louça da pessoa', categoria: 'loucas', disciplina: 'hidrossanitario' };
    const item: Item = { id: 'c_criada', familia: criada, x: 1.5, y: 1.5 };
    const p = projeto([item]);
    const completo = assinatura(p);
    expect(completo).not.toBe(assinatura(p, vp(), new Set([item.id])));
    const peca = p.elements[item.id]!;
    expect(disciplineOfElement(peca, p)).toBe('hidrossanitario');

    const outraCategoria: Familia = { ...criada, id: 'fam_usuario_2', categoria: 'reservatorio' };
    const itemFora: Item = { id: 'c_fora', familia: outraCategoria, x: 2, y: 2 };
    const pFora = projeto([itemFora]);
    expect(assinatura(pFora)).toBe(assinatura(projeto([])));
    expect(disciplineOfElement(pFora.elements[itemFora.id]!, pFora)).toBe('hidrossanitario');

    // A planta hidráulica continua mostrando as louças (a família manteve a disciplina hidrossanitária).
    const hidraulica = projeto([item], [vp()], 'Hidrossanitário');
    expect(assinatura(hidraulica)).not.toBe(assinatura(projeto([])));
  });

  it('a escolha explícita de visibilidade da pessoa continua mandando', () => {
    const itens = itensDe(['fam_vaso_sanitario', 'fam_pia_cozinha']);
    const p = projeto(itens);
    const completo = assinatura(p);
    const escondido = { ...p, levels: p.levels.map((l) => (l.id === LV ? { ...l, hidden: { elements: [itens[0]!.id] } } : l)) };
    expect(assinatura(escondido)).not.toBe(completo);
    expect(assinatura(escondido)).toBe(assinatura(p, vp(), new Set([itens[0]!.id])));
    const semCategoria = { ...p, levels: p.levels.map((l) => (l.id === LV ? { ...l, hidden: { categories: ['plumbingFixture' as const] } } : l)) };
    expect(assinatura(semCategoria)).not.toBe(completo);
    expect(assinatura(semCategoria)).toBe(assinatura(p, vp(), new Set(itens.map((it) => it.id))));
  });

  it('o cache separa a prancha de arquitetura da planta equivalente fora dela (não reaproveita o desenho antigo)', () => {
    const itens = itensDe(['fam_vaso_sanitario', 'fam_tubo_esgoto']);
    const pNormal = projeto(itens, [vp()], 'Hidrossanitário');
    const pArq = projeto(itens, [vp()], 'Arquitetura');
    const v = vp();
    sheetCacheStats.clear();
    const normal = cachedViewportParts(pNormal, v, 'pt', () => planPartsOf(pNormal, LV, v, 'pt')).parts;
    expect(sheetCacheStats.parts()).toMatchObject({ hits: 0, misses: 1 });
    const arq = cachedViewportParts(pArq, v, 'pt', () => planPartsOf(pArq, LV, v, 'pt')).parts;
    expect(sheetCacheStats.parts()).toMatchObject({ hits: 0, misses: 2 });
    expect(JSON.stringify(arq)).not.toBe(JSON.stringify(normal));
    const repetida = cachedViewportParts(pArq, v, 'pt', () => planPartsOf(pArq, LV, v, 'pt')).parts;
    expect(sheetCacheStats.parts()).toMatchObject({ hits: 1, misses: 2 });
    expect(repetida).toBe(arq);
  });

  it('cenário grande: a regra é por família; mover a vista ou inserir outra não recalcula as demais', () => {
    const ids = [...LOUCAS.slice(0, 5), ...APARELHOS.slice(0, 1), ...FORA_DA_ARQUITETURA.slice(0, 4)];
    const itens: Item[] = [];
    const N = 400;
    for (let i = 0; i < N; i++) {
      const f = familia(ids[i % ids.length]!);
      itens.push({ id: `lote_${i}`, familia: f, x: 0.4 + (i % 25) * 0.6, y: 0.4 + Math.floor(i / 25) * 0.6 });
    }
    const v1 = vp('vp_lote_1');
    const v2: SheetViewport = { id: 'vp_lote_2', view: { kind: 'plan', levelId: LV }, at: { x: 240, y: 20 }, size: { w: 160, h: 120 }, scale: 50 };
    const p = projeto(itens, [v1, v2]);
    sheetCacheStats.clear();
    const t0 = performance.now();
    const l1 = buildSheetLayers(p, 'sh1', 'pt')!;
    const frio = performance.now() - t0;
    expect(l1.layers).toHaveLength(2);
    expect(l1.layers[0]!.parts.paths.length + l1.layers[0]!.parts.fills.length + l1.layers[0]!.parts.texts.length).toBeGreaterThan(0);
    expect(sheetCacheStats.parts()).toMatchObject({ hits: 0, misses: 2 });

    const t1 = performance.now();
    for (let i = 0; i < 5; i++) buildSheetLayers(p, 'sh1', 'pt');
    const quente = (performance.now() - t1) / 5;
    expect(sheetCacheStats.parts()).toMatchObject({ misses: 2 });
    expect(sheetCacheStats.parts().hits).toBe(10);

    // Mover uma vista não recalcula nenhuma: o desenho é só transladado.
    const movida: Sheet = { ...prancha([{ ...v1, at: { x: 33, y: 41 } }, v2], 'Arquitetura'), id: 'sh1' };
    const pMovido: Project = { ...p, sheets: [movida] };
    const l2 = buildSheetLayers(pMovido, 'sh1', 'pt')!;
    expect(sheetCacheStats.parts()).toMatchObject({ misses: 2, hits: 12 });
    expect(l2.layers[0]!.parts).toBe(l1.layers[0]!.parts);
    expect(l2.layers[0]!.shift).toEqual({ x: 13, y: 21 });

    // Inserir outra vista na prancha só calcula a vista nova.
    const v3: SheetViewport = { id: 'vp_lote_3', view: { kind: 'plan', levelId: LV }, at: { x: 20, y: 190 }, size: { w: 200, h: 150 }, scale: 75 };
    const comTerceira: Project = { ...pMovido, sheets: [{ ...movida, viewports: [movida.viewports[0]!, v2, v3] }] };
    const l3 = buildSheetLayers(comTerceira, 'sh1', 'pt')!;
    expect(sheetCacheStats.parts()).toMatchObject({ misses: 3, hits: 14 });
    expect(l3.layers[0]!.parts).toBe(l1.layers[0]!.parts);
    expect(l3.layers[1]!.parts).toBe(l1.layers[1]!.parts);

    // Com o cache quente o redesenho é imediato; teto folgado para o cenário de 400 componentes.
    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] arq-loucas 400 itens, 2 vistas: frio ${frio.toFixed(1)} ms, quente ${quente.toFixed(1)} ms, misses ${sheetCacheStats.parts().misses}`);
    expect(frio).toBeLessThan(8000);
    expect(quente).toBeLessThan(300);
  }, 60_000);
});
