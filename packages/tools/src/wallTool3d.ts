import { add, dist, mul, norm, sub, v2, type Vec2 } from '@hestia/geom';
import {
  formatQuantity, unitsOf, wallBaseElevation, wallTopElevation,
  type Id, type ResolvedUnits, type Wall,
} from '@hestia/model';
import type { DictKey, Lang } from './i18n.ts';
import { ServicoSnap3D, type ResultadoSnap3D } from './servicoSnap3d.ts';
import type { PointerInfo, SegmentoPrevia3D, ToolEnv } from './types.ts';

/*
 * Traço da ferramenta Parede na vista 3D (onda 2), tirado de `wallTool.ts` (limite de linhas) sem mudar o
 * comportamento: um só cálculo (plano de trabalho + serviço de snap da base comum) abastece a prévia e o clique.
 * O traço reto, o arco e o retângulo da planta continuam no host.
 */

const fmt = (u: ResolvedUnits, m: number): string => formatQuantity(u, 'length', m);

/** O que a ferramenta Parede empresta ao traço 3D (mesma fábrica de parede e mesma transação da planta). */
export interface DonoParede3d {
  readonly env: ToolEnv;
  lang(): Lang;
  texto(chave: DictKey, args?: Record<string, string | number>): string;
  /** Espessura e deslocamento da linha de referência da barra. */
  band(): { thickness: number; sMid: number };
  /** Parede montada com as opções da barra, no nível dado. */
  parede(a: Vec2, b: Vec2, sag: number, levelId: Id): Omit<Wall, 'order'>;
  /** Grava o trecho (transação da cadeia: um desfazer). */
  gravar(a: Vec2, b: Vec2, nivel: Id): void;
  /** Primeiro ponto da cadeia: fixa o nível e a cota do terreno. */
  iniciarCadeia(levelId: Id, x: number, y: number): void;
  /** Encerra a cadeia (Esc, duplo clique, ou fim sem encadear). */
  terminarCadeia(fechou: boolean): void;
  /** Trechos já gravados na cadeia atual. */
  segmentos(): number;
  /** Limpa a prévia da planta (o 3D desenha só os seus segmentos). */
  limparItens(): void;
}

export class TracoParede3d {
  /** Parede desenhada na vista 3D (onda 2): snap/inferência e entrada numérica da base comum. */
  private readonly snap = new ServicoSnap3D();
  private inicio: [number, number, number] | null = null;
  private primeiro: Vec2 | null = null;
  /** Nível da parede em desenho no 3D (o do piso clicado); o mesmo para a cadeia inteira. */
  private nivel: Id | null = null;
  private resultado: ResultadoSnap3D | null = null;
  private segs: SegmentoPrevia3D[] = [];
  /** Último clique 3D: base do duplo clique que encerra a cadeia (como no traçado MEP). */
  private ultimoClique: { xyz: [number, number, number]; t: number } | null = null;
  private ignorarCliqueAte = 0;
  private ponteiro: PointerInfo | null = null;

  constructor(private readonly dono: DonoParede3d) {}

  /** Há um traço 3D em andamento (o primeiro ponto já foi clicado). */
  ativo(): boolean {
    return this.inicio !== null;
  }

  previsao(): SegmentoPrevia3D[] {
    return this.segs;
  }

  reiniciar(): void {
    this.snap.reiniciar();
    this.inicio = null;
    this.primeiro = null;
    this.nivel = null;
    this.resultado = null;
    this.segs = [];
    this.ultimoClique = null;
    this.ignorarCliqueAte = 0;
  }

  /** Ponto no 3D pelo cálculo único da base comum (plano de trabalho + snaps 3D); o mesmo na prévia e no clique. */
  private resolver(p: PointerInfo): ResultadoSnap3D {
    const o = this.dono.env.options();
    return this.snap.resolver(this.dono.env, p, {
      ...(o.plano3d ? { plano: o.plano3d } : {}),
      ...(this.inicio ? { inicio: this.inicio } : {}),
      lang: this.dono.lang(),
    });
  }

