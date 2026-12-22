/**
 * Leva a solução escolhida para o projeto: paredes e linhas de separação, ambientes, laje, pisos, forros, portas e
 * janelas nas posições planejadas, pilares nos cantos abertos, guarda-corpo das varandas altas e cobertura.
 */

import { ActionError, type ActionContext } from '@hestia/action-api';
import { resolveRooms } from '@hestia/engine';
import { union, type MultiPolygon, type Vec2 } from '@hestia/geom';
import {
  beamTypeMap,
  columnTypeMap,
  floorTypeThickness,
  makeBeam,
  makeCeiling,
  makeColumn,
  makeFloor,
  makeGuardaCorpo,
  maiorRetangulo,
  makeRoom,
  makeSlab,
  makeWall,
  openingTypeById,
  wallConflict,
  wallThicknessOf,
  type Command,
  type HospedeiroManual,
  type Opening,
  type OpeningType,
  type Project,
  type Wall,
} from '@hestia/model';
import { nextRoomNumber } from '@hestia/tools';
import { applyCommand, semFechamento } from '../common.ts';
import { escolherTipoAbertura, type TiposConstrucao } from '../plantaMaterializar.ts';
import { metrosSemApoio } from './gerar.ts';
import { comprimento, ehAberto, type GeometriaPavimento, type PortaNoTrecho } from './geometria.ts';
import { r4, subtrair, type Comodo, type PavimentoPlano, type Ret } from './tipos.ts';

export interface OpcoesMaterializar {
  /** Vão da escada em coordenadas da planta: rótulo de ambiente não cai sobre ela. */
  readonly vaoEscada?: Ret;
  readonly levelId: string;
  readonly altura: number;
  readonly desloca: Vec2;
  readonly tipos: TiposConstrucao;
  /** Retângulos (locais) cobertos pela laje deste nível. */
  readonly coberto: readonly Ret[];
  /** Guarda-corpo nas bordas abertas (pavimento elevado). */
  readonly guardaCorpoTipoId?: string;
}

export interface PavimentoCriado {
  readonly ambientes: { id: string; nome: string; uso: string; area: number }[];
  readonly paredes: string[];
  readonly lajeId: string;
  readonly contorno: Vec2[];
  readonly pisos: string[];
  readonly forros: string[];
  readonly portas: string[];
  readonly janelas: string[];
  readonly pilares: string[];
  readonly guardaCorpos: string[];
}

const TOPO_VAOS = 2.1;

function areaDoAnel(anel: readonly Vec2[]): number {
  let soma = 0;
  for (let i = 0; i < anel.length; i++) {
    const a = anel[i]!;
    const b = anel[(i + 1) % anel.length]!;
    soma += a.x * b.y - b.x * a.y;
  }
  return soma / 2;
}

function semColineares(anel: readonly Vec2[]): Vec2[] {
  return anel.filter((q, i) => {
    const a = anel[(i + anel.length - 1) % anel.length]!;
    const b = anel[(i + 1) % anel.length]!;
    return Math.abs((q.x - a.x) * (b.y - a.y) - (q.y - a.y) * (b.x - a.x)) > 1e-6;
  });
}

