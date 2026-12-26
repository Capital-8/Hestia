import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makeEspalhamento, makeLevel, makePlanta, migrateProject, serializeProject, type Espalhamento, type Planta, type Project } from '@hestia/model';
import { plantasDoProjeto } from '@hestia/engine';
import { clipboardFrom, pasteAlignedCommand } from './clipboard.ts';
import { makeIdMap } from './edit.ts';

// "Ocultar o que está atrás" por planta colocada: só `false` é gravado, e o valor acompanha a planta.

function cena(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Ocultar'));
  s.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pav. 1', elevation: 3 }) });
  s.exec({ type: 'addPlanta', planta: makePlanta({ id: 'p1', levelId: 'lv_0', especieId: 'clusia', at: { x: 2, y: 4 }, altura: 2, copa: 2 }) });
  s.exec({
    type: 'addEspalhamento',
    espalhamento: makeEspalhamento({
      id: 'e1', levelId: 'lv_0', forma: 'regiao', tracado: [{ x: 5, y: 5 }, { x: 8, y: 5 }, { x: 8, y: 8 }, { x: 5, y: 8 }],
      mistura: [{ especieId: 'clusia', peso: 1, altura: 2, copa: 1.5 }], densidade: 0.5, distanciaMinima: 0.5, semente: 3,
    }),
  });
  return s;
}
const desmarcar = (s: ProjectStore): void => s.transaction('editar', () => {
  s.exec({ type: 'updatePlanta', id: 'p1', patch: { ocultaAtras: false } });
  s.exec({ type: 'updateEspalhamento', id: 'e1', patch: { ocultaAtras: false } });
});
const vegetacao = (p: Project) => Object.values(p.elements).filter((e): e is Planta | Espalhamento => e.kind === 'planta' || e.kind === 'espalhamento');

describe('ocultar o que está atrás: comando, arquivo e cópias', () => {
  it('só false é gravado; voltar a marcar deixa o projeto idêntico; um passo de desfazer', () => {
    const s = cena();
    const antes = s.project;
    desmarcar(s);
    expect(vegetacao(s.project).map((e) => e.ocultaAtras)).toEqual([false, false]);
    expect(plantasDoProjeto(s.project, 'lv_0').every((q) => q.ocultaAtras === false)).toBe(true);
    s.exec({ type: 'updatePlanta', id: 'p1', patch: { ocultaAtras: true } });
    s.exec({ type: 'updateEspalhamento', id: 'e1', patch: { ocultaAtras: undefined } });
    for (const e of vegetacao(s.project)) expect(e).not.toHaveProperty('ocultaAtras');
    expect(s.project.elements).toEqual(antes.elements);
    s.undo();
    s.undo();
    s.undo();
    expect(s.project).toEqual(antes);
    s.redo();
    expect(vegetacao(s.project).map((e) => e.ocultaAtras)).toEqual([false, false]);
  });

  it('só aceita booleano', () => {
    const s = cena();
    for (const ruim of ['nao', 0, null]) {
      expect(() => s.exec({ type: 'updatePlanta', id: 'p1', patch: { ocultaAtras: ruim as never } })).toThrow();
      expect(() => s.exec({ type: 'updateEspalhamento', id: 'e1', patch: { ocultaAtras: ruim as never } })).toThrow();
    }
  });

  it('é salvo e reaberto', () => {
    const s = cena();
    desmarcar(s);
    const reaberto = migrateProject(JSON.parse(serializeProject(s.project)));
    expect(vegetacao(reaberto).map((e) => e.ocultaAtras)).toEqual([false, false]);
  });

  it('copiar e colar, matriz (cópias deslocadas) e espelhar mantêm o valor', () => {
    const s = cena();
    desmarcar(s);
    const colado = pasteAlignedCommand(s.project, clipboardFrom(s.project, ['p1', 'e1'])!, 'lv_1')!;
    s.exec(colado.command);
    for (const passo of [1, 2]) s.exec({ type: 'transform', ids: ['p1', 'e1'], transform: { kind: 'translate', d: { x: passo * 10, y: 0 } }, copy: { idMap: makeIdMap(s.project, ['p1', 'e1']) } });
    s.exec({ type: 'transform', ids: ['p1', 'e1'], transform: { kind: 'mirror', a: { x: 0, y: 0 }, b: { x: 0, y: 1 } }, copy: { idMap: makeIdMap(s.project, ['p1', 'e1']) } });
    s.exec({ type: 'transform', ids: ['p1', 'e1'], transform: { kind: 'mirror', a: { x: 0, y: 0 }, b: { x: 1, y: 0 } } });
    const todas = vegetacao(s.project);
    expect(todas.length).toBe(10);
    expect(todas.every((e) => e.ocultaAtras === false)).toBe(true);
  });
});
