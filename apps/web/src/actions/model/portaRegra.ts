/**
 * Ação `porta.posicionar`: posiciona uma porta por intenção arquitetônica (alinhamento, boneca de canto, lado de
 * abertura por ambiente e dobradiça na parede próxima), calculando `offset`, `flipHand` e `flipFacing` sobre a
 * geometria real das paredes e ambientes resolvidos.
 */

import { ActionError, type ActionDef, type ActionResult, type JsonValue, type ParamSchema } from '@hestia/action-api';
import { resolveRooms } from '@hestia/engine';
import { pointInPolygon, type Polygon, type Vec2 } from '@hestia/geom';
import {
  formatQuantity,
  isOpening,
  isWall,
  openingType,
  openingTypeById,
  openingsOfWall,
  unitSymbol,
  unitsOf,
  wallLength,
  wallType,
  wallThicknessOf,
  wallsOnLevel,
  type Opening,
  type OpeningType,
  type Project,
  type Wall,
} from '@hestia/model';
import { lerProjeto, texto, textoOpcional, numeroOpcional } from './common.ts';

export type AlinhamentoPorta = 'inicio' | 'fim' | 'centro' | 'alinhada';
export type AbrirParaPorta = 'esquerda' | 'direita' | 'ambiente';
export type DobradicaPorta = 'inicio' | 'fim' | 'parede_proxima';

export interface RegraPortaOpcoes {
  readonly alinhamento?: AlinhamentoPorta;
  readonly afastamento?: number;
  readonly referenciaId?: string;
  readonly abrirPara?: AbrirParaPorta;
  readonly ambienteId?: string;
  readonly dobradica?: DobradicaPorta;
  readonly mark?: string;
  readonly openingId: string;
}

export interface ObstrucaoParede {
  readonly de: number;
  readonly ate: number;
  readonly lado: 1 | -1 | 0;
}

export interface TrechoLivreParede {
  readonly sMin: number;
  readonly sMax: number;
}

export interface PosicaoPortaResolvida {
  readonly opening: Opening;
  readonly folgaInicio: number;
  readonly folgaFim: number;
}

const BONECA_PADRAO = 0.15;
const EPS = 1e-6;
const SONDA_AMBIENTE = 0.2;
const FOLGA_ENTRE_VAOS = 0.02;

const ALINHAMENTOS: readonly AlinhamentoPorta[] = ['inicio', 'fim', 'centro', 'alinhada'];
const LADOS_ABERTURA: readonly AbrirParaPorta[] = ['esquerda', 'direita', 'ambiente'];
const DOBRADICAS: readonly DobradicaPorta[] = ['inicio', 'fim', 'parede_proxima'];

const PARAMS: ParamSchema = {
  type: 'object',
  properties: {
    hostId: { type: 'string', minLength: 1, description: { pt: 'Id da parede hospedeira.', en: 'Host wall id.' } },
    typeId: { type: 'string', minLength: 1, description: { pt: 'Tipo de porta; ausente = padrão do projeto.', en: 'Door type; absent = project default.' } },
    alinhamento: {
      type: 'string',
      enum: [...ALINHAMENTOS],
      description: {
        pt: 'Posição ao longo da parede livre: "inicio" (junto a `a`), "fim" (junto a `b`), "centro" ou "alinhada" a outra abertura.',
        en: 'Alignment along the clear wall span: "inicio", "fim", "centro" or "alinhada".',
      },
    },
    afastamento: {
      type: 'number',
      minimum: 0,
      maximum: 50,
      description: {
        pt: 'Boneca livre (m) medida da face interna da parede perpendicular até a borda do vão (padrão 0,15 m).',
        en: 'Corner jamb clearance (m) from perpendicular wall inner face to opening edge (default 0.15 m).',
      },
    },
    referenciaId: {
      type: 'string',
      minLength: 1,
      description: { pt: 'Id da abertura de referência quando alinhamento="alinhada".', en: 'Reference opening id when alinhamento="alinhada".' },
    },
    abrirPara: {
      type: 'string',
      enum: [...LADOS_ABERTURA],
      description: {
        pt: 'Para que lado a folha gira: "esquerda" (+normal), "direita" (-normal) ou "ambiente" (para dentro de ambienteId).',
        en: 'Swing side: "esquerda", "direita" or "ambiente".',
      },
    },
    ambienteId: {
      type: 'string',
      minLength: 1,
      description: { pt: 'Ambiente de destino (obrigatório quando abrirPara="ambiente" ou para escolher o trecho adjacente).', en: 'Target room id.' },
    },
    dobradica: {
      type: 'string',
      enum: [...DOBRADICAS],
      description: {
        pt: 'Posição da dobradiça: "inicio", "fim" ou "parede_proxima" (padrão: encosta na parede perpendicular mais próxima).',
        en: 'Hinge side: "inicio", "fim" or "parede_proxima" (default: nearest perpendicular wall).',
      },
    },
    mark: { type: 'string', maxLength: 200 },
  },
  required: ['hostId'],
  additionalProperties: false,
};