/** Contorno externo da união dos retângulos engordados em `folga` (o canto reto da parede). */
export function contornoDe(rets: readonly Ret[], folga: number, desloca: Vec2): Vec2[] {
  const partes: MultiPolygon[] = rets.map((r) => {
    const x0 = r4(r.x0 + desloca.x - folga);
    const y0 = r4(r.y0 + desloca.y - folga);
    const x1 = r4(r.x1 + desloca.x + folga);
    const y1 = r4(r.y1 + desloca.y + folga);
    return [[[{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]]];
  });
  const juntos = union(...partes);
  const aneis = juntos.map((pol) => semColineares(semFechamento(pol[0]!)));
  const maior = aneis.sort((a, b) => Math.abs(areaDoAnel(b)) - Math.abs(areaDoAnel(a)))[0];
  if (!maior || maior.length < 3) throw new ActionError('internal', 'a união dos ambientes não formou um contorno');
  return areaDoAnel(maior) < 0 ? [...maior].reverse() : maior;
}

/** Ponto do rótulo do ambiente: no meio do maior retângulo livre, nunca em cima da escada. */
const pontoDentro = (c: Comodo, desloca: Vec2, vaoEscada?: Ret): Vec2 => {
  const livres = vaoEscada ? subtrair(c.rets, vaoEscada) : [];
  const r = livres.length > 0 ? maiorRetangulo(livres) : [...c.rets].sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0))[0]!;
  return { x: r4((r.x0 + r.x1) / 2 + desloca.x), y: r4((r.y0 + r.y1) / 2 + desloca.y) };
};

const TIPOS_DE_PORTA: Record<PortaNoTrecho['tipo'], readonly string[]> = {
  entrada: ['ot_p90', 'ot_p80'],
  interna: ['ot_p80', 'ot_p70'],
  banho: ['ot_p70', 'ot_p80'],
  vao: ['ot_vao90', 'ot_p80'],
  correr: ['ot_pc160', 'ot_p160'],
};

/** Vão máximo entre pilares de varanda ou garagem (m). */
const VAO_ENTRE_PILARES = 5.2;

/** Tira os pilares entre dois vizinhos alinhados que já vencem o vão: varanda não é uma paliçada. */
function semIntermediarios(pontos: readonly Vec2[]): Vec2[] {
  const restam = [...pontos];
  for (let i = 0; i < restam.length; ) {
    const q = restam[i]!;
    const sobra = (['x', 'y'] as const).some((eixo) => {
      const linha = eixo === 'x' ? 'y' : 'x';
      const vizinhos = restam.filter((o) => o !== q && Math.abs(o[linha] - q[linha]) < 0.05);
      const antes = Math.max(...vizinhos.filter((o) => o[eixo] < q[eixo]).map((o) => o[eixo]));
      const depois = Math.min(...vizinhos.filter((o) => o[eixo] > q[eixo]).map((o) => o[eixo]));
      return depois - antes <= VAO_ENTRE_PILARES;
    });
    if (sobra) restam.splice(i, 1);
    else i++;
  }
  return restam;
}

