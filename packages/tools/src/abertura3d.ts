import { dist, polygonArea, type Vec2 } from '@hestia/geom';
import {
  ceilingTypeThickness,
  floorTypeThickness,
  formatQuantity,
  isCeiling,
  isFloor,
  isRoof,
  isSlab,
  levelElevation,
  roofTypeThickness,
  slabTypeThickness,
  unitsOf,
  type Id,
  type Project,
} from '@hestia/model';
import type { DictKey, Lang } from './i18n.ts';
import { nivelDaSuperficie, type PlanoTrabalho3D } from './planoTrabalho3d.ts';
import { ServicoSnap3D, type ResultadoSnap3D } from './servicoSnap3d.ts';
import type { PointerInfo, SegmentoPrevia3D, ToolEnv } from './types.ts';
import { podeUsarNoPlano } from './visibilidade.ts';

/*
 * ABERTURA NA LAJE/PISO/FORRO/TELHADO na vista 3D (onda 2): o esboço do contorno é feito na própria face clicada
 * (plano da face) e a prévia mostra o furo que será gravado — o mesmo anel, no mesmo plano. Duas ferramentas usam este
 * traço: a abertura por face (furo no elemento apontado) e o poço (o mesmo furo repetido nos elementos horizontais
 * entre o nível de base e o de topo).
 *
 * O ponto é calculado uma vez por evento pela base comum (plano fixo + `ServicoSnap3D`) e a prévia e o clique usam o
 * mesmo resultado. Esc cancela; a gravação é um só passo de desfazer.
 */

export type ModoAbertura3d = 'face' | 'shaft';

type V3 = [number, number, number];

/** Face horizontal (piso, laje, forro ou telhado) sob o ponteiro. */
export interface FaceAbertura3d {
  elementoId: Id;
  nivelId: Id;
  z: number;
}

/** O que a ferramenta de abertura empresta ao traço 3D. */
export interface DonoAbertura3d {
  readonly env: ToolEnv;
  lang(): Lang;
  texto(chave: DictKey, args?: Record<string, string | number>): string;
  modo(): ModoAbertura3d;
  /** Níveis do poço (base e topo), escolhidos na barra; fixados no primeiro clique. */
  niveisDoPoco(nivelDaFace: Id): { base: Id; topo: Id };
  /** Grava os furos: o anel no elemento apontado (face) ou em todos os elementos entre base e topo (poço). */
  gravar(anel: readonly Vec2[], alvo: Id, nivel: Id, zAbs: number, niveis: { base: Id; topo: Id } | null): { ok: boolean; mensagem: string };
}

const EPS = 1e-6;

function espessuraDoElemento(p: Project, id: Id): number {
  const e = p.elements[id];
  if (!e) return 0;
  if (isFloor(e)) return floorTypeThickness(p.floorTypes[e.typeId]!);
  if (isSlab(e)) return slabTypeThickness(p.slabTypes[e.typeId]!);
  if (isCeiling(e)) return ceilingTypeThickness(p.ceilingTypes[e.typeId]!);
  if (isRoof(e)) return roofTypeThickness(p.roofTypes[e.typeId]!);
  return 0;
}

export class TracoAbertura3d {
  private readonly snap = new ServicoSnap3D();
  private pontos: Vec2[] = [];
  private nivel: Id | null = null;
  private zAbs: number | null = null;
  private alvo: Id | null = null;
  private base: Id | null = null;
  private topo: Id | null = null;
  private resultado: ResultadoSnap3D | null = null;
  private ponteiro: PointerInfo | null = null;
  private segs: SegmentoPrevia3D[] = [];
  private faceSob: FaceAbertura3d | null = null;

  constructor(private readonly dono: DonoAbertura3d) {}

  ativo(): boolean {
    return this.pontos.length > 0;
  }

  previsao(): SegmentoPrevia3D[] {
    return this.segs;
  }

  /** Contorno em desenho (para os testes conferirem prévia = resultado). */
  anel(): readonly Vec2[] {
    return this.pontos;
  }

  /** Níveis fixados para o poço (base, topo), ou null antes do primeiro clique. */
  niveisDoPoco(): { base: Id; topo: Id } | null {
    return this.base && this.topo ? { base: this.base, topo: this.topo } : null;
  }

  reiniciar(): void {
    this.snap.reiniciar();
    this.pontos = [];
    this.nivel = null;
    this.zAbs = null;
    this.alvo = null;
    this.base = null;
    this.topo = null;
    this.resultado = null;
    this.ponteiro = null;
    this.segs = [];
    this.faceSob = null;
  }

  /** Face horizontal sob o ponteiro (piso, laje, forro ou telhado), em ordem de distância. */
  private faceDoPonteiro(p: PointerInfo): FaceAbertura3d | null {
    const proj = this.dono.env.project();
    const lista = [...(p.superficies3d ?? [])].sort((a, b) => a.distancia - b.distancia);
    for (const s of lista) {
      if (!podeUsarNoPlano(this.dono.env, s.elementId)) continue;
      const e = proj.elements[s.elementId];
      if (!e || !(isFloor(e) || isSlab(e) || isCeiling(e) || isRoof(e))) continue;
      const nivelId = nivelDaSuperficie(proj, s.elementId, s.ponto[2]) ?? (e as { levelId: Id }).levelId;
      return { elementoId: s.elementId, nivelId, z: s.ponto[2] };
    }
    return null;
  }

