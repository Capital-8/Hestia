import { dist, type Vec2 } from '@hestia/geom';
import { makePool, newId, poolOutline, poolTypes, poolTypeOf, type Pool, type PoolShape, type PoolType, type Project } from '@hestia/model';
import { ToolBase } from './base.ts';
import { contextoDeTraco, RascunhoPolilinha } from './desenhoPolilinha.ts';
import type { PointerInfo, PreviewItem } from './types.ts';

/**
 * Piscina (decisão do dono, 13/12): cria a piscina por forma pronta, em um clique de criação (um passo de desfazer).
 *
 * - Retangular, em L e oval: dois cantos opostos.
 * - Redonda: centro e raio.
 * - Contorno livre: clique os vértices e Enter conclui (linhas). Para arcos, use "Piscina por contorno" na faixa, que
 *   abre o modo de perímetro com linhas e arcos.
 *
 * A altura da água, a espessura da caixa e os revestimentos vêm do tipo; o painel de propriedades edita as medidas.
 */
export class PoolTool extends ToolBase {
  readonly id = 'pool';
  readonly label = 'Piscina';
  override get hint(): string {
    return this.t('tl_hint_pool', { shape: this.nomeDaForma() });
  }

  protected forma: PoolShape = 'rect';
  private a: Vec2 | null = null;
  private readonly r = new RascunhoPolilinha();
  /** Último comprimento/ângulo em andamento, quando o usuário digita. */
  private _typeId: string | null = null;

  get shape(): PoolShape {
    return this.forma;
  }

  set shape(s: PoolShape) {
    if (s === this.forma) return;
    this.forma = s;
    this.reset();
    this.env.say(this.hint);
  }

  get typeId(): string | null {
    return this._typeId;
  }

  set typeId(id: string | null) {
    this._typeId = id;
    this.reset();
  }

  /** Troca a forma com Tab, como a massa e a parede fazem com os perfis. */
  override tab(): void {
    const ordem: PoolShape[] = ['rect', 'lshape', 'oval', 'circle', 'free'];
    this.shape = ordem[(ordem.indexOf(this.forma) + 1) % ordem.length]!;
  }

  protected reset(): void {
    this.a = null;
    this.r.limpar();
    this.items = [];
    this.inf = null;
  }

  protected busy(): boolean {
    return this.a !== null || this.r.ativo;
  }

  private nomeDaForma(): string {
    return this.t(
      this.forma === 'rect' ? 'tl_pool_shape_rect'
        : this.forma === 'lshape' ? 'tl_pool_shape_l'
          : this.forma === 'oval' ? 'tl_pool_shape_oval'
            : this.forma === 'circle' ? 'tl_pool_shape_circle'
              : 'tl_pool_shape_free',
    );
  }

  private tipoDoProjeto(p: Project): PoolType {
    const want = this._typeId ?? this.env.options().poolTypeId ?? null;
    return want ? poolTypeOf(p.poolTypes, want, this.uiLang()) : (Object.values(p.poolTypes ?? {})[0] ?? poolTypes(this.uiLang())[0]!);
  }

  /** Projeto com uma piscina em andamento, para a prévia e para o commit. */
  private montar(a: Vec2, b: Vec2, p: Project): Omit<Pool, 'order'> {
    const type = this.tipoDoProjeto(p);
    const id = 'preview';
    if (this.forma === 'circle') {
      return makePool({ id, levelId: this.env.levelId(), typeId: type.id, shape: 'circle', params: { center: a, radius: Math.max(0.05, dist(a, b)) } });
    }
    if (this.forma === 'free') {
      return makePool({ id, levelId: this.env.levelId(), typeId: type.id, shape: 'free', boundary: [a, b] });
    }
    const width = Math.max(0.1, Math.abs(b.x - a.x));
    const length = Math.max(0.1, Math.abs(b.y - a.y));
    return makePool({
      id,
      levelId: this.env.levelId(),
      typeId: type.id,
      shape: this.forma,
      params: {
        center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        width,
        length,
        legWidth: Math.min(width, length) / 3,
        rx: width / 2,
        ry: length / 2,
        radius: Math.min(width, length) / 2,
      },
    });
  }