export function materializarPlano(
  ctx: ActionContext,
  sim: Project,
  commands: Command[],
  pavimento: PavimentoPlano,
  geometria: GeometriaPavimento,
  o: OpcoesMaterializar,
): PavimentoCriado {
  const aplicar = (cmd: Command): void => {
    applyCommand(sim, cmd);
    commands.push(cmd);
  };
  const mover = (q: { x: number; y: number }): Vec2 => ({ x: r4(q.x + o.desloca.x), y: r4(q.y + o.desloca.y) });

  const paredePorTrecho = new Map<string, Wall>();
  for (const t of geometria.trechos) {
    if (t.tipo === 'aberta') {
      aplicar({ type: 'addRoomSeparator', levelId: o.levelId, separator: { id: ctx.newId('rsep'), a: mover(t.a), b: mover(t.b) } });
      continue;
    }
    const wall = makeWall({
      id: ctx.newId('w'),
      typeId: t.tipo === 'externa' ? o.tipos.extWallTypeId : o.tipos.intWallTypeId,
      levelId: o.levelId,
      a: mover(t.a),
      b: mover(t.b),
      height: o.altura,
    });
    const conflito = wallConflict(sim, wall);
    if (conflito) {
      throw new ActionError(
        'invalid_params',
        `a casa cairia sobre a parede existente "${conflito.wall.id}": use outra "origem" ou um projeto/nível vazio`,
      );
    }
    aplicar({ type: 'addWall', wall });
    paredePorTrecho.set(t.chave, sim.elements[wall.id] as Wall);
  }

  const salaPorChave = new Map<string, string>();
  for (const c of pavimento.comodos) {
    const room = makeRoom({
      id: ctx.newId('rm'),
      levelId: o.levelId,
      name: c.nome,
      number: String(nextRoomNumber(sim, o.levelId)),
      point: pontoDentro(c, o.desloca, o.vaoEscada),
    });
    aplicar({ type: 'addRoom', room });
    salaPorChave.set(c.chave, room.id);
  }

  const espExterna = wallThicknessOf(sim.wallTypes[o.tipos.extWallTypeId]!);
  const contorno = contornoDe(o.coberto, espExterna / 2, o.desloca);
  const slab = makeSlab({ id: ctx.newId('sl'), typeId: o.tipos.lajeTipoId, levelId: o.levelId, boundary: contorno });
  aplicar({ type: 'addSlab', slab });

  const resolvidos = resolveRooms(sim, o.levelId);
  const espPiso = floorTypeThickness(sim.floorTypes[o.tipos.pisoTipoId]!);
  const ambientes: PavimentoCriado['ambientes'] = [];
  const pisos: string[] = [];
  const forros: string[] = [];
  for (const c of pavimento.comodos) {
    const roomId = salaPorChave.get(c.chave)!;
    const sala = resolvidos.find((r) => r.roomId === roomId);
    if (!sala || !sala.polygon || sala.problem !== null) {
      throw new ActionError('internal', `o ambiente "${c.nome}" não fechou (${sala?.problem ?? 'sem contorno'})`);
    }
    ambientes.push({ id: roomId, nome: c.nome, uso: c.uso, area: Math.round(sala.area * 100) / 100 });
    const boundary = semFechamento(sala.polygon[0]!);
    const holes = sala.polygon.slice(1).map(semFechamento);
    const floor = makeFloor({
      id: ctx.newId('fl'),
      typeId: o.tipos.pisoTipoId,
      levelId: o.levelId,
      boundary,
      ...(holes.length ? { holes } : {}),
      heightOffset: espPiso,
    });
    aplicar({ type: 'addFloor', floor });
    pisos.push(floor.id);
    if (o.tipos.comForro && o.tipos.forroTipoId && !ehAberto(c.uso)) {
      const ceiling = makeCeiling({
        id: ctx.newId('cl'),
        typeId: o.tipos.forroTipoId,
        levelId: o.levelId,
        boundary,
        roomId,
        ...(holes.length ? { holes } : {}),
      });
      aplicar({ type: 'addCeiling', ceiling });
      forros.push(ceiling.id);
    }
  }

  const portas: string[] = [];
  const cacheTipos = new Map<string, OpeningType>();
  const tipoDePorta = (t: PortaNoTrecho['tipo']): OpeningType => {
    let tipo = cacheTipos.get(t);
    if (!tipo) {
      tipo = escolherTipoAbertura(sim, TIPOS_DE_PORTA[t], 'door', sim.defaults.doorTypeId);
      cacheTipos.set(t, tipo);
    }
    return tipo;
  };
  const abertos = new Set(pavimento.comodos.filter((c) => ehAberto(c.uso)).map((c) => c.chave));
  const comodoDe = new Map(pavimento.comodos.map((c) => [c.chave, c] as const));
  for (const porta of geometria.portas) {
    const wall = paredePorTrecho.get(porta.trecho.chave);
    if (!wall) continue;
    const t = porta.trecho;
    const horizontal = Math.abs(t.a.y - t.b.y) < 1e-6;
    const meio = horizontal ? { x: t.a.x + porta.posicao, y: t.a.y } : { x: t.a.x, y: t.a.y + porta.posicao };
    // Normal à esquerda de a→b; `flipFacing` vira o giro para o outro lado.
    const normal = horizontal ? { x: 0, y: 1 } : { x: -1, y: 0 };
    const estaEm = (chave: string): boolean =>
      comodoDe.get(chave)?.rets.some((r) => {
        const x = meio.x + normal.x * 0.2;
        const y = meio.y + normal.y * 0.2;
        return x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1;
      }) === true;
    // Só a porta para a rua gira para fora; a da varanda e a da garagem abrem para dentro de casa, onde há canto.
    const outro = t.entre[0] === porta.destino ? t.entre[1] : t.entre[0];
    const paraRua = outro === 'exterior';
    const flipFacing = paraRua
      ? estaEm(t.entre[0] === 'exterior' ? t.entre[1] : t.entre[0])
      : !estaEm(abertos.has(porta.destino) ? outro : porta.destino);
    const tipo = tipoDePorta(porta.tipo);
    const resto = comprimento(t) - porta.posicao;
    const opening: Opening = {
      id: ctx.newId('o'),
      kind: 'door',
      typeId: tipo.id,
      hostId: wall.id,
      offset: porta.posicao,
      flipHand: porta.alinhamento === 'centro' ? resto < porta.posicao : porta.alinhamento === 'fim',
      flipFacing,
      sillOverride: null,
      mark: '',
    };
    aplicar({ type: 'addOpening', opening });
    portas.push(opening.id);
  }

  const janelas: string[] = [];
  for (const janela of geometria.janelas) {
    const wall = paredePorTrecho.get(janela.trecho.chave);
    if (!wall) continue;
    const tipo = openingTypeById(sim, janela.tipoId) ?? escolherTipoAbertura(sim, ['ot_j120'], 'window', sim.defaults.windowTypeId);
    // Topo das janelas alinhado ao das portas.
    const peitoril = r4(Math.max(0.6, TOPO_VAOS - tipo.height));
    const opening: Opening = {
      id: ctx.newId('o'),
      kind: 'window',
      typeId: tipo.id,
      hostId: wall.id,
      offset: janela.posicao,
      flipHand: false,
      flipFacing: false,
      sillOverride: Math.abs(peitoril - tipo.sill) > 1e-6 ? peitoril : null,
      mark: '',
    };
    aplicar({ type: 'addOpening', opening });
    janelas.push(opening.id);
  }

  // Pilares nos cantos dos ambientes abertos que nenhuma parede segura.
  const pilares: string[] = [];
  const tiposPilar = columnTypeMap(sim);
  const tipoPilar = tiposPilar['ct_conc_30x30'] ?? Object.values(tiposPilar)[0];
  if (tipoPilar) {
    // Canto encostado numa parede já está apoiado: pilar ali só atrapalharia portas e janelas.
    const FACE = 0.2;
    const sustenta = (x: number, y: number): boolean =>
      geometria.trechos.some(
        (t) =>
          t.tipo !== 'aberta' &&
          x >= Math.min(t.a.x, t.b.x) - FACE &&
          x <= Math.max(t.a.x, t.b.x) + FACE &&
          y >= Math.min(t.a.y, t.b.y) - FACE &&
          y <= Math.max(t.a.y, t.b.y) + FACE,
      );
    const todos = pavimento.comodos.flatMap((c) => c.rets);
    const cantos: Vec2[] = [];
    for (const c of pavimento.comodos.filter((x) => ehAberto(x.uso))) {
      for (const r of c.rets) {
        for (const [x, y] of [
          [r.x0, r.y0],
          [r.x1, r.y0],
          [r.x1, r.y1],
          [r.x0, r.y1],
        ] as const) {
          if (sustenta(x, y) || noMiolo(todos, x, y) || cantos.some((q) => Math.hypot(q.x - x, q.y - y) < 0.4)) continue;
          cantos.push({ x, y });
        }
      }
    }
    for (const q of semIntermediarios(cantos)) {
      const coluna = makeColumn({ id: ctx.newId('col'), typeId: tipoPilar.id, levelId: o.levelId, at: mover(q), height: o.altura });
      aplicar({ type: 'addColumn', column: coluna });
      pilares.push(coluna.id);
    }
  }

  const guardaCorpos: string[] = [];
  if (o.guardaCorpoTipoId) {
    for (const t of geometria.trechos) {
      if (t.tipo !== 'aberta' || !t.entre.includes('exterior')) continue;
      const hospedeiro: HospedeiroManual = {
        tipo: 'manual',
        uso: 'varanda',
        caminho: [t.a, t.b].map((q) => ({ ...mover(q), dz: 0 })),
        fechado: false,
        ladoDeslocamento: 'esquerdo',
      };
      const guarda = makeGuardaCorpo({ id: ctx.newId('gc'), levelId: o.levelId, typeId: o.guardaCorpoTipoId, hospedeiro });
      aplicar({ type: 'addGuardaCorpo', guardaCorpo: guarda });
      guardaCorpos.push(guarda.id);
    }
  }

  return {
    ambientes,
    paredes: [...paredePorTrecho.values()].map((w) => w.id),
    lajeId: slab.id,
    contorno,
    pisos,
    forros,
    portas,
    janelas,
    pilares,
    guardaCorpos,
  };
}

