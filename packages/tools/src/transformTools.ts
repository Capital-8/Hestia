/* eslint-disable max-lines -- Mover/Copiar/Girar/Espelhar compartilham a mesma base de seleção, prévia e aresta; dividir perderia a coesão do estado */
import { angleOf, dist, len, sub, type Vec2 } from '@hestia/geom';
import { frameOfWall } from '@hestia/engine';
import { annotationIdsIn, annotationMoveCommands, formatQuantity, isOpening, isRamp, isStair, isWall, sectionAnnotationMoveCommands, unitsOf, type Id, type SectionAnnotations } from '@hestia/model';
import { ToolBase, viewPlanId } from './base.ts';
import { comandosGiroDasSetasNorte, setasNorteDaVista } from './northArrowRotate.ts';
import { avisaGuardaCorpoHospedado, guardaCorposBloqueados } from './guardaCorpoEdicao.ts';
import { gridGhosts, moveGrids, selectedGrids } from './gridGeom.ts';
import { copyWalls, ghostBands, ghostOpenings, ghostViews, moveWalls, selectedMovables, selectedOpenings, selectedViews, slideOpenings, transformViews, transformWalls } from './edit.ts';
import { refuseCopyOverlap, refuseMoveOverlap } from './wallOverlapGuard.ts';
import { pickAt } from './pick.ts';
import { parseQuantityText } from './numeric.ts';
import { commitRingEdit, edgeAtCursor, ringOfRef } from './ringTarget.ts';
import { ringOps } from './ringOps.ts';
import { moveRoomSeparators, movableSeparatorIds, separatorGhostItems } from './roomSeparatorPick.ts';
import type { EdgePick } from './ringEdge.ts';
import { DEFAULT_DISJOIN, type PointerInfo, type ToolEnv } from './types.ts';
import { componentEdgeAt, componentEdgeCurve, type ComponentEdgePick } from './componentEdge.ts';
import { moveComponentEdge } from './componentOps.ts';
import { moveEdge as moveComponentEdgeCommand } from './componentEdit.ts';
import { COMPONENT_MOVE_MSG, componentUnderCursor } from './componentTarget.ts';
import { MovimentoComponentes } from './moverComponentes.ts';
import { membrosMep, prepararMep, previaMep } from './mepTransformTools.ts';
import { cotaDoDeslocamento, deslocamentoDigitado, fmtDisplacement, fmtM, SessaoDeCopias } from './gestoDeslocamento.ts';
import type { DimRef, TempDim } from './dims/types.ts';

// O gesto de Mover/Copiar (digitado, cota do deslocamento, sessão de cópias) é o núcleo comum com o corte: `gestoDeslocamento.ts`.
export { fmtDisplacement, fmtM };

/** Quantas anotações móveis da vista de corte/elevação estão na seleção (o Mover/Copiar trata as da vista). */
function anotacoesDaVistaNaSelecao(a: SectionAnnotations, selection: readonly Id[]): number {
  const want = new Set(selection);
  let n = 0;
  for (const list of [a.dimensions, a.texts, a.detailLines, a.detailRegions, a.tags]) {
    for (const x of list) if (want.has(x.id)) n += 1;
  }
  return n;
}

/** Base das ferramentas que exigem seleção prévia. */
export abstract class SelectionTool extends ToolBase {
  /** Paredes e pisos selecionados: entram em mover, copiar, girar, espelhar e matriz. */
  protected movables(): Id[] {
    return selectedMovables(this.env.project(), this.env.selection());
  }
  protected openings(): Id[] {
    return selectedOpenings(this.env.project(), this.env.selection());
  }
  /** Vistas de corte/elevação selecionadas: marcas de anotação também movem, copiam, giram e espelham. */
  protected views(): Id[] {
    return selectedViews(this.env.project(), this.env.selection());
  }
  protected hasSelection(): boolean {
    const sec = this.env.section?.();
    const anotacoes = sec
      ? anotacoesDaVistaNaSelecao(sec.annotations(), this.env.selection())
      : annotationIdsIn(this.env.project(), this.env.levelId(), this.env.selection(), viewPlanId(this.env)).length;
    return membrosMep(this.env).length > 0 || this.movables().length + this.openings().length + this.views().length + anotacoes + selectedGrids(this.env.project(), this.env.selection()).length > 0;
  }
  override start(): void {
    this.reset();
    if (!this.hasSelection()) {
      // Sair para Selecionar põe a dica dela na barra: o aviso vem depois, para não ser apagado.
      this.env.done();
      if (guardaCorposBloqueados(this.env.project(), this.env.selection()).length) avisaGuardaCorpoHospedado(this.env);
      else this.env.say(`${this.label}: selecione elementos antes (Selecionar) e escolha a ferramenta de novo.`);
      return;
    }
    this.env.say(this.hint);
  }
}