/** Mesma geometria de obstrução de `geometriaPortas.ts`: faixas ocupadas por paredes perpendiculares ao longo do eixo. */
function obstrucoesDaParede(p: Project, w: Wall): { obs: ObstrucaoParede[]; L: number; u: Vec2; n: Vec2; esp: number } {
  const L = wallLength(w);
  const u = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L };
  const n = { x: -u.y, y: u.x };
  const esp = wallThicknessOf(wallType(p, w));
  const tol = esp / 2 + 0.03;
  const obs: ObstrucaoParede[] = [];
  for (const v of wallsOnLevel(p, w.levelId)) {
    if (v.id === w.id || Math.abs(v.sag ?? 0) > 1e-3) continue;
    const Lv = wallLength(v);
    if (Lv < 1e-6) continue;
    const uv = { x: (v.b.x - v.a.x) / Lv, y: (v.b.y - v.a.y) / Lv };
    const seno = Math.abs(u.x * uv.y - u.y * uv.x);
    if (seno < 0.5) continue;
    const pa = { x: v.a.x - w.a.x, y: v.a.y - w.a.y };
    const pb = { x: v.b.x - w.a.x, y: v.b.y - w.a.y };
    const da = pa.x * n.x + pa.y * n.y;
    const db = pb.x * n.x + pb.y * n.y;
    const ta = pa.x * u.x + pa.y * u.y;
    const tb = pb.x * u.x + pb.y * u.y;
    const espV = wallThicknessOf(wallType(p, v));
    const meia = espV / (2 * seno);
    const push = (t: number, lado: 1 | -1 | 0): void => {
      if (t < -espV || t > L + espV) return;
      obs.push({ de: t - meia, ate: t + meia, lado });
    };
    const ladoDe = (d: number): 1 | -1 | 0 => (d > tol ? 1 : d < -tol ? -1 : 0);
    const naA = Math.abs(da) <= tol;
    const naB = Math.abs(db) <= tol;
    if (naA && !naB) push(ta, ladoDe(db));
    else if (naB && !naA) push(tb, ladoDe(da));
    else if (!naA && !naB && da * db < 0) push(ta + ((tb - ta) * da) / (da - db), 0);
  }
  for (const ponta of [0, L]) {
    if (!obs.some((o) => ponta >= o.de - 0.15 && ponta <= o.ate + 0.15)) {
      obs.push({ de: ponta, ate: ponta, lado: 0 });
    }
  }
  return { obs, L, u, n, esp };
}

function trechosLivres(obs: readonly ObstrucaoParede[], L: number): TrechoLivreParede[] {
  const bloqueios = obs
    .map((o) => ({ de: Math.max(0, o.de), ate: Math.min(L, o.ate) }))
    .filter((o) => o.ate > o.de + 1e-9)
    .sort((a, b) => a.de - b.de);
  const mesclados: Array<{ de: number; ate: number }> = [];
  for (const b of bloqueios) {
    const ult = mesclados[mesclados.length - 1];
    if (ult && b.de <= ult.ate + 1e-6) ult.ate = Math.max(ult.ate, b.ate);
    else mesclados.push({ ...b });
  }
  const livres: TrechoLivreParede[] = [];
  let cursor = 0;
  for (const b of mesclados) {
    if (b.de > cursor + 1e-4) livres.push({ sMin: cursor, sMax: b.de });
    cursor = Math.max(cursor, b.ate);
  }
  if (L > cursor + 1e-4) livres.push({ sMin: cursor, sMax: L });
  return livres.length > 0 ? livres : [{ sMin: 0, sMax: L }];
}

