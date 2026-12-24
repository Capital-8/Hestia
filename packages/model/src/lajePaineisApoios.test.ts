import { describe, expect, it } from 'vitest';
import { boxOf, intersection, multiArea, type Vec2 } from '@hestia/geom';
import {
  ProjectStore,
  createEmptyProject,
  estatisticasApoiosLaje,
  isBeam,
  isSlab,
  makeBeam,
  makeLevel,
  makeSlab,
  makeWall,
  zerarEstatisticasApoiosLaje,
  type ApoioBordaLaje,
  type Beam,
  type Id,
  type Project,
  type Slab,
} from './index.ts';

const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

const reto = (id: string, ax: number, ay: number, bx: number, by: number, extra: Partial<Beam> = {}): Omit<Beam, 'order'> =>
  makeBeam({ id, typeId: 'bt_conc_20x50', levelId: 'lv_0', a: { x: ax, y: ay }, b: { x: bx, y: by }, ...extra });

const vigaIds = ['borda_esq', 'borda_dir', 'borda_baixo', 'borda_cima', 'meio'] as const;
const casaIds = ['laje', 'laje_2', ...vigaIds] as const;

/** Prova do coordenador: laje 8×4, vigas nas quatro bordas e no meio, dividida em dois painéis. */
function casaLaje(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Laje 8x4 — apoios'));
  for (const v of [
    reto('borda_esq', 0, 0, 0, 4),
    reto('borda_dir', 8, 0, 8, 4),
    reto('borda_baixo', 0, 0, 8, 0),
    reto('borda_cima', 0, 4, 8, 4),
    reto('meio', 4, 0, 4, 4),
  ]) {
    s.exec({ type: 'addBeam', beam: v });
  }
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'laje', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(0, 0, 8, 4) }) });
  s.exec({ type: 'splitSlabByBeams', id: 'laje' });
  return s;
}

const paineisDe = (p: Project): Slab[] =>
  Object.values(p.elements)
    .filter(isSlab)
    .sort((a, b) => a.id.localeCompare(b.id));

const apoiosDe = (p: Project): Record<Id, Slab['apoiosBorda']> =>
  Object.fromEntries(paineisDe(p).map((s) => [s.id, s.apoiosBorda]));

const meioBorda = (s: Slab, borda: number): Vec2 => {
  const a = s.boundary[borda]!;
  const b = s.boundary[(borda + 1) % s.boundary.length]!;
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
};

const addNivel = (s: ProjectStore): void => {
  s.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pavimento 1', elevation: 3 }) });
};

const copiaMapeada = (origem: readonly ApoioBordaLaje[] | undefined, mapa: Readonly<Record<Id, Id>>) =>
  origem?.map((a) =>
    a.tipo === 'livre' || a.vigaId === undefined
      ? { borda: a.borda, tipo: 'livre' as const }
      : { borda: a.borda, tipo: a.tipo, vigaId: mapa[a.vigaId] },
  );