  /** Rótulo do traço: comprimento e ângulo no plano (cotas temporárias do desenho). */
  private rotuloDoTraco(a: Vec2, b: Vec2): string {
    const ang = ((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI + 360) % 360;
    return `${fmt(unitsOf(this.dono.env.project()), dist(a, b))} · ${ang.toFixed(1)}°`; // units-ok: ângulo do rótulo do traço, uma casa fixa como no traço MEP
  }

  /** Volume da parede candidata em arestas (base, topo e quatro quinas) para a prévia 3D. */
  private volume(wall: Omit<Wall, 'order'>): SegmentoPrevia3D[] {
    const a = wall.a;
    const b = wall.b;
    if (dist(a, b) < 1e-9) return [];
    const p = this.dono.env.project();
    const zBase = wallBaseElevation(p, wall);
    const zTop = wallTopElevation(p, wall);
    const { thickness, sMid } = this.dono.band();
    const u = norm(sub(b, a));
    const n = v2(-u.y, u.x);
    const lo = sMid - thickness / 2;
    const hi = sMid + thickness / 2;
    const quina = (base: Vec2, s: number, z: number): [number, number, number] => {
      const q = add(base, mul(n, s));
      return [q.x, q.y, z];
    };
    const baixo = [quina(a, lo, zBase), quina(b, lo, zBase), quina(b, hi, zBase), quina(a, hi, zBase)];
    const alto = [quina(a, lo, zTop), quina(b, lo, zTop), quina(b, hi, zTop), quina(a, hi, zTop)];
    const out: SegmentoPrevia3D[] = [];
    for (let i = 0; i < 4; i++) {
      out.push({ a: baixo[i]!, b: baixo[(i + 1) % 4]! });
      out.push({ a: alto[i]!, b: alto[(i + 1) % 4]! });
      out.push({ a: baixo[i]!, b: alto[i]! });
    }
    out.push({ a: [a.x, a.y, zBase], b: [b.x, b.y, zBase], dashed: true });
    return out;
  }

  /** Movimento no 3D: um só cálculo abastece a prévia; o clique grava exatamente o que ela mostrou. */
  move(p: PointerInfo): ResultadoSnap3D {
    this.ponteiro = p;
    const r = this.resolver(p);
    this.resultado = r;
    this.dono.limparItens();
    const guias = [...r.guias];
    const inicio = this.inicio;
    if (!inicio) {
      const primeiro = this.segs.length === 0;
      this.segs = guias;
      if (primeiro) this.dono.env.say(this.dono.texto('tl_3d_wall_hint'));
      return r;
    }
    const a = v2(inicio[0], inicio[1]);
    const b = v2(r.x, r.y);
    const nivel = this.nivel ?? r.levelId;
    const parede = this.dono.parede(a, b, 0, nivel);
    const ponto: [number, number, number] = [r.ponto[0], r.ponto[1], r.ponto[2]];
    // O rótulo do traço (snap + comprimento + ângulo) vem primeiro: é a dica que acompanha o cursor no 3D.
    const rotulo = [r.rotulo, this.rotuloDoTraco(a, b)].filter((t) => t.length > 0).join(' · ');
    this.segs = [
      { a: ponto, b: ponto, point: ponto, label: rotulo },
      ...guias,
      ...this.volume(parede),
    ];
    return r;
  }

  /** Clique no 3D: primeiro clique começa a parede; o seguinte grava e segue a cadeia (duplo clique encerra). */
  clique(p: PointerInfo): void {
    const agora = Date.now();
    if (!this.inicio && agora < this.ignorarCliqueAte) return;
    const r = this.move(p);
    const pt: [number, number, number] = [r.ponto[0], r.ponto[1], r.ponto[2]];
    const repetido = this.ultimoClique
      && Math.hypot(pt[0] - this.ultimoClique.xyz[0], pt[1] - this.ultimoClique.xyz[1], pt[2] - this.ultimoClique.xyz[2]) < 1e-6
      && agora - this.ultimoClique.t < 450;
    if (repetido) {
      this.dono.terminarCadeia(false);
      this.ignorarCliqueAte = agora + 350;
      this.dono.env.say(this.dono.texto('tl_3d_polyline_done'));
      return;
    }
    if (!this.inicio) {
      this.inicio = [r.x, r.y, pt[2]];
      this.primeiro = v2(r.x, r.y);
      this.nivel = r.levelId;
      this.dono.iniciarCadeia(r.levelId, r.x, r.y);
      this.ultimoClique = { xyz: pt, t: agora };
      this.dono.env.say(this.dono.texto('tl_3d_wall_hint'));
      return;
    }
    const nivel = this.nivel ?? r.levelId;
    const a = v2(this.inicio[0], this.inicio[1]);
    const b = v2(r.x, r.y);
    if (dist(a, b) < 0.01) return;
    this.dono.gravar(a, b, nivel);
    this.fimDoTrecho(b);
    this.ultimoClique = { xyz: pt, t: agora };
    this.snap.eixoForcado = null;
    this.snap.ultimoEixo = null;
  }

  /** Fim do trecho no 3D: a cadeia segue do mesmo ponto (mesma junção da planta) até Esc/duplo clique. */
  private fimDoTrecho(end: Vec2): void {
    const fechou = this.primeiro !== null && this.dono.segmentos() >= 2 && dist(end, this.primeiro) < 0.02;
    if (this.dono.env.options().chain && !fechou) {
      const z = this.inicio?.[2] ?? 0;
      this.inicio = [end.x, end.y, z];
    } else {
      this.dono.terminarCadeia(fechou);
      this.dono.env.say(fechou ? 'Circuito fechado.' : this.dono.texto('tl_3d_polyline_done'));
    }
    this.dono.limparItens();
    this.segs = [];
  }

  /** Setas no 3D escolhem o eixo X/Y/Z (Shift trava o último), como no traçado MEP. */
  tecla(tecla: string): boolean {
    if (!this.inicio) return false;
    const eixo = this.snap.tecla(tecla);
    if (!eixo) return false;
    this.dono.env.say(this.dono.texto('tl_3d_axis_locked', { eixo: eixo.toUpperCase() }));
    if (this.ponteiro) this.move(this.ponteiro);
    return true;
  }

  /** Tab alterna o campo da digitação (comprimento/ângulo/altura); devolve a mensagem para a barra. */
  tab(): string {
    const msg = this.snap.tab(this.dono.lang());
    if (this.ponteiro) this.move(this.ponteiro);
    return msg;
  }

  prompt(): string {
    return this.snap.prompt(this.dono.lang());
  }

  /** Comprimento/ângulo digitado no 3D: o ponto sai do mesmo serviço do traçado MEP e fecha o trecho. */
  digitou(text: string): boolean {
    const inicio = this.inicio!;
    const cursor: readonly [number, number, number] = this.resultado?.ponto ?? inicio;
    const alvo = this.snap.digitar(this.dono.env, text, inicio, cursor, this.dono.lang());
    if (!alvo) return false;
    if ('erro' in alvo) {
      this.dono.env.say(alvo.erro);
      return false;
    }
    const a = v2(inicio[0], inicio[1]);
    const b = v2(alvo.xyz[0], alvo.xyz[1]);
    if (dist(a, b) < 0.01) return false;
    this.dono.gravar(a, b, this.nivel ?? this.dono.env.levelId());
    this.fimDoTrecho(b);
    this.ultimoClique = { xyz: [alvo.xyz[0], alvo.xyz[1], alvo.xyz[2]], t: Date.now() };
    this.snap.eixoForcado = null;
    this.snap.ultimoEixo = null;
    return true;
  }
}
