/* eslint-disable max-lines -- contorno 3D: pontos, escolha de paredes, prévia da peça e cotas no mesmo traço */
import {
  arcFromSagitta,
  arcSample,
  dist,
  type SketchDraft,
  type SketchSeg,
  type SketchTarget,
  type Vec2,
} from '@hestia/geom';
import {
  formatQuantity,
  levelElevation,
  unitsOf,
  type Id,
} from '@hestia/model';
import { paredeSobPonteiro3d } from './calculadorPosicao3d.ts';
import { cotasDoPlano, segmentosDasCotas } from './cotasTemporarias3d.ts';
import type { DictKey, Lang } from './i18n.ts';
import { addSegs, closeAnalysis, newDraft, SKETCH_DEFAULTS } from './perimeterSession.ts';
import { intersecaoRaioPlano, nivelDaSuperficie, type PlanoTrabalho3D } from './planoTrabalho3d.ts';
import { eaveOutlinePerEdge } from './roofGeom.ts';
import { ServicoSnap3D, type ResultadoSnap3D } from './servicoSnap3d.ts';
import { faceCandidates, type SketchCtx } from './sketchPickFace.ts';
import type { PointerInfo, SegmentoPrevia3D, ToolEnv } from './types.ts';
import { podeUsarNoPlano } from './visibilidade.ts';

/*
 * Contorno no 3D (onda 2): piso, laje, forro e telhado desenhados direto na vista 3D, pela base comum
 * (`planoTrabalho3d`, `calculadorPosicao3d`, `servicoSnap3d` e `cotasTemporarias3d`).
 *
 * - O plano de trabalho é o do nível clicado, na cota do elemento: piso no nível; laje e forro na cota do
 *   deslocamento do tipo; telhado no topo das paredes do nível (ou no deslocamento da barra).
 * - O cálculo do ponto é único por evento; a prévia e o clique usam o mesmo resultado.
 * - Fechamento no primeiro ponto (ou quando o circuito de paredes fecha); Esc cancela; a gravação é um só desfazer.
 * - "Escolher paredes": o clique na parede acrescenta a face ou o eixo ao contorno, como a captura da planta.
 */

export type AlvoContorno3d = 'floor' | 'slab' | 'ceiling' | 'roof';

const TARGET: Record<AlvoContorno3d, SketchTarget> = {
  floor: 'floor',
  slab: 'slab',
  ceiling: 'ceiling',
  roof: 'roof',
};

/** O que a ferramenta empresta ao contorno 3D (tipo, cota, espessura e transação de criação). */
export interface DonoContorno3d {
  readonly env: ToolEnv;
  lang(): Lang;
  texto(chave: DictKey, args?: Record<string, string | number>): string;
  /** Alvo do esboço (o mesmo do perímetro da planta). */
  alvo(): AlvoContorno3d;
  /** Tipo ativo da barra. */
  tipoId(): Id;
  /** Cota do plano de desenho, relativa ao nível (topo do elemento). */
  cota(nivelId: Id): number;
  /** Espessura total do tipo, para a prévia da peça. */
  espessura(): number;
  /** Modo "escolher paredes": o clique na parede acrescenta a face/eixo ao contorno. */
  escolherParedes(): boolean;
  /** Inclinação padrão do telhado (%), como na barra da planta. */
  inclinacao(): number;
  /** Balanço do beiral do telhado (m), como na barra da planta. */
  beiral(): number;
  /** Grava o esboço fechado num só passo de desfazer. */
  gravar(draft: SketchDraft, nivelId: Id): { ok: boolean; message: string; id?: Id };
  /** Prévia extra dos painéis da laje no contorno fechado (opcional; só a ferramenta Laje usa). */
  paineisPrevia?(ring: readonly Vec2[], zAbs: number, fechado: boolean, nivelId: Id): SegmentoPrevia3D[];
}

type V3 = [number, number, number];

/** Segmentos entre os pontos do ringue (sem repetir o primeiro). */
function lados(ring: readonly Vec2[], z: number): Array<{ a: V3; b: V3 }> {
  const out: Array<{ a: V3; b: V3 }> = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    out.push({ a: [a.x, a.y, z], b: [b.x, b.y, z] });
  }
  return out;
}

