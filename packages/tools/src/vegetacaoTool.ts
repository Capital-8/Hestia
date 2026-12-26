import { dist, type Vec2 } from '@hestia/geom';
import {
  isEspalhamento,
  makeEspalhamento,
  makePlanta,
  medidaDaEspecie,
  levelElevation,
  type BorrachaEspalhamento,
  type Id,
  type ItemMisturaVegetacao,
  type Project,
} from '@hestia/model';
import { plantasDoEspalhamento } from '@hestia/engine';
import { ToolBase, makeId } from './base.ts';
import type { PointerInfo, PreviewItem, SegmentoPrevia3D, ToolEnv } from './types.ts';
import {
  apoioSob,
  circuloEm,
  cotasSobreApoio,
  polilinha3d,
  type ApoioVegetacao,
  type FantasmaVegetacao,
} from './vegetacaoPrevia3d.ts';

/** Semente nova a cada inserção: a variação vem do sorteio, mas fica gravada (a planta não muda ao reabrir). */
export function novaSemente(): number {
  return Math.floor(Math.random() * 1e9);
}

/** Espécie com que as ferramentas começam quando nada foi escolhido, com as medidas dela na biblioteca. */
export const ESPECIE_INICIAL = { especieId: 'clusia', altura: 1.8, copa: 1.75 } as const;

/** Espécie e medidas das opções; o que falta vem da medida da espécie inicial neste projeto (a mesma que o painel mostra). */
export function especieDasOpcoes(p: Pick<Project, 'settings'>, o: ReturnType<ToolEnv['options']>): { especieId: string; altura: number; copa: number } {
  const especieId = o.plantaEspecieId ?? ESPECIE_INICIAL.especieId;
  const m = medidaDaEspecie(p, especieId, ESPECIE_INICIAL);
  return { especieId, altura: o.plantaAltura ?? m.altura, copa: o.plantaCopa ?? m.copa };
}

