import { boxOf, type Vec2 } from '@hestia/geom';
import {
  dividirLajePorVigas,
  isBeam,
  makeSlab,
  newId,
  type Command,
  type EntradaPaineisLaje,
  type Id,
  type PainelLajeCalculado,
  type Project,
  type ResultadoPaineisLaje,
  type Slab,
  type VigaIgnoradaLaje,
} from '@hestia/model';
import { ContornoTool3d } from './contornoTool3d.ts';
import type { CommitPerimeterOptions } from './perimeterCommitTypes.ts';
import { t as translate, type Lang } from './i18n.ts';
import { CacheVaosFechados, divisaoPelasVigasAtiva, type EntradaVaosVigas } from './slabPick.ts';
import type { PreviewItem, SegmentoPrevia3D } from './types.ts';

/** Centro simples do contorno (média dos vértices) para o nome do painel na prévia. */
function centroDoAnel(ring: readonly Vec2[]): Vec2 {
  let x = 0, y = 0;
  for (const q of ring) { x += q.x; y += q.y; }
  const n = Math.max(1, ring.length);
  return { x: x / n, y: y / n };
}

/** Itens de prévia (2D) dos painéis: contorno com tom diferente no balanço e nome L1, L2… no centro. */
export function itensPreviaPaineis(paineis: readonly PainelLajeCalculado[]): PreviewItem[] {
  const out: PreviewItem[] = [];
  for (const painel of paineis) {
    const b = boxOf(painel.boundary);
    const centro = centroDoAnel(painel.boundary);
    // Em contornos muito irregulares o centro da caixa fica mais previsível para o rótulo.
    const at = centro.x >= b.minX && centro.x <= b.maxX && centro.y >= b.minY && centro.y <= b.maxY ? centro : { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
    out.push({ kind: 'polygon', ring: painel.boundary, ...(painel.balanco ? { tone: 'balanco' as const } : {}) });
    out.push({ kind: 'label', at, text: painel.marca });
  }
  return out;
}

/** Prévia 3D dos painéis na cota `z`: contorno de cada painel (tracejado no balanço) e nome. */
export function segmentosPreviaPaineis(paineis: readonly PainelLajeCalculado[], z: number): SegmentoPrevia3D[] {
  const out: SegmentoPrevia3D[] = [];
  for (const painel of paineis) {
    const r = painel.boundary;
    for (let i = 0; i < r.length; i++) {
      const a = r[i]!, b = r[(i + 1) % r.length]!;
      out.push({ a: [a.x, a.y, z], b: [b.x, b.y, z], ...(painel.balanco ? { dashed: true } : {}) });
    }
    const c = centroDoAnel(r);
    out.push({ a: [c.x, c.y, z], b: [c.x, c.y, z], label: painel.marca });
  }
  return out;
}

/** Nome curto da viga para os avisos (marca, senão mark, senão id). */
function nomeDaViga(p: Project, vigaId: Id): string {
  const b = p.elements[vigaId];
  if (b && isBeam(b)) {
    const marca = typeof (b as { marca?: string }).marca === 'string' ? (b as { marca?: string }).marca!.trim() : '';
    if (marca) return marca;
    const mark = typeof b.mark === 'string' ? b.mark.trim() : '';
    if (mark) return mark;
  }
  return vigaId;
}

/** Textos claros dos avisos das vigas ignoradas na divisão (outro nível/cota, ponta livre, fora do contorno, curta). */
export function avisosVigasIgnoradas(p: Project, levelId: Id, ignoradas: readonly VigaIgnoradaLaje[], lang: Lang = 'pt'): string[] {
  const vistos = new Set<string>();
  const out: string[] = [];
  for (const ig of ignoradas) {
    const viga = p.elements[ig.vigaId];
    const nome = nomeDaViga(p, ig.vigaId);
    let key: 'tl_msg_slab_beam_other_level' | 'tl_msg_slab_beam_at_height' | 'tl_msg_slab_beam_open_span' | 'tl_msg_slab_beam_outside' | 'tl_msg_slab_beam_short';
    if (ig.motivo === 'extremidade-livre') key = 'tl_msg_slab_beam_open_span';
    else if (ig.motivo === 'fora-do-contorno') key = 'tl_msg_slab_beam_outside';
    else if (ig.motivo === 'muito-curta') key = 'tl_msg_slab_beam_short';
    else key = viga && isBeam(viga) && viga.levelId !== levelId ? 'tl_msg_slab_beam_other_level' : 'tl_msg_slab_beam_at_height';
    const texto = translate(lang, key, { name: nome });
    if (vistos.has(texto)) continue;
    vistos.add(texto);
    out.push(texto);
  }
  return out;
}

export interface PreviaPaineisLaje {
  resultado: ResultadoPaineisLaje;
  itens: PreviewItem[];
  avisos: string[];
}

function assinaturaAnel(ring: readonly Vec2[] | undefined): string {
  if (!ring) return '';
  return ring.map((q) => `${q.x.toFixed(6)},${q.y.toFixed(6)}`).join(';'); // units-ok: chave de cache ou de deduplicação em memória, nunca exibida
}

/**
 * Cache da prévia dos painéis: recalcula só quando o contorno, o tipo, a cota ou o projeto mudam. Mover o cursor
 * (mesmo contorno) devolve o resultado anterior sem chamar a divisão nem refazer os itens.
 */
export class CachePreviaPaineisLaje {
  private ultima: { project: Project; chave: string; valor: PreviaPaineisLaje } | null = null;

  calcular(p: Project, entrada: EntradaPaineisLaje, lang: Lang = 'pt'): PreviaPaineisLaje {
    const chave = [
      entrada.levelId, entrada.typeId, entrada.heightOffset ?? 0, entrada.dividir === false ? 0 : 1,
      assinaturaAnel(entrada.boundary),
      (entrada.holes ?? []).map(assinaturaAnel).join('/'),
    ].join('|');
    if (this.ultima && this.ultima.project === p && this.ultima.chave === chave) return this.ultima.valor;
    const resultado = dividirLajePorVigas(p, entrada);
    const valor: PreviaPaineisLaje = {
      resultado,
      itens: itensPreviaPaineis(resultado.paineis),
      avisos: avisosVigasIgnoradas(p, entrada.levelId, resultado.ignoradas, lang),
    };
    this.ultima = { project: p, chave, valor };
    return valor;
  }

  limpar(): void { this.ultima = null; }
}

export interface OpcoesComandoPainel {
  typeId: Id;
  levelId: Id;
  heightOffset?: number;
  mark?: string;
}

/** Comando que cria UMA laje a partir de um painel já calculado (com apoios de borda e balanço preservados). */
export function comandoDoPainelLaje(p: Project, painel: PainelLajeCalculado, opts: OpcoesComandoPainel): { id: Id; command: Command } {
  const id = newId('l');
  const typeId = p.slabTypes[opts.typeId] ? opts.typeId : (Object.keys(p.slabTypes)[0] ?? opts.typeId);
  const slab: Omit<Slab, 'order'> = makeSlab({
    id,
    typeId,
    levelId: opts.levelId,
    boundary: painel.boundary.map((q) => ({ x: q.x, y: q.y })),
    holes: painel.holes.map((h) => h.map((q) => ({ x: q.x, y: q.y }))),
    heightOffset: opts.heightOffset ?? 0,
    mark: opts.mark ?? '',
    grupoLancamento: painel.grupoLancamento ?? `gl_${id}`,
    apoiosBorda: painel.apoiosBorda.map((a) => ({ ...a })),
    ...(painel.balanco ? { balanco: true } : {}),
  });
  return { id, command: { type: 'addSlab', slab } };
}

/** A opção da ferramenta Laje para dividir pelas vigas (lida das opções da barra, com o padrão automático). */
export function dividirLajePelasVigas(p: Project, levelId: Id, opcoes: { slabSplitByBeams?: boolean }): boolean {
  return divisaoPelasVigasAtiva(p, levelId, opcoes.slabSplitByBeams);
}

/**
 * Laje (Revit: Floor estrutural / ArchiCAD: Slab). Na planta, a faixa abre "Criar/Editar perímetro"; na vista 3D
 * (onda 2), o contorno é desenhado no plano do nível clicado, na cota do deslocamento da barra.
 * Com a opção "Dividir pelas vigas" (padrão quando há vigas no nível), o contorno vira painéis na prévia e no commit;
 * o modo "Clicar no vão" cria só o painel da região fechada por vigas sob o cursor.
 */
export class SlabTool extends ContornoTool3d {
  readonly id = 'slab';
  readonly label = 'Laje';
  protected readonly alvo = 'slab' as const;
  protected readonly undoLabel = 'Criar laje';
  private readonly cachePaineis = new CachePreviaPaineisLaje();
  private readonly cacheVaos = new CacheVaosFechados();
  private segsSpan: SegmentoPrevia3D[] = [];
  private avisosAtuais: string[] = [];
  private ultimoAvisoChave = '';

  private opcoesVaos(): EntradaVaosVigas {
    const o = this.env.options();
    return { levelId: this.env.levelId(), typeId: o.slabTypeId, heightOffset: o.slabOffset };
  }

  private clickSpanAtivo(): boolean {
    const p = this.env.project(), o = this.env.options();
    return divisaoPelasVigasAtiva(p, this.env.levelId(), o.slabSplitByBeams) && o.slabClickSpan === true;
  }

  /** Avanços da barra: avisos das vigas ignoradas na última prévia (para a paleta de opções). */
  avisosPaineis(): readonly string[] {
    return this.avisosAtuais;
  }

  protected override reset(): void {
    super.reset();
    this.segsSpan = [];
    this.avisosAtuais = [];
    this.ultimoAvisoChave = '';
  }

  override move(p: import('./types.ts').PointerInfo): void {
    if (!this.clickSpanAtivo()) {
      super.move(p);
      return;
    }
    this.raw = p.raw;
    const proj = this.env.project();
    const painel = this.cacheVaos.em(proj, this.opcoesVaos(), p.raw);
    const o = this.env.options();
    const z = (proj.levels.find((l) => l.id === this.env.levelId())?.elevation ?? 0) + o.slabOffset;
    this.segsSpan = painel ? segmentosPreviaPaineis([painel], z) : [];
    this.avisosAtuais = [];
  }

  override click(p: import('./types.ts').PointerInfo): void {
    if (!this.clickSpanAtivo()) {
      super.click(p);
      return;
    }
    this.raw = p.raw;
    const proj = this.env.project();
    const painel = this.cacheVaos.em(proj, this.opcoesVaos(), p.raw);
    if (!painel) {
      this.env.say(translate(this.uiLang(), 'tl_msg_slab_click_span_none'));
      return;
    }
    const o = this.env.options();
    const { id, command } = comandoDoPainelLaje(proj, painel, { typeId: o.slabTypeId, levelId: this.env.levelId(), heightOffset: o.slabOffset });
    this.env.transaction(this.undoLabel, () => this.env.exec(command));
    this.env.setSelection([id]);
    this.env.say(translate(this.uiLang(), 'tl_msg_slab_panel_created', { name: painel.marca }));
  }

  override preview3d(): SegmentoPrevia3D[] {
    return this.clickSpanAtivo() ? this.segsSpan : super.preview3d();
  }

  protected override opcoesDeGravacao(nivelId: Id): CommitPerimeterOptions {
    const base = super.opcoesDeGravacao(nivelId);
    return {
      ...base,
      splitByBeams: dividirLajePelasVigas(this.env.project(), nivelId, this.env.options()),
    };
  }

  /** Hook do contorno 3D: painéis da laje na prévia do contorno fechado (cache por contorno). */
  protected override paineisPrevia(ring: readonly Vec2[], zAbs: number, fechado: boolean, nivelId: Id): SegmentoPrevia3D[] {
    if (!fechado || ring.length < 3) {
      this.avisosAtuais = [];
      return [];
    }
    const p = this.env.project(), o = this.env.options();
    if (!dividirLajePelasVigas(p, nivelId, o)) {
      this.avisosAtuais = [];
      return [];
    }
    const previa = this.cachePaineis.calcular(p, {
      boundary: ring.map((q) => ({ x: q.x, y: q.y })),
      holes: [],
      typeId: o.slabTypeId,
      levelId: nivelId,
      heightOffset: o.slabOffset,
      dividir: true,
    }, this.uiLang());
    this.avisosAtuais = previa.avisos;
    const chave = previa.avisos.join('|');
    if (previa.avisos.length > 0 && chave !== this.ultimoAvisoChave) {
      this.ultimoAvisoChave = chave;
      this.env.say(previa.avisos.join(' '));
    }
    return segmentosPreviaPaineis(previa.resultado.paineis, zAbs);
  }
}