function centroAbertura(p: Project, ab: Opening): Vec2 | null {
  const w = p.elements[ab.hostId];
  if (!isWall(w)) return null;
  const L = wallLength(w);
  if (L < 1e-6) return null;
  const u = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L };
  return { x: w.a.x + u.x * ab.offset, y: w.a.y + u.y * ab.offset };
}

function poligonoAmbiente(p: Project, levelId: string, ambienteId: string): Polygon {
  const sala = resolveRooms(p, levelId).find((r) => r.roomId === ambienteId);
  if (!sala) throw new ActionError('not_found', `ambiente inexistente neste nível: "${ambienteId}"`, { ambienteId });
  if (!sala.polygon || sala.problem !== null) {
    throw new ActionError('invalid_params', `o ambiente "${sala.name}" não tem circuito fechado (${sala.problem ?? 'sem contorno'})`, { ambienteId });
  }
  return sala.polygon;
}

function tocaAmbiente(a: Vec2, u: Vec2, n: Vec2, esp: number, s: number, poly: Polygon): { esq: boolean; dir: boolean } {
  const d = esp / 2 + SONDA_AMBIENTE;
  const cx = a.x + u.x * s;
  const cy = a.y + u.y * s;
  return {
    esq: pointInPolygon({ x: cx + n.x * d, y: cy + n.y * d }, poly),
    dir: pointInPolygon({ x: cx - n.x * d, y: cy - n.y * d }, poly),
  };
}

function enumDe<T extends string>(valor: JsonValue | undefined, campo: string, aceitos: readonly T[], padrao: T): T {
  if (valor === undefined) return padrao;
  const s = texto(valor, campo);
  if (!(aceitos as readonly string[]).includes(s)) {
    throw new ActionError('invalid_params', `"${campo}" inválido: "${s}"`, { [campo]: s, aceitos: [...aceitos] });
  }
  return s as T;
}