/** Mistura de espécies do pincel com os padrões quando a barra ainda não escolheu nada. */
function misturaDaBarra(p: Pick<Project, 'settings'>, o: ReturnType<ToolEnv['options']>): ItemMisturaVegetacao[] {
  const m = o.pincelMistura;
  if (m && m.length > 0) return m;
  return [{ ...especieDasOpcoes(p, o), peso: 1 }];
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
  /** Sorteio da próxima planta: tirado antes do clique para a prévia mostrar o tamanho e o giro que serão gravados. */
  private semente = novaSemente();
  /** Apoio sob o cursor na vista 3D; `null` fora dela ou sem alvo válido. */
  private apoio: ApoioVegetacao | null = null;
  private semAlvo = false;
  private contorno: { apoio: ApoioVegetacao; copa: number; segs: SegmentoPrevia3D[] } | null = null;
  override get hint(): string {
    return this.t('tl_hint_planta');
  }
  protected reset(): void {
    this.items = [];
    this.inf = null;
    this.esconderPrevia3d();
  }
  protected busy(): boolean {
    return false;
  }
  esconderPrevia3d(): void {
    this.apoio = null;
    this.contorno = null;
    this.semAlvo = false;
  }
  blocked(): boolean {
    return this.semAlvo;
  }
  /** Espécie e medidas da próxima planta: a única fonte da prévia e do clique. */
  private medidas(): { especieId: string; altura: number; copa: number; giro: number } {
    const o = this.env.options();
    const variar = o.plantaVariar !== false;
    const giro = variar ? (this.semente % 6283) / 1000 : (o.plantaGiro ?? 0);
    const esc = variar ? 0.9 + ((this.semente >> 4) % 200) / 1000 : 1;
    const e = especieDasOpcoes(this.env.project(), o);
    return { especieId: e.especieId, altura: e.altura * esc, copa: e.copa * esc, giro };
  }
  override move(p: PointerInfo): void {
    const m = this.medidas();
    if (p.ray3d) {
      this.apoio = apoioSob(this.env.project(), this.env.levelId(), p);
      this.semAlvo = !this.apoio;
      this.items = this.apoio ? this.marca(this.apoio.at, m.copa) : [];
      return;
    }
    this.esconderPrevia3d();
    this.items = this.marca(this.snap(p).point, m.copa);
  }
  private marca(at: Vec2, copa: number): PreviewItem[] {
    return [{ kind: 'polygon', ring: circuloEm(at, copa / 2) }, { kind: 'point', at }];
  }
  fantasma3d(): FantasmaVegetacao | null {
    const a = this.apoio;
    return a ? { tipo: 'planta', x: a.at.x, y: a.at.y, z: a.z, ...this.medidas() } : null;
  }
  /** Círculo da copa no chão. */
  preview3d(): SegmentoPrevia3D[] {
    const a = this.apoio;
    if (!a) return [];
    const { copa } = this.medidas();
    if (this.contorno?.apoio !== a || this.contorno.copa !== copa) {
      const anel = circuloEm(a.at, copa / 2);
      this.contorno = { apoio: a, copa, segs: polilinha3d(anel, cotasSobreApoio(this.env.project(), a, anel), true) };
    }
    return this.contorno.segs;
  }
  override click(p: PointerInfo): void {
    const apoio = p.ray3d ? apoioSob(this.env.project(), this.env.levelId(), p) : null;
    if (p.ray3d && !apoio) return;
    const o = this.env.options();
    const planta = makePlanta({
      id: makeId('pl'),
      levelId: apoio?.levelId ?? this.env.levelId(),
      at: apoio?.at ?? this.snap(p).point,
      ...this.medidas(),
      ...(apoio ? { hospedeiro: apoio.hospedeiro, cotaBase: apoio.cotaBase, ...(apoio.hospedeiroId ? { hospedeiroId: apoio.hospedeiroId } : {}) } : {}),
      semente: this.semente,
      mark: o.placementMark ?? '',
      comments: o.placementComments ?? '',
    });
    this.env.transaction(this.t('tl_undo_planta'), () => this.env.exec({ type: 'addPlanta', planta }));
    this.env.setSelection([planta.id]);
    this.env.say(this.t('tl_msg_planta_criada'));
    this.semente = novaSemente();
    // A planta criada fica à vista: a próxima prévia só volta quando o mouse andar.
    this.esconderPrevia3d();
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
  /** Vista 3D: apoio sob o cursor, cota de cada vértice do traçado e o piso/laje onde o traçado começou. */
  private apoio: ApoioVegetacao | null = null;
  private tracoZ: number[] = [];
  private hospedeiro: { levelId: Id; id: Id } | null = null;
  private semAlvo = false;
  private contorno: { chave: string; apoio: ApoioVegetacao | null; segs: SegmentoPrevia3D[] } | null = null;

  override get hint(): string {
    const m = this.env.options().pincelModo ?? 'pintar';
    return this.t(m === 'borracha' ? 'tl_hint_pincel_borracha' : m === 'regiao' ? 'tl_hint_pincel_regiao' : m === 'cerca' ? 'tl_hint_pincel_cerca' : 'tl_hint_pincel');
  }
  protected reset(): void {
    this.esquecerTraco();
    this.items = [];
    this.arrastando = false;
    this.inf = null;
    this.esconderPrevia3d();
  }
  private esquecerTraco(): void {
    this.traco = [];
    this.tracoZ = [];
    this.hospedeiro = null;
    this.contorno = null;
  }
  esconderPrevia3d(): void {
    this.apoio = null;
    this.contorno = null;
    this.semAlvo = false;
  }
  blocked(): boolean {
    return this.semAlvo;
  }
  /** Círculo do raio sobre o apoio (vermelho e com um X na borracha) e o traçado em andamento. */
  preview3d(): SegmentoPrevia3D[] {
    const a = this.apoio;
    const modo = this.modo();
    const chave = `${modo}|${this.raio()}|${this.traco.length}`;
    if (this.contorno?.chave === chave && this.contorno.apoio === a) return this.contorno.segs;
    const p = this.env.project();
    let segs: SegmentoPrevia3D[] = [];
    if (modo === 'pintar' || modo === 'borracha') {
      if (a) {
        const anel = circuloEm(a.at, this.raio());
        const borracha = modo === 'borracha';
        segs = polilinha3d(anel, cotasSobreApoio(p, a, anel), true, borracha ? { invalid: true } : {});
        if (borracha) {
          for (const [i, j] of [[5, 25], [15, 35]] as const) {
            const x = [anel[i]!, anel[j]!];
            segs.push(...polilinha3d(x, cotasSobreApoio(p, a, x), false, { invalid: true }));
          }
        }
      }
    } else {
      const pts = a ? [...this.traco, a.at] : [...this.traco];
      const z = a ? [...this.tracoZ, a.z] : [...this.tracoZ];
      segs = polilinha3d(pts, z, modo === 'regiao' && pts.length > 2, { dashed: true });
      if (a) segs.push({ a: [a.at.x, a.at.y, a.z], b: [a.at.x, a.at.y, a.z + 0.3] });
    }
    this.contorno = { chave, apoio: a, segs };
    return segs;
  }
  fantasma3d(): FantasmaVegetacao | null {
    return null;
  }
  /** Ponto do traçado: o do apoio na vista 3D, o capturado na planta. `null` = 3D sem alvo válido. */
  private ponto(p: PointerInfo): Vec2 | null {
    if (!p.ray3d) {
      this.esconderPrevia3d();
      return this.snap(p).point;
    }
    this.apoio = apoioSob(this.env.project(), this.env.levelId(), p);
    this.semAlvo = !this.apoio;
    return this.apoio?.at ?? null;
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
    const q = this.ponto(p);
    const m = this.modo();
    if (!q) {
      this.items = [];
    } else if (m === 'pintar' || m === 'borracha') {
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
    const q = this.ponto(p);
    if (!q) return;
    if (this.traco.length === 0 && this.apoio?.hospedeiroId) this.hospedeiro = { levelId: this.apoio.levelId, id: this.apoio.hospedeiroId };
    if (m === 'regiao' || m === 'cerca') {
      this.traco.push(q);
      this.tracoZ.push(this.apoio?.z ?? levelElevation(this.env.project(), this.env.levelId()));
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
    const hospedeiro = this.hospedeiro;
    this.esquecerTraco();
    this.hospedeiro = hospedeiro;
    this.items = [];
    if (m === 'regiao' && pts.length >= 3) this.gravar('regiao', pts, this.raio());
    else if (m === 'cerca' && pts.length >= 2) this.gravar('cerca', pts, this.raio() / 4);
    else if (pts.length > 0) this.env.say(this.hint);
  }

  private gravar(forma: 'pincelada' | 'regiao' | 'cerca', tracado: Vec2[], raio: number): void {
    const o = this.env.options();
    const esp = makeEspalhamento({
      id: makeId('es'),
      levelId: this.hospedeiro?.levelId ?? this.env.levelId(),
      ...(this.hospedeiro ? { hospedeiroId: this.hospedeiro.id } : {}),
      forma,
      tracado,
      mistura: misturaDaBarra(this.env.project(), o),
      raio: Math.max(0.05, raio),
      densidade: o.pincelDensidade ?? (forma === 'cerca' ? 1.5 : 0.5),
      variacaoEscala: o.pincelVariacaoEscala ?? 0.2,
      variacaoGiro: o.pincelVariacaoGiro ?? 1,
      distanciaMinima: o.pincelDistanciaMinima ?? 0.4,
      permitirSobreConstrucao: o.pincelPermitirConstrucao === true,
      semente: novaSemente(),
    });
    this.hospedeiro = null;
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
