import {
  DEFAULT_TIPO_GUARDA_CORPO_ID,
  LIMITES_GUARDA_CORPO,
  isGuardaCorpo,
  isRamp,
  isStair,
  makeGuardaCorpo,
  newId,
  type HospedeiroGC,
  type HospedeiroManual,
  type Id,
  type LadoGC,
  type LadoHospedado,
  type PontoCaminhoGC,
  type Project,
  unitsOf,
} from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import { ToolBase, viewPlanId } from './base.ts';
import { contextoDeTraco, RascunhoPolilinha } from './desenhoPolilinha.ts';
import { draftAngleItemsForConnection } from './anglePreview.ts';
import { segmentLengthDim } from './dims/providers/wall.ts';
import type { DimRef, TempDim } from './dims/types.ts';
import type { PointerInfo, PreviewItem, ToolEnv } from './types.ts';
import { t as translate, type Lang } from './i18n.ts';
import { TracoGuardaCorpo3d } from './railingTool3d.ts';

/** Lado ligado nos dois lados de uma escada ou rampa, nos lances e nos patamares (o padrão do botão de criar). */
const LIGADO: LadoHospedado = { lance: true, patamar: true };
export const ladosAmbosGC = (): Record<LadoGC, LadoHospedado> => ({ esquerdo: { ...LIGADO }, direito: { ...LIGADO } });

/** Tipo de guarda-corpo válido: o pedido se existir no projeto, senão o padrão, senão o primeiro. */
export function tipoGuardaCorpoValido(p: Project, want?: Id | null): Id | null {
  if (want && p.tiposGuardaCorpo?.[want]) return want;
  if (p.tiposGuardaCorpo?.[DEFAULT_TIPO_GUARDA_CORPO_ID]) return DEFAULT_TIPO_GUARDA_CORPO_ID;
  return Object.keys(p.tiposGuardaCorpo ?? {})[0] ?? null;
}

/** Subconjunto do ambiente de ferramenta que a criação de guarda-corpo usa (também serve à faixa de ações). */
export type RailingEnv = Pick<ToolEnv, 'project' | 'exec' | 'setSelection'>;

export type RailingCreateResult = { id: Id } | { error: string };

/**
 * Cria um guarda-corpo com o hospedeiro dado em UM comando `addGuardaCorpo` (um passo de desfazer) e o seleciona.
 * O tipo cai no pedido, no padrão ou no primeiro do projeto; sem tipo, devolve erro. Nunca cria o guarda-corpo sem tipo.
 */
export function criarGuardaCorpo(
  env: RailingEnv,
  levelId: Id,
  hospedeiro: HospedeiroGC,
  opts: { typeId?: Id | null; mark?: string; noMessage?: string } = {},
): RailingCreateResult {
  const p = env.project();
  const typeId = tipoGuardaCorpoValido(p, opts.typeId);
  if (!typeId) return { error: opts.noMessage ?? 'O projeto não tem tipo de guarda-corpo.' };
  const id = newId('gc');
  const guardaCorpo = makeGuardaCorpo({ id, levelId, typeId, hospedeiro, mark: opts.mark ?? '' });
  env.exec({ type: 'addGuardaCorpo', guardaCorpo });
  env.setSelection([id]);
  return { id };
}

/** Já há guarda-corpo ligado a esta escada ou rampa? */
export function temGuardaCorpoDeHospedeiro(p: Project, hostId: Id): boolean {
  return Object.values(p.elements).some((e) => isGuardaCorpo(e) && (e.hospedeiro.tipo === 'escada' ? e.hospedeiro.escadaId : e.hospedeiro.tipo === 'rampa' ? e.hospedeiro.rampaId : null) === hostId);
}

/** Ids dos guarda-corpos hospedados nesta escada ou rampa. */
export function guardaCorposDoHospedeiro(p: Project, hostId: Id): Id[] {
  return Object.values(p.elements)
    .filter((e) => isGuardaCorpo(e) && (e.hospedeiro.tipo === 'escada' ? e.hospedeiro.escadaId : e.hospedeiro.tipo === 'rampa' ? e.hospedeiro.rampaId : null) === hostId)
    .map((e) => e.id);
}

/** Desliga o guarda-corpo da escada ou rampa: remove os hospedados nela (quem chama agrupa num único passo de desfazer). Devolve quantos saíram. */
export function removerGuardaCorpoDeHospedeiro(env: Pick<ToolEnv, 'project' | 'exec'>, hostId: Id): number {
  const ids = guardaCorposDoHospedeiro(env.project(), hostId);
  for (const id of ids) env.exec({ type: 'deleteGuardaCorpo', id });
  return ids.length;
}