/** Resolve offset, flipFacing e flipHand de uma porta sobre `host` respeitando paredes de canto, ambiente e vãos vizinhos. */
export function resolverPosicaoPorta(
  p: Project,
  host: Wall,
  tipo: OpeningType,
  opts: RegraPortaOpcoes,
): PosicaoPortaResolvida {
  if (tipo.kind !== 'door') {
    throw new ActionError('invalid_params', `o tipo "${tipo.id}" não é uma porta`, { typeId: tipo.id });
  }
  if (Math.abs(host.sag ?? 0) > 1e-3) {
    throw new ActionError('invalid_params', `a parede "${host.id}" precisa ser reta e plana para posicionar porta por regra`, { hostId: host.id });
  }

  const alinhamento = opts.alinhamento ?? 'inicio';
  const afastamento = opts.afastamento ?? BONECA_PADRAO;
  if (!(afastamento >= 0)) throw new ActionError('invalid_params', '"afastamento" não pode ser negativo');

  const { obs, L, u, n, esp } = obstrucoesDaParede(p, host);
  const unidades = unitsOf(p);
  let candidatos = trechosLivres(obs, L).filter((t) => t.sMax - t.sMin + EPS >= tipo.width);
  const polyAmb = opts.ambienteId ? poligonoAmbiente(p, host.levelId, opts.ambienteId) : null;
  if (polyAmb) {
    candidatos = candidatos.filter((t) => {
      const meio = (t.sMin + t.sMax) / 2;
      const lado = tocaAmbiente(host.a, u, n, esp, meio, polyAmb);
      return lado.esq || lado.dir;
    });
    if (candidatos.length === 0) {
      throw new ActionError('invalid_params', `o ambiente "${opts.ambienteId}" não encosta num trecho livre da parede "${host.id}"`, {
        hostId: host.id,
        ambienteId: opts.ambienteId!,
      });
    }
  }
  if (candidatos.length === 0) {
    throw new ActionError('invalid_params', `nenhum trecho livre da parede "${host.id}" comporta a porta de ${formatQuantity(unidades, 'length', tipo.width)}`, {
      hostId: host.id,
      width: tipo.width,
      wallLength: L,
    });
  }

  let span: TrechoLivreParede;
  let offset: number;
  if (alinhamento === 'alinhada') {
    if (!opts.referenciaId) {
      throw new ActionError('invalid_params', 'informe "referenciaId" quando alinhamento="alinhada"');
    }
    const ref = p.elements[opts.referenciaId];
    if (!isOpening(ref)) {
      throw new ActionError('not_found', `abertura de referência inexistente: "${opts.referenciaId}"`, { referenciaId: opts.referenciaId });
    }
    const refC = centroAbertura(p, ref);
    if (!refC) throw new ActionError('invalid_params', `a abertura de referência "${opts.referenciaId}" não tem parede válida`);
    offset = (refC.x - host.a.x) * u.x + (refC.y - host.a.y) * u.y;
    const achado = candidatos.find((t) => offset - tipo.width / 2 >= t.sMin - EPS && offset + tipo.width / 2 <= t.sMax + EPS);
    if (!achado) {
      throw new ActionError('invalid_params', `o alinhamento com "${opts.referenciaId}" (offset ${formatQuantity(unidades, 'length', offset)}) sai do trecho livre da parede "${host.id}"`, {
        hostId: host.id,
        offset,
      });
    }
    span = achado;
  } else if (alinhamento === 'fim') {
    span = candidatos[candidatos.length - 1]!;
    offset = span.sMax - afastamento - tipo.width / 2;
  } else if (alinhamento === 'centro') {
    span = candidatos.reduce((melhor, t) => (t.sMax - t.sMin > melhor.sMax - melhor.sMin ? t : melhor), candidatos[0]!);
    offset = (span.sMin + span.sMax) / 2;
  } else {
    span = candidatos[0]!;
    offset = span.sMin + afastamento + tipo.width / 2;
  }

  const ini = offset - tipo.width / 2;
  const fim = offset + tipo.width / 2;
  if (ini < span.sMin - EPS || fim > span.sMax + EPS || ini < -EPS || fim > L + EPS) {
    throw new ActionError(
      'invalid_params',
      `a porta (${formatQuantity(unidades, 'length', tipo.width)}) com afastamento ${formatQuantity(unidades, 'length', afastamento)} não cabe no trecho [${formatQuantity(unidades, 'length', span.sMin, { withUnit: false })}, ${formatQuantity(unidades, 'length', span.sMax, { withUnit: false })}] ${unitSymbol(unidades, 'length')} de "${host.id}"`,
      { hostId: host.id, offset, sMin: span.sMin, sMax: span.sMax },
    );
  }

  for (const outra of openingsOfWall(p, host.id)) {
    const wOutra = openingType(p, outra).width;
    const lo = outra.offset - wOutra / 2 - FOLGA_ENTRE_VAOS;
    const hi = outra.offset + wOutra / 2 + FOLGA_ENTRE_VAOS;
    if (Math.min(fim, hi) > Math.max(ini, lo) + EPS) {
      throw new ActionError('invalid_params', `a porta cruza a abertura existente "${outra.id}" na parede "${host.id}"`, {
        hostId: host.id,
        conflitoId: outra.id,
      });
    }
  }

  const abrirPara = opts.abrirPara ?? (polyAmb ? 'ambiente' : 'esquerda');
  let flipFacing: boolean;
  if (abrirPara === 'esquerda') flipFacing = false;
  else if (abrirPara === 'direita') flipFacing = true;
  else {
    if (!polyAmb) throw new ActionError('invalid_params', 'informe "ambienteId" quando abrirPara="ambiente"');
    const lado = tocaAmbiente(host.a, u, n, esp, offset, polyAmb);
    if (lado.esq && !lado.dir) flipFacing = false;
    else if (lado.dir && !lado.esq) flipFacing = true;
    else if (lado.esq && lado.dir) flipFacing = false;
    else {
      throw new ActionError('invalid_params', `o ambiente "${opts.ambienteId}" não está em nenhum lado da porta na parede "${host.id}"`, {
        hostId: host.id,
        ambienteId: opts.ambienteId!,
      });
    }
  }

  const dobradica = opts.dobradica ?? 'parede_proxima';
  const ladoSwing: 1 | -1 = flipFacing ? -1 : 1;
  let folgaInicio = Math.max(0, ini - span.sMin);
  let folgaFim = Math.max(0, span.sMax - fim);
  for (const o of obs) {
    if (o.lado !== 0 && o.lado !== ladoSwing) continue;
    const centroObs = (o.de + o.ate) / 2;
    if (centroObs <= offset) folgaInicio = Math.min(folgaInicio, Math.max(0, ini - o.ate));
    else folgaFim = Math.min(folgaFim, Math.max(0, o.de - fim));
  }

  const flipHand = dobradica === 'inicio' ? false : dobradica === 'fim' ? true : folgaFim + 1e-4 < folgaInicio;

  const opening: Opening = {
    id: opts.openingId,
    kind: 'door',
    typeId: tipo.id,
    hostId: host.id,
    offset,
    flipHand,
    flipFacing,
    sillOverride: null,
    mark: opts.mark ?? '',
  };
  return { opening, folgaInicio, folgaFim };
}