/** Mover e Copiar (modo `copy` repete até Esc). */
export class MoveTool extends SelectionTool {
  readonly id: 'move' | 'copy';
  readonly label: string;
  /** Dica do passo (o idioma é resolvido na leitura: o app troca de idioma sem recriar a ferramenta). */
  override get hint(): string {
    return this.t('tl_hint_move', { label: this.t(this.copy ? 'tl_tool_copy' : 'tl_tool_move') });
  }
  /** Dica quando não há seleção: a ferramenta espera um clique numa aresta de anel. */
  get edgeHint(): string {
    return this.t(this.copy ? 'tl_hint_edge_copy' : 'tl_hint_edge_move');
  }
  private base: Vec2 | null = null;
  /** Última posição capturada do cursor (cota do deslocamento). */
  private cursor: Vec2 | null = null;
  /** Aresta escolhida no primeiro clique (só sem seleção). */
  private edgePick: EdgePick | null = null;
  /** Aresta do croqui de escada/rampa escolhida no primeiro clique (só sem seleção). */
  private compPick: ComponentEdgePick | null = null;
  /** Ponto de apoio da aresta do croqui (o ponto clicado, projetado nela). */
  private compBase: Vec2 | null = null;
  /** Sessão de cópias: todas as cópias de um mesmo Copiar entram num só passo de desfazer (Esc, com cópias feitas, a encerra). */
  private sessao = new SessaoDeCopias();
  /** Alt segurado: alterna o "Desconectar" na hora de confirmar o Mover (como no Archicad). */
  private alt = false;

  constructor(env: ToolEnv, private copy: boolean) {
    super(env);
    this.id = copy ? 'copy' : 'move';
    this.label = copy ? 'Copiar' : 'Mover';
  }

  protected override hasSelection(): boolean {
    return super.hasSelection() || movableSeparatorIds(this.env, this.copy).length > 0 || this.componentesSel().length > 0;
  }

  /** Sem seleção a ferramenta continua ativa, à espera de um clique em aresta. */
  override start(): void {
    this.reset();
    this.sessao.reinicia();
    if (!this.hasSelection() && guardaCorposBloqueados(this.env.project(), this.env.selection()).length) avisaGuardaCorpoHospedado(this.env);
    else this.env.say(this.hasSelection() ? this.hint : this.edgeHint);
  }

  /**
   * Esc: em Copiar com cópias feitas, encerra a sessão de uma vez (o passo de desfazer já está gravado).
   * Sem cópias, Esc cancela o ponto-base; o próximo Esc sai para Modificar, como nas demais ferramentas.
   */
  override cancel(): void {
    if (this.sessao.encerraComEsc(this.copy)) {
      this.reset();
      this.env.done();
      return;
    }
    super.cancel();
  }

  protected reset(): void {
    this.base = null;
    this.cursor = null;
    this.edgePick = null;
    this.compPick = null;
    this.compBase = null;
    this.movComp = null;
    this.items = [];
    this.inf = null;
  }
  /** Componentes de família da seleção (Mover; a cópia deles fica para depois) e o movimento deles neste gesto. */
  private componentesSel(): Id[] {
    return this.copy ? [] : MovimentoComponentes.selecionados(this.env.project(), this.env.selection());
  }
  private movComp: MovimentoComponentes | null = null;
  private compMov(): MovimentoComponentes {
    return (this.movComp ??= new MovimentoComponentes(this.env, this.componentesSel()));
  }
  protected busy(): boolean {
    return this.base !== null || this.compBase !== null;
  }
  override inputPrompt(): string | null {
    return this.base || this.compBase ? this.t('tl_inp_distance') : null;
  }

