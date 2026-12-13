import { dist, len, sub, type Vec2 } from '@hestia/geom';
import { levelElevation, newId, stairTopLevel, type Id, type StairType } from '@hestia/model';
import { treadRuleOf } from '@hestia/engine';
import { fmtNumLang, type DictKey, type Lang } from './i18n.ts';
import { ServicoSnap3D, type ResultadoSnap3D } from './servicoSnap3d.ts';
import { draftStair, stairLimits, type StairCreateOptions } from './stairCommands.ts';
import { componentesDoTraco, distribuirEspelhos, previaDosComponentes, runLength, turnAngle, TURN_MAX, type Voo3d } from './stairGeom3d.ts';
import { type GravacaoEscada3d } from './stairGravar3d.ts';
import { fitRunToLength } from './stairRunPlan.ts';
import type { PointerInfo, SegmentoPrevia3D, ToolEnv } from './types.ts';

/*
 * Escada na vista 3D (onda 2), pela base comum (`planoTrabalho3d`, `calculadorPosicao3d`, `servicoSnap3d`): clique-clique
 * do início ao fim de cada lance, no plano do nível clicado. Cada lance vira um lance reto com os mesmos números da planta
 * (`riserCountFor`, `treadFor`/`fitRunToLength`); encadear outro lance no mesmo traço põe o patamar de giro entre eles.
 *
 * A prévia usa os MESMOS componentes e as mesmas cotas que o clique grava. A cadeia inteira é uma sessão de transação:
 * um Ctrl+Z desfaz todos os lances do traço.
 */

const MIN_DIRECTION = 0.01;
const CLICK_REPEAT_MS = 450;
const CLICK_IGNORE_MS = 350;