/** Ponto cercado de construção pelos quatro lados: no meio da planta, onde um pilar solto atrapalha o uso. */
function noMiolo(rets: readonly Ret[], x: number, y: number): boolean {
  return [-1, 1].every((dx) => [-1, 1].every((dy) => rets.some((r) => x + dx * 0.02 > r.x0 && x + dx * 0.02 < r.x1 && y + dy * 0.02 > r.y0 && y + dy * 0.02 < r.y1)));
}

/** Viga de transição alinhada a um eixo: `fixo` é a coordenada perpendicular; `de` e `ate`, as pontas. */
interface Linha {
  readonly eixo: 'x' | 'y';
  readonly fixo: number;
  de: number;
  ate: number;
}

/** Junta os trechos colineares que se tocam: uma viga só, apoiada nas pontas. */
function linhasDe(trechos: readonly { a: { x: number; y: number }; b: { x: number; y: number } }[]): Linha[] {
  const soltas: Linha[] = trechos.map((t) => {
    const eixo = Math.abs(t.a.y - t.b.y) < 1e-6 ? 'x' : 'y';
    const outro = eixo === 'x' ? 'y' : 'x';
    return { eixo, fixo: t.a[outro], de: Math.min(t.a[eixo], t.b[eixo]), ate: Math.max(t.a[eixo], t.b[eixo]) };
  });
  soltas.sort((a, b) => a.eixo.localeCompare(b.eixo) || a.fixo - b.fixo || a.de - b.de);
  const juntas: Linha[] = [];
  for (const l of soltas) {
    const ultima = juntas[juntas.length - 1];
    if (ultima && ultima.eixo === l.eixo && Math.abs(ultima.fixo - l.fixo) < 0.05 && l.de <= ultima.ate + 0.05) ultima.ate = Math.max(ultima.ate, l.ate);
    else juntas.push({ ...l });
  }
  return juntas;
}

