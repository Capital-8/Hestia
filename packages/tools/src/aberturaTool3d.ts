import { pointInRing, polygonArea, type Vec2 } from '@hestia/geom';
import {
  formatQuantity,
  isCeiling,
  isFloor,
  isRoof,
  isSlab,
  levelElevation,
  unitsOf,
  type Id,
  type Project,
} from '@hestia/model';
import { TracoAbertura3d, type DonoAbertura3d, type ModoAbertura3d } from './abertura3d.ts';
import { ToolBase } from './base.ts';
import { niveisOrdenados } from './planoTrabalho3d.ts';
import type { PointerInfo, SegmentoPrevia3D, ToolEnv } from './types.ts';

/*
 * Ferramentas do painel "Abertura" na vista 3D (onda 2):
 *  - `openingFace`: esboça o contorno na face de um piso, laje, forro ou telhado e fura esse elemento;
 *  - `openingShaft`: o mesmo contorno, repetido em todos os elementos horizontais entre o nível de base e o de topo
 *    escolhidos na barra (poço entre pavimentos).
 * A prévia e o clique usam o mesmo cálculo; cada gravação é um só passo de desfazer.
 */

/** O que o furo precisa do elemento horizontal (piso, laje, forro e telhado têm os quatro campos). */
interface ElementoFurado {
  id: Id;
  levelId: Id;
  heightOffset: number;
  boundary: readonly Vec2[];
  holes: readonly Vec2[][];
}

/** Elemento horizontal que aceita furo, ou null. */
function furavel(p: Project, id: Id): ElementoFurado | null {
  const e = p.elements[id];
  if (!e || !(isFloor(e) || isSlab(e) || isCeiling(e) || isRoof(e))) return null;
  return {
    id: e.id,
    levelId: e.levelId,
    heightOffset: e.heightOffset,
    boundary: e.boundary,
    holes: e.holes ?? [],
  };
}

/** Cota absoluta do plano do elemento (topo do piso/laje/forro/telhado). */
const cotaDoElemento = (p: Project, e: Pick<ElementoFurado, 'levelId' | 'heightOffset'>): number => levelElevation(p, e.levelId) + e.heightOffset;

/** Anel inteiro dentro do contorno do elemento (sem furar a borda). */
function anelDentro(e: Pick<ElementoFurado, 'boundary'>, anel: readonly Vec2[]): boolean {
  return anel.length >= 3 && anel.every((q) => pointInRing(q, e.boundary as Vec2[]));
}

/** Furo repetido no mesmo elemento (mesmo contorno, tolerância de 1 mm): não duplica. */
function mesmoAnel(a: readonly Vec2[], b: readonly Vec2[]): boolean {
  if (a.length !== b.length) return false;
  const e = 1e-3;
  return a.every((q, i) => Math.abs(q.x - b[i]!.x) <= e && Math.abs(q.y - b[i]!.y) <= e);
}

export abstract class AberturaTool3d extends ToolBase {
  readonly pick3d = true;
  readonly hover3d = true;
  protected abstract readonly modoAbertura: ModoAbertura3d;
  protected abstract readonly undoLabel: string;
  private readonly traco: TracoAbertura3d;

  constructor(env: ToolEnv) {
    super(env);
    const dono: DonoAbertura3d = {
      env: this.env,
      lang: () => this.uiLang(),
      texto: (chave, args) => this.t(chave, args),
      modo: () => this.modoAbertura,
      niveisDoPoco: (nivelDaFace) => this.niveisDoPoco(nivelDaFace),
      gravar: (anel, alvo, nivel, z, niveis) => this.gravarFuros(anel, alvo, nivel, z, niveis),
    };
    this.traco = new TracoAbertura3d(dono);
  }

  override get hint(): string {
    return this.t(this.modoAbertura === 'face' ? 'tl_hint_opening_face' : 'tl_hint_opening_shaft');
  }

  protected reset(): void {
    this.traco.reiniciar();
  }

  protected busy(): boolean {
    return this.traco.ativo();
  }

  override move(p: PointerInfo): void {
    this.raw = p.raw;
    this.traco.mover(p);
  }

  override click(p: PointerInfo): void {
    this.raw = p.raw;
    this.traco.clique(p);
  }

  override type(text: string): boolean {
    return this.traco.digitou(text);
  }

  override tab(): void {
    this.traco.tab();
  }

  override inputPrompt(): string | null {
    return this.traco.prompt();
  }

  override cancel(): void {
    if (this.traco.ativo()) {
      this.traco.cancelar();
      return;
    }
    super.cancel();
  }

  onKey(tecla: string): boolean {
    return this.traco.tecla(tecla);
  }

