import { dist, type Vec2 } from '@hestia/geom';
import {
  isEspalhamento,
  isWall,
  type Wall,
  makeEspalhamento,
  makePlanta,
  makeTrepadeira,
  type BorrachaEspalhamento,
  type Id,
  type ItemMisturaVegetacao,
  type Project,
} from '@hestia/model';
import { plantasDoEspalhamento } from '@hestia/engine';
import { ToolBase, makeId } from './base.ts';
import type { PointerInfo, ToolEnv } from './types.ts';

/** Semente nova a cada inserção: a variação vem do sorteio, mas fica gravada (a planta não muda ao reabrir). */
function novaSemente(): number {
  return Math.floor(Math.random() * 1e9);
}

/** Mistura de espécies do pincel com os padrões quando a barra ainda não escolheu nada. */
function misturaDaBarra(o: ReturnType<ToolEnv['options']>): ItemMisturaVegetacao[] {
  const m = o.pincelMistura;
  if (m && m.length > 0) return m;
  return [{ especieId: o.plantaEspecieId ?? 'clusia', peso: 1, altura: o.plantaAltura ?? 2, copa: o.plantaCopa ?? 1.5 }];
}

/**
 * Planta: um clique insere uma planta da espécie escolhida na barra, com altura, copa e giro. Cada clique é um passo
 * de desfazer. A prévia mostra o círculo da copa no tamanho real.
 */
export class PlantaTool extends ToolBase {
  readonly id = 'planta';
  readonly label = 'Planta';
  readonly pick3d = true;
  readonly hover3d = true;
  override get hint(): string {
    return this.t('tl_hint_planta');
  }
  protected reset(): void {
    this.items = [];
    this.inf = null;
  }
  protected busy(): boolean {
    return false;
  }
  private circulo(at: Vec2, r: number): Vec2[] {
    const n = 40;
    return Array.from({ length: n }, (_, i) => ({ x: at.x + Math.cos((i / n) * Math.PI * 2) * r, y: at.y + Math.sin((i / n) * Math.PI * 2) * r }));
  }
  override move(p: PointerInfo): void {
    const inf = this.snap(p);
    const o = this.env.options();
    this.items = [{ kind: 'polygon', ring: this.circulo(inf.point, (o.plantaCopa ?? 3) / 2) }, { kind: 'point', at: inf.point }];
  }
  override click(p: PointerInfo): void {
    const at = this.snap(p).point;
    const o = this.env.options();
    const semente = novaSemente();
    const variar = o.plantaVariar !== false;
    const giro = variar ? (semente % 6283) / 1000 : (o.plantaGiro ?? 0);
    const esc = variar ? 0.9 + ((semente >> 4) % 200) / 1000 : 1;
    const planta = makePlanta({
      id: makeId('pl'),
      levelId: this.env.levelId(),
      especieId: o.plantaEspecieId ?? 'clusia',
      at,
      altura: (o.plantaAltura ?? 2) * esc,
      copa: (o.plantaCopa ?? 1.5) * esc,
      giro,
      semente,
      mark: o.placementMark ?? '',
      comments: o.placementComments ?? '',
    });
    this.env.transaction(this.t('tl_undo_planta'), () => this.env.exec({ type: 'addPlanta', planta }));
    this.env.setSelection([planta.id]);
    this.env.say(this.t('tl_msg_planta_criada'));
  }
}

/** Pontos do traçado do pincel, sem excesso: um ponto novo só quando o cursor andou meio raio. */
function rarefeito(pts: Vec2[], passo: number): Vec2[] {
  const out: Vec2[] = [];
  for (const q of pts) if (out.length === 0 || dist(out[out.length - 1]!, q) >= passo) out.push(q);
  return out;
}

/**
 * Pincel de espalhamento. Modos: pintar (arrastar), borracha (arrastar), região (clicar os vértices e confirmar) e
 * cerca viva (clicar a linha e confirmar). Cada pincelada, região, cerca ou passada de borracha é UM passo de
 * desfazer. O arquivo guarda a regra, a semente e as borrachas, nunca cada planta.
 */
export class PincelTool extends ToolBase {
  readonly id = 'pincel';
  readonly label = 'Pincel de plantas';
  readonly pick3d = true;
  readonly hover3d = true;
  private traco: Vec2[] = [];
  private arrastando = false;

