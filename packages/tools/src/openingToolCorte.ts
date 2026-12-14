import { closestOnSegment, pointInMulti, type MultiPolygon, type Vec2 } from '@hestia/geom';
import { frameOfWall } from '@hestia/engine';
import type { SectionResult } from '@hestia/engine';
import {
  isWall,
  openingTypeById,
  paredeAceitaEsquadria,
  wallBaseElevation,
  type Id,
  type Project,
  type Wall,
} from '@hestia/model';
import { offsetNaParede, planoDaVista, tDaParede, type PlanoCorte } from './mapeamentoCorte.ts';
import type { PosicaoEsquadriaNaParede } from './openingTool3d.ts';
import { clampOpeningCenter } from './openingPlacement.ts';
import { t as translate, type Lang } from './i18n.ts';
import type { PointerInfo, PreviewItem, SectionToolContext, ToolEnv } from './types.ts';

/**
 * Porta e janela no CORTE e na ELEVAÇÃO. A parede é a apontada (vista de frente ou cortada) e a posição ao longo dela
 * sai do mapeamento único da vista (`offsetNaParede`), com as mesmas regras da planta (capturas, folga da quina,
 * sobreposição e perpendiculares) emprestadas pela ferramenta. A prévia é exatamente o vão que o clique grava; depois de
 * inserida, as alças de peitoril/verga da vista continuam ajustando a altura.
 */

/** O que a ferramenta Porta/Janela empresta ao traço no corte. */
export interface DonoEsquadriaCorte {
  readonly env: ToolEnv;
  lang(): Lang;
  tipo(): 'door' | 'window';
  typeId(): Id;
  /** Intenção corrente (dobradiça e sentido) para o lado da vista. */
  intencao(): { flipHand: boolean; flipFacing: boolean };
  /** Posição na parede com as mesmas regras da planta. */
  posicao(paredeId: Id, centro: number, nivelId: Id, tolM: number): PosicaoEsquadriaNaParede | null;
  /** Grava a esquadria (a mesma transação de um passo da planta). */
  colocar(paredeId: Id, offset: number, intencao: { flipHand: boolean; flipFacing: boolean }): void;
  dizer(mensagem: string): void;
}

interface DonoDaVista {
  plano: PlanoCorte;
  result: SectionResult;
  project: Project;
}

/** Dono de um item visível do corte, na ordem da oclusão (corte, vão, além). */
type DonoItem = { wallId: Id } | { outro: Id } | null;

function distanciaABorda(p: Vec2, polys: MultiPolygon): number {
  let best = Infinity;
  for (const poly of polys) for (const ring of poly) for (let i = 0; i < ring.length; i++) {
    const c = closestOnSegment(p, ring[i]!, ring[(i + 1) % ring.length]!);
    best = Math.min(best, Math.hypot(p.x - c.x, p.y - c.y));
  }
  return best;
}

const origemEhParede = (o: { wallId?: Id }): Id | null => o.wallId ?? null;

/**
 * Parede dona do ponto `(t, z)` no resultado, respeitando a oclusão: corte na frente do vão, vão na frente do além.
 * Null quando o que está na frente não é parede (abertura, pilar, viga, móvel...) ou quando o ponto está no vazio.
 */
export function paredeSobPontoDoCorte(result: SectionResult, point: Vec2, tolerance = 0): Id | null {
  type Item = { depth: number; rank: number; polys: MultiPolygon; owner: DonoItem; ordem: number };
  const itens: Item[] = [];
  for (const r of result.cut) {
    if (r.parts?.length) {
      for (const part of r.parts) {
        const w = origemEhParede(part.origin);
        itens.push({ depth: 0, rank: 0, polys: part.polygons, owner: w ? { wallId: w } : { outro: part.origin.columnId ?? part.origin.beamId ?? 'outro' }, ordem: itens.length });
      }
    } else {
      const w = r.sources.map(origemEhParede).find((x): x is Id => x !== null) ?? null;
      itens.push({ depth: 0, rank: 0, polys: r.polygons, owner: w ? { wallId: w } : null, ordem: itens.length });
    }
  }
  for (const o of result.openings) itens.push({ depth: o.depth, rank: 1, polys: o.polygons, owner: null, ordem: itens.length });
  for (const b of result.beyond) {
    const w = origemEhParede(b);
    itens.push({ depth: b.depth, rank: 2, polys: b.polygons, owner: w ? { wallId: w } : { outro: b.columnId ?? b.beamId ?? 'outro' }, ordem: itens.length });
  }
  itens.sort((a, b) => a.depth - b.depth || a.rank - b.rank || a.ordem - b.ordem);
  for (const it of itens) if (pointInMulti(point, it.polys)) return it.owner && 'wallId' in it.owner ? it.owner.wallId : null;
  if (tolerance <= 0) return null;
  for (const it of itens) if (distanciaABorda(point, it.polys) <= tolerance) return it.owner && 'wallId' in it.owner ? it.owner.wallId : null;
  return null;
}