  /** Sem seleção: mostra a aresta sob o cursor ou, depois do clique base, a aresta na posição de destino. */
  private edgeMove(p: PointerInfo): void {
    // Aresta do croqui de escada/rampa já escolhida: prévia do movimento da aresta.
    if (this.compPick && this.compBase) {
      const e = this.env.project().elements[this.compPick.ref.elementId];
      if (!isStair(e) && !isRamp(e)) return;
      const inf = this.snap(p, { from: this.compBase });
      this.cursor = inf.point;
      const d = sub(inf.point, this.compBase);
      const next = moveComponentEdge(e, this.compPick.ref, d);
      const curve = componentEdgeCurve(next, this.compPick.ref);
      if (!curve) return;
      this.items.push({ kind: 'line', a: this.compBase, b: inf.point, dashed: true });
      this.items.push({ kind: 'line', a: curve.a, b: curve.b, dashed: true });
      this.items.push({ kind: 'label', at: inf.point, text: fmtDisplacement(unitsOf(this.env.project()), d) });
      return;
    }
    if (!this.edgePick || !this.base) {
      const compEdge = componentEdgeAt(this.env, p.raw);
      if (compEdge) {
        this.items.push({ kind: 'highlight', ids: [compEdge.ref.elementId] }, { kind: 'line', a: compEdge.a, b: compEdge.b }, { kind: 'point', at: compEdge.at });
        return;
      }
      const comp = componentUnderCursor(this.env, p.raw);
      if (comp) {
        // Não cai na aresta de piso/laje embaixo: a escada/rampa tem aresta própria.
        this.items.push({ kind: 'highlight', ids: [comp.id] });
        return;
      }
      const pick = edgeAtCursor(this.env, p.raw);
      if (!pick) return;
      this.items.push({ kind: 'highlight', ids: [pick.ref.elementId] }, { kind: 'line', a: pick.a, b: pick.b }, { kind: 'point', at: pick.at });
      return;
    }
    const inf = this.snap(p, { from: this.base });
    this.cursor = inf.point;
    const d = sub(inf.point, this.base);
    const ring = ringOfRef(this.env.project(), this.edgePick.ref);
    if (!ring) return;
    const moved = ringOps.moveEdge(ring, this.edgePick.ref.index, d);
    const i = this.edgePick.ref.index;
    this.items.push({ kind: 'line', a: this.base, b: inf.point, dashed: true });
    this.items.push({ kind: 'line', a: moved[i]!, b: moved[(i + 1) % ring.length]!, dashed: true });
    this.items.push({ kind: 'label', at: inf.point, text: fmtDisplacement(unitsOf(this.env.project()), d) });
  }

  /** Move só a aresta pelo vetor d (Mover aresta). Copiar aresta não existe nesta versão. */
  private applyEdge(pick: EdgePick, d: Vec2): void {
    if (len(d) < 1e-6) return;
    const ring = ringOfRef(this.env.project(), pick.ref);
    if (!ring) return;
    this.env.transaction('Mover aresta', () => {
      commitRingEdit(this.env, pick.ref, ringOps.moveEdge(ring, pick.ref.index, d));
    });
  }

  /** Sem seleção: o primeiro clique numa aresta define a base; o segundo, o destino. Outro clique sai com a mensagem de seleção. */
  private edgeClick(p: PointerInfo): void {
    // Segundo clique de uma aresta de escada/rampa já escolhida: move a aresta e encerra.
    if (this.compPick && this.compBase) {
      const inf = this.snap(p, { from: this.compBase });
      const d = sub(inf.point, this.compBase);
      if (len(d) >= 1e-6) {
        const r = moveComponentEdgeCommand(this.env, this.compPick.ref, d);
        if (!r.ok) this.env.say(r.error);
      }
      this.reset();
      this.env.done();
      return;
    }
    const pick = this.edgePick;
    if (!pick || !this.base) {
      const compEdge = componentEdgeAt(this.env, p.raw);
      if (compEdge) {
        if (this.copy) {
          this.env.say('Copiar aresta: não permitido. A cópia sobreporia a linha ou deixaria o croqui aberto (como no Revit).');
          return;
        }
        this.compPick = compEdge;
        this.compBase = compEdge.at;
        return;
      }
      if (componentUnderCursor(this.env, p.raw)) {
        this.env.say(COMPONENT_MOVE_MSG);
        return;
      }
      const found = edgeAtCursor(this.env, p.raw);
      if (!found) {
        this.env.done();
        // Só guarda-corpo hospedado selecionado: a explicação dele vale mais que o aviso genérico de "selecione".
        if (guardaCorposBloqueados(this.env.project(), this.env.selection()).length) avisaGuardaCorpoHospedado(this.env);
        else this.env.say(`${this.label}: selecione elementos antes (Selecionar) e escolha a ferramenta de novo.`);
        return;
      }
      if (this.copy) {
        this.env.say('Copiar aresta: não permitido. A cópia sobreporia a linha ou deixaria o croqui aberto (como no Revit).');
        return;
      }
      this.edgePick = found;
      this.base = found.at;
      return;
    }
    const inf = this.snap(p, { from: this.base });
    this.applyEdge(pick, sub(inf.point, this.base));
    this.reset();
    this.env.done();
  }

