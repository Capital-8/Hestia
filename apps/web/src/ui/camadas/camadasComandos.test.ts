/**
 * As edições da tabela de camadas acontecem no rascunho do diálogo; o projeto só muda quando o diálogo grava (Aplicar/OK),
 * com UM comando `upsert*Type` — o mesmo de antes da TabelaCamadas. Aqui cada tipo de elemento passa por uma sequência de
 * mover, arrastar, remover e inserir, é gravado e desfeito num único passo.
 */
import { describe, expect, it } from 'vitest';
import { createEmptyProject, ProjectStore, type Command, type Layer, type Project } from '@hestia/model';
import { inserirCamadaNova, moverCamada, removerCamada, reordenarCamada, type TipoCamadas } from './camadasOps.ts';

interface Caso {
  tipo: TipoCamadas;
  tipos: (p: Project) => Record<string, { id: string; layers: Layer[] }>;
  comando: (t: never) => Command;
}
const casos: Caso[] = [
  { tipo: 'wall', tipos: (p) => p.wallTypes, comando: (t) => ({ type: 'upsertWallType', wallType: t }) as Command },
  { tipo: 'floor', tipos: (p) => p.floorTypes, comando: (t) => ({ type: 'upsertFloorType', floorType: t }) as Command },
  { tipo: 'slab', tipos: (p) => p.slabTypes, comando: (t) => ({ type: 'upsertSlabType', slabType: t }) as Command },
  { tipo: 'roof', tipos: (p) => p.roofTypes, comando: (t) => ({ type: 'upsertRoofType', roofType: t }) as Command },
  { tipo: 'ceiling', tipos: (p) => p.ceilingTypes, comando: (t) => ({ type: 'upsertCeilingType', ceilingType: t }) as Command },
];

describe.each(casos)('camadas de $tipo: várias edições do rascunho, um comando, um desfazer', ({ tipo, tipos, comando }) => {
  const store = (): ProjectStore => new ProjectStore(createEmptyProject());
  const primeiro = (s: ProjectStore): { id: string; layers: Layer[] } => {
    const t = Object.values(tipos(s.project)).find((x) => x.layers.length >= 2);
    if (!t) throw new Error(`sem tipo de ${tipo} com 2 camadas no projeto vazio`);
    return t;
  };
  const ids = (ls: readonly Layer[]): string[] => ls.map((l) => l.materialId);

  it('mover, arrastar, remover e inserir dão a ordem esperada e gravam num comando só', () => {
    const s = store();
    const t = primeiro(s);
    const antes = structuredClone(t.layers);
    let ls: Layer[] = structuredClone(t.layers);
    ls = moverCamada(ls, 0, 1) ?? ls;
    ls = reordenarCamada(ls, ls.length - 1, 0) ?? ls;
    ls = inserirCamadaNova(tipo, ls, Object.keys(s.project.materials));
    const comMaisUma = ls.length;
    ls = removerCamada(ls, 0) ?? ls;
    expect(ls).toHaveLength(comMaisUma - 1);
    s.exec(comando({ ...structuredClone(t), layers: ls } as never), 'undo_edit_layers');
    expect(ids(tipos(s.project)[t.id]!.layers)).toEqual(ids(ls));
    s.undo();
    expect(tipos(s.project)[t.id]!.layers).toEqual(antes);
  });

  it('arrastar uma camada até a vizinha grava o mesmo que o botão de subir/descer', () => {
    const s = store();
    const t = primeiro(s);
    expect(reordenarCamada(t.layers, 0, 1)).toEqual(moverCamada(t.layers, 0, 1));
    expect(reordenarCamada(t.layers, 1, 0)).toEqual(moverCamada(t.layers, 1, -1));
  });
});