function posicionarPorta(ctx: Parameters<ActionDef['run']>[0], params: Readonly<Record<string, JsonValue>>): ActionResult {
  const p = lerProjeto(ctx);
  const hostId = texto(params.hostId, 'hostId');
  const host = p.elements[hostId];
  if (!isWall(host)) throw new ActionError('not_found', `parede hospedeira inexistente: "${hostId}"`, { hostId });

  const typeId = textoOpcional(params.typeId, 'typeId') ?? p.defaults.doorTypeId;
  const tipo = openingTypeById(p, typeId);
  if (!tipo) throw new ActionError('not_found', `tipo de porta inexistente: "${typeId}"`, { typeId });

  const ambienteId = textoOpcional(params.ambienteId, 'ambienteId');
  const alinhamento = enumDe(params.alinhamento, 'alinhamento', ALINHAMENTOS, 'inicio');
  const abrirPara = enumDe(params.abrirPara, 'abrirPara', LADOS_ABERTURA, ambienteId ? 'ambiente' : 'esquerda');
  const dobradica = enumDe(params.dobradica, 'dobradica', DOBRADICAS, 'parede_proxima');

  const res = resolverPosicaoPorta(p, host, tipo, {
    openingId: ctx.newId('o'),
    alinhamento,
    afastamento: numeroOpcional(params.afastamento, 'afastamento'),
    referenciaId: textoOpcional(params.referenciaId, 'referenciaId'),
    abrirPara,
    ambienteId,
    dobradica,
    mark: textoOpcional(params.mark, 'mark'),
  });

  return {
    commands: [{ type: 'addOpening', opening: res.opening }],
    result: {
      id: res.opening.id,
      hostId: host.id,
      offset: res.opening.offset,
      flipHand: res.opening.flipHand,
      flipFacing: res.opening.flipFacing,
      folgaInicio: res.folgaInicio,
      folgaFim: res.folgaFim,
    },
  };
}

/** Ação de posicionamento de porta por regra arquitetônica. */
export const positionedDoorActions: readonly ActionDef[] = [
  {
    id: 'porta.posicionar',
    group: 'model',
    title: { pt: 'Posicionar porta por regra', en: 'Place door by rule' },
    description: {
      pt: 'Coloca uma porta respeitando afastamento do canto (boneca), alinhamento (inicio, fim, centro ou alinhada a outra abertura), lado de abertura para o ambiente e dobradiça na parede mais próxima.',
      en: 'Places a door using corner jamb clearance, span alignment, room-facing swing and hinge toward the nearest corner wall.',
    },
    params: PARAMS,
    headless: true,
    mutates: true,
    run: posicionarPorta,
  },
];
