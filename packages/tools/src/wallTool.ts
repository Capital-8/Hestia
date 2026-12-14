import { add, arcFromSagitta, cross, dist, mul, norm, sagFromThreePoints, sub, v2, type Vec2 } from '@hestia/geom';
import { exteriorOffset } from '@hestia/engine';
import { formatQuantity, makeWall, wallThicknessOf, wallTiltIssue, unitsOf, type Id, type ResolvedUnits, type Wall } from '@hestia/model';
import { ToolBase, makeId, viewPlanId } from './base.ts';
import { draftAngleItemsForConnection } from './anglePreview.ts';
import { segmentLengthDim } from './dims/providers/wall.ts';
import type { DimRef, TempDim } from './dims/types.ts';
import type { InferContext } from './infer.ts';
import { deslocamentoDoTerreno } from './gravidade.ts';
import { pontoPorComprimento } from './desenhoPolilinha.ts';
import { lengthUnitName, parseQuantityText } from './numeric.ts';
import type { PointerInfo, PreviewItem } from './types.ts';
import { effectiveWallBaseLevel, effectiveWallTop } from './wallPlacement.ts';
import { refuseWallOverlap } from './wallOverlapGuard.ts';
import { FormasParedeTool } from './wallShapesTool.ts';
import { TracoParede3d } from './wallTool3d.ts';

const fmt = (u: ResolvedUnits, m: number): string => formatQuantity(u, 'length', m);

/**
 * Parede reta (dois pontos), em arco (início, fim e um ponto do arco) ou retângulo (dois cantos opostos:
 * quatro paredes encadeadas, anti-horário, com o lado externo para fora).
 */
export class WallTool extends ToolBase {
  readonly id = 'wall';
  readonly label = 'Parede';
  readonly pick3d = true;
  readonly hover3d = true;
  override get hint(): string {
    return this.t('tl_hint_wall');
  }
  private startPt: Vec2 | null = null;
  /** Arco: ponto final da corda, já definido; falta o ponto sobre o arco. */
  private chordEnd: Vec2 | null = null;
  private first: Vec2 | null = null;
  /** Gravidade: `baseOffset` inicial (cota do terreno sob o primeiro clique menos a elevação do nível), ou null. Vale para a cadeia inteira. */
  private baseDoTerreno: number | null = null;
  private count = 0;
  private flip = false;
  private alignmentCycle = 0;
  private lastPointer: PointerInfo | null = null;
  private lastPoint: Vec2 | null = null;
  /** Cadeia inclinada: chave de sessão do desfazer (uma cadeia = um passo). Zera ao terminar a cadeia. */
  private tiltSession: object | null = null;

  /** Formas por pontos (polígono, círculo, elipse, spline, arcos): módulo próprio, com a mesma captura da planta. */
  private readonly formas = new FormasParedeTool({
    env: this.env,
    lang: () => this.uiLang(),
    texto: (chave, args) => this.t(chave, args),
    snap: (p, extra) => this.snapWall(p, extra ?? {}),
    band: () => this.band(),
    parede: (a, b, sag) => this.wallAt(a, b, sag),
    criarForma: (rotulo, paredes) => this.criarForma(rotulo, paredes),
    reiniciar: () => this.reset(),
    preview: (items) => {
      this.items = items;
    },
  });

  /** Traço da vista 3D (onda 2): plano de trabalho, snaps e entrada numérica da base comum. */
  private readonly t3d = new TracoParede3d({
    env: this.env,
    lang: () => this.uiLang(),
    texto: (chave, args) => this.t(chave, args),
    band: () => this.band(),
    parede: (a, b, sag, nivel) => this.wallAt(a, b, sag, nivel),
    gravar: (a, b, nivel) => this.commit(a, b, 0, nivel),
    iniciarCadeia: (nivel, x, y) => {
      this.baseDoTerreno = deslocamentoDoTerreno(this.env, this.env.project(), effectiveWallBaseLevel(this.env.options(), this.env.project(), nivel), x, y);
      this.count = 0;
    },
    terminarCadeia: () => this.reset(),
    segmentos: () => this.count,
    limparItens: () => {
      this.items = [];
    },
  });

