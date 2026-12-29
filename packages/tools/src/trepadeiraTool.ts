import {
  isWall,
  makeTrepadeira,
  type Id,
  type Project,
  type Trepadeira,
  type Wall,
} from '@hestia/model';
import { ToolBase, makeId } from './base.ts';
import type { PointerInfo, SegmentoPrevia3D } from './types.ts';
import { contornoDaFaixa, faixaDaTrepadeira, type FantasmaVegetacao } from './vegetacaoPrevia3d.ts';
import { ESPECIE_INICIAL, novaSemente } from './vegetacaoTool.ts';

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
  private semente = novaSemente();
  /** Vista 3D: parede e face sob o cursor. */
  private alvo3d: { id: Id; face: 'a' | 'b' } | null = null;
  private faixa: { chave: string; projeto: Project; pontos: [number, number, number][] } | null = null;
  override get hint(): string {
    return this.t('tl_hint_trepadeira');
  }
  protected reset(): void {
    this.items = [];
    this.inf = null;
    this.esconderPrevia3d();
  }
  esconderPrevia3d(): void {
    this.alvo3d = null;
    this.faixa = null;
  }
  protected busy(): boolean {
    return false;
  }
  private paredeSob(p: PointerInfo): { id: Id; face: 'a' | 'b' } | null {
    const proj = this.env.project();
    let alvo = p.hit3d ?? null;
    let nivel = this.env.levelId();
    // Na vista 3D só vale a parede apontada (ou a da esquadria apontada), no nível dela.
    if (p.ray3d) {
      const el = alvo ? proj.elements[alvo] : undefined;
      if (el?.kind === 'door' || el?.kind === 'window') alvo = el.hostId;
      const w = alvo ? proj.elements[alvo] : undefined;
      if (!w || !isWall(w)) return null;
      nivel = w.levelId;
    }
    let melhor: { id: Id; d: number; lado: number } | null = null;
    for (const e of paredesDoNivel(proj, nivel)) {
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
    this.alvo3d = p.ray3d ? h : null;
    this.items = h ? [{ kind: 'highlight', ids: [h.id] }] : [];
  }
  blocked(): boolean {
    return this.items.length === 0;
  }
  /** A trepadeira que o clique criaria na face apontada: a única fonte da prévia e do clique. */
  private nova(h: { id: Id; face: 'a' | 'b' }, id: Id): Omit<Trepadeira, 'order'> {
    const o = this.env.options();
    const w = this.env.project().elements[h.id];
    return makeTrepadeira({
      id,
      levelId: w && isWall(w) ? w.levelId : this.env.levelId(),
      hostId: h.id,
      face: h.face,
      especieId: o.plantaEspecieId ?? ESPECIE_INICIAL.especieId,
      cobertura: o.trepadeiraCobertura ?? 0.8,
      espessura: o.trepadeiraEspessura ?? 0.15,
      altura: o.trepadeiraAltura ?? 3,
      semente: this.semente,
    });
  }
  private pontosDaFaixa(): [number, number, number][] | null {
    if (!this.alvo3d) return null;
    const t = this.nova(this.alvo3d, 'previa');
    const projeto = this.env.project();
    const chave = `${t.hostId}|${t.face}|${t.altura}|${t.espessura}`;
    if (this.faixa?.chave !== chave || this.faixa.projeto !== projeto) this.faixa = { chave, projeto, pontos: faixaDaTrepadeira(projeto, t) };
    return this.faixa.pontos;
  }
  fantasma3d(): FantasmaVegetacao | null {
    const pontos = this.pontosDaFaixa();
    return pontos && pontos.length > 0 ? { tipo: 'faixa', pontos } : null;
  }
  preview3d(): SegmentoPrevia3D[] {
    const pontos = this.pontosDaFaixa();
    return pontos ? contornoDaFaixa(pontos) : [];
  }
  override click(p: PointerInfo): void {
    const h = this.paredeSob(p);
    if (!h) {
      this.env.say(this.t('tl_msg_trepadeira_sem_parede'));
      return;
    }
    const t = this.nova(h, makeId('tr'));
    this.env.transaction(this.t('tl_undo_trepadeira'), () => this.env.exec({ type: 'addTrepadeira', trepadeira: t }));
    this.env.setSelection([t.id]);
    this.env.say(this.t('tl_msg_trepadeira_criada'));
    this.semente = novaSemente();
    this.esconderPrevia3d();
  }
}