/** Pontos do segmento (arco amostrado com erro de corda de 2 mm), do início para o fim. */
function amostrar(seg: Pick<SketchSeg, 'a' | 'b' | 'sag'>): Vec2[] {
  if (!seg.sag) return [seg.a, seg.b];
  const arc = arcFromSagitta(seg.a, seg.b, seg.sag);
  if (!arc) return [seg.a, seg.b];
  return arcSample(arc, 0, arc.length, 0, 0.002);
}

/** Mesmo segmento nos dois sentidos (tolerância de 1 mm). */
function mesmoSegmento(a: Pick<SketchSeg, 'a' | 'b'>, b: Pick<SketchSeg, 'a' | 'b'>): boolean {
  const e = 1e-3;
  return (dist(a.a, b.a) <= e && dist(a.b, b.b) <= e) || (dist(a.a, b.b) <= e && dist(a.b, b.a) <= e);
}

/** Solda pontas de segmentos vizinhos que o motor deixou a poucos milímetros (faces esquadrejadas de paredes). */
function soldarSegmentos(segs: readonly SketchSeg[], tol: number): SketchSeg[] {
  const out = segs.map((s) => ({ ...s, a: { ...s.a }, b: { ...s.b } }));
  for (let guard = 0; guard < 8; guard++) {
    let mudou = false;
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const si = out[i]!;
        const sj = out[j]!;
        for (const pi of ['a', 'b'] as const) {
          for (const pj of ['a', 'b'] as const) {
            if (dist(si[pi], sj[pj]) > 1e-9 && dist(si[pi], sj[pj]) <= tol) {
              // O primeiro segmento manda: a face já capturada não se mexe, e a vizinha encosta nela.
              sj[pj] = { ...si[pi] };
              mudou = true;
            }
          }
        }
      }
    }
    if (!mudou) break;
  }
  return out;
}

export class TracoContorno3d {
  private readonly snap = new ServicoSnap3D();
  private segs: SegmentoPrevia3D[] = [];
  /** Pontos do contorno livre, sem repetir o primeiro. */
  private pontos: Vec2[] = [];
  /** Segmentos escolhidos nas paredes ("escolher paredes"), como no esboço da planta. */
  private segsParede: SketchSeg[] = [];
  /** Nível congelado no primeiro clique; a cota do plano sai dele. */
  private nivel: Id | null = null;
  private plano: PlanoTrabalho3D | null = null;
  private resultado: ResultadoSnap3D | null = null;
  private ponteiro: PointerInfo | null = null;
  private cicloParede = 0;
  private hoverParede: { seg: SketchSeg; label: string } | null = null;

  constructor(private readonly dono: DonoContorno3d) {}

  /** Há um contorno em andamento (ponto ou parede já clicados). */
  ativo(): boolean {
    return this.pontos.length > 0 || this.segsParede.length > 0;
  }

  previsao(): SegmentoPrevia3D[] {
    return this.segs;
  }

  reiniciar(): void {
    this.snap.reiniciar();
    this.pontos = [];
    this.segsParede = [];
    this.nivel = null;
    this.plano = null;
    this.resultado = null;
    this.ponteiro = null;
    this.cicloParede = 0;
    this.hoverParede = null;
    this.segs = [];
  }

  private alvo(): AlvoContorno3d {
    return this.dono.alvo();
  }

  private defaults(): { slopePct: number; overhang: number } {
    return this.alvo() === 'roof'
      ? { slopePct: this.dono.inclinacao(), overhang: this.dono.beiral() }
      : { slopePct: SKETCH_DEFAULTS.slopePct, overhang: SKETCH_DEFAULTS.overhang };
  }

  private draftDe(pontos: readonly Vec2[]): SketchDraft {
    const n = pontos.length;
    const segs = pontos.map((p, i) => ({ a: p, b: pontos[(i + 1) % n]! }));
    return addSegs(newDraft(TARGET[this.alvo()], this.defaults()), segs);
  }

  private draftDasParedes(): SketchDraft {
    const segs = this.segsParede.map((s) => ({ a: s.a, b: s.b, ...(s.sag ? { sag: s.sag } : {}) }));
    return addSegs(newDraft(TARGET[this.alvo()], this.defaults()), segs);
  }

