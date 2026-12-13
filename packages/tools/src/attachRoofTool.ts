import { formatQuantity, isCeiling, isColumn, isFloor, isOpening, isRoof, isSlab, isWall, proximoNivelAcima, unitsOf, type Command, type Element, type Id, type Project, type ResolvedUnits, type Wall } from '@hestia/model';
import { resolveAllRoofs, roofAxisReport } from '@hestia/engine';
import { ToolBase } from './base.ts';
import { pickAt } from './pick.ts';
import { pickFloorAt } from './floorPick.ts';
import { pickCeilingAt } from './ceilingPick.ts';
import { pickRoofAt } from './roofPick.ts';
import { pickSlabAt } from './slabPick.ts';
import type { PointerInfo, ToolEnv } from './types.ts';
import { t as translate, type Lang } from './i18n.ts';

/** Trecho do eixo fora do telhado menor que isto (m) não é avisado (mesma folga do C2). */
const UNCOVERED_TOL = 1e-3;

const fmt = (u: ResolvedUnits, m: number): string => formatQuantity(u, 'length', m, { withUnit: false });

/**
 * Parede sob o cursor. Na 3D, é o elemento que a própria vista destaca (`hit3d`): escolher pelo ponto projetado na planta
 * erra quando a superfície vista é o beiral ou o topo de uma parede anexada, que cai fora da pegada da parede. Na planta,
 * a parede sob o ponto. A abertura vale pela parede que a hospeda; só paredes do nível atual.
 */
function wallUnder(p: Project, levelId: Id, info: PointerInfo, mpp: number, env?: ToolEnv): Id | null {
  if (info.hit3d !== undefined) {
    const e = info.hit3d ? p.elements[info.hit3d] : undefined;
    const w = e && isOpening(e) ? p.elements[e.hostId] : e;
    return w && isWall(w) ? w.id : null;
  }
  const hit = pickAt(p, levelId, info.raw, mpp, env);
  if (!hit) return null;
  const e = p.elements[hit.id];
  if (isWall(e)) return e.id;
  return isOpening(e) ? e.hostId : null;
}
/** Pilar sob o cursor (o anexo topo/base também vale para pilares, com recorte e justificação no painel). */
function columnUnder(p: Project, levelId: Id, info: PointerInfo, mpp: number, env?: ToolEnv): Id | null {
  if (info.hit3d !== undefined) {
    const e = info.hit3d ? p.elements[info.hit3d] : undefined;
    return e && isColumn(e) ? e.id : null;
  }
  const hit = pickAt(p, levelId, info.raw, mpp, env);
  const e = hit ? p.elements[hit.id] : undefined;
  return e && isColumn(e) ? e.id : null;
}

/**
 * Nível de topo de uma parede de base `base` quando o alvo é laje/piso do nível `alvo`, pela mesma regra do "Topo no piso"
 * (`proximoNivelAcima`): no nível da base, o nível acima; acima da base, o próprio nível do elemento; abaixo, inválido.
 */
export function nivelDeTopoPiso(p: Project, base: Id, alvo: Id): Id | 'abaixo' | 'semNivelAcima' {
  if (alvo === base) return proximoNivelAcima(p, base) ?? 'semNivelAcima';
  const cb = p.levels.find((l) => l.id === base)?.elevation;
  const ca = p.levels.find((l) => l.id === alvo)?.elevation;
  return cb === undefined || ca === undefined || ca <= cb ? 'abaixo' : alvo;
}

/** Alvo do topo: telhado (`attachTopToRoof`) ou laje/piso (`attachTopToFloor`, no nível do elemento). */
type Alvo = { kind: 'roof'; id: Id } | { kind: 'nivel'; id: Id; levelId: Id } | { kind: 'ceiling'; id: Id; levelId: Id };

/**
 * Alvo sob o cursor, nesta ordem: telhado, laje, piso. Na 3D, o que a vista destaca (`hit3d`), sem cair para a planta;
 * na planta, o que cobre o ponto (laje e piso dentro da área ou na borda, sem `soBorda`).
 */
