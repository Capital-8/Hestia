import { newId, type Command, type Id, type Project } from '@hestia/model';
import type { ClipBuffer, MintId } from './clipboard.ts';

/** Comando de colar componentes: o lote e os ids novos das instâncias. */
export interface PasteComponentsResult {
  command: Command;
  componentIds: Id[];
}

/**
 * Comando de lote que cola as instâncias do buffer no nível `levelId`, nas MESMAS coordenadas, com ids novos e
 * `mark` vazio. A família entra junto (antes das instâncias, por `upsertFamily`) só quando o projeto de destino ainda
 * não a tem. Componente cuja família não está nem no buffer nem no destino é descartado. Devolve null sem instâncias
 * coláveis.
 */
export function pasteComponentsCommand(
  p: Project,
  clip: ClipBuffer,
  levelId: Id,
  mint: MintId = (prefix) => newId(prefix),
): PasteComponentsResult | null {
  const list = clip.components ?? [];
  if (list.length === 0 || !p.levels.some((l) => l.id === levelId)) return null;
  const families = new Map((clip.componentFamilies ?? []).map((f) => [f.id, f]));
  const present = new Set(Object.keys(p.componentFamilies ?? {}));
  const commands: Command[] = [];
  for (const family of families.values()) {
    if (present.has(family.id)) continue;
    commands.push({ type: 'upsertFamily', family: structuredClone(family) });
    present.add(family.id);
  }
  const componentIds: Id[] = [];
  /** De cada instância copiada para a instância nova: os conjuntos remapeiam os membros por ele. */
  const novosIds = new Map<Id, Id>();
  for (const c of list) {
    if (!present.has(c.familyId)) continue;
    const id = mint('cm');
    componentIds.push(id);
    novosIds.set(c.id, id);
    commands.push({
      type: 'addComponent',
      component: {
        id,
        kind: 'component',
        familyId: c.familyId,
        typeId: c.typeId,
        levelId,
        x: c.x,
        y: c.y,
        z: c.z,
        rotation: c.rotation,
        mirrored: c.mirrored,
        values: c.values ? structuredClone(c.values) : undefined,
        ...(c.modulos ? { modulos: structuredClone(c.modulos) } : {}),
        ...(c.trilhosQuadro ? { trilhosQuadro: structuredClone(c.trilhosQuadro) } : {}),
        ...(c.barramentosQuadro ? { barramentosQuadro: structuredClone(c.barramentosQuadro) } : {}),
        ...(c.ligacoesQuadro ? { ligacoesQuadro: structuredClone(c.ligacoesQuadro) } : {}),
        ...(c.fiosQuadro ? { fiosQuadro: structuredClone(c.fiosQuadro) } : {}),
        ...(c.configFiacaoQuadro ? { configFiacaoQuadro: structuredClone(c.configFiacaoQuadro) } : {}),
        ...(c.pentesQuadro ? { pentesQuadro: structuredClone(c.pentesQuadro) } : {}),
        ...(c.coresLigacoesQuadro ? { coresLigacoesQuadro: structuredClone(c.coresLigacoesQuadro) } : {}),
        ...(c.inclinacao ? { inclinacao: [c.inclinacao[0], c.inclinacao[1]] as [number, number] } : {}),
        mark: '',
      },
    });
  }
  if (componentIds.length === 0) return null;
  // Conjunto copiado inteiro vira um conjunto novo no destino, com os ids novos; a linha acompanha o colar.
  for (const grupo of clip.groups ?? []) {
    const membros: Id[] = [];
    let completo = true;
    for (const id of grupo.membros) {
      const novo = novosIds.get(id);
      if (novo === undefined) {
        completo = false;
        break;
      }
      membros.push(novo);
    }
    if (!completo) continue;
    commands.push({
      type: 'upsertComponentGroup',
      group: {
        id: mint('g'),
        nome: `${grupo.nome} (cópia)`,
        levelId,
        membros,
        ...(grupo.linha ? { linha: structuredClone(grupo.linha) } : {}),
        ...(grupo.regras ? { regras: structuredClone(grupo.regras) } : {}),
      },
    });
  }
  return { command: { type: 'batch', commands }, componentIds };
}