  /** Plano horizontal na cota da face (o esboço nunca sai dele). */
  private planoDe(nivel: Id, z: number, xy: Vec2): PlanoTrabalho3D {
    return {
      modo: 'face',
      nivelId: nivel,
      elevacao: levelElevation(this.dono.env.project(), nivel),
      ponto: [xy.x, xy.y, z],
      normal: [0, 0, 1],
      ...(this.alvo ? { elementoId: this.alvo } : {}),
    };
  }

  /** Ponto no 3D pelo cálculo único da base comum, preso ao plano da face. */
  private resolver(p: PointerInfo, plano: PlanoTrabalho3D): ResultadoSnap3D {
    const inicio = this.ultimoAbs();
    const r = this.snap.resolver(this.dono.env, p, {
      planoFixo: plano,
      semSuperficies: true,
      semSnaps: true,
      ...(inicio ? { inicio } : {}),
      lang: this.dono.lang(),
    });
    r.ponto[2] = plano.ponto[2];
    r.z = r.ponto[2] - plano.elevacao;
    return r;
  }

  private ultimoAbs(): V3 | null {
    const q = this.pontos[this.pontos.length - 1];
    if (!q || this.zAbs === null) return null;
    return [q.x, q.y, this.zAbs];
  }

  private tolFechamento(): number {
    return Math.max(0.05, 4 * this.dono.env.metersPerPixel());
  }

  private baseETopo(nivelDaFace: Id): { base: Id; topo: Id } {
    return this.dono.niveisDoPoco(nivelDaFace);
  }

  private zDoNivel(nivel: Id): number {
    return levelElevation(this.dono.env.project(), nivel);
  }

  /** Anel no plano, com a face oposta do furo: base/topo do poço, ou a espessura do elemento na abertura por face. */
  private previaDoFuro(ring: readonly Vec2[], fechado: boolean, z: number): SegmentoPrevia3D[] {
    if (ring.length < 2) return [];
    const out: SegmentoPrevia3D[] = [];
    const lados: Array<{ a: V3; b: V3 }> = [];
    for (let i = 0; i < ring.length - (fechado ? 0 : 1); i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      lados.push({ a: [a.x, a.y, z], b: [b.x, b.y, z] });
    }
    for (const par of lados) out.push(par);
    const zFundo = this.fundoDoFuro(z);
    if (Math.abs(zFundo - z) > 1e-6) {
      for (const par of lados) out.push({ a: [par.a[0], par.a[1], zFundo], b: [par.b[0], par.b[1], zFundo], dashed: true });
      if (fechado) for (const q of ring) out.push({ a: [q.x, q.y, z], b: [q.x, q.y, zFundo], dashed: true });
    }
    return out;
  }

  private fundoDoFuro(z: number): number {
    if (this.dono.modo() === 'shaft' && this.base && this.topo) {
      const baseZ = this.zDoNivel(this.base);
      const topoZ = this.zDoNivel(this.topo);
      return Math.abs(z - topoZ) < Math.abs(z - baseZ) ? baseZ : topoZ;
    }
    if (!this.alvo) return z;
    return z - espessuraDoElemento(this.dono.env.project(), this.alvo);
  }

  private centroDoAnel(ring: readonly Vec2[], z: number): V3 {
    if (ring.length === 0) return [0, 0, z];
    const x = ring.reduce((s, q) => s + q.x, 0) / ring.length;
    const y = ring.reduce((s, q) => s + q.y, 0) / ring.length;
    return [x, y, z];
  }

  mover(p: PointerInfo): void {
    this.ponteiro = p;
    this.segs = [];
    this.resultado = null;
    if (!this.ativo()) {
      const face = this.faceDoPonteiro(p);
      this.faceSob = face;
      if (!face) {
        this.dono.env.say(this.dono.texto('tl_msg_opening_no_face'));
        return;
      }
      const plano = this.planoDe(face.nivelId, face.z, p.raw);
      const r = this.resolver(p, plano);
      this.resultado = r;
      const ponto: V3 = [r.ponto[0], r.ponto[1], r.ponto[2]];
      this.segs = [...r.guias, { a: ponto, b: ponto, point: ponto, ...(r.rotulo ? { label: r.rotulo } : {}) }];
      this.dono.env.say(this.dono.texto(this.dono.modo() === 'face' ? 'tl_hint_opening_face' : 'tl_hint_opening_shaft'));
      return;
    }
    const nivel = this.nivel ?? this.dono.env.levelId();
    const z = this.zAbs ?? 0;
    const plano = this.planoDe(nivel, z, p.raw);
    const r = this.resolver(p, plano);
    this.resultado = r;
    const cursor: Vec2 = { x: r.x, y: r.y };
    const primeiro = this.pontos[0];
    const fechado = this.pontos.length >= 3 && !!primeiro && dist(cursor, primeiro) <= this.tolFechamento();
    const ring = fechado ? [...this.pontos] : [...this.pontos, cursor];
    const previa = this.previaDoFuro(ring, fechado, z);
    const centro = this.centroDoAnel(ring, z);
    const area = ring.length >= 3 ? polygonArea([ring]) : 0;
    const rotulo = this.dono.texto('tl_msg_opening_area', { area: formatQuantity(unitsOf(this.dono.env.project()), 'area', area) });
    this.segs = [
      ...previa,
      ...r.guias,
      { a: centro, b: centro, point: centro, label: rotulo },
    ];
  }