const cm = (m: number, lang: Lang): string => fmtNumLang(m * 100, 1, lang);
const mText = (m: number, lang: Lang): string => fmtNumLang(m, 2, lang);
const angleLabel = (a: Vec2, b: Vec2): number => ((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI + 360) % 360; // units-ok: ângulo do rótulo do traço

/** Primeiro ponto do traço: fixa nível, cota e a sessão de desfazer. */
interface Inicio3d {
  x: number;
  y: number;
  z: number;
  levelId: Id;
}

/** O que a ferramenta de escada empresta ao traço 3D. */
export interface DonoEscada3d {
  readonly env: ToolEnv;
  lang(): Lang;
  texto(chave: DictKey, args?: Record<string, string | number>): string;
  /** Tipo e largura do lance (a barra decide). */
  dados(): { type: StairType | null; width: number };
  /** Opções de criação sem nível nem base (o traço preenche com o nível e a cota do clique). */
  opcoes(): StairCreateOptions;
  /** Cria (id null) ou substitui a escada, na sessão do traço; a gravação é uma transação. */
  gravar(g: GravacaoEscada3d): { id: Id } | { error: string };
  /** Encadear o próximo lance (opção da barra). */
  encadear(): boolean;
}

/** Plano de um traço: componentes, número de espelhos e textos da prévia. */
interface PlanoTraco {
  components: ReturnType<typeof componentesDoTraco>;
  risers: number;
  riserHeight: number;
  tread: number;
  /** Lance ainda não fecha a altura (o próximo lance completa). */
  partial: boolean;
  /** Opções de gravação (parcial: sem nível de topo e altura do lance). */
  opts: StairCreateOptions;
}

export class TracoEscada3d {
  private readonly snap = new ServicoSnap3D();
  private voos: Voo3d[] = [];
  private inicio: Inicio3d | null = null;
  private levelId: Id | null = null;
  /** Cota da base relativa ao nível (z do clique + deslocamento da barra). */
  private baseRel = 0;
  private stairId: Id | null = null;
  private session: object | null = null;
  private segs: SegmentoPrevia3D[] = [];
  /** Componentes da última prévia: o clique grava exatamente estes. */
  private atual: PlanoTraco | null = null;
  private resultado: ResultadoSnap3D | null = null;
  private ponteiro: PointerInfo | null = null;
  private ultimoClique: { xyz: [number, number, number]; t: number } | null = null;
  private ignorarCliqueAte = 0;

  constructor(private readonly dono: DonoEscada3d) {}

  previsao(): SegmentoPrevia3D[] {
    return this.segs;
  }

  ativo(): boolean {
    return this.inicio !== null;
  }

  /** Limpa o traço; a escada já gravada fica no modelo. */
  reiniciar(): void {
    this.snap.reiniciar();
    this.voos = [];
    this.inicio = null;
    this.levelId = null;
    this.baseRel = 0;
    this.stairId = null;
    this.session = null;
    this.segs = [];
    this.atual = null;
    this.resultado = null;
    this.ponteiro = null;
    this.ultimoClique = null;
    this.ignorarCliqueAte = 0;
  }

  /** Termina a cadeia (Enter, Esc ou duplo clique); o que já foi gravado permanece. */
  encerrar(): void {
    const havia = this.inicio !== null || this.voos.length > 0;
    this.reiniciar();
    if (havia) this.dono.env.say(this.dono.texto('tl_3d_polyline_done'));
  }

  /** Ponto no 3D pelo cálculo único da base comum (plano de trabalho + snaps 3D). */
  private resolver(p: PointerInfo): ResultadoSnap3D {
    const o = this.dono.env.options();
    const inicio = this.inicio;
    return this.snap.resolver(this.dono.env, p, {
      ...(o.plano3d ? { plano: o.plano3d } : {}),
      ...(inicio ? { inicio: [inicio.x, inicio.y, inicio.z] as const } : {}),
      lang: this.dono.lang(),
    });
  }

  /** Cota absoluta da base da escada. */
  private baseAbs(): number {
    return this.levelId ? levelElevation(this.dono.env.project(), this.levelId) + this.baseRel : 0;
  }

  /**
   * Planeja o traço com os lances clicados (+ o lance em prévia). `criar` decide o que fazer quando um único lance é
   * curto para a altura toda: no clique, o lance fica parcial (com `chain`); na prévia, mostra o mesmo parcial.
   */
  private planejar(voos: Voo3d[], criar: boolean): PlanoTraco | { error: string } {
    const p = this.dono.env.project();
    const levelId = this.levelId;
    if (!levelId) return { error: this.dono.texto('tl_msg_no_stair_type') };
    const { type, width } = this.dono.dados();
    if (!type) return { error: this.dono.texto('tl_msg_no_stair_type') };
    const o = this.dono.opcoes();
    const opts: StairCreateOptions = { ...o, typeId: type.id, levelId, baseOffset: this.baseRel + (o.baseOffset ?? 0) };
    const draft = draftStair(p, opts, levelId);
    const lim = draft ? stairLimits(p, draft) : null;
    if (!draft || !lim) return { error: this.dono.texto('tl_msg_no_stair_type') };
    if (!(lim.H > 0)) {
      return { error: stairTopLevel(p, draft) ? this.dono.texto('tl_msg_top_not_above') : this.dono.texto('tl_msg_no_top_level_stair') };
    }
    const H = lim.H;
    const N = Math.max(2, Math.ceil(H / type.maxRiser - 1e-9));
    const rule = treadRuleOf(type);
    const h = H / N;
    const ideal = Math.min(rule.maxTread, Math.max(rule.minTread, (rule.target - rule.a * h) / rule.b));
    for (const v of voos) if (len(sub(v.b, v.a)) < MIN_DIRECTION) return { error: this.dono.texto('tl_msg_move_cursor_direction') };
    for (let i = 0; i + 1 < voos.length; i++) {
      if (turnAngle(voos[i]!, voos[i + 1]!) >= TURN_MAX) return { error: this.dono.texto('tl_3d_stair_turn') };
    }
    const lengths = voos.map(runLength);
    let ns: number[];
    let treads: number[];
    let partial = false;
    let fullOpts = opts;
    if (voos.length === 1) {
      const fit = fitRunToLength(H, type.maxRiser, type.minTread, lengths[0]!, rule, this.dono.lang());
      if (!('error' in fit)) {
        ns = [fit.risers];
        treads = [fit.tread];
      } else {
        if (!(criar || this.dono.encadear())) return fit;
        const n = Math.max(2, Math.min(N, Math.floor(lengths[0]! / type.minTread) + 1));
        if (!(lengths[0]! > 0)) return fit;
        ns = [n];
        treads = [lengths[0]! / (n - 1)];
        partial = true;
        fullOpts = { ...opts, topLevelId: null, height: n * h };
      }
    } else {
      const dist = distribuirEspelhos(lengths, N, ideal, type.minTread);
      if (!dist) return { error: this.dono.texto('tl_msg_shape_min_risers', { n: 2 * voos.length, m: N }) };
      ns = dist;
      treads = lengths.map((l, i) => l / (ns[i]! - 1));
    }
    const components = componentesDoTraco(voos, ns, treads, width);
    const total = ns.reduce((s, n) => s + n, 0);
    return { components, risers: total, riserHeight: total > 0 ? H / total : h, tread: treads[0] ?? ideal, partial, opts: fullOpts };
  }

  /** Movimento no 3D: um só cálculo abastece a prévia; o clique grava o mesmo resultado. */
  mover(p: PointerInfo): void {
    this.ponteiro = p;
    const r = this.resolver(p);
    this.resultado = r;
    const inicio = this.inicio;
    if (!inicio) {
      const ponto: [number, number, number] = [r.x, r.y, r.ponto[2]];
      this.segs = [...r.guias, { a: ponto, b: ponto, point: ponto }];
      this.dono.env.say(this.dono.texto('tl_3d_stair_hint'));
      return;
    }
    const b: Vec2 = { x: r.x, y: r.y };
    if (dist({ x: inicio.x, y: inicio.y }, b) < MIN_DIRECTION) {
      this.segs = [...r.guias];
      return;
    }
    const plano = this.planejar([...this.voos, { a: { x: inicio.x, y: inicio.y }, b }], false);
    if ('error' in plano) {
      this.atual = null;
      this.segs = [...r.guias];
      this.dono.env.say(plano.error);
      return;
    }
    this.atual = plano;
    const lang = this.dono.lang();
    const label = this.dono.texto('tl_lbl_stair_preview', { n: plano.risers, h: cm(plano.riserHeight, lang), t: cm(plano.tread, lang) });
    const fim: [number, number, number] = [b.x, b.y, r.ponto[2]];
    this.segs = [
      ...r.guias.filter((s) => !s.point),
      { a: [inicio.x, inicio.y, inicio.z], b: fim, dashed: true },
      { a: fim, b: fim, point: fim, label: `${r.rotulo}${r.rotulo ? ' · ' : ''}${label} · ${mText(dist({ x: inicio.x, y: inicio.y }, b), lang)} m · ${angleLabel({ x: inicio.x, y: inicio.y }, b).toFixed(1)}°` }, // units-ok: rótulo do traço, casa fixa como no MEP
      ...previaDosComponentes(plano.components, this.baseAbs(), plano.riserHeight),
    ];
    this.dono.env.say(plano.partial ? this.dono.texto('tl_3d_stair_partial') : this.dono.texto('tl_3d_stair_end'));
  }

  /** Clique no 3D: 1º fixa o início do lance; os seguintes gravam o lance e encadeiam. */
  clique(p: PointerInfo): void {
    const agora = Date.now();
    if (!this.inicio && agora < this.ignorarCliqueAte) return;
    this.mover(p);
    const r = this.resultado;
    if (!r) return;
    const pt: [number, number, number] = [r.x, r.y, r.ponto[2]];
    const repetido = this.ultimoClique
      && Math.hypot(pt[0] - this.ultimoClique.xyz[0], pt[1] - this.ultimoClique.xyz[1], pt[2] - this.ultimoClique.xyz[2]) < 1e-6
      && agora - this.ultimoClique.t < CLICK_REPEAT_MS;
    if (repetido) {
      this.encerrar();
      this.ignorarCliqueAte = agora + CLICK_IGNORE_MS;
      return;
    }
    const inicio = this.inicio;
    if (!inicio) {
      if (!this.dono.dados().type) {
        this.dono.env.say(this.dono.texto('tl_msg_no_stair_type'));
        return;
      }
      this.levelId = r.levelId;
      this.baseRel = r.z;
      this.inicio = { x: r.x, y: r.y, z: r.ponto[2], levelId: r.levelId };
      this.session = {};
      this.ultimoClique = { xyz: pt, t: agora };
      this.dono.env.say(this.dono.texto('tl_3d_stair_end'));
      return;
    }
    const plano = this.atual;
    if (!plano) return;
    this.comitar(plano, { x: r.x, y: r.y }, inicio, pt, agora);
  }

  /** Grava o lance e encadeia (ou encerra, sem encadear). */
  private comitar(plano: PlanoTraco, b: Vec2, inicio: Inicio3d, pt: [number, number, number], agora: number): boolean {
    if (dist({ x: inicio.x, y: inicio.y }, b) < MIN_DIRECTION) return false;
    const g = this.dono.gravar({
      components: this.componentsFrom(plano.components),
      opts: plano.opts,
      stairId: this.stairId,
      session: this.session ?? {},
      semTopo: plano.partial,
    });
    if ('error' in g) {
      this.dono.env.say(this.dono.texto('tl_msg_stair_fail', { error: g.error }));
      return false;
    }
    this.stairId = g.id;
    this.voos.push({ a: { x: inicio.x, y: inicio.y }, b });
    this.inicio = { x: b.x, y: b.y, z: inicio.z, levelId: inicio.levelId };
    this.atual = null;
    this.segs = [];
    this.ultimoClique = { xyz: pt, t: agora };
    this.snap.eixoForcado = null;
    this.snap.ultimoEixo = null;
    const lang = this.dono.lang();
    this.dono.env.say(this.dono.texto('tl_msg_stair_created', {
      n: plano.risers, h: cm(plano.riserHeight, lang), t: cm(plano.tread, lang),
      note: plano.partial ? ` ${this.dono.texto('tl_3d_stair_partial')}` : '', warning: '',
    }));
    if (!this.dono.encadear()) this.encerrar();
    return true;
  }

  /** Os componentes do plano no formato do modelo (com ids novos). */
  private componentsFrom(components: ReturnType<typeof componentesDoTraco>): GravacaoEscada3d['components'] {
    return components.map((c) => (c.kind === 'landing'
      ? { id: newId('p'), kind: 'landing' as const, boundary: c.landing.boundary }
      : { id: newId('r'), kind: 'run' as const, boundaryLeft: c.run.boundaryLeft, boundaryRight: c.run.boundaryRight, risers: c.run.risers, path: c.run.path }));
  }

  /** Setas no 3D escolhem o eixo X/Y/Z (Shift trava o último). */
  tecla(tecla: string): boolean {
    if (!this.inicio) return false;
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

  /** Comprimento digitado: o ponto sai do mesmo serviço do traço MEP e o lance grava como um clique. */
  digitou(text: string): boolean {
    const inicio = this.inicio;
    const r = this.resultado;
    if (!inicio || !r) return false;
    const alvo = this.snap.digitar(this.dono.env, text, [inicio.x, inicio.y, inicio.z], [r.x, r.y, inicio.z], this.dono.lang());
    if (!alvo) return false;
    if ('erro' in alvo) {
      this.dono.env.say(alvo.erro);
      return false;
    }
    const b: Vec2 = { x: alvo.xyz[0], y: alvo.xyz[1] };
    if (dist({ x: inicio.x, y: inicio.y }, b) < MIN_DIRECTION) return false;
    const plano = this.planejar([...this.voos, { a: { x: inicio.x, y: inicio.y }, b }], true);
    if ('error' in plano) {
      this.dono.env.say(plano.error);
      return false;
    }
    return this.comitar(plano, b, inicio, [b.x, b.y, inicio.z], Date.now());
  }
}