describe('laje dividida: apoios nas transformações, cópias, edição e nova divisão', () => {
  it('1: mover ou girar laje e vigas juntas preserva os apoios; espelhar reindexa cada borda para a mesma viga física', () => {
    for (const transform of [
      { kind: 'translate' as const, d: { x: 10, y: 3 } },
      { kind: 'rotate' as const, about: { x: 0, y: 0 }, angle: 0.35 },
    ]) {
      const s = casaLaje();
      const antes = apoiosDe(s.project);
      const projetoAntes = JSON.stringify(s.project);
      s.exec({ type: 'transform', ids: [...casaIds], transform });
      expect(apoiosDe(s.project)).toEqual(antes);
      const depois = JSON.stringify(s.project);
      s.undo();
      expect(JSON.stringify(s.project)).toBe(projetoAntes);
      s.redo();
      expect(JSON.stringify(s.project)).toBe(depois);
    }

    const s = casaLaje();
    const antes = new Map<Id, Array<{ borda: number; tipo: string; vigaId?: Id; meio: Vec2 }>>();
    for (const painel of paineisDe(s.project)) {
      antes.set(
        painel.id,
        painel.apoiosBorda!.map((a) => ({ ...a, meio: meioBorda(painel, a.borda) })),
      );
    }
    const antesJson = JSON.stringify(s.project);
    s.exec({
      type: 'transform',
      ids: [...casaIds],
      transform: { kind: 'mirror', a: { x: 0, y: 0 }, b: { x: 0, y: 1 } },
    });
    let algumaBordaMudouIndice = false;
    for (const painel of paineisDe(s.project)) {
      const originais = antes.get(painel.id)!;
      expect(painel.apoiosBorda).toHaveLength(4);
      expect(painel.apoiosBorda!.some((a) => a.tipo === 'livre')).toBe(false);
      for (const a of painel.apoiosBorda!) {
        const igual = originais.filter((o) => o.vigaId === a.vigaId);
        expect(igual).toHaveLength(1);
        const old = igual[0]!;
        expect(a.tipo).toBe(old.tipo);
        if (a.borda !== old.borda) algumaBordaMudouIndice = true;
        const mid = meioBorda(painel, a.borda);
        // Espelho no eixo Y: x inverte o sinal; a borda que apoia na viga precisa ser a aresta refletida dela.
        expect(mid.x).toBeCloseTo(-old.meio.x, 6);
        expect(mid.y).toBeCloseTo(old.meio.y, 6);
      }
    }
    expect(algumaBordaMudouIndice).toBe(true);
    s.undo();
    expect(JSON.stringify(s.project)).toBe(antesJson);
  });

  it('1: mover viga refaz o grupo; mover painel sozinho detacha e perde os apoios; mover painel e viga junto mantém os apoios válidos', () => {
    // Só a viga do meio: o grupo se divide no novo eixo e os apoios apontam para a viga na nova posição.
    const soViga = casaLaje();
    soViga.exec({ type: 'transform', ids: ['meio'], transform: { kind: 'translate', d: { x: 1, y: 0 } } });
    const paineisSoViga = paineisDe(soViga.project);
    expect(paineisSoViga).toHaveLength(2);
    for (const painel of paineisSoViga) {
      const apoioMeio = painel.apoiosBorda!.find((a) => a.vigaId === 'meio');
      expect(apoioMeio).toEqual({ borda: apoioMeio!.borda, tipo: 'eixo', vigaId: 'meio' });
      expect(meioBorda(painel, apoioMeio!.borda).x).toBeCloseTo(5, 6);
    }

    // Só um painel: ele sai do acompanhamento e todos os apoios dele deixam de valer; o outro painel fica intacto.
    const soLaje = casaLaje();
    const antesLaje = apoiosDe(soLaje.project);
    soLaje.exec({ type: 'transform', ids: ['laje'], transform: { kind: 'translate', d: { x: 0, y: 2 } } });
    expect(soLaje.project.elements.laje_2 ? (soLaje.project.elements.laje_2 as Slab).apoiosBorda : undefined).toEqual(antesLaje.laje_2);
    expect((soLaje.project.elements.laje as Slab).contornoEditado).toBe(true);
    for (const a of (soLaje.project.elements.laje as Slab).apoiosBorda!) {
      expect(a).toEqual({ borda: a.borda, tipo: 'livre' });
    }

    // Laje (os dois painéis) + viga do meio juntas: o apoio na viga acompanha; os outros viram livres.
    const junto = casaLaje();
    const antesJunto = apoiosDe(junto.project);
    junto.exec({
      type: 'transform',
      ids: ['laje', 'laje_2', 'meio'],
      transform: { kind: 'translate', d: { x: 0.5, y: 0 } },
    });
    const esq = junto.project.elements.laje as Slab;
    const dir = junto.project.elements.laje_2 as Slab;
    expect(esq.apoiosBorda).toEqual(
      antesJunto.laje!.map((a) =>
        a.vigaId === 'meio' ? a : { borda: a.borda, tipo: 'livre' },
      ),
    );
    expect(dir.apoiosBorda).toEqual(
      antesJunto.laje_2!.map((a) =>
        a.vigaId === 'meio' ? a : { borda: a.borda, tipo: 'livre' },
      ),
    );
  });

  it('2: copiar tudo remapeia apoios para as vigas copiadas e gera grupo de lançamento novo; sem copiar a viga vira livre', () => {
    const s = casaLaje();
    const origem = apoiosDe(s.project);
    const mapa: Record<Id, Id> = {
      laje: 'laje_copia',
      laje_2: 'laje_2_copia',
      borda_esq: 'be_copia',
      borda_dir: 'bd_copia',
      borda_baixo: 'bb_copia',
      borda_cima: 'bc_copia',
      meio: 'meio_copia',
    };
    s.exec({
      type: 'transform',
      ids: [...casaIds],
      transform: { kind: 'translate', d: { x: 20, y: 0 } },
      copy: { idMap: mapa },
    });
    for (const [origemId, copiaId] of [
      ['laje', 'laje_copia'],
      ['laje_2', 'laje_2_copia'],
    ] as const) {
      const copia = s.project.elements[copiaId] as Slab;
      expect(copia.apoiosBorda).toEqual(copiaMapeada(origem[origemId], mapa));
      expect(copia.apoiosBorda!.some((a) => a.tipo === 'livre')).toBe(false);
      // Painéis do mesmo grupo na origem recebem o mesmo grupo novo na cópia (o do primeiro painel).
      expect(copia.grupoLancamento).toBe('gl_laje_copia');
      expect(copia.grupoLancamento).not.toBe((s.project.elements[origemId] as Slab).grupoLancamento);
    }
    // O original não muda.
    expect((s.project.elements.laje as Slab).apoiosBorda).toEqual(origem.laje);
    expect((s.project.elements.laje_2 as Slab).apoiosBorda).toEqual(origem.laje_2);
    const copiaAntes = JSON.stringify([s.project.elements.laje_copia, s.project.elements.laje_2_copia]);
    s.undo();
    expect(s.project.elements.laje_copia).toBeUndefined();
    s.redo();
    expect(JSON.stringify([s.project.elements.laje_copia, s.project.elements.laje_2_copia])).toBe(copiaAntes);

    // Copiar só a laje: sem viga copiada, todos os apoios ficam livres.
    const so = casaLaje();
    so.exec({
      type: 'transform',
      ids: ['laje'],
      transform: { kind: 'translate', d: { x: 20, y: 0 } },
      copy: { idMap: { laje: 'laje_so_copia' } },
    });
    const soCopia = so.project.elements.laje_so_copia as Slab;
    expect(soCopia.apoiosBorda).toEqual(
      origem.laje!.map((a) => ({ borda: a.borda, tipo: 'livre' })),
    );
    expect(soCopia.grupoLancamento).toBe('gl_laje_so_copia');

    // Copiar a laje com apenas a viga do meio: só o apoio dela aponta para a viga copiada.
    const parte = casaLaje();
    parte.exec({
      type: 'transform',
      ids: ['laje', 'meio'],
      transform: { kind: 'translate', d: { x: 20, y: 0 } },
      copy: { idMap: { laje: 'laje_meio_copia', meio: 'meio_copia' } },
    });
    const parteCopia = parte.project.elements.laje_meio_copia as Slab;
    expect(parteCopia.apoiosBorda).toEqual(
      origem.laje!.map((a) =>
        a.vigaId === 'meio'
          ? { borda: a.borda, tipo: a.tipo, vigaId: 'meio_copia' }
          : { borda: a.borda, tipo: 'livre' },
      ),
    );
    expect(parteCopia.grupoLancamento).toBe('gl_laje_meio_copia');
  });

  it('2: copiar espelhado mantém cada apoio na aresta refletida e na viga copiada correspondente', () => {
    const s = casaLaje();
    const antes = new Map<Id, Array<{ borda: number; tipo: string; vigaId?: Id; meio: Vec2 }>>();
    for (const painel of paineisDe(s.project)) {
      antes.set(painel.id, painel.apoiosBorda!.map((a) => ({ ...a, meio: meioBorda(painel, a.borda) })));
    }
    const mapa: Record<Id, Id> = {
      laje: 'laje_espelho',
      laje_2: 'laje_2_espelho',
      borda_esq: 'be_espelho',
      borda_dir: 'bd_espelho',
      borda_baixo: 'bb_espelho',
      borda_cima: 'bc_espelho',
      meio: 'meio_espelho',
    };
    const mapaVigas: Record<Id, Id> = {
      borda_esq: 'be_espelho',
      borda_dir: 'bd_espelho',
      borda_baixo: 'bb_espelho',
      borda_cima: 'bc_espelho',
      meio: 'meio_espelho',
    };
    s.exec({
      type: 'transform',
      ids: [...casaIds],
      transform: { kind: 'mirror', a: { x: 0, y: 0 }, b: { x: 0, y: 1 } },
      copy: { idMap: mapa },
    });
    for (const [origemId, copiaId] of [
      ['laje', 'laje_espelho'],
      ['laje_2', 'laje_2_espelho'],
    ] as const) {
      const copia = s.project.elements[copiaId] as Slab;
      const originais = antes.get(origemId)!;
      expect(copia.apoiosBorda).toHaveLength(4);
      for (const a of copia.apoiosBorda!) {
        const old = originais.find((o) => mapaVigas[o.vigaId!] === a.vigaId)!;
        expect(old).toBeDefined();
        expect(a.tipo).toBe(old.tipo);
        const mid = meioBorda(copia, a.borda);
        expect(mid.x).toBeCloseTo(-old.meio.x, 6);
        expect(mid.y).toBeCloseTo(old.meio.y, 6);
      }
    }
  });

  it('3: updateElements com os mesmos a, b, sag e levelId não apaga apoios; mudar de verdade limpa', () => {
    const s = casaLaje();
    const antes = apoiosDe(s.project);
    zerarEstatisticasApoiosLaje();
    s.exec({
      type: 'updateElements',
      ids: ['meio'],
      patch: { a: { x: 4, y: 0 }, b: { x: 4, y: 4 }, sag: 0, levelId: 'lv_0' },
    });
    expect(apoiosDe(s.project)).toEqual(antes);
    expect(estatisticasApoiosLaje()).toEqual({ varreduras: 0, elementos: 0 });

    zerarEstatisticasApoiosLaje();
    s.exec({ type: 'updateElements', ids: ['meio'], patch: { a: { x: 5, y: 0 }, b: { x: 5, y: 4 } } });
    const totalElementos = Object.keys(s.project.elements).length;
    expect(totalElementos).toBe(7);
    expect(estatisticasApoiosLaje()).toEqual({ varreduras: 1, elementos: totalElementos });
    const paineisMovidos = paineisDe(s.project);
    expect(paineisMovidos).toHaveLength(2);
    expect(new Set(paineisMovidos.map((painel) => boxOf(painel.boundary).maxX > 5.0001 ? 'dir' : 'esq'))).toEqual(new Set(['esq', 'dir']));
    for (const painel of paineisMovidos) {
      const noMeio = painel.apoiosBorda!.filter((a) => a.vigaId === 'meio');
      expect(noMeio.length).toBeGreaterThanOrEqual(1);
      for (const a of noMeio) expect(a.tipo).toBe('eixo');
    }

    for (const patch of [{ sag: 0.5 }, { levelId: 'lv_1' }]) {
      const c = casaLaje();
      addNivel(c);
      const base = apoiosDe(c.project);
      c.exec({ type: 'updateElements', ids: ['meio'], patch });
      const depois = paineisDe(c.project);
      if ('sag' in patch) {
        expect(depois).toHaveLength(2);
        for (const painel of depois) {
          const noMeio = painel.apoiosBorda!.filter((a) => a.vigaId === 'meio');
          expect(noMeio.length).toBeGreaterThanOrEqual(1);
          for (const a of noMeio) expect(a.tipo).toBe('eixo');
        }
      } else {
        // A viga saiu para outro nível: não divide mais e os dois painéis viram um só, com aviso.
        expect(depois).toHaveLength(1);
        expect(depois[0]!.apoiosBorda!.some((a) => a.vigaId === 'meio')).toBe(false);
        expect(depois[0]!.apoiosBorda!.every((a) => a.tipo !== 'livre')).toBe(true);
        expect(depois[0]!.avisoPainelUnido).toBe(true);
        expect(depois[0]!.apoiosBorda).not.toEqual(base[depois[0]!.id]);
      }
    }
  });

  it('3: mudar o levelId da laje invalida os apoios em vigas de outro nível (updateElements e setElementLevel)', () => {
    for (const mudar of [
      (s: ProjectStore) => s.exec({ type: 'updateElements', ids: ['laje'], patch: { levelId: 'lv_1' } }),
      (s: ProjectStore) => s.exec({ type: 'setElementLevel', ids: ['laje'], levelId: 'lv_1', keep: 'offset' }),
    ]) {
      const s = casaLaje();
      addNivel(s);
      const antes = apoiosDe(s.project);
      mudar(s);
      const esq = s.project.elements.laje as Slab;
      expect(esq.levelId).toBe('lv_1');
      expect(esq.apoiosBorda).toEqual(
        antes.laje!.map((a) => ({ borda: a.borda, tipo: 'livre' })),
      );
      expect((s.project.elements.laje_2 as Slab).apoiosBorda).toEqual(antes.laje_2);
      s.undo();
      expect(apoiosDe(s.project)).toEqual(antes);
      s.redo();
      expect((s.project.elements.laje as Slab).apoiosBorda).toEqual(
        antes.laje!.map((a) => ({ borda: a.borda, tipo: 'livre' })),
      );
    }
  });

  it('4: mover só a viga do meio refaz a divisão sem dente nem sobreposição e a antiga divisa some', () => {
    const s = casaLaje();
    const antesMover = JSON.stringify(s.project);
    s.exec({ type: 'transform', ids: ['meio'], transform: { kind: 'translate', d: { x: 1, y: 0 } } });
    const paineis = paineisDe(s.project);
    expect(paineis.map((p) => p.id)).toEqual(['laje', 'laje_2']);
    const total = paineis.reduce((sum, p) => sum + multiArea([[p.boundary, ...p.holes]]), 0);
    expect(total).toBeCloseTo(34.44, 6);
    const b = boxOf(paineis.flatMap((p) => p.boundary));
    expect(b.minX).toBeCloseTo(-0.1, 6);
    expect(b.maxX).toBeCloseTo(8.1, 6);
    expect(b.minY).toBeCloseTo(-0.1, 6);
    expect(b.maxY).toBeCloseTo(4.1, 6);
    for (let i = 0; i < paineis.length; i++) {
      const p = paineis[i]!;
      expect(p.boundary).toHaveLength(4);
      expect(p.apoiosBorda).toHaveLength(p.boundary.length);
      for (const a of p.apoiosBorda!) {
        expect(a.borda).toBeGreaterThanOrEqual(0);
        expect(a.borda).toBeLessThan(p.boundary.length);
        if (a.tipo !== 'livre') expect(isBeam(s.project.elements[a.vigaId!])).toBe(true);
      }
      for (let j = i + 1; j < paineis.length; j++) {
        const q = paineis[j]!;
        expect(multiArea(intersection([[p.boundary, ...p.holes]], [[q.boundary, ...q.holes]]))).toBeCloseTo(0, 6);
      }
    }
    // A antiga divisa em x=4 sumiu: nenhum vértice fica em x=4.
    for (const painel of paineis) {
      expect(painel.boundary.every((q) => Math.abs(q.x - 4) > 1e-6)).toBe(true);
    }
    // A viga do meio, agora em x=5, divide os dois painéis no novo eixo.
    const apoiosMeio = paineis.flatMap((p) =>
      p.apoiosBorda!.filter((a) => a.vigaId === 'meio').map((a) => ({ painel: p.id, meio: meioBorda(p, a.borda) })),
    );
    expect(apoiosMeio).toHaveLength(2);
    expect(new Set(apoiosMeio.map((x) => x.painel)).size).toBe(2);
    for (const a of apoiosMeio) expect(a.meio.x).toBeCloseTo(5, 6);

    const depois = JSON.stringify(s.project);
    s.undo();
    expect(JSON.stringify(s.project)).toBe(antesMover);
    s.redo();
    expect(JSON.stringify(s.project)).toBe(depois);
  });

  it('5: desfazer e refazer devolvem os apoios idênticos em translação, cópia, edição e nova divisão', () => {
    // Transformação de tudo.
    const t = casaLaje();
    const baseT = apoiosDe(t.project);
    t.exec({ type: 'transform', ids: [...casaIds], transform: { kind: 'translate', d: { x: 2, y: 1 } } });
    expect(apoiosDe(t.project)).toEqual(baseT);
    t.undo();
    expect(apoiosDe(t.project)).toEqual(baseT);
    t.redo();
    expect(apoiosDe(t.project)).toEqual(baseT);

    // Edição que move a viga do meio.
    const u = casaLaje();
    const baseU = apoiosDe(u.project);
    const contornoBase = JSON.stringify((u.project.elements.laje as Slab).boundary);
    u.exec({ type: 'updateElements', ids: ['meio'], patch: { a: { x: 5, y: 0 }, b: { x: 5, y: 4 } } });
    const depoisU = apoiosDe(u.project);
    expect(JSON.stringify((u.project.elements.laje as Slab).boundary)).not.toBe(contornoBase);
    expect(boxOf((u.project.elements.laje as Slab).boundary).maxX).toBeCloseTo(5, 6);
    expect(depoisU.laje!.some((a) => a.tipo === 'eixo' && a.vigaId === 'meio')).toBe(true);
    u.undo();
    expect(apoiosDe(u.project)).toEqual(baseU);
    expect(JSON.stringify((u.project.elements.laje as Slab).boundary)).toBe(contornoBase);
    u.redo();
    expect(apoiosDe(u.project)).toEqual(depoisU);
  });

  it('fluidez: manutenção de apoios não varre o projeto sem viga/laje e faz no máximo uma passagem por comando', () => {
    const p = createEmptyProject('Apoios — fluidez');
    const elements: Project['elements'] = { ...p.elements };
    let order = 1;
    for (let i = 0; i < 400; i++) {
      const id = `w_${i}`;
      elements[id] = {
        ...makeWall({
          id,
          typeId: p.defaults.wallTypeId,
          levelId: 'lv_0',
          a: { x: -50 - (i % 20), y: -50 - Math.floor(i / 20) },
          b: { x: -49 - (i % 20), y: -50 - Math.floor(i / 20) },
        }),
        order: order++,
      };
    }
    for (const v of [
      reto('borda_esq', 0, 0, 0, 4),
      reto('borda_dir', 8, 0, 8, 4),
      reto('borda_baixo', 0, 0, 8, 0),
      reto('borda_cima', 0, 4, 8, 4),
      reto('meio', 4, 0, 4, 4),
    ]) {
      elements[v.id] = { ...v, order: order++ } as Beam;
    }
    elements.laje = {
      ...makeSlab({ id: 'laje', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(0, 0, 8, 4) }),
      order: order++,
    };
    p.elements = elements;
    p.nextOrder = order;
    const s = new ProjectStore(p);
    s.exec({ type: 'splitSlabByBeams', id: 'laje' });
    const total = Object.keys(s.project.elements).length;
    expect(total).toBe(407);

    const semVarredura = (fn: () => void): void => {
      zerarEstatisticasApoiosLaje();
      fn();
      expect(estatisticasApoiosLaje()).toEqual({ varreduras: 0, elementos: 0 });
    };
    const umaVarredura = (fn: () => void, elementos = total): void => {
      zerarEstatisticasApoiosLaje();
      fn();
      expect(estatisticasApoiosLaje()).toEqual({ varreduras: 1, elementos });
    };

    const t0 = performance.now();
    semVarredura(() => s.exec({ type: 'transform', ids: ['w_0'], transform: { kind: 'translate', d: { x: 1, y: 0 } } }));
    semVarredura(() => s.exec({ type: 'updateElements', ids: ['w_1'], patch: { mark: 'P2' } }));
    semVarredura(() => s.exec({ type: 'updateElements', ids: ['meio'], patch: { mark: 'V9' } }));
    semVarredura(() => s.exec({ type: 'updateElements', ids: ['meio'], patch: { a: { x: 4, y: 0 }, b: { x: 4, y: 4 }, sag: 0, levelId: 'lv_0' } }));
    semVarredura(() => s.exec({ type: 'transform', ids: ['laje'], transform: { kind: 'translate', d: { x: 0.01, y: 0 } } }));
    umaVarredura(() => s.exec({ type: 'transform', ids: ['meio'], transform: { kind: 'translate', d: { x: 0, y: 0.01 } } }));
    const totalDepoisMover = Object.keys(s.project.elements).length;
    umaVarredura(() => s.exec({ type: 'updateElements', ids: ['borda_cima'], patch: { sag: 0.1 } }), totalDepoisMover);
    umaVarredura(() => s.exec({ type: 'deleteElements', ids: ['borda_cima'] }), totalDepoisMover - 1);
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(2000);
    console.log(`[fluidez] lajePaineis apoios: 8 comandos em ${total} elementos, 3 varreduras de ${total} (1 por comando com viga), ${ms.toFixed(1)} ms`);
  });
});