  protected reset(): void {
    this.startPt = null;
    this.chordEnd = null;
    this.first = null;
    this.baseDoTerreno = null;
    this.count = 0;
    this.items = [];
    this.inf = null;
    this.alignmentCycle = 0;
    this.lastPointer = null;
    this.lastPoint = null;
    this.tiltSession = null;
    this.formas.reiniciar();
    this.t3d.reiniciar();
  }

  protected busy(): boolean {
    return this.startPt !== null || this.t3d.ativo() || this.formas.emAndamento();
  }

  override confirm(): void {
    // Enter na spline: termina aberta, se já há pontos suficientes.
    if (this.formas.confirmar()) return;
    super.confirm();
  }

  private isArc(): boolean {
    return this.env.options().wallShape === 'arc';
  }

  private isRect(): boolean {
    return this.env.options().wallShape === 'rect';
  }

  /**
   * Lado externo à direita de a→b (`flipped`). Paredes de retângulo saem anti-horárias, então o externo
   * padrão é o da direita (para fora); Espaço inverte nos dois casos.
   */
  private sideFlip(): boolean {
    return this.isRect() ? !this.flip : this.flip;
  }

  override inputPrompt(): string | null {
    // No 3D o campo é o da base comum (comprimento/ângulo/altura), como no traçado MEP.
    if (this.t3d.ativo()) return this.t3d.prompt();
    if (!this.startPt || this.formas.ativa() || this.isRect()) return null;
    return this.chordEnd ? 'Flecha do arco' : this.isArc() ? 'Comprimento da corda' : this.t('tl_inp_length');
  }

  override tab(_reverso = false): void {
    if (this.t3d.ativo()) {
      this.env.say(this.t3d.tab());
      return;
    }
    this.alignmentCycle += 1;
    if (this.lastPointer) this.move(this.lastPointer);
  }

  override space(): void {
    this.flip = !this.flip;
    if (this.lastPointer) this.move(this.lastPointer);
    this.env.say(this.sideFlip() ? this.t('tl_msg_wall_side_right') : this.t('tl_msg_wall_side_left'));
  }

  private snapWall(p: PointerInfo, extra: Partial<InferContext> = {}) {
    return this.snap(p, { ...extra, cycle: this.alignmentCycle });
  }

  private band() {
    const o = this.env.options();
    const p = this.env.project();
    const t = p.wallTypes[o.wallTypeId] ?? p.wallTypes[p.defaults.wallTypeId];
    if (!t) return { thickness: 0.15, sMid: 0 };
    const th = wallThicknessOf(t);
    const ext = exteriorOffset(t, o.locationLine);
    const sign = this.sideFlip() ? -1 : 1;
    return { thickness: th, sMid: sign * (ext - th / 2) };
  }

  /** Quatro cantos do retângulo com o primeiro canto em `startPt` e o oposto em `c`, no sentido anti-horário. */
  private rectCorners(c: Vec2): Vec2[] {
    const a = this.startPt!;
    const pts = [a, { x: c.x, y: a.y }, c, { x: a.x, y: c.y }];
    let area = 0;
    for (let i = 0; i < 4; i++) area += cross(pts[i]!, pts[(i + 1) % 4]!);
    // Área com sinal positiva = anti-horário. Diagonal "de sinal misto" sai horária: inverte a ordem.
    return area >= 0 ? pts : [pts[0]!, pts[3]!, pts[2]!, pts[1]!];
  }

  private moveRect(p: PointerInfo): void {
    const inf = this.snapWall(p);
    this.items = [];
    const a = this.startPt;
    if (!a) {
      this.items.push({ kind: 'point', at: inf.point });
      this.env.say(this.hint);
      return;
    }
    const c = inf.point;
    const pts = this.rectCorners(c);
    const { thickness, sMid } = this.band();
    for (let i = 0; i < 4; i++) this.items.push({ kind: 'wallBand', a: pts[i]!, b: pts[(i + 1) % 4]!, thickness, sMid }, ...this.tiltTopItems(pts[i]!, pts[(i + 1) % 4]!));
    this.items.push({ kind: 'label', at: c, text: `${fmt(unitsOf(this.env.project()), Math.abs(c.x - a.x))} × ${fmt(unitsOf(this.env.project()), Math.abs(c.y - a.y))}` });
    this.env.say('Clique no canto oposto do retângulo.');
  }