  override get hint(): string {
    const m = this.env.options().pincelModo ?? 'pintar';
    return this.t(m === 'borracha' ? 'tl_hint_pincel_borracha' : m === 'regiao' ? 'tl_hint_pincel_regiao' : m === 'cerca' ? 'tl_hint_pincel_cerca' : 'tl_hint_pincel');
  }
  protected reset(): void {
    this.traco = [];
    this.items = [];
    this.arrastando = false;
    this.inf = null;
  }
  protected busy(): boolean {
    return this.traco.length > 0;
  }
  private modo(): 'pintar' | 'borracha' | 'regiao' | 'cerca' {
    return this.env.options().pincelModo ?? 'pintar';
  }
  private raio(): number {
    return this.env.options().pincelRaio ?? 2;
  }
  private disco(at: Vec2, r: number): Vec2[] {
    const n = 36;
    return Array.from({ length: n }, (_, i) => ({ x: at.x + Math.cos((i / n) * Math.PI * 2) * r, y: at.y + Math.sin((i / n) * Math.PI * 2) * r }));
  }
  override move(p: PointerInfo): void {
    const q = this.snap(p).point;
    const m = this.modo();
    if (m === 'pintar' || m === 'borracha') {
      this.items = [{ kind: 'polygon', ring: this.disco(q, this.raio()), dashed: m === 'borracha' }];
    } else if (this.traco.length > 0) {
      const ruta = [...this.traco, q];
      this.items = ruta.slice(1).map((b, i) => ({ kind: 'line' as const, a: ruta[i]!, b, dashed: true }));
      if (m === 'regiao' && ruta.length > 2) this.items.push({ kind: 'line', a: q, b: ruta[0]!, dashed: true });
    } else {
      this.items = [{ kind: 'point', at: q }];
    }
  }
  down(p: PointerInfo): void {
    const m = this.modo();
    if (m !== 'pintar' && m !== 'borracha') return;
    this.arrastando = true;
    this.traco = [this.snap(p).point];
  }
  drag(p: PointerInfo): void {
    if (!this.arrastando) return;
    const q = this.snap(p).point;
    const passo = Math.max(0.05, this.raio() / 2);
    if (dist(this.traco[this.traco.length - 1]!, q) >= passo) this.traco.push(q);
    this.items = [{ kind: 'polygon', ring: this.disco(q, this.raio()), dashed: this.modo() === 'borracha' }, ...this.traco.slice(1).map((b, i) => ({ kind: 'line' as const, a: this.traco[i]!, b }))];
  }
  up(p: PointerInfo): void {
    if (!this.arrastando) return;
    this.arrastando = false;
    const q = this.snap(p).point;
    if (dist(this.traco[this.traco.length - 1]!, q) > 1e-6) this.traco.push(q);
    const pts = rarefeito(this.traco, Math.max(0.05, this.raio() / 2));
    this.traco = [];
    this.items = [];
    if (this.modo() === 'borracha') this.apagar(pts);
    else this.gravar('pincelada', pts, this.raio());
  }
  override click(p: PointerInfo): void {
    const m = this.modo();
    const q = this.snap(p).point;
    if (m === 'regiao' || m === 'cerca') {
      this.traco.push(q);
      this.env.say(this.t(m === 'regiao' ? 'tl_hint_pincel_regiao' : 'tl_hint_pincel_cerca'));
      return;
    }
    // Clique simples: uma pincelada de um ponto só (ou uma borrachada).
    if (m === 'borracha') this.apagar([q]);
    else this.gravar('pincelada', [q], this.raio());
  }
  override confirm(): void {
    const m = this.modo();
    const pts = this.traco;
    this.traco = [];
    this.items = [];
    if (m === 'regiao' && pts.length >= 3) this.gravar('regiao', pts, this.raio());
    else if (m === 'cerca' && pts.length >= 2) this.gravar('cerca', pts, this.raio() / 4);
    else if (pts.length > 0) this.env.say(this.hint);
  }

  private gravar(forma: 'pincelada' | 'regiao' | 'cerca', tracado: Vec2[], raio: number): void {
    const o = this.env.options();
    const esp = makeEspalhamento({
      id: makeId('es'),
      levelId: this.env.levelId(),
      forma,
      tracado,
      mistura: misturaDaBarra(o),
      raio: Math.max(0.05, raio),
      densidade: o.pincelDensidade ?? (forma === 'cerca' ? 1.5 : 0.5),
      variacaoEscala: o.pincelVariacaoEscala ?? 0.2,
      variacaoGiro: o.pincelVariacaoGiro ?? 1,
      distanciaMinima: o.pincelDistanciaMinima ?? 0.4,
      permitirSobreConstrucao: o.pincelPermitirConstrucao === true,
      semente: novaSemente(),
    });
    this.env.transaction(this.t('tl_undo_pincel'), () => this.env.exec({ type: 'addEspalhamento', espalhamento: esp }));
    this.env.setSelection([esp.id]);
    this.env.say(this.t('tl_msg_pincel_criado'));
  }