const tracoDoVao = (t0: number, z0: number, t1: number, z1: number, invalido: boolean): PreviewItem => ({
  kind: 'polygon',
  ring: [{ x: t0, y: z0 }, { x: t1, y: z0 }, { x: t1, y: z1 }, { x: t0, y: z1 }],
  dashed: invalido,
  ...(invalido ? { tone: 'invalid' as const } : {}),
});

export class TracoEsquadriaCorte {
  private atual: { paredeId: Id; offset: number; nivelId: Id; intencao: { flipHand: boolean; flipFacing: boolean } } | null = null;
  private itens: PreviewItem[] = [];
  private recusada = false;

  constructor(private readonly dono: DonoEsquadriaCorte) {}

  previa(): PreviewItem[] {
    return this.itens;
  }

  bloqueado(): boolean {
    return this.recusada;
  }

  emAndamento(): boolean {
    return this.atual !== null;
  }

  reiniciar(): void {
    this.atual = null;
    this.itens = [];
    this.recusada = false;
  }

  private contexto(): DonoDaVista | null {
    const sec: SectionToolContext | null = this.dono.env.section?.() ?? null;
    if (!sec) return null;
    const project = this.dono.env.project();
    const view = project.views.find((v) => v.id === sec.id);
    const linha = sec.line ?? (view ? { a: view.a, b: view.b, depth: view.depth } : null);
    const plano = linha ? planoDaVista(linha) : null;
    if (!plano) return null;
    return { plano, result: sec.result(), project };
  }

  private parede(project: Project, paredeId: Id): Wall | null {
    const w = project.elements[paredeId];
    return isWall(w) ? w : null;
  }

  /** Prévia sob o cursor: parede apontada -> posição no eixo -> vão bruto na vista. */
  mover(p: PointerInfo): void {
    const env = this.dono.env;
    const lang = this.dono.lang();
    this.itens = [];
    this.atual = null;
    this.recusada = false;
    const ctx = this.contexto();
    if (!ctx) return;
    const rotulo = translate(lang, this.dono.tipo() === 'door' ? 'tl_tool_door' : 'tl_tool_window');
    const tol = Math.max(0.02, 4 * env.metersPerPixel());
    const paredeId = paredeSobPontoDoCorte(ctx.result, p.raw, tol);
    if (!paredeId) {
      this.dono.dizer(translate(lang, 'tl_hint_opening', { label: rotulo }));
      return;
    }
    const wall = this.parede(ctx.project, paredeId);
    if (!wall) return;
    if (!paredeAceitaEsquadria(wall)) {
      this.recusada = true;
      this.dono.dizer(translate(lang, 'tl_msg_opening_curved_tilted'));
      return;
    }
    const frame = frameOfWall(ctx.project, paredeId);
    const tipo = openingTypeById(ctx.project, this.dono.typeId());
    if (!frame || !tipo) return;
    const centro = offsetNaParede(ctx.plano, frame, p.raw.x);
    const pos = this.dono.posicao(paredeId, centro, wall.levelId, tol);
    if (!pos) return;
    const invalido = pos.offset === null;
    const offset = pos.offset ?? clampOpeningCenter(pos.alinhado, pos.largura, pos.comprimento, centro);
    const intencao = this.dono.intencao();
    const t0 = tDaParede(ctx.plano, frame, offset - pos.largura / 2);
    const t1 = tDaParede(ctx.plano, frame, offset + pos.largura / 2);
    const base = wallBaseElevation(ctx.project, wall);
    const options = env.options();
    const peitoril = options.openingSillOverride ?? tipo.sill;
    const z0 = base + peitoril;
    const z1 = z0 + tipo.height;
    this.itens.push(tracoDoVao(t0, z0, t1, z1, invalido));
    this.itens.push({ kind: 'label', at: { x: (t0 + t1) / 2, y: (z0 + z1) / 2 }, text: tipo.name });
    this.itens.push({ kind: 'highlight', ids: [paredeId] });
    if (invalido) {
      this.dono.dizer(translate(lang, 'tl_msg_no_free_space'));
      return;
    }
    this.atual = { paredeId, offset, nivelId: wall.levelId, intencao };
    this.dono.dizer(translate(lang, 'tl_hint_opening', { label: rotulo }));
  }

  /** Clique no corte: grava exatamente a posição que a prévia mostrou. */
  clique(p: PointerInfo): void {
    this.mover(p);
    const atual = this.atual;
    if (!atual) return;
    this.atual = null;
    this.itens = [];
    this.dono.colocar(atual.paredeId, atual.offset, atual.intencao);
  }

  /** Distância digitada (centro do vão, em metros): passa pelas mesmas validações e grava como um clique. */
  digitar(valorM: number): boolean {
    const atual = this.atual;
    if (!atual) return false;
    const pos = this.dono.posicao(atual.paredeId, valorM, atual.nivelId, Math.max(0.02, 4 * this.dono.env.metersPerPixel()));
    if (!pos || pos.offset === null) {
      this.dono.dizer(translate(this.dono.lang(), 'tl_msg_opening_position'));
      return false;
    }
    this.atual = null;
    this.itens = [];
    this.dono.colocar(atual.paredeId, pos.offset, atual.intencao);
    return true;
  }
}