function alvoUnder(p: Project, levelId: Id, info: PointerInfo, mpp: number): Alvo | null {
  if (info.hit3d !== undefined) {
    const e: Element | undefined = info.hit3d ? p.elements[info.hit3d] : undefined;
    if (e && isRoof(e)) return { kind: 'roof', id: e.id };
    if (e && isCeiling(e)) return { kind: 'ceiling', id: e.id, levelId: e.levelId };
    if (e && (isSlab(e) || isFloor(e))) return { kind: 'nivel', id: e.id, levelId: e.levelId };
    return null;
  }
  const roof = pickRoofAt(p, levelId, info.raw, mpp);
  if (roof) return { kind: 'roof', id: roof };
  const laje = pickSlabAt(p, levelId, info.raw, mpp, false);
  const sl = laje ? p.elements[laje] : undefined;
  if (laje && sl && isSlab(sl)) return { kind: 'nivel', id: laje, levelId: sl.levelId };
  const piso = pickFloorAt(p, levelId, info.raw, mpp, false);
  const fl = piso ? p.elements[piso] : undefined;
  if (piso && fl && isFloor(fl)) return { kind: 'nivel', id: piso, levelId: fl.levelId };
  const forro = pickCeilingAt(p, levelId, info.raw, mpp);
  const ce = forro ? p.elements[forro] : undefined;
  if (forro && ce && isCeiling(ce)) return { kind: 'ceiling', id: forro, levelId: ce.levelId };
  return null;
}

/**
 * Aviso de cobertura de `w` pelo telhado `roofId` (mesma regra do C2, `roofWallIssues`), ou null quando o eixo está todo
 * sob o telhado. Parede curva não acompanha telhado (o perfil é só de parede reta).
 */
export function roofCoverNote(p: Project, w: Wall, roofId: Id, lang: Lang = 'pt'): string | null {
  const rs = resolveAllRoofs(p).filter((r) => r.roofId === roofId);
  const rep = roofAxisReport({ ...w, attachTopRoofId: roofId }, rs);
  if (!rep || rep.uncovered <= UNCOVERED_TOL) return null;
  if (rep.uncovered >= rep.length - UNCOVERED_TOL) return translate(lang, 'tl_msg_roof_outside', { id: w.id });
  return translate(lang, 'tl_msg_roof_uncovered', { id: w.id, d: fmt(unitsOf(p), rep.uncovered) });
}

type Stage = 'walls' | 'roof';

/**
 * Anexar topo (Revit: Attach Top/Base). Etapa 1: paredes (as selecionadas ao iniciar, ou clicadas; clicar de novo tira).
 * Etapa 2: clique no telhado, numa laje ou num piso (nessa ordem de prioridade). Telhado grava `attachTopToRoof` e
 * `attachTopRoofId`; laje ou piso grava `attachTopToFloor` e `topLevelId` (nível do elemento), como o "Topo no piso" das
 * propriedades. Um comando `updateElements` por clique, em um único passo de desfazer. Parede sem cobertura total ou
 * curva entra com aviso na barra de status. Enter (ou Tab) alterna entre as etapas. Funciona na planta e na vista 3D (o
 * ponto do clique é o da superfície sob o cursor).
 */
export class AttachRoofTool extends ToolBase {
  readonly id = 'attachroof';
  readonly label = 'Anexar topo';
  /** Topo (padrão) ou base, escolhido na barra de opções (Revit: Attach Top/Base). */
  private get modo(): 'top' | 'base' {
    return this.env.options().attachKind === 'base' ? 'base' : 'top';
  }
  override get hint(): string {
    return this.t(this.modo === 'base' ? 'tl_hint_attach_base' : 'tl_hint_attach_roof');
  }
  readonly pick3d = true;
  private stage: Stage = 'walls';
  private walls: Id[] = [];

  protected reset(): void {
    this.stage = 'walls';
    this.walls = [];
    this.items = [];
    this.inf = null;
  }

  protected busy(): boolean {
    return this.walls.length > 0 || this.stage === 'roof';
  }

  override start(): void {
    this.reset();
    const p = this.env.project();
    const sel = this.env.selection().filter((id) => isWall(p.elements[id]) || isColumn(p.elements[id]));
    if (sel.length) {
      this.walls = sel;
      this.toRoof();
    } else this.env.say(this.hint);
  }