  preview3d(): SegmentoPrevia3D[] {
    return this.traco.previsao();
  }

  /** Contorno em desenho (teste: prévia = resultado). */
  anel(): readonly Vec2[] {
    return this.traco.anel();
  }

  protected niveisDoPoco(nivelDaFace: Id): { base: Id; topo: Id } {
    return { base: nivelDaFace, topo: nivelDaFace };
  }

  protected abstract gravarFuros(anel: readonly Vec2[], alvo: Id, nivel: Id, zAbs: number, niveis: { base: Id; topo: Id } | null): { ok: boolean; mensagem: string };

  protected areaTexto(anel: readonly Vec2[]): string {
    return formatQuantity(unitsOf(this.env.project()), 'area', polygonArea([anel.map((q) => ({ x: q.x, y: q.y }))]));
  }

  protected criarFuros(comandos: Array<{ id: Id; anel: readonly Vec2[] }>): void {
    this.env.transaction(this.undoLabel, () => {
      for (const c of comandos) {
        const e = furavel(this.env.project(), c.id);
        if (!e) continue;
        const holes = [...e.holes, c.anel.map((q) => ({ x: q.x, y: q.y }))];
        this.env.exec({ type: 'updateElements', ids: [c.id], patch: { holes } });
      }
    });
  }
}

export class OpeningFaceTool3d extends AberturaTool3d {
  readonly id = 'openingFace';
  readonly label = 'Abertura por face';
  protected readonly modoAbertura = 'face' as const;
  protected readonly undoLabel = 'Criar abertura por face';

  protected gravarFuros(anel: readonly Vec2[], alvo: Id, _nivel: Id, _zAbs: number): { ok: boolean; mensagem: string } {
    const e = furavel(this.env.project(), alvo);
    if (!e) return { ok: false, mensagem: this.t('tl_msg_opening_no_face') };
    if (!anelDentro(e, anel)) return { ok: false, mensagem: this.t('tl_msg_opening_outside') };
    if (e.holes.some((h) => mesmoAnel(h, anel))) return { ok: false, mensagem: this.t('tl_msg_opening_duplicate') };
    this.criarFuros([{ id: alvo, anel }]);
    return { ok: true, mensagem: this.t('tl_msg_opening_created', { area: this.areaTexto(anel) }) };
  }
}

export class OpeningShaftTool3d extends AberturaTool3d {
  readonly id = 'openingShaft';
  readonly label = 'Poço';
  protected readonly modoAbertura = 'shaft' as const;
  protected readonly undoLabel = 'Criar poço';

  /** Base e topo da barra (ou o nível apontado e o seguinte). Sempre base abaixo ou igual ao topo. */
  protected override niveisDoPoco(nivelDaFace: Id): { base: Id; topo: Id } {
    const p = this.env.project();
    const o = this.env.options();
    const lista = niveisOrdenados(p);
    const porId = (id: Id | undefined): Id | null => (id && p.levels.some((l) => l.id === id) ? id : null);
    const base = porId(o.shaftBaseLevelId) ?? nivelDaFace;
    const i = Math.max(0, lista.findIndex((l) => l.id === base));
    const topo = porId(o.shaftTopLevelId) ?? lista[i + 1]?.id ?? base;
    const eb = levelElevation(p, base);
    const et = levelElevation(p, topo);
    return et >= eb ? { base, topo } : { base: topo, topo: base };
  }

  protected gravarFuros(anel: readonly Vec2[], _alvo: Id, _nivel: Id, _zAbs: number, niveis: { base: Id; topo: Id } | null): { ok: boolean; mensagem: string } {
    const p = this.env.project();
    if (!niveis) return { ok: false, mensagem: this.t('tl_msg_opening_no_face') };
    const baseZ = levelElevation(p, niveis.base);
    const topoZ = levelElevation(p, niveis.topo);
    const comandos: Array<{ id: Id; anel: readonly Vec2[] }> = [];
    for (const e of Object.values(p.elements)) {
      if (!(isFloor(e) || isSlab(e) || isCeiling(e) || isRoof(e))) continue;
      const z = cotaDoElemento(p, e);
      if (z < baseZ - 1e-6 || z > topoZ + 1e-6) continue;
      if (!anelDentro(e, anel)) continue;
      if ((e.holes ?? []).some((h) => mesmoAnel(h, anel))) continue;
      comandos.push({ id: e.id, anel });
    }
    if (comandos.length === 0) return { ok: false, mensagem: this.t('tl_msg_opening_shaft_none') };
    this.criarFuros(comandos);
    return { ok: true, mensagem: this.t('tl_msg_shaft_created', { n: comandos.length }) };
  }
}