  override move(p: PointerInfo): void {
    this.items = [];
    this.alt = p.alt;
    if (!this.hasSelection()) {
      this.edgeMove(p);
      return;
    }
    const els = this.movables();
    const comps = this.componentesSel();
    // Componentes da seleção não capturam o próprio ponto-base (como no Selecionar); as escadas/rampas seguem com os vértices.
    const inf = this.snap(p, { from: this.base ?? undefined, ...(comps.length ? { ignore: new Set(comps) } : {}) });
    this.cursor = inf.point;
    if (!this.base) {
      this.items.push({ kind: 'point', at: inf.point });
      return;
    }
    const d = sub(inf.point, this.base);
    this.items.push({ kind: 'line', a: this.base, b: inf.point, dashed: true });
    const t = { kind: 'translate' as const, d };
    this.items.push(...ghostBands(this.env.project(), els, t), ...ghostOpenings(this.env.project(), els, t), ...ghostViews(this.env.project(), this.env.selection(), t), ...gridGhosts(this.env.project(), selectedGrids(this.env.project(), this.env.selection()), d));
    if (!this.copy) this.items.push(...separatorGhostItems(this.env.project(), this.env.levelId(), movableSeparatorIds(this.env, this.copy), d));
    if (comps.length) this.items.push(...this.compMov().previa(d, p.alt));
    if (this.copy) this.items.push(...previaMep(this.env, [t], { copiar: true }));
    this.items.push({ kind: 'label', at: inf.point, text: fmtDisplacement(unitsOf(this.env.project()), d) });
  }

  /** Cota do deslocamento (ponto-base → cursor), pelo provedor do sistema único. */
  tempDims(overrides: Readonly<Record<string, DimRef>> = {}): TempDim[] {
    return cotaDoDeslocamento(this.env, this.base, this.cursor, overrides);
  }