/** Parede de cima com pelo menos isto sem parede embaixo ganha viga de transição. */
const TRECHO_SEM_APOIO = 0.5;

/**
 * Vigas sob as paredes do superior que passam sobre sala ou área coberta aberta. O topo da viga fica na cota do piso
 * de cima. Ponta sem parede embaixo apoia em outra viga que a cruza ou segue até o contorno, onde um pilar a recebe:
 * nunca fica pilar solto no meio da varanda, da garagem ou da sala.
 */
export function vigasDeTransicao(
  ctx: ActionContext,
  sim: Project,
  commands: Command[],
  baixo: { levelId: string; altura: number; pavimento: PavimentoPlano; geometria: GeometriaPavimento; pilares: string[] },
  cima: { levelId: string; geometria: GeometriaPavimento },
  desloca: Vec2,
): string[] {
  const aplicar = (cmd: Command): void => {
    applyCommand(sim, cmd);
    commands.push(cmd);
  };
  const tipoViga = beamTypeMap(sim)['bt_conc_15x40'] ?? Object.values(beamTypeMap(sim))[0];
  const tipoPilar = columnTypeMap(sim)['ct_conc_30x30'] ?? Object.values(columnTypeMap(sim))[0];
  if (!tipoViga) return [];
  const mover = (q: { x: number; y: number }): Vec2 => ({ x: r4(q.x + desloca.x), y: r4(q.y + desloca.y) });
  const noTrecho = (q: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): boolean =>
    q.x >= Math.min(a.x, b.x) - 0.1 && q.x <= Math.max(a.x, b.x) + 0.1 && q.y >= Math.min(a.y, b.y) - 0.1 && q.y <= Math.max(a.y, b.y) + 0.1;
  const paredes = baixo.geometria.trechos.filter((t) => t.tipo !== 'aberta');
  const todos: Ret[] = baixo.pavimento.comodos.flatMap((c) => c.rets);
  const linhas = linhasDe(cima.geometria.trechos.filter((t) => t.tipo !== 'aberta' && metrosSemApoio(t, baixo.geometria.trechos) >= TRECHO_SEM_APOIO));
  const ponto = (l: Linha, v: number): { x: number; y: number } => (l.eixo === 'x' ? { x: v, y: l.fixo } : { x: l.fixo, y: v });
  const naParede = (q: { x: number; y: number }): boolean => paredes.some((p) => noTrecho(q, p.a, p.b));
  // Apoio em viga só vale no meio do vão dela: duas pontas que se encontram num canto não seguram nada.
  const emViga = (l: Linha, v: number): boolean =>
    linhas.some((o) => o.eixo !== l.eixo && Math.abs(o.fixo - v) < 0.05 && l.fixo > o.de + 0.2 && l.fixo < o.ate - 0.2);
  const cotas = (eixo: 'x' | 'y'): number[] => {
    const [p0, p1] = eixo === 'x' ? (['x0', 'x1'] as const) : (['y0', 'y1'] as const);
    return [...todos.flatMap((r) => [r[p0], r[p1]]), ...paredes.flatMap((p) => [p.a[eixo], p.b[eixo]]), ...linhas.filter((o) => o.eixo !== eixo).map((o) => o.fixo)];
  };
  const apoios: { x: number; y: number }[] = [];
  for (const l of linhas) {
    for (const lado of ['de', 'ate'] as const) {
      const sentido = lado === 'de' ? -1 : 1;
      const adiante = [l[lado], ...cotas(l.eixo).filter((v) => (v - l[lado]) * sentido > 0.05).sort((a, b) => (a - b) * sentido)];
      for (const v of adiante) {
        const q = ponto(l, v);
        l[lado] = v;
        if (naParede(q) || emViga(l, v)) break;
        if (!noMiolo(todos, q.x, q.y)) {
          apoios.push(q);
          break;
        }
      }
    }
  }
  const vigas: string[] = [];
  for (const l of linhas) {
    const viga = makeBeam({ id: ctx.newId('b'), typeId: tipoViga.id, levelId: cima.levelId, a: mover(ponto(l, l.de)), b: mover(ponto(l, l.ate)) });
    aplicar({ type: 'addBeam', beam: viga });
    vigas.push(viga.id);
  }
  for (const q of apoios) {
    if (!tipoPilar) break;
    const at = mover(q);
    const jaTem = baixo.pilares.some((id) => {
      const col = sim.elements[id] as { at?: Vec2 } | undefined;
      return col?.at !== undefined && Math.hypot(col.at.x - at.x, col.at.y - at.y) < 0.4;
    });
    if (jaTem) continue;
    const coluna = makeColumn({ id: ctx.newId('col'), typeId: tipoPilar.id, levelId: baixo.levelId, at, height: baixo.altura });
    aplicar({ type: 'addColumn', column: coluna });
    baixo.pilares.push(coluna.id);
  }
  return vigas;
}

