import { applyTransform, type Transform } from '@hestia/geom';
import type { Command } from './commands.ts';
import { prunePlanElementTags } from './areaPlanCommands.ts';
import { espalhamentoIssue, hospedeiroExiste, plantaIssue, trepadeiraIssue, ventoDoProjeto, ventoIssue } from './vegetacao.ts';
import { tv, type VegLang } from './vegetacaoI18n.ts';
import { isEspalhamento, isPlanta, isTrepadeira, isWall, type Id, type Project } from './types.ts';
import type { Espalhamento, Planta, Trepadeira, VentoCena } from './vegetacaoTypes.ts';

/** Comandos de vegetação, fora do `switch` de `commands.ts` (aquele arquivo passa do limite de linhas). */
export type VegetacaoCommand = Extract<
  Command,
  {
    type:
      | 'addPlanta' | 'updatePlanta' | 'deletePlanta'
      | 'addEspalhamento' | 'updateEspalhamento' | 'deleteEspalhamento'
      | 'addTrepadeira' | 'updateTrepadeira' | 'deleteTrepadeira'
      | 'setVento';
  }
>;

function nivelExiste(p: Project, id: Id, lang: VegLang): void {
  if (!p.levels.some((l) => l.id === id)) throw new Error(tv(lang, 'veg_cmd_nivel_inexistente'));
}

/** Marcada é o padrão e não é gravada: o projeto volta a ser igual ao de antes. */
function semPadrao<T extends { ocultaAtras?: boolean }>(e: T): T {
  if (e.ocultaAtras !== false) delete e.ocultaAtras;
  return e;
}

function limparEtiquetas(p: Project, id: Id): void {
  for (const level of p.levels) if (level.tags?.length) level.tags = level.tags.filter((tag) => tag.hostId !== id);
  prunePlanElementTags(p);
}

/**
 * Aplica um comando de vegetação. Devolve false quando o comando não é de vegetação. Cada comando valida antes de
 * gravar e vira um passo de desfazer: uma pincelada inteira é UM `addEspalhamento` (ou um `updateEspalhamento`).
 */
export function applyVegetacaoCommand(p: Project, c: Command, lang: VegLang = 'pt'): boolean {
  switch (c.type) {
    case 'addPlanta': {
      nivelExiste(p, c.planta.levelId, lang);
      const issue = plantaIssue(c.planta, lang);
      if (issue) throw new Error(issue);
      if (c.planta.hospedeiro !== 'terreno' && c.planta.hospedeiroId && !hospedeiroExiste(p, c.planta.hospedeiroId)) {
        throw new Error(tv(lang, 'veg_cmd_hospedeiro_inexistente'));
      }
      p.elements[c.planta.id] = semPadrao<Planta>({ ...c.planta, kind: 'planta', order: p.nextOrder++ });
      return true;
    }
    case 'updatePlanta': {
      const e = p.elements[c.id];
      if (!isPlanta(e)) throw new Error(tv(lang, 'veg_cmd_planta_inexistente'));
      const next: Planta = { ...e, ...c.patch };
      const issue = plantaIssue(next, lang);
      if (issue) throw new Error(issue);
      if (next.hospedeiro !== 'terreno' && next.hospedeiroId && !hospedeiroExiste(p, next.hospedeiroId)) {
        throw new Error(tv(lang, 'veg_cmd_hospedeiro_inexistente'));
      }
      p.elements[c.id] = semPadrao(next);
      return true;
    }
    case 'deletePlanta': {
      if (!isPlanta(p.elements[c.id])) throw new Error(tv(lang, 'veg_cmd_planta_inexistente'));
      delete p.elements[c.id];
      limparEtiquetas(p, c.id);
      return true;
    }
    case 'addEspalhamento': {
      nivelExiste(p, c.espalhamento.levelId, lang);
      const issue = espalhamentoIssue(c.espalhamento, lang);
      if (issue) throw new Error(issue);
      if (c.espalhamento.hospedeiroId && !hospedeiroExiste(p, c.espalhamento.hospedeiroId)) throw new Error(tv(lang, 'veg_cmd_hospedeiro_inexistente'));
      p.elements[c.espalhamento.id] = semPadrao<Espalhamento>({ ...c.espalhamento, kind: 'espalhamento', order: p.nextOrder++ });
      return true;
    }
    case 'updateEspalhamento': {
      const e = p.elements[c.id];
      if (!isEspalhamento(e)) throw new Error(tv(lang, 'veg_cmd_espalhamento_inexistente'));
      const next: Espalhamento = { ...e, ...c.patch };
      const issue = espalhamentoIssue(next, lang);
      if (issue) throw new Error(issue);
      p.elements[c.id] = semPadrao(next);
      return true;
    }
    case 'deleteEspalhamento': {
      if (!isEspalhamento(p.elements[c.id])) throw new Error(tv(lang, 'veg_cmd_espalhamento_inexistente'));
      delete p.elements[c.id];
      limparEtiquetas(p, c.id);
      return true;
    }
    case 'addTrepadeira': {
      nivelExiste(p, c.trepadeira.levelId, lang);
      if (!isWall(p.elements[c.trepadeira.hostId])) throw new Error(tv(lang, 'veg_cmd_parede_inexistente'));
      const issue = trepadeiraIssue(c.trepadeira, lang);
      if (issue) throw new Error(issue);
      p.elements[c.trepadeira.id] = { ...c.trepadeira, kind: 'trepadeira', order: p.nextOrder++ };
      return true;
    }
    case 'updateTrepadeira': {
      const e = p.elements[c.id];
      if (!isTrepadeira(e)) throw new Error(tv(lang, 'veg_cmd_trepadeira_inexistente'));
      const next: Trepadeira = { ...e, ...c.patch };
      if (!isWall(p.elements[next.hostId])) throw new Error(tv(lang, 'veg_cmd_parede_inexistente'));
      const issue = trepadeiraIssue(next, lang);
      if (issue) throw new Error(issue);
      p.elements[c.id] = next;
      return true;
    }
    case 'deleteTrepadeira': {
      if (!isTrepadeira(p.elements[c.id])) throw new Error(tv(lang, 'veg_cmd_trepadeira_inexistente'));
      delete p.elements[c.id];
      limparEtiquetas(p, c.id);
      return true;
    }
    case 'setVento': {
      const next: VentoCena = { ...ventoDoProjeto(p), ...c.vento };
      const issue = ventoIssue(next, lang);
      if (issue) throw new Error(issue);
      p.vento = next;
      return true;
    }
    default:
      return false;
  }
}