  private previewItems(p: Project): PreviewItem[] {
    if (this.forma === 'free') {
      const itens: PreviewItem[] = [];
      const pts = this.r.pts;
      for (let i = 1; i < pts.length; i++) itens.push({ kind: 'line', a: pts[i - 1]!, b: pts[i]! });
      if (this.r.ultimo && this.inf) itens.push({ kind: 'line', a: this.r.ultimo, b: this.inf.point, dashed: true });
      return itens;
    }
    if (!this.a || !this.inf) return [];
    const pool = this.montar(this.a, this.inf.point, p);
    return [{ kind: 'polygon', ring: poolOutline(pool as Pool, this.tipoDoProjeto(p)) }];
  }

  override move(p: PointerInfo): void {
    const base = this.forma === 'free' ? this.r.ultimo : this.a;
    this.inf = this.snap(p, contextoDeTraco(base));
    this.items = this.previewItems(this.env.project());
  }

  override click(p: PointerInfo): void {
    const q = this.snap(p, contextoDeTraco(this.forma === 'free' ? this.r.ultimo : this.a)).point;
    const project = this.env.project();
    if (this.forma === 'free') {
      if (!this.r.adicionar(q)) return;
      this.a = this.r.ultimo;
      this.items = this.previewItems(project);
      this.env.say(this.t('tl_pool_free_next'));
      return;
    }
    if (!this.a) {
      this.a = q;
      this.env.say(this.t('tl_pool_second', { shape: this.nomeDaForma() }));
      return;
    }
    if (dist(this.a, q) < 1e-6) return;
    this.criar(this.montar(this.a, q, project), project);
  }

  override confirm(): void {
    if (this.forma === 'free') {
      const pts = this.r.pts;
      if (pts.length < 3) {
        this.env.say(this.t('tl_pool_free_min'));
        return;
      }
      const p = this.env.project();
      const type = this.tipoDoProjeto(p);
      const pool = makePool({ id: 'preview', levelId: this.env.levelId(), typeId: type.id, shape: 'free', boundary: pts });
      this.criar(pool, p);
      return;
    }
    super.confirm();
  }

  override type(text: string): boolean {
    // O comprimento digitado é tratado pelo rascunho livre; nas formas prontas, os campos do painel editam as medidas.
    if (this.forma !== 'free' || !this.r.ultimo) return false;
    const q = this.r.pontoDigitado(this.env, text, this.inf, this.raw);
    if (!q) return true;
    if (!this.r.adicionar(q)) return true;
    this.a = this.r.ultimo;
    this.items = this.previewItems(this.env.project());
    return true;
  }

  private criar(pool: Omit<Pool, 'order'>, project: Project): void {
    const type = this.tipoDoProjeto(project);
    const interno = type.defaultInternals?.map((i) => ({ ...i, id: `${i.kind}_${newId('i')}` }));
    const el = {
      ...pool,
      id: newId('piscina'),
      internals: interno ? interno : undefined,
      mark: '',
      comments: '',
    } as Omit<Pool, 'order'>;
    this.env.transaction('Criar piscina', () => {
      this.env.exec({ type: 'addPool', pool: el });
      this.env.setSelection([el.id]);
    });
    this.env.done();
    this.reset();
  }
}

/**
 * Piscina por contorno: a faixa desvia a escolha para o modo de perímetro (`PerimeterMode.intercepta`), que desenha
 * linhas e arcos e grava `shape: 'free'`. A classe existe só para o registro; não chega a ser ativada.
 */
export class PoolContourTool extends ToolBase {
  readonly id = 'poolContour';
  readonly label = 'Piscina por contorno';
  override get hint(): string {
    return this.t('tl_hint_pool', { shape: this.t('tl_pool_shape_free') });
  }

  protected reset(): void {
    // O modo de perímetro assume antes desta classe ser ativada.
  }

  protected busy(): boolean {
    return false;
  }
}
