import type { Vec2 } from '@hestia/geom';
import { columnElevationSpan, columnPolygon, type Column, type ColumnType, type Id } from '@hestia/model';
import type { DictKey, Lang } from './i18n.ts';
import { volumeDaEstrutura } from './estrutura3d.ts';
import { ServicoSnap3D, type ResultadoSnap3D } from './servicoSnap3d.ts';
import type { PointerInfo, SegmentoPrevia3D, ToolEnv } from './types.ts';

/*
 * Pilar na vista 3D (onda 2), pela base comum (`planoTrabalho3d`, `calculadorPosicao3d`, `servicoSnap3d`): um só cálculo
 * por evento abastece a prévia e o clique, e o volume da prévia é exatamente o pilar gravado.
 *
 * O pilar nasce no nível/cota do plano clicado (piso ou plano de trabalho) e o topo vai para o nível de cima — ou para a
 * altura da barra quando não há nível acima. Espaço gira 90° (o giro da ferramenta da planta).
 */

/** O que a ferramenta Pilar empresta ao traço 3D (mesmo tipo, giro e transação da planta). */
export interface DonoPilar3d {
  readonly env: ToolEnv;
  lang(): Lang;
  texto(chave: DictKey, args?: Record<string, string | number>): string;
  /** Tipo ativo da barra. */
  tipo(): ColumnType;
  /** Rotação efetiva (barra + giro do Espaço). */
  rotacao(): number;
  /** Deslocamento do cursor para a âncora da barra (centro, canto...). */
  deslocamento(): Vec2;
  /** Pilar montado com a base no ponto clicado (z absoluto) e o topo no nível de cima/altura da barra. */
  pilar(at: Vec2, rotacao: number, levelId: Id, zBase: number): Column;
  /** Grava a inserção (uma transação de um passo). */
  gravar(pilar: Column): void;
}

export class TracoPilar3d {
  private readonly snap = new ServicoSnap3D();
  private segs: SegmentoPrevia3D[] = [];
  /** Pilar da última prévia: o clique grava exatamente este. */
  private atual: Column | null = null;

  constructor(private readonly dono: DonoPilar3d) {}

  previsao(): SegmentoPrevia3D[] {
    return this.segs;
  }

  /** Há um pilar válido na prévia (o clique grava). */
  emAndamento(): boolean {
    return this.atual !== null;
  }

  reiniciar(): void {
    this.snap.reiniciar();
    this.segs = [];
    this.atual = null;
  }

  /** Ponto no 3D pelo cálculo único da base comum (plano de trabalho + snaps 3D). */
  private resolver(p: PointerInfo): ResultadoSnap3D {
    const o = this.dono.env.options();
    return this.snap.resolver(this.dono.env, p, {
      ...(o.plano3d ? { plano: o.plano3d } : {}),
      lang: this.dono.lang(),
    });
  }

  /** Movimento no 3D: um só cálculo monta o pilar que a prévia mostra e o clique grava. */
  mover(p: PointerInfo): void {
    const r = this.resolver(p);
    const off = this.dono.deslocamento();
    const at = { x: r.x + off.x, y: r.y + off.y };
    const pilar = this.dono.pilar(at, this.dono.rotacao(), r.levelId, r.z);
    this.atual = pilar;
    const span = columnElevationSpan(this.dono.env.project(), pilar);
    const anel = columnPolygon(pilar, this.dono.tipo());
    this.segs = [...r.guias, ...volumeDaEstrutura(anel, span.z0, span.z1)];
    this.dono.env.say(this.dono.texto('tl_3d_column_hint'));
  }

  /** Clique no 3D: grava o pilar que a prévia mostrou. */
  clique(p: PointerInfo): void {
    this.mover(p);
    const pilar = this.atual;
    if (!pilar) return;
    this.atual = null;
    this.segs = [];
    this.dono.gravar(pilar);
  }
}