/**
 * Ao apagar paredes, as trepadeiras delas vão junto; ao apagar laje, piso ou vaso, as plantas e espalhamentos
 * apoiados voltam para o terreno, no mesmo lugar. Devolve os ids a acrescentar à lista de apagados.
 */
import { obterIndiceElementos } from './indiceElementosComando.ts';

export function vegetacaoDependenteDe(p: Project, doomed: ReadonlySet<Id>): Id[] {
  const idx = obterIndiceElementos(p).trepadeirasPorParede;
  if (idx.size === 0) return [];
  const out: Id[] = [];
  for (const hostId of doomed) {
    const lista = idx.get(hostId);
    if (lista) for (const id of lista) out.push(id);
  }
  return out;
}

export function soltarVegetacaoDeHospedeiros(p: Project, doomed: ReadonlySet<Id>): void {
  const idx = obterIndiceElementos(p).vegetacaoPorHospedeiro;
  if (idx.size === 0) return;
  for (const hostId of doomed) {
    const lista = idx.get(hostId);
    if (!lista) continue;
    for (const id of lista) {
      const e = p.elements[id];
      if (isPlanta(e) && e.hospedeiroId === hostId) {
        p.elements[id] = { ...e, hospedeiro: 'terreno', hospedeiroId: undefined };
      } else if (isEspalhamento(e) && e.hospedeiroId === hostId) {
        p.elements[id] = { ...e, hospedeiroId: undefined };
      }
    }
  }
}

/** Mover, girar e espelhar a planta: a posição segue a transformação e o giro acompanha. */
export function transformPlanta(pl: Planta, t: Transform): Planta {
  const at = applyTransform(t, pl.at);
  const ex = applyTransform(t, { x: pl.at.x + 1, y: pl.at.y });
  const ang = Math.atan2(ex.y - at.y, ex.x - at.x);
  return { ...pl, at, giro: t.kind === 'mirror' ? pl.giro : pl.giro + ang };
}

/** O espalhamento move com o traçado e as borrachas; raio e semente não mudam, e as plantas seguem a regra. */
export function transformEspalhamento(e: Espalhamento, t: Transform): Espalhamento {
  return {
    ...e,
    tracado: e.tracado.map((v) => applyTransform(t, v)),
    borrachas: e.borrachas.map((b) => ({ ...b, at: applyTransform(t, b.at) })),
  };
}

/** A trepadeira segue a parede hospedeira; no espelho, troca de face para ficar do mesmo lado físico da parede. */
export function transformTrepadeira(t: Trepadeira, transform: Transform): Trepadeira {
  if (transform.kind !== 'mirror') return t;
  return { ...t, face: t.face === 'a' ? 'b' : 'a' };
}