/**
 * Ferramenta de guarda-corpo (decisão 0055, Fase 6a): traça o caminho manual (borda de laje, varanda, mezanino). Clique
 * nos pontos (a captura usa as bordas de laje, paredes e escadas); Enter conclui, C fecha o laço, Esc cancela.
 */
export class GuardaCorpoTool extends ToolBase {
  readonly id = 'railing';
  readonly label = 'Guarda-corpo';
  readonly pick3d = true;
  readonly hover3d = true;
  override get hint(): string {
    return this.t('tl_hint_railing');
  }
  private readonly r = new RascunhoPolilinha();
  private last: Vec2 | null = null;
  /** Traço 3D (onda 2): caminho ou hospedagem automática em escada/rampa/borda de laje. */
  private readonly t3d = new TracoGuardaCorpo3d({
    env: this.env,
    lang: () => this.uiLang(),
    texto: (chave, args) => this.t(chave, args),
    typeId: () => tipoGuardaCorpoValido(this.env.project(), this.env.options().railingTypeId ?? null),
    altura: () => this.alturaDoTipo(),
    criarManual: (pontos, levelId, cotaBase, uso, referenciaId) => this.criarManual3d(pontos, levelId, cotaBase, uso, referenciaId),
    criarHospedado: (hostId, tipo) => this.criarHospedado3d(hostId, tipo),
  });

  /** Caminho manual no 3D: um só `addGuardaCorpo` (um passo de desfazer), com a cota do primeiro ponto. */
  private criarManual3d(pontos: PontoCaminhoGC[], levelId: Id, cotaBase: number, uso: HospedeiroManual['uso'], referenciaId: Id | undefined): { id: Id } | { error: string } {
    const p = this.env.project();
    const typeId = tipoGuardaCorpoValido(p, this.env.options().railingTypeId ?? null);
    if (!typeId) return { error: this.t('tl_msg_railing_no_type') };
    const gc = makeGuardaCorpo({
      id: newId('gc'), levelId, typeId, cotaBase,
      hospedeiro: {
        tipo: 'manual', uso, caminho: pontos, fechado: false, ladoDeslocamento: 'esquerdo',
        ...(referenciaId ? { referenciaId } : {}),
      },
    });
    this.env.transaction(this.t('tl_undo_create_railing'), () => this.env.exec({ type: 'addGuardaCorpo', guardaCorpo: gc }));
    this.env.setSelection([gc.id]);
    return { id: gc.id };
  }

  /** Escada/rampa sob o clique: um `addGuardaCorpo` hospedado, nos dois lados e com a base no degrau. */
  private criarHospedado3d(hostId: Id, tipo: 'escada' | 'rampa'): { id: Id } | { error: string } {
    const p = this.env.project();
    const e = p.elements[hostId];
    if (temGuardaCorpoDeHospedeiro(p, hostId)) return { error: this.t('tl_msg_railing_host_exists') };
    const host: HospedeiroGC | null = tipo === 'escada' && isStair(e)
      ? { tipo: 'escada', escadaId: hostId, lados: ladosAmbosGC(), posicaoBase: 'degrau' }
      : tipo === 'rampa' && isRamp(e)
        ? { tipo: 'rampa', rampaId: hostId, lados: ladosAmbosGC(), posicaoBase: 'degrau' }
        : null;
    if (!host) return { error: this.t('tl_msg_railing_no_host') };
    const levelId = e && 'levelId' in e ? (e as { levelId: Id }).levelId : this.env.levelId();
    let out: { id: Id } | { error: string } | undefined;
    this.env.transaction(this.t('tl_undo_create_railing'), () => {
      out = criarGuardaCorpo(this.env, levelId, host, { typeId: this.env.options().railingTypeId ?? null, noMessage: this.t('tl_msg_railing_no_type') });
    });
    return out ?? { error: this.t('tl_msg_railing_no_type') };
  }

  protected reset(): void {
    this.r.limpar();
    this.last = null;
    this.items = [];
    this.inf = null;
    this.t3d.reiniciar();
  }

  protected busy(): boolean {
    return this.r.ativo || this.t3d.ativo();
  }

  /** O ponteiro veio da vista 3D? (a planta e o corte não mandam raio nem cota sob o cursor). */
  private est3d(p: PointerInfo): boolean { return p.ray3d !== undefined || p.hitZ !== undefined; }

  /** Altura do tipo ativo (a prévia mostra a altura real). */
  private alturaDoTipo(): number {
    const p = this.env.project();
    const id = tipoGuardaCorpoValido(p, this.env.options().railingTypeId ?? null);
    return (id ? p.tiposGuardaCorpo?.[id]?.altura : undefined) ?? 1.1;
  }

  preview3d() { return this.t3d.previsao(); }

  /** Tab no 3D alterna o campo (comprimento/ângulo/altura); na planta, o padrão. */
  override tab(reverso?: boolean): void {
    if (this.t3d.ativo()) { this.env.say(this.t3d.tab()); return; } super.tab(reverso);
  }