  private toRoof(): void {
    if (!this.walls.length) {
      this.env.say(this.t('tl_msg_pick_wall_first'));
      return;
    }
    this.stage = 'roof';
    this.env.say(this.t('tl_msg_walls_chosen', { n: this.walls.length, hint: this.t('tl_hint_attach_roof_pick') }));
  }

  private toWalls(): void {
    this.stage = 'walls';
    this.env.say(this.t('tl_hint_attach_roof'));
  }

  override move(p: PointerInfo): void {
    this.raw = p.raw;
    this.items = [];
    if (this.walls.length) this.items.push({ kind: 'highlight', ids: this.walls });
    if (this.stage === 'roof') {
      const alvo = alvoUnder(this.env.project(), this.env.levelId(), p, this.env.metersPerPixel());
      if (alvo) this.items.push({ kind: 'highlight', ids: [alvo.id] });
    }
  }

  override click(p: PointerInfo): void {
    this.raw = p.raw;
    const pr = this.env.project();
    const levelId = this.env.levelId();
    const mpp = this.env.metersPerPixel();
    if (this.stage === 'walls') {
      const w = wallUnder(pr, levelId, p, mpp, this.env) ?? columnUnder(pr, levelId, p, mpp, this.env);
      if (!w) {
        const onRoof = !!p.hit3d && isRoof(pr.elements[p.hit3d]);
        this.env.say(this.t(onRoof ? 'tl_msg_that_is_roof' : 'tl_msg_click_wall_then_enter'));
        return;
      }
      this.walls = this.walls.includes(w) ? this.walls.filter((id) => id !== w) : [...this.walls, w];
      this.env.say(this.walls.length ? this.t('tl_msg_walls_chosen_enter', { n: this.walls.length }) : this.t('tl_hint_attach_roof'));
      return;
    }
    const alvo = alvoUnder(pr, levelId, p, mpp);
    if (!alvo) {
      // Se clicou numa parede na etapa do telhado, troca a seleção para essa parede
      const w = wallUnder(pr, levelId, p, mpp, this.env) ?? columnUnder(pr, levelId, p, mpp, this.env);
      if (w) {
        this.walls = [w];
        this.env.setSelection([w]);
        this.env.say(this.t('tl_msg_wall_changed'));
        return;
      }
      this.env.say(this.t(this.avisoSemAlvo(p, levelId, mpp)));
      return;
    }
    this.apply(alvo);
  }

  override confirm(): void {
    if (this.stage === 'walls') this.toRoof();
    else this.toWalls();
  }

  override tab(): void {
    this.confirm();
  }

  /** Aviso do clique sem alvo no nível: telhado só em outro nível diz isso; no resto, o aviso padrão. */
  private avisoSemAlvo(p: PointerInfo, levelId: Id, mpp: number): 'tl_msg_attach_roof_other_level' | 'tl_msg_attach_pick_roof' {
    const pr = this.env.project();
    const outroNivel = Object.values(pr.elements).some((e) => isRoof(e) && e.levelId !== levelId && pickRoofAt(pr, e.levelId, p.raw, mpp) !== null);
    return outroNivel ? 'tl_msg_attach_roof_other_level' : 'tl_msg_attach_pick_roof';
  }

