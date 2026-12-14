import { frameOfWall, openingGeometry, pointAt, toLocal, type WallFrame } from '@hestia/engine';
import {
  isWall, openingTypeById, paredeAceitaEsquadria, wallBaseElevation,
  type Id, type Opening, type Project, type Wall,
} from '@hestia/model';
import { paredeSobPonteiro3d } from './calculadorPosicao3d.ts';
import { t as translate, type Lang } from './i18n.ts';
import { anchorCenter, clampOpeningCenter, sideWithHysteresis } from './openingPlacement.ts';
import { ServicoSnap3D } from './servicoSnap3d.ts';
import { toleranciaDaCaptura3d } from './snapPlano3d.ts';
import type { PointerInfo, SegmentoPrevia3D, ToolEnv } from './types.ts';

/*
 * Porta e janela na vista 3D (onda 2), tiradas de `openingTool.ts` sem mudar o comportamento da planta: hospedagem pela
 * parede apontada, posição pelas MESMAS regras da planta (capturas, folga da quina, sobreposição de esquadrias e
 * perpendiculares) e um só cálculo da base comum por evento, usado igual na prévia e no clique.
 *
 * A esquadria é sempre hospedada na parede do raio: o nível e o z vêm dela, nunca do nível ativo (`quadroZ.ts`). O lado
 * da face apontada define o sentido de abertura (`flipFacing`), como o lado do cursor na planta.
 */

/** Resultado das regras da planta para um centro de cursor na parede. */
export interface PosicaoEsquadriaNaParede {
  /** Largura do tipo (m). */
  largura: number;
  /** Comprimento do eixo da hospedeira (m). */
  comprimento: number;
  /** Centro validado; null = posição ocupada ou fora da parede (o clique não grava). */
  offset: number | null;
  /** Centro já capturado, antes da validação (para a prévia inválida caber na parede). */
  alinhado: number;
  /** Dica da captura ("meio do vão", "início da parede"...), ou null. */
  nota: string | null;
}

/** O que o traço 3D empresta da ferramenta Porta/Janela (mesmas capturas e mesma transação da planta). */
export interface DonoEsquadria3d {
  readonly env: ToolEnv;
  lang(): Lang;
  /** Tipo da ferramenta: porta ou janela. */
  tipo(): 'door' | 'window';
  typeId(): Id;
  /** Intenção corrente (barra + toggles de Espaço/Tab) para o lado da face apontada. */
  intencao(lado: 1 | -1): { flipHand: boolean; flipFacing: boolean };
  /** Posição na parede com as mesmas regras da planta (capturas, folga, sobreposição, perpendiculares). */
  posicao(paredeId: Id, centro: number, nivelId: Id, tolM: number): PosicaoEsquadriaNaParede | null;
  /** Grava a esquadria (a mesma transação de um passo da planta). */
  colocar(paredeId: Id, offset: number, intencao: { flipHand: boolean; flipFacing: boolean }): void;
  /** Mensagem da barra de status. */
  dizer(mensagem: string): void;
}

const ROTULO: Record<'door' | 'window', 'tl_tool_door' | 'tl_tool_window'> = { door: 'tl_tool_door', window: 'tl_tool_window' };

export class TracoEsquadria3d {
  /** Base comum do 3D: ponto no plano da face apontada (marcador e guias da prévia). */
  private readonly snap = new ServicoSnap3D();
  private atual: { paredeId: Id; nivelId: Id; offset: number; intencao: { flipHand: boolean; flipFacing: boolean } } | null = null;
  private segs: SegmentoPrevia3D[] = [];
  /** Parede curva E inclinada: recusa a esquadria, como na planta. */
  private recusada = false;
  /** Lado da face apontada, com histerese perto do eixo da parede. */
  private lado: 1 | -1 = 1;

  constructor(private readonly dono: DonoEsquadria3d) {}

  previsao(): SegmentoPrevia3D[] {
    return this.segs;
  }

  bloqueado(): boolean {
    return this.recusada;
  }

  /** Há uma posição válida do último movimento (o clique grava exatamente ela). */
  emAndamento(): boolean {
    return this.atual !== null;
  }

  reiniciar(): void {
    this.snap.reiniciar();
    this.atual = null;
    this.segs = [];
    this.recusada = false;
    this.lado = 1;
  }

  /** Tolerância de captura no 3D (3 px da vista, com piso de 2 cm): o tipo digitado não passa por aqui. */
  private tol(p?: PointerInfo, ponto?: readonly [number, number, number]): number {
    // Com a câmera do 3D a tolerância é a da planta (10 px de tela na profundidade do cursor); sem ela, o padrão antigo.
    if (p?.tela3d && ponto) return Math.max(0.005, toleranciaDaCaptura3d(p, ponto));
    return Math.max(0.02, 3 * this.dono.env.metersPerPixel());
  }