  /** Nível do plano de trabalho "outro nível"; senão o da superfície mais próxima sob o raio; sem superfície, o nível ativo. */
  private nivelDoPonteiro(p: PointerInfo): Id {
    const proj = this.dono.env.project();
    // O plano de trabalho escolhido na barra do 3D ("outro nível") manda, como na parede: vale mesmo sem superfície sob o raio.
    const cfg = this.dono.env.options().plano3d;
    if (cfg?.modo === 'outroNivel' && cfg.nivelId && proj.levels.some((l) => l.id === cfg.nivelId)) return cfg.nivelId;
    const lista = [...(p.superficies3d ?? [])].sort((a, b) => a.distancia - b.distancia);
    for (const s of lista) {
      if (!podeUsarNoPlano(this.dono.env, s.elementId)) continue;
      const n = nivelDaSuperficie(proj, s.elementId, s.ponto[2]);
      if (n) return n;
    }
    return this.dono.env.levelId();
  }

  /** Plano horizontal na cota do elemento, no nível congelado (ou no nível sob o cursor antes do primeiro clique). */
  private planoDe(p: PointerInfo): PlanoTrabalho3D {
    const proj = this.dono.env.project();
    const nivel = this.nivel ?? this.nivelDoPonteiro(p);
    const elevacao = levelElevation(proj, nivel) + this.dono.cota(nivel);
    const hit = p.ray3d ? intersecaoRaioPlano(p.ray3d, [0, 0, elevacao], [0, 0, 1]) : null;
    const ponto: V3 = hit ?? [p.raw.x, p.raw.y, elevacao];
    return { modo: 'nivel', nivelId: nivel, elevacao: levelElevation(proj, nivel), ponto, normal: [0, 0, 1] };
  }

  /** Ponto no 3D pelo cálculo único da base comum, preso ao plano e com snaps/inferência. */
  private resolver(p: PointerInfo, plano: PlanoTrabalho3D): ResultadoSnap3D {
    const inicio = this.ultimoAbs();
    const r = this.snap.resolver(this.dono.env, p, {
      planoFixo: plano,
      semSuperficies: true,
      semSnaps: true,
      ...(inicio ? { inicio } : {}),
      lang: this.dono.lang(),
    });
    return this.naGrade(r, plano);
  }

  /** Sem referência nem eixo, o ponto cai na grade discreta do projeto. */
  private naGrade(r: ResultadoSnap3D, plano: PlanoTrabalho3D): ResultadoSnap3D {
    if (r.tipo === 'livre') {
      const passo = this.dono.env.gridStep();
      if (passo > 0) {
        const x = Math.round(r.ponto[0] / passo) * passo;
        const y = Math.round(r.ponto[1] / passo) * passo;
        r.ponto[0] = x;
        r.ponto[1] = y;
        r.x = x;
        r.y = y;
      }
    }
    // O contorno é sempre no plano do elemento: uma referência de tubo em outra cota não tira o ponto do plano.
    r.ponto[2] = plano.ponto[2];
    r.z = r.ponto[2] - plano.elevacao;
    return r;
  }

  private ultimoAbs(): V3 | null {
    const p = this.pontos[this.pontos.length - 1];
    if (!p || !this.plano) return null;
    return [p.x, p.y, this.plano.ponto[2]];
  }

  private tolFechamento(): number {
    return Math.max(0.05, 4 * this.dono.env.metersPerPixel());
  }

  private tolParede(): number {
    return Math.max(0.08, 10 * this.dono.env.metersPerPixel());
  }

  /** Tolerância para encostar pontas de faces vizinhas (o motor deixa alguns milímetros). */
  private tolSolda(): number {
    return Math.max(0.02, 3 * this.dono.env.metersPerPixel());
  }