  private clickRect(p: PointerInfo): void {
    const inf = this.snapWall(p);
    if (!this.startPt) {
      this.startPt = inf.point;
      this.first = inf.point;
      this.baseDoTerreno = deslocamentoDoTerreno(this.env, this.env.project(), effectiveWallBaseLevel(this.env.options(), this.env.project(), this.env.levelId()), inf.point.x, inf.point.y);
      this.count = 0;
      return;
    }
    const a = this.startPt;
    const c = inf.point;
    if (Math.abs(c.x - a.x) < 0.01 || Math.abs(c.y - a.y) < 0.01) {
      this.env.say(this.t('tl_msg_rect_narrow'));
      return;
    }
    const pts = this.rectCorners(c);
    // Decisão 0044: se qualquer um dos quatro lados cair em cima de uma parede existente, o retângulo inteiro é
    // recusado — nada é criado —, e o primeiro canto continua valendo para escolher outro canto oposto.
    const lados = [0, 1, 2, 3].map((i) => this.wallAt(pts[i]!, pts[(i + 1) % 4]!));
    if (lados.some((wall) => refuseWallOverlap(this.env, wall))) return;
    if (this.tiltRefused(lados)) return;
    this.env.transaction('Parede retangular', () => {
      for (const wall of lados) this.env.exec({ type: 'addWall', wall });
    });
    this.reset();
    this.env.say(this.t('tl_msg_rect_created'));
  }

  tempDims(_overrides: Readonly<Record<string, DimRef>> = {}): TempDim[] {
    if (!this.startPt || !this.lastPoint || this.formas.ativa() || this.isRect()) return [];
    return [segmentLengthDim(this.startPt, this.lastPoint)];
  }

  /** Prévia da ferramenta no 3D (volume da parede + guias de snap + comprimento/ângulo). */
  preview3d() {
    return this.t3d.previsao();
  }

  /** O ponteiro veio da vista 3D? (a planta e o corte não mandam raio nem cota sob o cursor) */
  private est3d(p: PointerInfo): boolean {
    return p.ray3d !== undefined || p.hitZ !== undefined;
  }

  /** Setas no 3D escolhem o eixo X/Y/Z (Shift trava o último), como no traçado MEP. */
  onKey(tecla: string): boolean {
    return this.t3d.tecla(tecla);
  }

  override move(p: PointerInfo): void {
    this.lastPointer = p;
    this.raw = p.raw;
    if (this.est3d(p)) {
      this.t3d.move(p);
      return;
    }
    if (this.formas.ativa()) {
      this.formas.move(p);
      return;
    }
    if (this.isRect()) {
      this.moveRect(p);
      return;
    }
    const inf = this.snapWall(p, { from: this.chordEnd ?? this.startPt ?? undefined });
    this.lastPoint = inf.point;
    this.items = [];
    if (!this.startPt) {
      this.items.push({ kind: 'point', at: inf.point });
      this.env.say(this.hint);
      return;
    }
    const a = this.startPt;
    const { thickness, sMid } = this.band();
    if (this.chordEnd) {
      // Terceiro ponto: o arco passa pelo cursor.
      const sag = sagFromThreePoints(a, inf.point, this.chordEnd);
      this.items.push({ kind: 'wallBand', a, b: this.chordEnd, thickness, sMid, sag }, ...this.tiltTopItems(a, this.chordEnd));
      const arc = arcFromSagitta(a, this.chordEnd, sag);
      this.items.push({ kind: 'label', at: inf.point, text: arc ? `R ${fmt(unitsOf(this.env.project()), arc.radius)}  arco ${fmt(unitsOf(this.env.project()), arc.length)}` : 'reta' });
      this.env.say('Clique no ponto do arco, ou digite a flecha e Enter.');
      return;
    }
    const b = inf.point;
    const l = dist(a, b);
    if (l < 1e-6) return;
    this.items.push({ kind: 'wallBand', a, b, thickness, sMid }, ...this.tiltTopItems(a, b));
    const axis = norm(sub(b, a));
    const axisOffset = mul(v2(-axis.y, axis.x), sMid);
    this.items.push(...draftAngleItemsForConnection(this.env.project(), this.env.levelId(), viewPlanId(this.env), a, b, this.env.metersPerPixel(), unitsOf(this.env.project()), {
      a: add(a, axisOffset), b: add(b, axisOffset), thickness,
    }));
    // Trecho reto: a cota dinâmica (`tempDims`) é a única leitura, só comprimento — sem rótulo duplicado nem ângulo.
    this.env.say(this.isArc() ? 'Clique no ponto final da corda.' : 'Clique para terminar a parede, ou digite o comprimento e Enter.');
  }

