import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  isSlab,
  makeBeam,
  makeLevel,
  makeSlab,
  type Beam,
  type Id,
  type Slab,
} from '@hestia/model';
import { clipboardFrom, pasteAlignedCommand } from './clipboard.ts';
import { pasteAlignedToLevelsCommand } from './pasteLevels/command.ts';
import { copyWalls } from './edit.ts';
import { makeEnv } from './testEnv.ts';

const rect = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

const reto = (id: string, ax: number, ay: number, bx: number, by: number): Omit<Beam, 'order'> =>
  makeBeam({ id, typeId: 'bt_conc_20x50', levelId: 'lv_0', a: { x: ax, y: ay }, b: { x: bx, y: by } });

const idsCasa: Id[] = ['laje', 'laje_2', 'borda_esq', 'borda_dir', 'borda_baixo', 'borda_cima', 'meio'];

function casaLaje(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Laje 8x4 — cópia'));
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

const paineis = (s: ProjectStore): Slab[] =>
  Object.values(s.project.elements)
    .filter(isSlab)
    .sort((a, b) => a.id.localeCompare(b.id));

const contadorMint = (): ((prefix: string) => Id) => {
  const n = new Map<string, number>();
  return (prefix) => {
    const next = (n.get(prefix) ?? 0) + 1;
    n.set(prefix, next);
    return `${prefix}_t${next}`;
  };
};

const mapaCopia = (origem: Slab, vigas: Record<Id, Id>): Slab['apoiosBorda'] =>
  origem.apoiosBorda?.map((a) =>
    a.tipo === 'livre' || a.vigaId === undefined
      ? { borda: a.borda, tipo: 'livre' as const }
      : { borda: a.borda, tipo: a.tipo, vigaId: vigas[a.vigaId] },
  );

describe('laje dividida: apoios nos caminhos de cópia', () => {
  it('copiar e colar remapeia os apoios para as vigas novas, com grupo de lançamento novo e desfazer/refazer exatos', () => {
    const s = casaLaje();
    const originais = paineis(s).map((p) => ({ ...p, apoiosBorda: structuredClone(p.apoiosBorda) }));
    const clip = clipboardFrom(s.project, idsCasa)!;
    expect(clip.slabs).toHaveLength(2);
    expect(clip.beams).toHaveLength(5);
    const r = pasteAlignedCommand(s.project, clip, 'lv_0', contadorMint())!;
    const antes = JSON.stringify(s.project);
    s.exec(r.command);
    const vigas: Record<Id, Id> = {
      borda_esq: 'bm_t1',
      borda_dir: 'bm_t2',
      borda_baixo: 'bm_t3',
      borda_cima: 'bm_t4',
      meio: 'bm_t5',
    };
    for (const [origem, copiaId] of [
      [originais[0]!, 'l_t1'],
      [originais[1]!, 'l_t2'],
    ] as const) {
      const copia = s.project.elements[copiaId] as Slab;
      expect(copia.apoiosBorda).toEqual(mapaCopia(origem, vigas));
      expect(copia.apoiosBorda!.some((a) => a.tipo === 'livre')).toBe(false);
      // Os dois painéis vinham do mesmo grupo na origem: na cópia continuam juntos num grupo novo (o do primeiro painel).
      expect(copia.grupoLancamento).toBe('gl_l_t1');
      expect(copia.grupoLancamento).not.toBe(origem.grupoLancamento);
      expect(s.project.elements[origem.id]).toEqual(origem);
    }
    const depois = JSON.stringify(s.project);
    s.undo();
    expect(JSON.stringify(s.project)).toBe(antes);
    s.redo();
    expect(JSON.stringify(s.project)).toBe(depois);
  });

  it('copiar e colar só a laje: sem as vigas no buffer, todo apoio copiado vira livre', () => {
    const s = casaLaje();
    const origem = s.project.elements.laje as Slab;
    const esperado = origem.apoiosBorda!.map((a) => ({ borda: a.borda, tipo: 'livre' }));
    const clip = clipboardFrom(s.project, ['laje'])!;
    expect(clip.beams).toHaveLength(0);
    const r = pasteAlignedCommand(s.project, clip, 'lv_0', contadorMint())!;
    s.exec(r.command);
    const copia = s.project.elements.l_t1 as Slab;
    expect(copia.apoiosBorda).toEqual(esperado);
    expect(copia.grupoLancamento).toBe('gl_l_t1');
  });

  it('copiar pavimento (colar em níveis) leva as vigas e remapeia os apoios no nível de destino', () => {
    const s = casaLaje();
    s.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pavimento 1', elevation: 3 }) });
    const originais2 = paineis(s).map((p) => ({ ...p, apoiosBorda: structuredClone(p.apoiosBorda) }));
    const clip = clipboardFrom(s.project, idsCasa)!;
    const r = pasteAlignedToLevelsCommand(s.project, clip, ['lv_1'], { mint: contadorMint() })!;
    const antes = JSON.stringify(s.project);
    s.exec(r.command);
    const vigas: Record<Id, Id> = {
      borda_esq: 'bm_t1',
      borda_dir: 'bm_t2',
      borda_baixo: 'bm_t3',
      borda_cima: 'bm_t4',
      meio: 'bm_t5',
    };
    for (const [origem, copiaId] of [
      [originais2[0]!, 'l_t1'],
      [originais2[1]!, 'l_t2'],
    ] as const) {
      const copia = s.project.elements[copiaId] as Slab;
      expect(copia.levelId).toBe('lv_1');
      expect(copia.apoiosBorda).toEqual(mapaCopia(origem, vigas));
      expect(copia.grupoLancamento).toBe('gl_l_t1');
      expect(copia.grupoLancamento).not.toBe(origem.grupoLancamento);
      expect((s.project.elements[vigas.meio!] as Beam).levelId).toBe('lv_1');
    }
    const depois = JSON.stringify(s.project);
    s.undo();
    expect(JSON.stringify(s.project)).toBe(antes);
    s.redo();
    expect(JSON.stringify(s.project)).toBe(depois);
  });

  it('copiar pavimento só da laje deixa os apoios livres no destino', () => {
    const s = casaLaje();
    s.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pavimento 1', elevation: 3 }) });
    const origem = s.project.elements.laje as Slab;
    const esperado = origem.apoiosBorda!.map((a) => ({ borda: a.borda, tipo: 'livre' }));
    const clip = clipboardFrom(s.project, ['laje'])!;
    const r = pasteAlignedToLevelsCommand(s.project, clip, ['lv_1'], { mint: contadorMint() })!;
    s.exec(r.command);
    const copia = s.project.elements.l_t1 as Slab;
    expect(copia.levelId).toBe('lv_1');
    expect(copia.apoiosBorda).toEqual(esperado);
    expect(copia.grupoLancamento).toBe('gl_l_t1');
  });

  it('repetir cópias em série: cada cópia aponta para as próprias vigas, com grupo diferente do original e das outras', () => {
    const s = casaLaje();
    const env = makeEnv(s).env;
    const originais = paineis(s).map((p) => ({ ...p, apoiosBorda: structuredClone(p.apoiosBorda) }));
    const copias: Array<Record<Id, Id>> = [];
    for (let rodada = 0; rodada < 2; rodada++) {
      const novos = copyWalls(env, idsCasa, { kind: 'translate', d: { x: 20 * (rodada + 1), y: 0 } });
      const mapa = Object.fromEntries(idsCasa.map((id, i) => [id, novos[i]!]));
      copias.push(mapa as Record<Id, Id>);
      for (const [origemPainel, origemId] of [
        [originais[0]!, 'laje'],
        [originais[1]!, 'laje_2'],
      ] as const) {
        const copiaId = mapa[origemId]!;
        const copia = s.project.elements[copiaId] as Slab;
        const vigas: Record<Id, Id> = {
          borda_esq: mapa['borda_esq']!,
          borda_dir: mapa['borda_dir']!,
          borda_baixo: mapa['borda_baixo']!,
          borda_cima: mapa['borda_cima']!,
          meio: mapa['meio']!,
        };
        expect(copia.apoiosBorda).toEqual(mapaCopia(origemPainel, vigas));
        expect(copia.apoiosBorda!.some((a) => a.tipo === 'livre')).toBe(false);
        // Os dois painéis da mesma cópia continuam no mesmo grupo novo (o do primeiro painel copiado).
        expect(copia.grupoLancamento).toBe(`gl_${mapa['laje']}`);
        expect(copia.grupoLancamento).not.toBe(origemPainel.grupoLancamento);
      }
    }
    // As duas cópias não compartilham vigas nem grupos entre si.
    expect(copias[0]!.meio).not.toBe(copias[1]!.meio);
    const pares = paineis(s).filter((p) => p.id !== 'laje' && p.id !== 'laje_2');
    expect(pares).toHaveLength(4);
    // Cada rodada forma UM grupo novo (os dois painéis juntos), diferente entre as rodadas.
    expect(new Set(pares.map((p) => p.grupoLancamento)).size).toBe(2);
  });

  it('2 painéis de um grupo e 1 de outro: grupo por conjunto em transform com cópia, colar, colar em níveis e série', () => {
    const base = new ProjectStore(createEmptyProject('Grupos na cópia'));
    base.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pavimento 1', elevation: 3 }) });
    const grupoA = 'gl_origem_a';
    const grupoB = 'gl_origem_b';
    for (const [i, grupo] of [[0, grupoA], [1, grupoA], [2, grupoB]] as const) {
      base.exec({
        type: 'addSlab',
        slab: makeSlab({ id: `p${i}`, typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(i * 3, 0, i * 3 + 2, 2), grupoLancamento: grupo }),
      });
    }
    const ids = ['p0', 'p1', 'p2'];
    const novoGrupoDe = (origem: string, copiaId: string, todos: Slab[]) => {
      const c = todos.find((x) => x.id === copiaId)!;
      expect(c.grupoLancamento).toBeTruthy();
      expect(c.grupoLancamento).not.toBe(origem);
      expect(todos.filter((x) => x.id !== copiaId).some((x) => x.grupoLancamento === c.grupoLancamento && x.grupoLancamento?.startsWith('gl_origem'))).toBe(false);
      return c.grupoLancamento!;
    };
    const conferirConjunto = (antes: Slab[], depois: Slab[], idsCopiados: string[]) => {
      const g0 = novoGrupoDe(grupoA, idsCopiados[0]!, depois);
      const g1 = novoGrupoDe(grupoA, idsCopiados[1]!, depois);
      const g2 = novoGrupoDe(grupoB, idsCopiados[2]!, depois);
      expect(g0).toBe(g1);
      expect(g2).not.toBe(g0);
      for (const id of ids) expect(depois.find((x) => x.id === id)).toEqual(antes.find((x) => x.id === id));
      return new Set([g0, g2]);
    };

    // 1) transform com cópia
    const t = new ProjectStore(structuredClone(base.project));
    const antesT = paineis(t);
    t.exec({
      type: 'transform',
      ids,
      transform: { kind: 'translate', d: { x: 0, y: 10 } },
      copy: { idMap: { p0: 'tc0', p1: 'tc1', p2: 'tc2' } },
    });
    const gruposT = conferirConjunto(antesT, paineis(t), ['tc0', 'tc1', 'tc2']);
    // Copiar de novo em série gera grupos diferentes dos da primeira cópia.
    t.exec({
      type: 'transform',
      ids,
      transform: { kind: 'translate', d: { x: 0, y: 20 } },
      copy: { idMap: { p0: 'td0', p1: 'td1', p2: 'td2' } },
    });
    const gruposT2 = conferirConjunto(antesT, paineis(t), ['td0', 'td1', 'td2']);
    for (const g of gruposT2) expect(gruposT.has(g)).toBe(false);

    // 2) copiar e colar (dois colares seguidos)
    const clip = clipboardFrom(base.project, ids)!;
    const mints = contadorMint();
    const c1 = pasteAlignedCommand(base.project, clip, 'lv_0', mints)!;
    base.exec(c1.command);
    const copiasColadas = paineis(base).filter((p) => !ids.includes(p.id));
    expect(copiasColadas).toHaveLength(3);
    const gruposC1 = conferirConjunto(paineis(base).filter((p) => ids.includes(p.id)), paineis(base), [c1.slabIds[0]!, c1.slabIds[1]!, c1.slabIds[2]!]);
    const c2 = pasteAlignedCommand(base.project, clip, 'lv_0', mints)!;
    base.exec(c2.command);
    const gruposC2 = conferirConjunto(paineis(base).filter((p) => ids.includes(p.id)), paineis(base), [c2.slabIds[0]!, c2.slabIds[1]!, c2.slabIds[2]!]);
    for (const g of gruposC2) expect(gruposC1.has(g)).toBe(false);

    // 3) colar em outro nível (copiar pavimento)
    const n = new ProjectStore(structuredClone(base.project));
    const r = pasteAlignedToLevelsCommand(n.project, clipboardFrom(base.project, ids)!, ['lv_1'], { mint: contadorMint() })!;
    n.exec(r.command);
    const noNivel1 = paineis(n).filter((p) => p.levelId === 'lv_1');
    expect(noNivel1).toHaveLength(3);
    conferirConjunto(paineis(n).filter((p) => p.levelId === 'lv_0' && ids.includes(p.id)), paineis(n), noNivel1.map((p) => p.id));

    // 4) repetir em série (copyWalls) duas vezes
    const serie = new ProjectStore(structuredClone(base.project));
    const env = makeEnv(serie).env;
    const gruposRodadas: string[] = [];
    for (let rodada = 0; rodada < 2; rodada++) {
      const novos = copyWalls(env, ids, { kind: 'translate', d: { x: 0, y: 30 * (rodada + 1) } });
      const g = conferirConjunto(
        paineis(serie).filter((p) => ids.includes(p.id)),
        paineis(serie),
        novos,
      );
      for (const x of g) {
        expect(gruposRodadas).not.toContain(x);
        gruposRodadas.push(x);
      }
    }
  });
});