  /** Setas no 3D escolhem o eixo X/Y/Z (Shift trava o último). */
  onKey(tecla: string): boolean { return this.t3d.tecla(tecla); }

  /** Captura no núcleo comum: o último ponto vira `from` (Orto, Polar, perpendicular e rastreios, como na parede). */
  private snapGC(p: PointerInfo): Vec2 {
    return this.snap(p, contextoDeTraco(this.r.ultimo)).point;
  }

  override move(p: PointerInfo): void {
    if (this.est3d(p)) { this.items = []; this.t3d.mover(p); return; }
    const q = this.snapGC(p);
    this.last = q;
    const pts = this.r.pts;
    const items: PreviewItem[] = [];
    for (let i = 1; i < pts.length; i++) items.push({ kind: 'line', a: pts[i - 1]!, b: pts[i]! });
    const tail = this.r.ultimo;
    if (tail) {
      items.push({ kind: 'line', a: tail, b: q, dashed: true });
      items.push(...draftAngleItemsForConnection(this.env.project(), this.env.levelId(), viewPlanId(this.env), tail, q, this.env.metersPerPixel(), unitsOf(this.env.project())));
    }
    this.items = items;
  }

  /** Cota dinâmica do trecho em traçado (mesmo provedor da parede). */
  tempDims(_overrides: Readonly<Record<string, DimRef>> = {}): TempDim[] {
    const tail = this.r.ultimo;
    return tail && this.last ? [segmentLengthDim(tail, this.last)] : [];
  }

  override inputPrompt(): string | null {
    if (this.t3d.ativo()) return this.t3d.prompt();
    return this.r.ativo ? this.t('tl_inp_length') : null;
  }

  override click(p: PointerInfo): void {
    if (this.est3d(p)) { this.items = []; this.t3d.clique(p); return; }
    this.acrescentar(this.snapGC(p));
  }

  private acrescentar(q: Vec2): void {
    if (this.r.pts.length >= LIMITES_GUARDA_CORPO.caminhoManual) {
      this.env.say(this.t('tl_msg_railing_point', { n: this.r.pts.length }));
      return;
    }
    if (!this.r.adicionar(q)) return;
    this.env.say(this.t('tl_msg_railing_point', { n: this.r.pts.length }));
  }

  /** `C` fecha o laço (com três pontos ou mais) e conclui. */
  override type(text: string): boolean {
    if (this.t3d.ativo()) {
      if (text.toLowerCase() === 'c') { this.t3d.confirmar(); return true; }
      return this.t3d.digitou(text);
    }
    if (text.toLowerCase() === 'c' && this.r.pts.length >= 3) {
      this.finish(true);
      return true;
    }
    // Comprimento digitado + Enter: novo ponto na direção do cursor (igual à parede); a polilinha segue encadeada.
    const q = this.r.pontoDigitado(this.env, text, this.inf, this.raw);
    if (!q) return false;
    this.acrescentar(q);
    this.last = null;
    return true;
  }

  /** Enter conclui o caminho aberto (com dois pontos ou mais). */
  override confirm(): void {
    if (this.t3d.ativo()) { this.t3d.confirmar(); return; }
    if (this.r.pts.length >= 2) this.finish(false);
    else if (this.r.pts.length === 1) this.env.say(this.t('tl_msg_railing_min'));
    else super.confirm();
  }

  /** Esc cancela o caminho do 3D sem gravar; sem caminho, sai como as demais. */
  override cancel(): void {
    if (this.t3d.ativo()) { this.t3d.encerrar(); return; }
    super.cancel();
  }

  private finish(fechado: boolean): void {
    const caminho: PontoCaminhoGC[] = this.r.pts.map((v) => ({ x: v.x, y: v.y, dz: 0 }));
    const r = criarGuardaCorpo(this.env, this.env.levelId(), { tipo: 'manual', uso: 'livre', caminho, fechado, ladoDeslocamento: 'esquerdo' }, {
      typeId: this.env.options().railingTypeId ?? null,
      noMessage: this.t('tl_msg_railing_no_type'),
    });
    if ('error' in r) {
      this.env.say(r.error);
      return;
    }
    this.reset();
    this.env.say(this.hint);
  }
}

/** Mensagens de criação a partir de escada ou rampa, no idioma pedido (usadas pela faixa de ações). */
export function mensagensDeGuardaCorpo(lang: Lang = 'pt'): { noHost: string; exists: string; noType: string } {
  return {
    noHost: translate(lang, 'tl_msg_railing_no_host'),
    exists: translate(lang, 'tl_msg_railing_host_exists'),
    noType: translate(lang, 'tl_msg_railing_no_type'),
  };
}