  /**
   * Prévia da inclinação (F-D): a linha projetada do topo na planta (tracejada) e as ligações da base ao topo. Vazia sem
   * inclinação ou quando o topo vem de um pavimento (altura só conhecida depois).
   */
  private tiltTopItems(a: Vec2, b: Vec2): PreviewItem[] {
    const o = this.env.options();
    const tilt = o.wallTilt ?? 0;
    const len = dist(a, b);
    if (!tilt || o.wallTopLevelId || len < 1e-9) return [];
    const d = o.wallHeight * Math.tan((tilt * Math.PI) / 180); // = tiltOffset do motor: + = esquerda de a→b
    const off = mul(v2(-(b.y - a.y) / len, (b.x - a.x) / len), d);
    const ta = add(a, off);
    const tb = add(b, off);
    return [
      { kind: 'line', a: ta, b: tb, dashed: true },
      { kind: 'line', a, b: ta, dashed: true },
      { kind: 'line', a: b, b: tb, dashed: true },
    ];
  }

  /** Parede montada a partir do gesto (ainda fora do projeto), com as opções atuais da barra. */
  private wallAt(a: Vec2, b: Vec2, sag = 0, planeLevelId: Id = this.env.levelId()): Omit<Wall, 'order'> {
    const o = this.env.options();
    // Restrição da base escolhida na criação (planta e 3D); sem escolha, o nível do plano de trabalho.
    const levelId = effectiveWallBaseLevel(o, this.env.project(), planeLevelId);
    // Gravidade: só quando a barra não traz um deslocamento próprio (0 ou ausente).
    const baseOffset = o.wallBaseOffset ? o.wallBaseOffset : (this.baseDoTerreno ?? 0);
    const top = effectiveWallTop(o, this.env.project(), levelId, baseOffset);
    return makeWall({
      id: makeId('w'),
      typeId: o.wallTypeId,
      levelId,
      a,
      b,
      baseOffset,
      topLevelId: top.topLevelId,
      topOffset: top.topOffset,
      height: o.wallHeight,
      mark: o.placementMark ?? '',
      comments: o.placementComments ?? '',
      locationLine: o.locationLine,
      flipped: (o.wallFlipped ?? false) !== this.sideFlip(),
      sag,
      ...(o.wallTilt ? { tilt: o.wallTilt } : {}),
    });
  }

  /** Forma por pontos: recusa inteira se algum lado sobrepõe ou não aceita a inclinação; grava tudo num desfazer. */
  private criarForma(rotulo: string, paredes: Omit<Wall, 'order'>[]): boolean {
    if (paredes.some((wall) => refuseWallOverlap(this.env, wall))) return false;
    if (this.tiltRefused(paredes)) return false;
    this.env.transaction(rotulo, () => {
      for (const wall of paredes) this.env.exec({ type: 'addWall', wall });
    });
    this.reset();
    this.env.say(this.hint);
    return true;
  }

