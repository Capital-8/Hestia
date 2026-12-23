/**
 * Núcleo compartilhado para materializar uma planta ortogonal planejada em elementos do Hestia
 * (paredes, ambientes, laje no perímetro externo, pisos sobre a laje na face interna, forros,
 * portas por regra, janelas no trecho livre e cobertura opcional). Usado por `casa.criar` e `sobrado.criar`.
 */

import { ActionError, type ActionContext } from '@hestia/action-api';
import { outerPerimeter, resolveRooms } from '@hestia/engine';
import { offsetMulti, type Vec2 } from '@hestia/geom';
import {
  floorTypeThickness,
  isOpening,
  levelAbove,
  makeCeiling,
  makeFloor,
  makeRoof,
  makeRoom,
  makeSlab,
  makeWall,
  openingType,
  openingTypeById,
  wallConflict,
  wallLength,
  wallThicknessOf,
  wallType,
  type Command,
  type Level,
  type Opening,
  type OpeningType,
  type Project,
  type RoofShape,
  type Wall,
} from '@hestia/model';
import { interiorPoint, nextRoomNumber } from '@hestia/tools';
import { applyCommand, semFechamento, tipoDe } from './common.ts';
import type { AmbientePlanejado, JanelaPlanejada, ParedePlanejada, PortaPlanejada } from './layoutCasa.ts';
import { resolverPosicaoPorta } from './portaRegra.ts';

export interface AmbienteEntrada {
  readonly chave: string;
  readonly nome: string;
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly semente?: Vec2;
}

export interface PlantaPavimento {
  readonly ambientes: readonly AmbientePlanejado[];
  readonly paredes: readonly ParedePlanejada[];
  readonly portas: readonly PortaPlanejada[];
  readonly janelas: readonly JanelaPlanejada[];
}

export interface TiposConstrucao {
  readonly extWallTypeId: string;
  readonly intWallTypeId: string;
  readonly lajeTipoId: string;
  readonly pisoTipoId: string;
  readonly forroTipoId: string | null;
  readonly comForro: boolean;
}

export interface ResultadoPavimento {
  readonly paredePorChave: ReadonlyMap<string, Wall>;
  readonly roomPorChave: ReadonlyMap<string, string>;
  readonly ambientes: readonly { id: string; nome: string; area: number }[];
  readonly contornoLaje: Vec2[];
  readonly lajeId: string;
  readonly pisos: readonly string[];
  readonly forros: readonly string[];
  readonly portas: readonly string[];
  readonly janelas: readonly string[];
}

export function tipoParedeSegura(p: Project, valor: Parameters<typeof tipoDe>[1], preferido: string, campo: string): string {
  const padrao = valor === undefined && p.wallTypes[preferido] ? preferido : undefined;
  return tipoDe(p.wallTypes, valor ?? padrao, campo, 'tipo de parede');
}

export function escolherTipoAbertura(p: Project, candidatos: readonly string[], kind: 'door' | 'window', fallbackId: string): OpeningType {
  for (const id of candidatos) {
    const t = openingTypeById(p, id);
    if (t && t.kind === kind) return t;
  }
  const fb = openingTypeById(p, fallbackId);
  if (fb && fb.kind === kind) return fb;
  const primeiro = Object.values(p.openingTypes).find((t) => t.kind === kind);
  if (!primeiro) throw new ActionError('invalid_params', `o projeto não possui tipo de ${kind === 'door' ? 'porta' : 'janela'}`);
  return openingTypeById(p, primeiro.id)!;
}

export function posicionarJanelaNoLivre(p: Project, host: Wall, candidatos: readonly OpeningType[]): { tipo: OpeningType; offset: number } | null {
  const L = wallLength(host);
  const esp = wallThicknessOf(wallType(p, host));
  const margemCanto = esp / 2 + 0.15;
  const ocupados: Array<{ de: number; ate: number }> = [
    { de: 0, ate: Math.min(L, margemCanto) },
    { de: Math.max(0, L - margemCanto), ate: L },
  ];
  for (const o of Object.values(p.elements)) {
    if (!isOpening(o) || o.hostId !== host.id) continue;
    const w = openingType(p, o).width;
    ocupados.push({ de: Math.max(0, o.offset - w / 2 - 0.15), ate: Math.min(L, o.offset + w / 2 + 0.15) });
  }
  ocupados.sort((a, b) => a.de - b.de);
  const livres: Array<{ lo: number; hi: number }> = [];
  let cursor = 0;
  for (const o of ocupados) {
    if (o.de > cursor + 1e-4) livres.push({ lo: cursor, hi: o.de });
    cursor = Math.max(cursor, o.ate);
  }
  if (L > cursor + 1e-4) livres.push({ lo: cursor, hi: L });
  const melhor = livres.reduce<{ lo: number; hi: number } | null>(
    (acc, span) => (!acc || span.hi - span.lo > acc.hi - acc.lo ? span : acc),
    null,
  );
  if (!melhor) return null;
  const espaco = melhor.hi - melhor.lo;
  for (const tipo of candidatos) {
    if (espaco >= tipo.width + 0.04) {
      return { tipo, offset: (melhor.lo + melhor.hi) / 2 };
    }
  }
  return null;
}