  private apply(d: Vec2): void {
    if (len(d) < 1e-6) return;
    const els = this.movables();
    const views = this.views();
    const t = { kind: 'translate', d } as const;
    // Decisão 0044: mover/copiar não deixa parede em cima de parede; recusa com mensagem e o gesto pode ser refeito.
    if (this.copy ? refuseCopyOverlap(this.env, els, t) : refuseMoveOverlap(this.env, els, t)) {
      this.base = null; // recusa não deixa o ponto-base preso: o próximo clique recomeça
      return;
    }
    // F4: tubo esticado acima do comprimento máximo da família bloqueia o gesto inteiro (nada é gravado).
    const mep = this.copy ? prepararMep(this.env, [t], { copiar: true, rotulo: 'Copiar' }) : null;
    if (mep && !mep.ok) {
      this.base = null;
      return;
    }
    const bloqueadoLigado = this.componentesSel().length ? this.compMov().bloqueado(d, this.alt) : null;
    if (bloqueadoLigado) {
      this.env.say(`Bloqueado: ${bloqueadoLigado}`);
      this.base = null;
      return;
    }
    const seps = movableSeparatorIds(this.env, this.copy);
    // Cotas, textos (decisão 0019), detalhes, etiquetas e marcas de corte/elevação seguem a seleção e entram no mesmo
    // passo de desfazer. Na vista de corte/elevação, as anotações moram na própria vista (`sectionId`), não no nível.
    const sec = this.env.section?.();
    const notes = sec
      ? sectionAnnotationMoveCommands(this.env.project(), sec.id, this.env.levelId(), this.env.selection(), d, this.copy)
      : annotationMoveCommands(this.env.project(), this.env.levelId(), this.env.selection(), d, this.copy, viewPlanId(this.env));
    // Desconectar (opção ou Alt na confirmação): a parede se solta das vizinhas em vez de esticá-las.
    const disjoin = (this.env.options().moveDisjoin ?? DEFAULT_DISJOIN.move) !== this.alt;
    // Copiar: a sessão junta as cópias num só passo de desfazer; Mover segue num passo próprio.
    this.env.transaction(this.copy ? 'Copiar' : 'Mover', () => {
      // Componentes de família primeiro: o encaixe é lido da planta antes de as paredes se moverem (mesma ordem do Selecionar).
      if (this.componentesSel().length) this.compMov().aplicar(this.env, d, this.alt);
      mep?.gravar();
      if (this.copy) {
        if (els.length) copyWalls(this.env, els, t);
        if (views.length) transformViews(this.env, views, t, true);
      } else {
        if (els.length) moveWalls(this.env, els, d, !disjoin);
        else if (this.openings().length) slideOpenings(this.env, this.openings(), d);
        if (views.length) transformViews(this.env, views, t);
        if (seps.length) moveRoomSeparators(this.env, seps, d);
      }
      for (const c of notes) this.env.exec(c);
      // Grades são do projeto: movem ou copiam (nome automático novo) junto.
      moveGrids(this.env, selectedGrids(this.env.project(), this.env.selection()), d, this.copy);
    }, this.copy ? this.sessao.chave : undefined);
    if (this.copy && (els.length || views.length || mep)) this.sessao.registra();
  }

  override click(p: PointerInfo): void {
    this.alt = p.alt;
    if (!this.hasSelection()) {
      this.edgeClick(p);
      return;
    }
    const comps = this.componentesSel();
    const inf = this.snap(p, { from: this.base ?? undefined, ...(comps.length ? { ignore: new Set(comps) } : {}) });
    if (!this.base) {
      this.base = inf.point;
      return;
    }
    this.apply(sub(inf.point, this.base));
    if (this.copy) return; // várias cópias a partir da mesma base
    this.reset();
    this.env.done();
  }

  override type(text: string): boolean {
    const from = this.compBase ?? this.base;
    if (!from) return false;
    const step = deslocamentoDigitado(this.env, text, from, this.inf?.point ?? this.raw);
    if (step === null) return false;
    if (!this.hasSelection()) {
      if (this.compPick) {
        const r = moveComponentEdgeCommand(this.env, this.compPick.ref, step);
        if (!r.ok) this.env.say(r.error);
        this.reset();
        this.env.done();
        return true;
      }
      if (!this.edgePick) return false;
      this.applyEdge(this.edgePick, step);
      this.reset();
      this.env.done();
      return true;
    }
    this.apply(step);
    if (!this.copy) {
      this.reset();
      this.env.done();
    }
    return true;
  }
}

export class RotateTool extends SelectionTool {
  readonly id = 'rotate';
  readonly label = 'Rotacionar';
  override get hint(): string {
    return this.t('tl_hint_rotate');
  }
  private center: Vec2 | null = null;
  private ref: Vec2 | null = null;

  protected reset(): void {
    this.center = null;
    this.ref = null;
    this.items = [];
  }
  protected busy(): boolean {
    return this.center !== null;
  }
  override inputPrompt(): string | null {
    return this.center ? this.t('tl_inp_angle_deg') : null;
  }

  private angleTo(p: Vec2): number {
    if (!this.center) return 0;
    const a = angleOf(sub(p, this.center));
    const r = this.ref ? angleOf(sub(this.ref, this.center)) : 0;
    let d = a - r;
    // Passos de 15° quando próximo: o cursor "adivinha" ângulos úteis.
    const step = (15 * Math.PI) / 180;
    const snapped = Math.round(d / step) * step;
    if (Math.abs(d - snapped) < 0.05) d = snapped;
    return d;
  }