const MATERIAL_DESTAQUE = 'mat_madeira';

/** Revestimento de destaque no volume da entrada (o pano da porta, na largura da sala), para a fachada não ficar lisa. */
export function destacarEntrada(
  sim: Project,
  commands: Command[],
  pavimentos: readonly { levelId: string; geometria: GeometriaPavimento; comodos: PavimentoPlano['comodos'] }[],
  desloca: Vec2,
): void {
  if (!sim.materials[MATERIAL_DESTAQUE]) return;
  const porta = pavimentos[0]?.geometria.portas.find((d) => d.tipo === 'entrada' && d.destino === 'sala');
  if (!porta) return;
  const deitada = Math.abs(porta.trecho.a.y - porta.trecho.b.y) < 1e-6;
  const [linha, eixo] = deitada ? (['y', 'x'] as const) : (['x', 'y'] as const);
  const fixo = porta.trecho.a[linha];
  const meioDaPorta = { x: porta.trecho.a.x, y: porta.trecho.a.y };
  meioDaPorta[eixo] += porta.posicao;
  const sala = pavimentos[0]!.comodos.find((c) => c.chave === 'sala');
  const naSala = (d: number): boolean => {
    const q = { ...meioDaPorta, [linha]: fixo + d * 0.3 };
    return sala?.rets.some((r) => q.x > r.x0 && q.x < r.x1 && q.y > r.y0 && q.y < r.y1) === true;
  };
  // Sentido para fora ao longo do eixo perpendicular ao pano.
  const fora = naSala(1) ? -1 : 1;
  const [de, ate] = deitada ? (['x0', 'x1'] as const) : (['y0', 'y1'] as const);
  const daSala = { de: Math.min(...(sala?.rets ?? []).map((r) => r[de])), ate: Math.max(...(sala?.rets ?? []).map((r) => r[ate])) };
  for (const pav of pavimentos) {
    const trechos = pav.geometria.trechos.filter((t) => {
      if (t.tipo !== 'externa' || Math.abs(t.a[linha] - fixo) > 0.05 || Math.abs(t.b[linha] - fixo) > 0.05) return false;
      const centro = (t.a[eixo] + t.b[eixo]) / 2;
      if (centro < daSala.de || centro > daSala.ate) return false;
      const q = { x: (t.a.x + t.b.x) / 2, y: (t.a.y + t.b.y) / 2 };
      q[linha] += fora * 0.3;
      return !pav.comodos.some((c) => !ehAberto(c.uso) && c.rets.some((r) => q.x > r.x0 && q.x < r.x1 && q.y > r.y0 && q.y < r.y1));
    });
    for (const parede of Object.values(sim.elements)) {
      if (parede.kind !== 'wall' || parede.levelId !== pav.levelId) continue;
      if (Math.abs(parede.a[linha] - fixo - desloca[linha]) > 0.05 || Math.abs(parede.b[linha] - fixo - desloca[linha]) > 0.05) continue;
      const meio = (parede.a[eixo] + parede.b[eixo]) / 2 - desloca[eixo];
      if (!trechos.some((t) => meio > Math.min(t.a[eixo], t.b[eixo]) && meio < Math.max(t.a[eixo], t.b[eixo]))) continue;
      // A face externa fica à esquerda de a→b, salvo parede invertida.
      const esquerda = deitada ? Math.sign(parede.b.x - parede.a.x) * fora : -Math.sign(parede.b.y - parede.a.y) * fora;
      const externa = (esquerda > 0) !== (parede.flipped === true);
      const cmd: Command = { type: 'setFacePaint', elementId: parede.id, entry: { face: externa ? 'sideExt' : 'sideInt', layer: 'all', materialId: MATERIAL_DESTAQUE } };
      applyCommand(sim, cmd);
      commands.push(cmd);
    }
  }
}