/** Constrói paredes, ambientes, laje externa, pisos internos, forros, portas e janelas de um pavimento. */
export function materializarPavimento(
  ctx: ActionContext,
  sim: Project,
  commands: Command[],
  levelId: string,
  altura: number,
  planta: PlantaPavimento,
  tipos: TiposConstrucao,
  labelErro = 'a planta gerada',
): ResultadoPavimento {
  const paredePorChave = new Map<string, Wall>();
  for (const pw of planta.paredes) {
    const wall = makeWall({
      id: ctx.newId('w'),
      typeId: pw.externa ? tipos.extWallTypeId : tipos.intWallTypeId,
      levelId,
      a: pw.a,
      b: pw.b,
      height: altura,
    });
    const conflito = wallConflict(sim, wall);
    if (conflito) {
      throw new ActionError('invalid_params', `parede de ${labelErro} conflita com parede existente "${conflito.wall.id}"`);
    }
    const cmd: Command = { type: 'addWall', wall };
    applyCommand(sim, cmd);
    commands.push(cmd);
    paredePorChave.set(pw.chave, sim.elements[wall.id] as Wall);
  }

  const roomPorChave = new Map<string, string>();
  for (const amb of planta.ambientes) {
    const point = amb.semente ?? { x: (amb.x0 + amb.x1) / 2, y: (amb.y0 + amb.y1) / 2 };
    const room = makeRoom({
      id: ctx.newId('rm'),
      levelId,
      name: amb.nome,
      number: String(nextRoomNumber(sim, levelId)),
      point,
    });
    const cmd: Command = { type: 'addRoom', room };
    applyCommand(sim, cmd);
    commands.push(cmd);
    roomPorChave.set(amb.chave, room.id);
  }

  const perimetro = outerPerimeter(sim, levelId);
  if (!perimetro) {
    throw new ActionError('invalid_params', `não foi possível extrair o perímetro externo de ${labelErro}`);
  }
  const contornoLaje = semFechamento(perimetro);
  const semente = interiorPoint([contornoLaje]);
  const slab = makeSlab({
    id: ctx.newId('sl'),
    typeId: tipos.lajeTipoId,
    levelId,
    boundary: contornoLaje,
    ...(semente ? { outlineSource: { mode: 'perimeter' as const, seed: semente, linked: true, reference: 'base' as const } } : {}),
  });
  const slabCmd: Command = { type: 'addSlab', slab };
  applyCommand(sim, slabCmd);
  commands.push(slabCmd);

  const resolvidos = resolveRooms(sim, levelId);
  const espPiso = floorTypeThickness(sim.floorTypes[tipos.pisoTipoId]!);
  const ambientes: Array<{ id: string; nome: string; area: number }> = [];
  const pisos: string[] = [];
  const forros: string[] = [];

  for (const amb of planta.ambientes) {
    const roomId = roomPorChave.get(amb.chave)!;
    const sala = resolvidos.find((r) => r.roomId === roomId);
    if (!sala || !sala.polygon || sala.problem !== null) {
      throw new ActionError('invalid_params', `o ambiente "${amb.nome}" não fechou circuito válido (${sala?.problem ?? 'sem polígono'})`);
    }
    ambientes.push({ id: roomId, nome: amb.nome, area: sala.area });
    const boundary = semFechamento(sala.polygon[0]!);
    const holes = sala.polygon.slice(1).map(semFechamento);

    const floor = makeFloor({
      id: ctx.newId('fl'),
      typeId: tipos.pisoTipoId,
      levelId,
      boundary,
      ...(holes.length ? { holes } : {}),
      heightOffset: espPiso,
    });
    const flCmd: Command = { type: 'addFloor', floor };
    applyCommand(sim, flCmd);
    commands.push(flCmd);
    pisos.push(floor.id);

    if (tipos.comForro && tipos.forroTipoId) {
      const ceiling = makeCeiling({
        id: ctx.newId('cl'),
        typeId: tipos.forroTipoId,
        levelId,
        boundary,
        roomId,
        ...(holes.length ? { holes } : {}),
      });
      const clCmd: Command = { type: 'addCeiling', ceiling };
      applyCommand(sim, clCmd);
      commands.push(clCmd);
      forros.push(ceiling.id);
    }
  }

  const tipoPorta: Record<'entrada' | 'interna' | 'banho' | 'vao', OpeningType> = {
    entrada: escolherTipoAbertura(sim, ['ot_p90', 'ot_p80'], 'door', sim.defaults.doorTypeId),
    interna: escolherTipoAbertura(sim, ['ot_p80', 'ot_p70'], 'door', sim.defaults.doorTypeId),
    banho: escolherTipoAbertura(sim, ['ot_p70', 'ot_p80'], 'door', sim.defaults.doorTypeId),
    vao: escolherTipoAbertura(sim, ['ot_vao90', 'ot_p80'], 'door', sim.defaults.doorTypeId),
  };

  const portas: string[] = [];
  for (const pd of planta.portas) {
    const wall = paredePorChave.get(pd.paredeChave);
    const roomId = roomPorChave.get(pd.ambienteDestino);
    if (!wall || !roomId) continue;
    const tipo = tipoPorta[pd.tipoPreferido];
    const res = resolverPosicaoPorta(sim, wall, tipo, {
      openingId: ctx.newId('o'),
      alinhamento: pd.alinhamento,
      afastamento: pd.afastamento,
      abrirPara: 'ambiente',
      ambienteId: roomId,
      dobradica: 'parede_proxima',
    });
    const cmd: Command = { type: 'addOpening', opening: res.opening };
    applyCommand(sim, cmd);
    commands.push(cmd);
    portas.push(res.opening.id);
  }

  const janelasSala = [
    escolherTipoAbertura(sim, ['ot_jc4_200x120', 'ot_j150'], 'window', sim.defaults.windowTypeId),
    escolherTipoAbertura(sim, ['ot_j150'], 'window', sim.defaults.windowTypeId),
    escolherTipoAbertura(sim, ['ot_j120'], 'window', sim.defaults.windowTypeId),
    escolherTipoAbertura(sim, ['ot_j60'], 'window', sim.defaults.windowTypeId),
  ];
  const janelasPadrao = [
    escolherTipoAbertura(sim, ['ot_jc2_150x120', 'ot_j150'], 'window', sim.defaults.windowTypeId),
    escolherTipoAbertura(sim, ['ot_j120'], 'window', sim.defaults.windowTypeId),
    escolherTipoAbertura(sim, ['ot_j60'], 'window', sim.defaults.windowTypeId),
  ];
  const janelasBanho = [escolherTipoAbertura(sim, ['ot_jm_80x60', 'ot_j60', 'ot_jb80'], 'window', sim.defaults.windowTypeId)];

  const janelas: string[] = [];
  for (const jn of planta.janelas) {
    const wall = paredePorChave.get(jn.paredeChave);
    if (!wall) continue;
    const candidatos = jn.tipoPreferido === 'banho' ? janelasBanho : jn.tipoPreferido === 'sala' ? janelasSala : janelasPadrao;
    const colocada = posicionarJanelaNoLivre(sim, wall, candidatos);
    if (!colocada) continue;
    const opening: Opening = {
      id: ctx.newId('o'),
      kind: 'window',
      typeId: colocada.tipo.id,
      hostId: wall.id,
      offset: colocada.offset,
      flipHand: false,
      flipFacing: false,
      sillOverride: null,
      mark: '',
    };
    const cmd: Command = { type: 'addOpening', opening };
    applyCommand(sim, cmd);
    commands.push(cmd);
    janelas.push(opening.id);
  }

  return { paredePorChave, roomPorChave, ambientes, contornoLaje, lajeId: slab.id, pisos, forros, portas, janelas };
}

