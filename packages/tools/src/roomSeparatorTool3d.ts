import { dist, type Vec2 } from '@hestia/geom';
import { formatQuantity, levelElevation, unitsOf, type Id, type ResolvedUnits } from '@hestia/model';
import { makeId } from './base.ts';
import type { DictKey, Lang } from './i18n.ts';
import { ServicoSnap3D, type ResultadoSnap3D } from './servicoSnap3d.ts';
import type { PointerInfo, SegmentoPrevia3D, ToolEnv } from './types.ts';

/*
 * Separador de ambiente na vista 3D (onda 2): traço clique-clique no plano do nível, com o mesmo serviço de snaps das
 * demais ferramentas 3D. O primeiro clique fixa o nível (o da superfície apontada) e o segundo grava a linha nesse nível,
 * num só passo de desfazer. A prévia é a linha tracejada com o comprimento, como na planta.
 */

const fmt = (u: ResolvedUnits, m: number): string => formatQuantity(u, 'length', m);

/** O que a ferramenta Separador empresta ao traço 3D (idioma, mensagem e gravação). */
export interface DonoSeparador3d {
  readonly env: ToolEnv;
  lang(): Lang;
  texto(chave: DictKey, args?: Record<string, string | number>): string;
  /** Grava a linha no nível (um passo de desfazer). */
  gravar(a: Vec2, b: Vec2, nivel: Id): void;
}

export class TracoSeparador3d {
  private readonly snap = new ServicoSnap3D();
  private a: [number, number, number] | null = null;
  private nivel: Id | null = null;
  private segs: SegmentoPrevia3D[] = [];
  private resultado: ResultadoSnap3D | null = null;
  private ponteiro: PointerInfo | null = null;

  constructor(private readonly dono: DonoSeparador3d) {}

  ativo(): boolean {
    return this.a !== null;
  }

  previsao(): SegmentoPrevia3D[] {
    return this.segs;
  }

  reiniciar(): void {
    this.snap.reiniciar();
    this.a = null;
    this.nivel = null;
    this.segs = [];
    this.resultado = null;
    this.ponteiro = null;
  }

  /** Ponto no 3D pelo cálculo único da base comum (plano + snaps); o mesmo na prévia e no clique. */
  private resolver(p: PointerInfo): ResultadoSnap3D {
    const o = this.dono.env.options();
    const inicio = this.a ?? undefined;
    // Primeiro clique: a face sob o cursor define o nível (plano da face). Depois, o plano do nível fixado.
    if (this.a && this.nivel) {
      const proj = this.dono.env.project();
      const plano = {
        modo: 'nivel' as const,
        nivelId: this.nivel,
        elevacao: levelElevation(proj, this.nivel),
        ponto: [this.a[0], this.a[1], this.a[2]] as [number, number, number],
        normal: [0, 0, 1] as [number, number, number],
      };
      return this.snap.resolver(this.dono.env, p, { planoFixo: plano, semSuperficies: true, ...(inicio ? { inicio } : {}), lang: this.dono.lang() });
    }
    const plano = o.plano3d ?? { modo: 'face' as const };
    return this.snap.resolver(this.dono.env, p, { plano, ...(inicio ? { inicio } : {}), lang: this.dono.lang() });
  }

  mover(p: PointerInfo): void {
    this.ponteiro = p;
    const r = this.resolver(p);
    this.resultado = r;
    const ponto: [number, number, number] = [r.ponto[0], r.ponto[1], r.ponto[2]];
    if (!this.a) {
      this.segs = [...r.guias];
      this.dono.env.say(this.dono.texto('tl_hint_room_sep'));
      return;
    }
    const a = this.a;
    const u = unitsOf(this.dono.env.project());
    const meio: [number, number, number] = [(a[0] + ponto[0]) / 2, (a[1] + ponto[1]) / 2, (a[2] + ponto[2]) / 2];
    const comprimento = dist({ x: a[0], y: a[1] }, { x: ponto[0], y: ponto[1] });
    this.segs = [
      ...r.guias,
      { a, b: ponto, dashed: true },
      { a: meio, b: meio, point: meio, label: fmt(u, comprimento) },
    ];
  }

  clique(p: PointerInfo): void {
    this.mover(p);
    const r = this.resultado;
    if (!r) return;
    const ponto: Vec2 = { x: r.x, y: r.y };
    if (!this.a) {
      this.a = [r.ponto[0], r.ponto[1], r.ponto[2]];
      this.nivel = r.levelId;
      this.dono.env.say(this.dono.texto('tl_msg_roomsep_end'));
      return;
    }
    const a: Vec2 = { x: this.a[0], y: this.a[1] };
    const nivel = this.nivel ?? r.levelId;
    if (dist(a, ponto) < 0.01) return;
    try {
      this.dono.gravar(a, ponto, nivel);
    } catch (e) {
      // Recusa do modelo (comprimento mínimo): descarta o primeiro clique para a ferramenta não ficar travada.
      this.reiniciar();
      this.dono.env.say(e instanceof Error ? e.message : String(e));
      return;
    }
    this.reiniciar();
    this.dono.env.say(this.dono.texto('tl_hint_room_sep'));
  }

  /** Setas no 3D escolhem o eixo X/Y/Z (Shift trava o último). */
  tecla(tecla: string): boolean {
    if (!this.a) return false;
    const eixo = this.snap.tecla(tecla);
    if (!eixo) return false;
    this.dono.env.say(this.dono.texto('tl_3d_axis_locked', { eixo: eixo.toUpperCase() }));
    if (this.ponteiro) this.mover(this.ponteiro);
    return true;
  }

  tab(): string {
    const msg = this.snap.tab(this.dono.lang());
    if (this.ponteiro) this.mover(this.ponteiro);
    return msg;
  }

  prompt(): string {
    return this.snap.prompt(this.dono.lang());
  }

  /** Comprimento digitado no 3D: o ponto sai do mesmo serviço do traçado MEP e fecha a linha. */
  digitou(text: string): boolean {
    if (!this.a) return false;
    const cursor = this.resultado?.ponto ?? this.a;
    const alvo = this.snap.digitar(this.dono.env, text, this.a, cursor, this.dono.lang());
    if (!alvo) return false;
    if ('erro' in alvo) {
      this.dono.env.say(alvo.erro);
      return false;
    }
    const a: Vec2 = { x: this.a[0], y: this.a[1] };
    const b: Vec2 = { x: alvo.xyz[0], y: alvo.xyz[1] };
    if (dist(a, b) < 0.01) return false;
    this.dono.gravar(a, b, this.nivel ?? this.dono.env.levelId());
    this.reiniciar();
    this.dono.env.say(this.dono.texto('tl_hint_room_sep'));
    return true;
  }

  cancelar(): void {
    this.reiniciar();
    this.dono.env.say(this.dono.texto('tl_hint_room_sep'));
  }
}

/** Fábrica da gravação da linha de separação (a mesma transação da planta). */
export function gravarSeparador3d(env: ToolEnv, label = 'Criar linha de separação') {
  return (a: Vec2, b: Vec2, nivel: Id): void => {
    env.transaction(label, () => {
      env.exec({ type: 'addRoomSeparator', levelId: nivel, separator: { id: makeId('rs'), a, b } });
    });
  };
}
