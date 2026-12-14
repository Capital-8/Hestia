import type { Vec2 } from '@hestia/geom';
import { footingElevationSpan, footingPolygon, type Footing, type FootingType, type Id } from '@hestia/model';
import { pilarMaisProximoEmPlanta, volumeDaEstrutura } from './estrutura3d.ts';
import type { DictKey, Lang } from './i18n.ts';
import { ServicoSnap3D, type ResultadoSnap3D } from './servicoSnap3d.ts';
import { podeUsarNoPlano } from './visibilidade.ts';
import type { PointerInfo, SegmentoPrevia3D, ToolEnv } from './types.ts';

/*
 * Sapata na vista 3D (onda 2), pela base comum (`planoTrabalho3d`, `calculadorPosicao3d`, `servicoSnap3d`): clique único no
 * nível de fundação do plano de trabalho. Sobre um pilar existente, o centro do pilar é capturado e a sapata nasce ligada a
 * ele (`columnId`), como no modo "nos pilares" da planta. A prévia é o volume que o clique grava.
 */

/** O que a ferramenta Sapata empresta ao traço 3D (mesmo tipo, giro, excentricidade e transação da planta). */
export interface DonoSapata3d {
  readonly env: ToolEnv;
  lang(): Lang;
  texto(chave: DictKey, args?: Record<string, string | number>): string;
  /** Tipo ativo da barra. */
  tipo(): FootingType;
  /** Rotação efetiva (barra + giro do Espaço). */
  rotacao(): number;
  /** Modo "nos pilares": exige um pilar sob o cursor. */
  modoColunas(): boolean;
  /** Sapata montada no nível/cota do plano, ligada ao pilar quando houver. */
  sapata(at: Vec2, levelId: Id, columnId: Id | null): Footing;
  /** Grava a inserção (uma transação de um passo). */
  gravar(sapata: Footing): void;
  /** O pilar já tem sapata? (o modo "nos pilares" recusa, como na planta) */
  pilarComSapata(columnId: Id): boolean;
}

export class TracoSapata3d {
  private readonly snap = new ServicoSnap3D();
  private segs: SegmentoPrevia3D[] = [];
  /** Sapata da última prévia: o clique grava exatamente esta. */
  private atual: Footing | null = null;

  constructor(private readonly dono: DonoSapata3d) {}

  previsao(): SegmentoPrevia3D[] {
    return this.segs;
  }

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

  /** Tolerância da captura do pilar: a das capturas 3D (3 px, com piso de 15 cm). */
  private tol(): number {
    return Math.max(0.15, 3 * this.dono.env.metersPerPixel());
  }

  /** Movimento no 3D: um só cálculo monta a sapata que a prévia mostra e o clique grava. */
  mover(p: PointerInfo): void {
    const r = this.resolver(p);
    const proj = this.dono.env.project();
    // O pilar é procurado sob o CURSOR (não sob o ponto inferido): um canto de pilar capturado pela régua da planta o afastaria do centro.
    const col = pilarMaisProximoEmPlanta(proj, r.base[0], r.base[1], this.tol(), (id) => podeUsarNoPlano(this.dono.env, id));
    if (this.dono.modoColunas() && !col) {
      this.atual = null;
      this.segs = [];
      this.dono.env.say(this.dono.texto('tl_3d_footing_no_column'));
      return;
    }
    const at = col ? col.at : { x: r.x, y: r.y };
    // Sob pilar, o nível é o do pilar (como as sapatas "nos pilares" da planta); no ponto livre, o do plano (fundação).
    const sapata = this.dono.sapata(at, col ? col.levelId : r.levelId, col ? col.id : null);
    this.atual = sapata;
    const tipo = this.dono.tipo();
    const span = footingElevationSpan(proj, sapata, tipo);
    const anel = footingPolygon(sapata, tipo);
    const topo: [number, number, number] = [at.x, at.y, span.z1];
    this.segs = [
      ...r.guias.filter((s) => !s.point),
      { a: topo, b: topo, point: topo },
      ...volumeDaEstrutura(anel, span.z0, span.z1),
    ];
    this.dono.env.say(this.dono.texto(col ? 'tl_3d_footing_column' : 'tl_3d_footing_hint'));
  }

  /** Clique no 3D: grava a sapata que a prévia mostrou. */
  clique(p: PointerInfo): void {
    this.mover(p);
    const sapata = this.atual;
    if (!sapata) return;
    if (this.dono.modoColunas() && sapata.columnId && this.dono.pilarComSapata(sapata.columnId)) {
      this.dono.env.say(this.dono.texto('tl_msg_footing_exists'));
      return;
    }
    this.atual = null;
    this.segs = [];
    this.dono.gravar(sapata);
  }
}