  clique(p: PointerInfo): void {
    this.mover(p);
    const r = this.resultado;
    if (!r) {
      if (!this.ativo()) this.dono.env.say(this.dono.texto('tl_msg_opening_no_face'));
      return;
    }
    const cursor: Vec2 = { x: r.x, y: r.y };
    if (!this.ativo()) {
      const face = this.faceSob;
      if (!face) return;
      this.nivel = face.nivelId;
      this.zAbs = face.z;
      this.alvo = face.elementoId;
      const niveis = this.baseETopo(face.nivelId);
      this.base = niveis.base;
      this.topo = niveis.topo;
      this.pontos = [cursor];
      this.dono.env.say(this.dono.texto(this.dono.modo() === 'face' ? 'tl_msg_opening_face_hint' : 'tl_msg_opening_shaft_hint'));
      return;
    }
    const primeiro = this.pontos[0];
    if (primeiro && this.pontos.length >= 3 && dist(cursor, primeiro) <= this.tolFechamento()) {
      this.fechar();
      return;
    }
    const ultimo = this.pontos[this.pontos.length - 1]!;
    if (dist(cursor, ultimo) < 1e-6) return;
    this.pontos = [...this.pontos, cursor];
    this.dono.env.say(this.dono.texto(this.dono.modo() === 'face' ? 'tl_msg_opening_face_hint' : 'tl_msg_opening_shaft_hint'));
  }

  private fechar(): void {
    if (this.pontos.length < 3) {
      this.dono.env.say(this.dono.texto('tl_msg_degenerate_shape'));
      return;
    }
    const anel = this.pontos;
    const nivel = this.nivel ?? this.dono.env.levelId();
    const alvo = this.alvo;
    const z = this.zAbs ?? this.zDoNivel(nivel);
    if (!alvo) return;
    const area = polygonArea([anel]);
    if (area <= EPS) {
      this.dono.env.say(this.dono.texto('tl_msg_degenerate_shape'));
      return;
    }
    const r = this.dono.gravar(anel, alvo, nivel, z, this.base && this.topo ? { base: this.base, topo: this.topo } : null);
    if (!r.ok) {
      this.dono.env.say(r.mensagem);
      return;
    }
    this.reiniciar();
    this.dono.env.say(r.mensagem);
  }

  tecla(tecla: string): boolean {
    if (!this.ativo()) return false;
    const eixo = this.snap.tecla(tecla);
    if (!eixo) return false;
    this.dono.env.say(this.dono.texto('tl_3d_axis_locked', { eixo: eixo.toUpperCase() }));
    if (this.ponteiro) this.mover(this.ponteiro);
    return true;
  }

  tab(): void {
    this.dono.env.say(this.snap.tab(this.dono.lang()));
    if (this.ponteiro) this.mover(this.ponteiro);
  }

  prompt(): string | null {
    return this.ativo() ? this.snap.prompt(this.dono.lang()) : null;
  }

  /** Comprimento/ângulo/altura digitado no 3D: o ponto sai do mesmo serviço do traçado MEP. */
  digitou(text: string): boolean {
    const inicio = this.ultimoAbs();
    if (!inicio) return false;
    const cursor = this.resultado?.ponto ?? inicio;
    const alvo = this.snap.digitar(this.dono.env, text, inicio, cursor, this.dono.lang());
    if (!alvo) return false;
    if ('erro' in alvo) {
      this.dono.env.say(alvo.erro);
      return false;
    }
    const novo: Vec2 = { x: alvo.xyz[0], y: alvo.xyz[1] };
    const primeiro = this.pontos[0];
    if (primeiro && this.pontos.length >= 3 && dist(novo, primeiro) <= this.tolFechamento()) {
      this.fechar();
      return true;
    }
    const ultimo = this.pontos[this.pontos.length - 1]!;
    if (dist(novo, ultimo) < 1e-6) return false;
    this.pontos = [...this.pontos, novo];
    if (this.ponteiro) this.mover(this.ponteiro);
    return true;
  }

  cancelar(): void {
    this.reiniciar();
    this.dono.env.say(this.dono.texto(this.dono.modo() === 'face' ? 'tl_hint_opening_face' : 'tl_hint_opening_shaft'));
  }
}