  /** Borracha: cada espalhamento tocado ganha as borrachas da passada. Tudo numa transação: um Ctrl+Z desfaz a passada. */
  private apagar(pts: Vec2[]): void {
    const p = this.env.project();
    const r = this.raio();
    const borrachas: BorrachaEspalhamento[] = pts.map((at) => ({ at, raio: r }));
    const alvos: { id: Id; borrachas: BorrachaEspalhamento[] }[] = [];
    for (const e of Object.values(p.elements)) {
      if (!isEspalhamento(e) || e.levelId !== this.env.levelId()) continue;
      const toca = plantasDoEspalhamento(p, e).some((g) => borrachas.some((b) => dist(b.at, g.at) <= b.raio));
      if (toca) alvos.push({ id: e.id, borrachas: [...e.borrachas, ...borrachas] });
    }
    if (alvos.length === 0) return;
    this.env.transaction(this.t('tl_undo_borracha'), () => {
      for (const a of alvos) this.env.exec({ type: 'updateEspalhamento', id: a.id, patch: { borrachas: a.borrachas } });
    });
  }
}

/**
 * Trepadeira: clique numa parede ou muro (planta ou 3D). A face é a do lado do clique. Cobertura, espessura, altura e
 * espécie vêm da barra; a folhagem contorna portas e janelas da parede.
 */
/** Paredes do nível memoizadas por projeto: o hover da trepadeira não varre milhares de plantas do projeto a cada pixel. */
const PAREDES_DO_NIVEL = new WeakMap<Project, Map<Id, Wall[]>>();
function paredesDoNivel(p: Project, levelId: Id): Wall[] {
  let porNivel = PAREDES_DO_NIVEL.get(p);
  if (!porNivel) {
    porNivel = new Map();
    PAREDES_DO_NIVEL.set(p, porNivel);
  }
  const guardadas = porNivel.get(levelId);
  if (guardadas) return guardadas;
  const lista = Object.values(p.elements).filter((e): e is Wall => isWall(e) && e.levelId === levelId);
  porNivel.set(levelId, lista);
  return lista;
}

export class TrepadeiraTool extends ToolBase {
  readonly id = 'trepadeira';
  readonly label = 'Trepadeira';
  readonly pick3d = true;
  readonly hover3d = true;
  override get hint(): string {
    return this.t('tl_hint_trepadeira');
  }
  protected reset(): void {
    this.items = [];
    this.inf = null;
  }
  protected busy(): boolean {
    return false;
  }
  private paredeSob(p: PointerInfo): { id: Id; face: 'a' | 'b' } | null {
    const proj = this.env.project();
    const alvo = p.hit3d ?? null;
    let melhor: { id: Id; d: number; lado: number } | null = null;
    for (const e of paredesDoNivel(proj, this.env.levelId())) {
      if (alvo && e.id !== alvo) continue;
      const dx = e.b.x - e.a.x;
      const dy = e.b.y - e.a.y;
      const l2 = dx * dx + dy * dy;
      if (l2 < 1e-9) continue;
      const t = Math.max(0, Math.min(1, ((p.raw.x - e.a.x) * dx + (p.raw.y - e.a.y) * dy) / l2));
      const px = e.a.x + t * dx;
      const py = e.a.y + t * dy;
      const d = Math.hypot(p.raw.x - px, p.raw.y - py);
      if (d < (melhor?.d ?? Infinity)) melhor = { id: e.id, d, lado: dx * (p.raw.y - e.a.y) - dy * (p.raw.x - e.a.x) };
    }
    const tol = alvo ? 50 : Math.max(0.6, this.env.metersPerPixel() * 12);
    if (!melhor || melhor.d > tol) return null;
    return { id: melhor.id, face: melhor.lado >= 0 ? 'a' : 'b' };
  }
  override move(p: PointerInfo): void {
    const h = this.paredeSob(p);
    this.items = h ? [{ kind: 'highlight', ids: [h.id] }] : [];
  }
  blocked(): boolean {
    return this.items.length === 0;
  }
  override click(p: PointerInfo): void {
    const h = this.paredeSob(p);
    if (!h) {
      this.env.say(this.t('tl_msg_trepadeira_sem_parede'));
      return;
    }
    const o = this.env.options();
    const t = makeTrepadeira({
      id: makeId('tr'),
      levelId: this.env.levelId(),
      hostId: h.id,
      face: h.face,
      especieId: o.plantaEspecieId ?? 'clusia',
      cobertura: o.trepadeiraCobertura ?? 0.8,
      espessura: o.trepadeiraEspessura ?? 0.15,
      altura: o.trepadeiraAltura ?? 3,
      semente: novaSemente(),
    });
    this.env.transaction(this.t('tl_undo_trepadeira'), () => this.env.exec({ type: 'addTrepadeira', trepadeira: t }));
    this.env.setSelection([t.id]);
    this.env.say(this.t('tl_msg_trepadeira_criada'));
  }
}