  /** Grava o alvo nas paredes e pilares escolhidos, em um único comando (um passo de desfazer). Conclui a ferramenta. */
  private apply(alvo: Alvo): void {
    const pr = this.env.project();
    const ids = this.walls.filter((id) => isWall(pr.elements[id]) || isColumn(pr.elements[id]));
    if (!ids.length) {
      this.toWalls();
      this.env.say(this.t('tl_msg_walls_gone'));
      return;
    }
    const walls = ids.filter((id) => isWall(pr.elements[id]));
    const cols = ids.filter((id) => isColumn(pr.elements[id]));
    let notes: string[] = [];
    const base = this.modo === 'base';
    if (base) {
      if (alvo.kind !== 'nivel') {
        this.env.say(this.t('tl_msg_base_pick_floor'));
        return;
      }
      const sameLevel = ids.filter((id) => {
        const e = pr.elements[id];
        return (isWall(e) || isColumn(e)) && e.levelId === alvo.levelId;
      });
      if (!sameLevel.length) {
        this.env.say(this.t('tl_msg_base_other_level'));
        return;
      }
      this.env.exec({ type: 'updateElements', ids: sameLevel, patch: { attachBottomToFloor: true } });
      ids.length = 0;
      ids.push(...sameLevel);
    } else if (alvo.kind === 'roof') {
      notes = walls.flatMap((id) => {
        const w = pr.elements[id];
        const note = isWall(w) ? roofCoverNote(pr, w, alvo.id, this.uiLang()) : null;
        return note ? [note] : [];
      });
      const cmds: Command[] = [];
      if (walls.length) cmds.push({ type: 'updateElements', ids: walls, patch: { attachTopToRoof: true, attachTopRoofId: alvo.id, attachTopRoofFull: true, attachTopToFloor: false, attachTopToCeilingId: undefined } });
      if (cols.length) cmds.push({ type: 'updateElements', ids: cols, patch: { attachTopToRoof: true, attachTopRoofId: alvo.id, attachTopToFloor: false, attachCut: 'column', attachJustify: 'min', attachOffset: 0 } });
      this.env.exec(cmds.length === 1 ? cmds[0]! : { type: 'batch', commands: cmds });
    } else if (alvo.kind === 'ceiling') {
      const cmds: Command[] = [];
      if (walls.length) cmds.push({ type: 'updateElements', ids: walls, patch: { attachTopToCeilingId: alvo.id, attachTopToFloor: false, attachTopToRoof: false, attachTopRoofId: undefined, attachTopRoofFull: undefined } });
      if (cols.length) cmds.push({ type: 'updateElements', ids: cols, patch: { attachTopToFloor: false, attachTopToRoof: false, attachTopRoofId: undefined } });
      if (cmds.length) this.env.exec(cmds.length === 1 ? cmds[0]! : { type: 'batch', commands: cmds });
    } else {
      // Laje/piso: o topo segue o nível que o botão "Topo no piso" usaria (nível acima da base, ou o do próprio elemento
      // quando ele está acima da base). Abaixo da base, ou sem nível acima, não grava nada.
      const grupos = new Map<Id, Id[]>();
      let erro: 'tl_msg_attach_floor_below_base' | 'tl_msg_attach_floor_no_level_above' | null = null;
      for (const id of ids) {
        const e = pr.elements[id];
        if (!isWall(e) && !isColumn(e)) continue;
        const r = nivelDeTopoPiso(pr, e.levelId, alvo.levelId);
        if (r === 'abaixo') erro = 'tl_msg_attach_floor_below_base';
        else if (r === 'semNivelAcima') erro ??= 'tl_msg_attach_floor_no_level_above';
        else grupos.set(r, [...(grupos.get(r) ?? []), id]);
      }
      if (erro) {
        this.env.say(this.t(erro));
        return;
      }
      const cmds: Command[] = [...grupos].map(([topLevelId, wids]) => ({
        type: 'updateElements',
        ids: wids,
        patch: { attachTopToFloor: true, topLevelId, attachTopToRoof: false, attachTopRoofId: undefined, attachTopRoofFull: undefined, attachTopToCeilingId: undefined },
      }));
      this.env.exec(cmds.length === 1 ? cmds[0]! : { type: 'batch', commands: cmds });
    }
    this.reset();
    const done = this.t(base ? 'tl_msg_base_attached' : 'tl_msg_top_attached', { n: ids.length });
    const more = notes.length > 1 ? this.t('tl_msg_and_more', { n: notes.length - 1 }) : '';
    this.env.say(notes.length ? `${done}${this.t('tl_msg_warning_note', { msg: `${notes[0]}${more}` })}.${this.t('tl_msg_ctrl_z_undo')}` : `${done}${this.t('tl_msg_ctrl_z_undo')}`);
    this.env.done();
  }
}

/**
 * Desanexar topo (Revit: Detach Top/Base). Com paredes selecionadas, Enter (ou ao ativar a ferramenta) solta o topo delas;
 * clicar numa parede solta só essa. Cada solta é um comando, com passo próprio de desfazer.
 */