  /** Comprimento/ângulo do trecho em desenho, como no traço da parede. */
  private rotuloDoTrecho(a: Vec2, b: Vec2): string {
    const u = unitsOf(this.dono.env.project());
    const ang = ((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI + 360) % 360;
    return `${formatQuantity(u, 'length', dist(a, b))} · ${ang.toFixed(1)}°`; // units-ok: ângulo do rótulo do traço, uma casa fixa como no traço MEP
  }

  /** No telhado fechado, a prévia mostra o beiral (o mesmo contorno que o commit grava). */
  private contornoDaPrevia(ring: readonly Vec2[], fechado: boolean): readonly Vec2[] {
    if (!fechado || this.alvo() !== 'roof' || ring.length < 3) return ring;
    return eaveOutlinePerEdge(ring.map((q) => ({ ...q })), ring.map(() => this.dono.beiral()));
  }

  private anelPrevia(ring: readonly Vec2[], zAbs: number, fechado: boolean): SegmentoPrevia3D[] {
    const out: SegmentoPrevia3D[] = [];
    if (ring.length < 2) return out;
    const esp = this.dono.espessura();
    const zb = zAbs - esp;
    const pares = fechado ? lados(ring, zAbs) : ring.slice(0, -1).map((a, i) => {
      const b = ring[i + 1]!;
      return { a: [a.x, a.y, zAbs] as V3, b: [b.x, b.y, zAbs] as V3 };
    });
    for (const par of pares) {
      out.push({ a: par.a, b: par.b });
      if (esp > 1e-9) out.push({ a: [par.a[0], par.a[1], zb], b: [par.b[0], par.b[1], zb] });
    }
    if (esp > 1e-9) {
      for (const q of ring) out.push({ a: [q.x, q.y, zAbs], b: [q.x, q.y, zb] });
    }
    return out;
  }

  private cotas(plano: PlanoTrabalho3D, ponto: readonly [number, number, number]): SegmentoPrevia3D[] {
    const cotas = cotasDoPlano(this.dono.env.project(), plano, ponto);
    const u = unitsOf(this.dono.env.project());
    return segmentosDasCotas(cotas, (v) => formatQuantity(u, 'length', v));
  }

  private moverPontos(p: PointerInfo): void {
    const plano = this.planoDe(p);
    const r = this.resolver(p, plano);
    this.plano = plano;
    this.resultado = r;
    const cursor: V3 = [r.ponto[0], r.ponto[1], r.ponto[2]];
    const primeiro = this.pontos[0];
    const fechado = this.pontos.length >= 3 && !!primeiro && dist({ x: cursor[0], y: cursor[1] }, primeiro) <= this.tolFechamento();
    const ring = this.pontos.length
      ? (fechado ? [...this.pontos] : [...this.pontos, { x: cursor[0], y: cursor[1] }])
      : [];
    const ultimo = this.pontos[this.pontos.length - 1];
    const rotulo = ultimo
      ? [r.rotulo, this.rotuloDoTrecho(ultimo, { x: cursor[0], y: cursor[1] })].filter((t) => t.length > 0).join(' · ')
      : r.rotulo;
    const paineis = ring.length >= 3 ? (this.dono.paineisPrevia?.(ring, cursor[2], fechado, this.nivel ?? plano.nivelId) ?? []) : [];
    this.segs = [
      ...(ring.length ? this.anelPrevia(this.contornoDaPrevia(ring, fechado), cursor[2], fechado) : []),
      ...paineis,
      ...this.cotas(plano, cursor),
      { a: cursor, b: cursor, point: cursor, ...(rotulo ? { label: rotulo } : {}) },
    ];
    if (!this.ativo()) this.dono.env.say(this.dono.texto('tl_3d_contour_hint'));
  }

  private ctxParede(plano: PlanoTrabalho3D): SketchCtx {
    const env = this.dono.env;
    return {
      project: () => env.project(),
      levelId: () => plano.nivelId,
      ...(env.hiddenInView ? { hiddenInView: () => env.hiddenInView!() } : {}),
      lang: () => this.dono.lang(),
    };
  }

  /** Face ou eixo de parede sob o ponto, na ordem de distância (Tab percorre). */
  private candidatoParede(plano: PlanoTrabalho3D, q: Vec2): { seg: SketchSeg; label: string } | null {
    const topDefault = this.alvo() === 'roof' || this.alvo() === 'ceiling';
    const cands = faceCandidates(this.ctxParede(plano), q, this.tolParede(), { topDefault })
      .filter((c) => c.kind === 'face' || c.kind === 'axis' || c.kind === 'topFace');
    if (cands.length === 0) return null;
    const c = cands[((this.cicloParede % cands.length) + cands.length) % cands.length]!;
    return { seg: c.seg, label: c.label };
  }

  private moverParedes(p: PointerInfo): void {
    const plano = this.planoDe(p);
    const parede = paredeSobPonteiro3d(this.dono.env, p);
    const q = parede ? { x: parede.ponto[0], y: parede.ponto[1] } : { x: plano.ponto[0], y: plano.ponto[1] };
    const cand = parede ? this.candidatoParede(plano, q) : null;
    this.plano = plano;
    this.resultado = null;
    this.hoverParede = cand;
    const z = levelElevation(this.dono.env.project(), this.nivel ?? plano.nivelId) + this.dono.cota(this.nivel ?? plano.nivelId);
    const marcador: V3 = [q.x, q.y, z];
    const segs: SegmentoPrevia3D[] = [];
    if (cand) {
      const pts = amostrar(cand.seg);
      const anel = pts.length > 1 ? pts.slice(0, -1).map((a, i) => ({ a: [a.x, a.y, z] as V3, b: [pts[i + 1]!.x, pts[i + 1]!.y, z] as V3 })) : [];
      segs.push(...anel, { a: marcador, b: marcador, point: marcador, label: cand.label });
    } else {
      segs.push({ a: marcador, b: marcador, point: marcador });
    }
    if (this.segsParede.length) {
      const draft = this.draftDasParedes();
      const analise = closeAnalysis(draft);
      const loop = analise.ok ? analise.loops.find((l) => l.role === 'outer') : undefined;
      if (loop) segs.push(...this.anelPrevia(this.contornoDaPrevia(loop.ring, true), z, true));
      else {
        for (const s of this.segsParede) {
          const pts = amostrar(s);
          for (let i = 1; i < pts.length; i++) segs.push({ a: [pts[i - 1]!.x, pts[i - 1]!.y, z], b: [pts[i]!.x, pts[i]!.y, z] });
        }
      }
    }
    this.segs = [...segs, ...this.cotas(plano, marcador)];
    if (!cand) this.dono.env.say(this.dono.texto('tl_3d_contour_no_wall'));
    else if (!this.ativo()) this.dono.env.say(this.dono.texto('tl_3d_contour_walls_hint'));
  }

  mover(p: PointerInfo): void {
    this.ponteiro = p;
    if (this.dono.escolherParedes()) this.moverParedes(p);
    else this.moverPontos(p);
  }

  private fechar(draft: SketchDraft): void {
    const nivel = this.nivel ?? this.plano?.nivelId ?? this.dono.env.levelId();
    const r = this.dono.gravar(draft, nivel);
    if (!r.ok) {
      this.dono.env.say(r.message);
      return;
    }
    this.reiniciar();
    this.dono.env.say(r.message);
  }

  private fecharPontos(): void {
    if (this.pontos.length < 3) {
      this.dono.env.say(this.dono.texto('tl_msg_degenerate_shape'));
      return;
    }
    this.fechar(this.draftDe(this.pontos));
  }

  private clicarPonto(p: PointerInfo): void {
    this.moverPontos(p);
    const r = this.resultado;
    if (!r) return;
    const novo = { x: r.x, y: r.y };
    const primeiro = this.pontos[0];
    if (!primeiro) {
      this.nivel = r.levelId;
      this.pontos = [novo];
      this.dono.env.say(this.dono.texto('tl_3d_contour_hint'));
      return;
    }
    if (dist(novo, primeiro) <= this.tolFechamento()) {
      if (this.pontos.length >= 3) this.fecharPontos();
      else this.dono.env.say(this.dono.texto('tl_msg_degenerate_shape'));
      return;
    }
    const ultimo = this.pontos[this.pontos.length - 1]!;
    if (dist(novo, ultimo) < 1e-6) return;
    this.pontos = [...this.pontos, novo];
    this.dono.env.say(this.dono.texto('tl_3d_contour_hint'));
  }

  private clicarParede(p: PointerInfo): void {
    this.moverParedes(p);
    const cand = this.hoverParede;
    if (!cand) {
      this.dono.env.say(this.dono.texto('tl_3d_contour_no_wall'));
      return;
    }
    if (this.segsParede.some((s) => mesmoSegmento(s, cand.seg))) {
      this.dono.env.say(this.dono.texto('tl_msg_line_in_sketch'));
      return;
    }
    if (this.nivel === null) this.nivel = this.plano?.nivelId ?? this.dono.env.levelId();
    this.segsParede = soldarSegmentos([...this.segsParede, cand.seg], this.tolSolda());
    this.dono.env.say(this.dono.texto('tl_3d_contour_wall_added', { n: this.segsParede.length }));
    const draft = this.draftDasParedes();
    if (closeAnalysis(draft).ok) this.fechar(draft);
  }

  clique(p: PointerInfo): void {
    if (this.dono.escolherParedes()) this.clicarParede(p);
    else this.clicarPonto(p);
  }

  /** Setas no 3D escolhem o eixo X/Y/Z (Shift trava o último). */
  tecla(tecla: string): boolean {
    if (!this.ativo() || this.dono.escolherParedes()) return false;
    const eixo = this.snap.tecla(tecla);
    if (!eixo) return false;
    this.dono.env.say(this.dono.texto('tl_3d_axis_locked', { eixo: eixo.toUpperCase() }));
    if (this.ponteiro) this.moverPontos(this.ponteiro);
    return true;
  }

  /** Tab alterna o campo digitado (livre) ou o candidato de parede ("escolher paredes"). */
  tab(): void {
    if (this.dono.escolherParedes()) {
      this.cicloParede += 1;
      if (this.ponteiro) this.moverParedes(this.ponteiro);
      return;
    }
    this.dono.env.say(this.snap.tab(this.dono.lang()));
    if (this.ponteiro) this.moverPontos(this.ponteiro);
  }

  prompt(): string | null {
    return this.ativo() && !this.dono.escolherParedes() ? this.snap.prompt(this.dono.lang()) : null;
  }

  /** Comprimento/ângulo/altura digitado no 3D: o ponto sai do mesmo serviço do traçado MEP. */
  digitou(text: string): boolean {
    if (this.dono.escolherParedes()) return false;
    const inicio = this.ultimoAbs();
    if (!inicio) return false;
    const cursor = this.resultado?.ponto ?? inicio;
    const alvo = this.snap.digitar(this.dono.env, text, inicio, cursor, this.dono.lang());
    if (!alvo) return false;
    if ('erro' in alvo) {
      this.dono.env.say(alvo.erro);
      return false;
    }
    const novo = { x: alvo.xyz[0], y: alvo.xyz[1] };
    const primeiro = this.pontos[0];
    if (primeiro && dist(novo, primeiro) <= this.tolFechamento()) {
      if (this.pontos.length >= 3) this.fecharPontos();
      else this.dono.env.say(this.dono.texto('tl_msg_degenerate_shape'));
      return true;
    }
    const ultimo = this.pontos[this.pontos.length - 1]!;
    if (dist(novo, ultimo) < 1e-6) return false;
    this.pontos = [...this.pontos, novo];
    if (this.ponteiro) this.moverPontos(this.ponteiro);
    return true;
  }

  cancelar(): void {
    this.reiniciar();
    this.dono.env.say(this.dono.texto('tl_3d_contour_cancelled'));
  }

  /** Contorno fechado do esboço (para o teste e para a interface conferir o fechamento). */
  fechado(): boolean {
    if (this.pontos.length >= 3) return closeAnalysis(this.draftDe(this.pontos)).ok;
    if (this.segsParede.length === 0) return false;
    return closeAnalysis(this.draftDasParedes()).ok;
  }

  /** Segmentos escolhidos nas paredes (para a interface conferir e para os testes). */
  segmentosParede(): readonly SketchSeg[] {
    return this.segsParede;
  }

  /** Espessura do tipo ativo (a mesma que a prévia desenha). */
  espessura(): number {
    return this.dono.espessura();
  }

  /** Cota absoluta do plano atual (para a interface/teste). */
  cotaAbsoluta(): number | null {
    if (!this.plano) return null;
    return this.plano.ponto[2];
  }
}