  override move(p: PointerInfo): void {
    this.items = [];
    const inf = this.snap(p, { from: this.center ?? undefined });
    if (!this.center) {
      this.items.push({ kind: 'point', at: inf.point });
      return;
    }
    this.items.push({ kind: 'line', a: this.center, b: inf.point, dashed: true });
    if (this.ref) {
      const ang = this.angleTo(p.raw);
      const t = { kind: 'rotate', about: this.center, angle: ang } as const;
      this.items.push(...ghostBands(this.env.project(), this.movables(), t), ...ghostOpenings(this.env.project(), this.movables(), t), ...ghostViews(this.env.project(), this.env.selection(), t));
      this.items.push(...previaMep(this.env, [t], { copiar: !!this.env.options().rotateCopy, solta: this.env.options().rotateDisjoin ?? DEFAULT_DISJOIN.rotate }));
      this.items.push({ kind: 'label', at: p.raw, text: formatQuantity(unitsOf(this.env.project()), 'angle', ang) });
    }
  }

  private commit(angle: number): void {
    if (!this.center || Math.abs(angle) < 1e-6) return;
    const p = this.env.project();
    const levelId = this.env.levelId();
    const planId = viewPlanId(this.env);
    const els = this.movables();
    const views = this.views();
    const t = { kind: 'rotate', about: this.center, angle } as const;
    const copy = this.env.options().rotateCopy;
    const disjoin = this.env.options().rotateDisjoin ?? DEFAULT_DISJOIN.rotate;
    const mep = prepararMep(this.env, [t], { copiar: !!copy, solta: disjoin, rotulo: copy ? 'Rotacionar e copiar' : 'Rotacionar' });
    if (mep && !mep.ok) {
      this.reset();
      return;
    }
    // Decisão 0044: girar (ou girar com cópia) não deixa parede em cima de parede.
    if (els.length && (copy ? refuseCopyOverlap(this.env, els, t) : refuseMoveOverlap(this.env, els, t))) {
      this.reset(); // recusa não deixa centro/referência presos
      return;
    }
    // Setas de norte na mesma seleção: o giro leva o norte do projeto junto (só na rotação no lugar; copiar não muda o norte).
    const setas = copy ? [] : setasNorteDaVista(p, levelId, this.env.selection(), planId);
    const dono = { levelId, ...(planId ? { planId } : {}) };
    this.env.transaction(copy ? 'Rotacionar e copiar' : 'Rotacionar', () => {
      mep?.gravar();
      if (els.length) {
        if (copy) copyWalls(this.env, els, t);
        else transformWalls(this.env, els, t, 'Rotacionar', !disjoin);
      }
      if (views.length) transformViews(this.env, views, t, copy);
      for (const c of comandosGiroDasSetasNorte(p, setas, (angle * 180) / Math.PI, dono)) this.env.exec(c);
    });
    this.reset();
    this.env.done();
  }

  override click(p: PointerInfo): void {
    const inf = this.snap(p, { from: this.center ?? undefined });
    if (!this.center) {
      this.center = inf.point;
    } else if (!this.ref) {
      this.ref = inf.point;
    } else {
      this.commit(this.angleTo(inf.point));
    }
  }

  override type(text: string): boolean {
    if (!this.center) return false;
    const v = parseQuantityText(text, unitsOf(this.env.project()), 'angle');
    if (v === null) return false;
    this.commit(v);
    return true;
  }
}

/**
 * Espelhar (Revit: Mirror - Pick Axis). Dois cliques definem o eixo; Tab alterna "Pegar parede":
 * o primeiro clique numa parede existente usa a linha a→b dela como eixo e espelha na hora.
 */
export class MirrorTool extends SelectionTool {
  readonly id = 'mirror';
  readonly label = 'Espelhar';
  override get hint(): string {
    return this.t('tl_hint_mirror');
  }
  private p1: Vec2 | null = null;
  private pickAxis = false;

  protected reset(): void {
    this.p1 = null;
    this.items = [];
  }
  protected busy(): boolean {
    return this.p1 !== null;
  }

  override tab(): void {
    this.pickAxis = !this.pickAxis;
    this.reset();
    this.env.say(this.pickAxis ? 'Pegar parede: clique numa parede existente para usá-la como eixo.' : this.hint);
  }