export class DetachRoofTool extends ToolBase {
  readonly id = 'detachroof';
  readonly label = 'Desanexar topo';
  override get hint(): string {
    return this.t('tl_hint_detach_roof');
  }
  readonly pick3d = true;

  protected reset(): void {
    this.items = [];
    this.inf = null;
  }

  protected busy(): boolean {
    return false;
  }

  /** Paredes selecionadas (qualquer uma; as não anexadas são ignoradas com aviso). */
  private selectedWalls(): Id[] {
    const pr = this.env.project();
    return this.env.selection().filter((id) => isWall(pr.elements[id]));
  }

  override start(): void {
    this.reset();
    const sel = this.selectedWalls();
    if (sel.length) this.detach(sel);
    else this.env.say(this.hint);
  }

  override confirm(): void {
    const sel = this.selectedWalls();
    if (sel.length) this.detach(sel);
    else this.env.say(this.t('tl_msg_select_walls_enter'));
  }

  override click(p: PointerInfo): void {
    this.raw = p.raw;
    const w = wallUnder(this.env.project(), this.env.levelId(), p, this.env.metersPerPixel(), this.env);
    if (!w) {
      this.env.say(this.t('tl_msg_click_attached_wall'));
      return;
    }
    this.detach([w]);
  }

  /** Solta o topo das paredes `ids` que estão anexadas; uma só alteração, um passo de desfazer. */
  private detach(ids: Id[]): void {
    const pr = this.env.project();
    const attached = ids.filter((id) => {
      const w = pr.elements[id];
      return isWall(w) && (w.attachTopToRoof === true || w.attachTopToFloor === true || w.attachBottomToFloor === true || w.attachTopToCeilingId !== undefined);
    });
    if (!attached.length) {
      this.env.say(this.t('tl_msg_attach_none'));
      return;
    }
    // Solta o telhado, a laje/piso e o forro; a base só quando também estiver anexada.
    this.env.exec({ type: 'updateElements', ids: attached, patch: { attachTopToRoof: false, attachTopRoofId: undefined, attachTopRoofFull: undefined, attachTopToFloor: false, attachTopToCeilingId: undefined, ...(attached.some((id) => { const w = pr.elements[id]; return isWall(w) && w.attachBottomToFloor === true; }) ? { attachBottomToFloor: false } : {}) } });
    this.env.say(this.t('tl_msg_top_detached', { n: attached.length }));
  }
}


/**
 * Desanexar tudo (Revit: Detach All): solta o topo e a base das paredes selecionadas (telhado, laje/piso, forro e
 * piso/laje da base) num só passo de desfazer. Clicar numa parede solta só ela.
 */
export class DetachAllTool extends ToolBase {
  readonly id = 'detachall';
  readonly label = 'Desanexar tudo';
  override get hint(): string {
    return this.t('tl_hint_detach_all');
  }
  readonly pick3d = true;

  protected reset(): void {
    this.items = [];
    this.inf = null;
  }

  protected busy(): boolean {
    return false;
  }

  private selectedWalls(): Id[] {
    const pr = this.env.project();
    return this.env.selection().filter((id) => isWall(pr.elements[id]));
  }

  override start(): void {
    this.reset();
    const sel = this.selectedWalls();
    if (sel.length) this.detachAll(sel);
    else this.env.say(this.hint);
  }

  override confirm(): void {
    const sel = this.selectedWalls();
    if (sel.length) this.detachAll(sel);
    else this.env.say(this.t('tl_msg_select_walls_enter'));
  }

  override click(p: PointerInfo): void {
    this.raw = p.raw;
    const w = wallUnder(this.env.project(), this.env.levelId(), p, this.env.metersPerPixel(), this.env);
    if (!w) {
      this.env.say(this.t('tl_msg_click_attached_wall'));
      return;
    }
    this.detachAll([w]);
  }

  private detachAll(ids: Id[]): void {
    this.env.exec({
      type: 'updateElements',
      ids,
      patch: {
        attachTopToRoof: false,
        attachTopRoofId: undefined,
        attachTopRoofFull: undefined,
        attachTopToFloor: false,
        attachTopToCeilingId: undefined,
        attachBottomToFloor: false,
      },
    });
    this.env.say(this.t('tl_msg_all_detached', { n: ids.length }));
  }
}