const BEIRAL = 0.5;

/** Cria cobertura sobre o contorno e anexa o topo das paredes do último pavimento. */
export function anexarTelhado(
  ctx: ActionContext,
  sim: Project,
  commands: Command[],
  nivelTopo: Level,
  altura: number,
  contornoLaje: readonly Vec2[],
  paredeIds: readonly string[],
  telhadoTipoId: string,
  telhadoForma: RoofShape,
): string {
  const acima = levelAbove(sim, nivelTopo.id);
  const roofLevelId = acima && acima.elevation >= nivelTopo.elevation + altura ? acima.id : nivelTopo.id;
  const heightOffset = roofLevelId === nivelTopo.id ? altura : 0;
  // O contorno do telhado é a linha do beiral: sai do contorno da casa (o balanço declarado sozinho não desenha nada).
  const dilatado = offsetMulti([[[...contornoLaje]]], BEIRAL)[0]?.[0];
  const beiral = dilatado ? semFechamento(dilatado) : [...contornoLaje];
  const roof = makeRoof({
    id: ctx.newId('rf'),
    typeId: telhadoTipoId,
    levelId: roofLevelId,
    boundary: beiral,
    shape: telhadoForma,
    edgeOverhangs: beiral.map(() => BEIRAL),
    heightOffset,
  });
  const rfCmd: Command = { type: 'addRoof', roof };
  applyCommand(sim, rfCmd);
  commands.push(rfCmd);

  const patchWalls: Command = {
    type: 'updateElements',
    ids: [...paredeIds],
    patch: { attachTopToRoof: true },
  };
  applyCommand(sim, patchWalls);
  commands.push(patchWalls);
  return roof.id;
}