  /** Parede sob o cursor (uma abertura conta como a parede que a hospeda). */
  private wallUnder(p: Vec2): Id | null {
    const pr = this.env.project();
    const hit = pickAt(pr, this.env.levelId(), p, this.env.metersPerPixel(), this.env);
    if (!hit) return null;
    const e = pr.elements[hit.id];
    if (isWall(e)) return e.id;
    return isOpening(e) ? e.hostId : null;
  }

  override move(p: PointerInfo): void {
    this.items = [];
    if (this.pickAxis) {
      const id = this.wallUnder(p.raw);
      const f = id ? frameOfWall(this.env.project(), id) : null;
      if (!id || !f) return;
      this.items.push({ kind: 'highlight', ids: [id] });
      this.items.push({ kind: 'line', a: f.a, b: f.b, dashed: true });
      const t = { kind: 'mirror', a: f.a, b: f.b } as const;
      this.items.push(...ghostBands(this.env.project(), this.movables(), t), ...ghostOpenings(this.env.project(), this.movables(), t), ...ghostViews(this.env.project(), this.env.selection(), t));
      this.items.push(...previaMep(this.env, [t], { copiar: !!this.env.options().mirrorCopy, solta: this.env.options().mirrorDisjoin ?? DEFAULT_DISJOIN.mirror }));
      return;
    }
    // O eixo enxerga a própria seleção: espelhar uma parede em torno da face dela (ou da linha de centro) é o uso
    // corrente. Os dois cliques são referência, não destino; nada se move até o segundo.
    const inf = this.snap(p, { from: this.p1 ?? undefined });
    if (!this.p1) {
      this.items.push({ kind: 'point', at: inf.point });
      return;
    }
    this.items.push({ kind: 'line', a: this.p1, b: inf.point, dashed: true });
    if (dist(this.p1, inf.point) > 1e-6) {
      const t = { kind: 'mirror', a: this.p1, b: inf.point } as const;
      this.items.push(...ghostBands(this.env.project(), this.movables(), t), ...ghostOpenings(this.env.project(), this.movables(), t), ...ghostViews(this.env.project(), this.env.selection(), t));
      this.items.push(...previaMep(this.env, [t], { copiar: !!this.env.options().mirrorCopy, solta: this.env.options().mirrorDisjoin ?? DEFAULT_DISJOIN.mirror }));
    }
  }

  /** Aplica o espelho pelo eixo a→b às paredes, com cópia se a opção estiver marcada. */
  private apply(a: Vec2, b: Vec2): void {
    const els = this.movables();
    const views = this.views();
    const t = { kind: 'mirror', a, b } as const;
    const copy = this.env.options().mirrorCopy;
    const disjoin = this.env.options().mirrorDisjoin ?? DEFAULT_DISJOIN.mirror;
    const mep = prepararMep(this.env, [t], { copiar: !!copy, solta: disjoin, rotulo: copy ? 'Espelhar e copiar' : 'Espelhar' });
    if (mep && !mep.ok) {
      this.reset();
      return;
    }
    // Decisão 0044: espelhar (in-place ou com cópia) não deixa parede em cima de parede.
    if (copy ? refuseCopyOverlap(this.env, els, t) : refuseMoveOverlap(this.env, els, t)) {
      this.reset(); // recusa não deixa o primeiro ponto do eixo pela metade: o próximo gesto recomeça
      return;
    }
    this.env.transaction(copy ? 'Espelhar e copiar' : 'Espelhar', () => {
      mep?.gravar();
      if (els.length) {
        if (copy) copyWalls(this.env, els, t);
        else transformWalls(this.env, els, t, 'Espelhar', !disjoin);
      }
      if (views.length) transformViews(this.env, views, t, copy);
    });
    this.reset();
    this.env.done();
  }

  override click(p: PointerInfo): void {
    if (this.pickAxis) {
      const id = this.wallUnder(p.raw);
      const f = id ? frameOfWall(this.env.project(), id) : null;
      if (!f) {
        this.env.say('Clique numa parede para usá-la como eixo.');
        return;
      }
      if (dist(f.a, f.b) < 1e-4) return;
      this.apply(f.a, f.b);
      return;
    }
    const inf = this.snap(p, { from: this.p1 ?? undefined });
    if (!this.p1) {
      this.p1 = inf.point;
      return;
    }
    if (dist(this.p1, inf.point) < 1e-4) return;
    this.apply(this.p1, inf.point);
  }
}