  /** Prévia sob o cursor: parede apontada -> face -> centro capturado/validado -> vão bruto + guias. */
  mover(p: PointerInfo): void {
    const env = this.dono.env;
    const pr = env.project();
    const lang = this.dono.lang();
    this.segs = [];
    this.atual = null;
    this.recusada = false;
    const host = paredeSobPonteiro3d(env, p);
    if (!host) {
      this.dono.dizer(translate(lang, 'tl_hint_opening', { label: translate(lang, ROTULO[this.dono.tipo()]) }));
      return;
    }
    const parede = pr.elements[host.paredeId];
    if (!isWall(parede) || !paredeAceitaEsquadria(parede)) {
      this.recusada = true;
      this.dono.dizer(translate(lang, 'tl_msg_opening_curved_tilted'));
      return;
    }
    const f = frameOfWall(pr, host.paredeId);
    const tipo = openingTypeById(pr, this.dono.typeId());
    if (!f || !tipo) return;
    // Um só cálculo da base comum por evento: o ponto da face apontada (o mesmo na prévia e no clique).
    const r = this.snap.resolver(env, p, { plano: { modo: 'face' }, semSnaps: true, lang });
    const local = toLocal(f, { x: host.ponto[0], y: host.ponto[1] });
    const tol = this.tol(p, host.ponto);
    this.lado = sideWithHysteresis(local.s - f.sMid, this.lado, tol);
    const { flipHand, flipFacing } = this.dono.intencao(this.lado);
    const centro = anchorCenter(local.t, tipo.width, flipHand, env.options().openingAnchor);
    const pos = this.dono.posicao(host.paredeId, centro, host.nivelId, tol);
    if (!pos) return;
    const valido = pos.offset !== null;
    const offset = pos.offset ?? clampOpeningCenter(pos.alinhado, pos.largura, pos.comprimento, local.t);
    const temp: Opening = {
      id: 'preview',
      kind: this.dono.tipo(),
      typeId: this.dono.typeId(),
      hostId: host.paredeId,
      offset,
      flipHand,
      flipFacing,
      sillOverride: env.options().openingSillOverride ?? null,
      mark: '',
    };
    this.segs = [...this.volume(pr, temp, f, parede, valido), ...r.guias];
    if (!valido) {
      this.dono.dizer(translate(lang, 'tl_msg_no_free_space'));
      return;
    }
    this.atual = { paredeId: host.paredeId, nivelId: host.nivelId, offset, intencao: { flipHand, flipFacing } };
    this.dono.dizer(translate(lang, 'tl_msg_opening_preview', {
      type: tipo.name,
      hinge: translate(lang, flipHand ? 'tl_side_right' : 'tl_side_left'),
      side: translate(lang, flipFacing === (this.lado < 0) ? 'tl_msg_opens_this_side' : 'tl_msg_opens_other_side'),
      note: pos.nota ? ` · ${pos.nota}` : '',
    }));
  }

  /** Clique no 3D: grava a posição que a prévia mostrou (nada quando o ponto está ocupado/fora da parede). */
  clique(p: PointerInfo): void {
    this.mover(p);
    const atual = this.atual;
    if (!atual) return;
    this.atual = null;
    this.segs = [];
    this.dono.colocar(atual.paredeId, atual.offset, atual.intencao);
  }

  /** Distância digitada (cotas da vista): passa pelas mesmas validações e grava como um clique. */
  digitar(valorM: number): boolean {
    const atual = this.atual;
    if (!atual) return false;
    const pos = this.dono.posicao(atual.paredeId, valorM, atual.nivelId, this.tol());
    if (!pos || pos.offset === null) {
      this.dono.dizer(translate(this.dono.lang(), 'tl_msg_opening_position'));
      return false;
    }
    this.atual = null;
    this.segs = [];
    this.dono.colocar(atual.paredeId, pos.offset, atual.intencao);
    return true;
  }

  /** Vão bruto da esquadria nas duas faces da parede (z absoluto: base da parede + peitoril do tipo/da barra). */
  private volume(pr: Project, temp: Opening, f: WallFrame, parede: Wall, valido: boolean): SegmentoPrevia3D[] {
    const g = openingGeometry(pr, temp, f);
    const z0 = wallBaseElevation(pr, parede) + g.sill;
    const z1 = z0 + g.roughHeight;
    const t0 = g.offset - g.roughWidth / 2;
    const t1 = g.offset + g.roughWidth / 2;
    const qua = (t: number, s: number, z: number): [number, number, number] => {
      const q = pointAt(f, t, s);
      return [q.x, q.y, z];
    };
    const baixo = [qua(t0, f.sLo, z0), qua(t1, f.sLo, z0), qua(t1, f.sHi, z0), qua(t0, f.sHi, z0)];
    const alto = [qua(t0, f.sLo, z1), qua(t1, f.sLo, z1), qua(t1, f.sHi, z1), qua(t0, f.sHi, z1)];
    const marca = valido ? {} : { invalid: true as const };
    const out: SegmentoPrevia3D[] = [];
    for (let i = 0; i < 4; i++) {
      out.push({ a: baixo[i]!, b: baixo[(i + 1) % 4]!, ...marca });
      out.push({ a: alto[i]!, b: alto[(i + 1) % 4]!, ...marca });
      out.push({ a: baixo[i]!, b: alto[i]!, ...marca });
    }
    const centro = qua(g.offset, f.sMid, (z0 + z1) / 2);
    out.push({ a: centro, b: centro, point: centro, ...marca });
    return out;
  }
}