  /**
   * Motivo (traduzido, na barra de status) pelo qual alguma das paredes não aceita a inclinação da opção; a forma
   * ou a cadeia inteira é recusada, como na sobreposição. Sem inclinação, nunca recusa.
   */
  private tiltRefused(walls: Omit<Wall, 'order'>[]): boolean {
    const tilt = this.env.options().wallTilt ?? 0;
    if (tilt === 0) return false;
    for (const w of walls) {
      const motivo = wallTiltIssue(this.env.project(), w, tilt, this.uiLang());
      if (motivo) {
        this.env.say(motivo);
        return true;
      }
    }
    return false;
  }

  private commit(a: Vec2, b: Vec2, sag = 0, levelId: Id = this.env.levelId()): void {
    if (dist(a, b) < 0.01) return;
    const wall = this.wallAt(a, b, sag, levelId);
    // Decisão 0044: não cria parede em cima de outra (mesmo critério do aviso C14).
    if (refuseWallOverlap(this.env, wall)) return;
    if (this.tiltRefused([wall])) return;
    // A cadeia inteira (reta, arco ou inclinada) vira um só desfazer: a sessão junta os passos seguidos até reset().
    const session = (this.tiltSession ??= {});
    this.env.transaction('Criar parede', () => {
      this.env.exec({ type: 'addWall', wall });
    }, session);
    this.count += 1;
  }

  private finishSegment(end: Vec2): void {
    const closed = this.first && this.count >= 2 && dist(end, this.first) < 0.02;
    if (this.env.options().chain && !closed) {
      this.startPt = end;
      this.chordEnd = null;
    } else {
      this.reset();
      this.env.say(closed ? 'Circuito fechado.' : this.hint);
    }
    this.items = [];
  }

  override click(p: PointerInfo): void {
    this.raw = p.raw;
    if (this.est3d(p)) {
      this.t3d.clique(p);
      return;
    }
    if (this.formas.ativa()) {
      this.formas.click(p);
      return;
    }
    if (this.isRect()) {
      this.clickRect(p);
      return;
    }
    const inf = this.snapWall(p, { from: this.chordEnd ?? this.startPt ?? undefined });
    if (!this.startPt) {
      this.startPt = inf.point;
      this.first = inf.point;
      this.baseDoTerreno = deslocamentoDoTerreno(this.env, this.env.project(), effectiveWallBaseLevel(this.env.options(), this.env.project(), this.env.levelId()), inf.point.x, inf.point.y);
      this.count = 0;
      return;
    }
    if (this.chordEnd) {
      const end = this.chordEnd;
      this.commit(this.startPt, end, sagFromThreePoints(this.startPt, inf.point, end));
      this.finishSegment(end);
      return;
    }
    const b = inf.point;
    if (this.isArc()) {
      if (dist(this.startPt, b) < 0.02) return;
      this.chordEnd = b;
      return;
    }
    this.commit(this.startPt, b);
    this.finishSegment(b);
  }

  override type(text: string): boolean {
    if (this.t3d.ativo()) return this.t3d.digitou(text);
    if (this.formas.ativa() || this.isRect() || !this.startPt) return false;
    const v = parseQuantityText(text, unitsOf(this.env.project()), 'length');
    if (v === null) {
      this.env.say(`Valor inválido. Digite um número em ${lengthUnitName(unitsOf(this.env.project()))}.`);
      return false;
    }
    if (this.chordEnd) {
      // Flecha digitada: o lado vem da posição do cursor em relação à corda.
      const a = this.startPt;
      const b = this.chordEnd;
      const ref = this.inf?.point ?? this.raw;
      const side = Math.sign((b.x - a.x) * (ref.y - a.y) - (b.y - a.y) * (ref.x - a.x)) || 1;
      this.commit(a, b, side * Math.abs(v));
      this.finishSegment(b);
      return true;
    }
    if (v <= 0) {
      this.env.say(`Valor inválido. Digite o comprimento em ${lengthUnitName(unitsOf(this.env.project()))}.`);
      return false;
    }
    const b = pontoPorComprimento(this.startPt, this.inf?.point ?? this.raw, v);
    if (this.isArc()) {
      this.chordEnd = b;
      return true;
    }
    this.commit(this.startPt, b);
    this.finishSegment(b);
    return true;
  }
}
