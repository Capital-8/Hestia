import { dist, len, sub, type Vec2 } from '@hestia/geom';
import {
  formatRampPercent, formatRampSlope, levelElevation, rampMaxSlope,
  type Id, type RampType,
} from '@hestia/model';
import { planRamp, rampIssuesOf, type RampPlan } from '@hestia/engine';
import { fmtNumLang, type DictKey, type Lang } from './i18n.ts';
import { createRampFromPlan, draftRamp, rampRise, type RampCreateInput } from './rampCommands.ts';
import { textoResultaInclinacao } from './rampLiveMessages.ts';
import type { RampToolOptions } from './rampOptions.ts';
import { ServicoSnap3D, type ResultadoSnap3D } from './servicoSnap3d.ts';
import type { PointerInfo, SegmentoPrevia3D, ToolEnv } from './types.ts';

/*
 * Rampa na vista 3D (onda 2), pela base comum (`planoTrabalho3d`, `calculadorPosicao3d`, `servicoSnap3d`): clique-clique
 * do início ao fim do lance, no plano do nível clicado. Base no nível/cota do clique e topo no nível de cima (ou na altura
 * da barra), com a inclinação e o patamar do tipo, como na planta. O aviso de inclinação acima da máxima aparece já na
 * prévia; a criação é UMA transação.
 */

const MIN_DIRECTION = 0.01;
const CLICK_EPS = 0.005;
/** Espessura desenhada do patamar na prévia (m). */
const LANDING_PREVIEW = 0.15;

const mText = (m: number, lang: Lang): string => fmtNumLang(m, 2, lang);
const flightsText = (n: number, lang: Lang): string => (lang === 'en' ? `${n} ${n === 1 ? 'flight' : 'flights'}` : `${n} ${n === 1 ? 'lance' : 'lances'}`);

/** O que a ferramenta Rampa empresta ao traço 3D. */
export interface DonoRampa3d {
  readonly env: ToolEnv;
  lang(): Lang;
  texto(chave: DictKey, args?: Record<string, string | number>): string;
  /** Tipo ativo e opções da barra. */
  dados(): { type: RampType | null; opts: RampToolOptions };
  /** Grava o plano em UMA transação e devolve o id (ou a mensagem de erro). */
  gravar(plan: RampPlan, input: RampCreateInput): { id: Id } | { error: string };
}

/** Primeiro ponto do lance: fixa nível e cota. */
interface Inicio3d {
  x: number;
  y: number;
  z: number;
  zRel: number;
  levelId: Id;
}

interface PlanoRampa {
  plan: RampPlan;
  input: RampCreateInput;
  label: string;
  /** Nota de falta/sobra do clique (modo inclinação). */
  note: string;
  /** Aviso de inclinação acima da máxima (vazio quando está dentro). */
  warning: string;
}

/** Volume da prévia: cada lance sobe do z0 ao z1; o patamar é plano na cota em que chega. */
function volumeDaRampa(plan: RampPlan, baseAbs: number): SegmentoPrevia3D[] {
  const out: SegmentoPrevia3D[] = [];
  let z = baseAbs;
  let flight = 0;
  for (const c of plan.parts) {
    if (c.kind === 'run') {
      const bl = c.run.boundaryLeft[0];
      const br = c.run.boundaryRight[0];
      const rise = plan.rises[flight] ?? 0;
      flight += 1;
      if (!bl || !br) continue;
      const z0 = z;
      const z1 = z + rise;
      const esqIni: [number, number, number] = [bl.a.x, bl.a.y, z0];
      const esqFim: [number, number, number] = [bl.b.x, bl.b.y, z1];
      const dirIni: [number, number, number] = [br.a.x, br.a.y, z0];
      const dirFim: [number, number, number] = [br.b.x, br.b.y, z1];
      out.push({ a: esqIni, b: esqFim }, { a: dirIni, b: dirFim }, { a: esqFim, b: dirFim }, { a: esqIni, b: dirIni });
      out.push({ a: [bl.a.x, bl.a.y, z0], b: [bl.b.x, bl.b.y, z0] }, { a: [br.a.x, br.a.y, z0], b: [br.b.x, br.b.y, z0] });
      out.push({ a: [bl.b.x, bl.b.y, z0], b: esqFim }, { a: [br.b.x, br.b.y, z0], b: dirFim });
      z = z1;
      continue;
    }
    const ring = c.landing.boundary;
    const pts: [number, number, number][] = [];
    for (const curve of ring) pts.push([curve.a.x, curve.a.y, z]);
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % pts.length]!;
      out.push({ a, b });
      out.push({ a: [a[0], a[1], z - LANDING_PREVIEW], b: a });
    }
  }
  return out;
}

export class TracoRampa3d {
  private readonly snap = new ServicoSnap3D();
  private inicio: Inicio3d | null = null;
  private segs: SegmentoPrevia3D[] = [];
  private atual: PlanoRampa | null = null;
  private resultado: ResultadoSnap3D | null = null;
  private ponteiro: PointerInfo | null = null;
  private ignorarCliqueAte = 0;

  constructor(private readonly dono: DonoRampa3d) {}

  previsao(): SegmentoPrevia3D[] {
    return this.segs;
  }

  ativo(): boolean {
    return this.inicio !== null;
  }

  reiniciar(): void {
    this.snap.reiniciar();
    this.inicio = null;
    this.segs = [];
    this.atual = null;
    this.resultado = null;
    this.ponteiro = null;
    this.ignorarCliqueAte = 0;
  }

  /** Esc cancela o ponto; um 2º Esc sai da ferramenta. */
  encerrar(): void {
    const havia = this.inicio !== null;
    this.reiniciar();
    if (havia) this.dono.env.say(this.dono.texto('tl_3d_ramp_hint'));
  }

  private resolver(p: PointerInfo): ResultadoSnap3D {
    const o = this.dono.env.options();
    const inicio = this.inicio;
    return this.snap.resolver(this.dono.env, p, {
      ...(o.plano3d ? { plano: o.plano3d } : {}),
      ...(inicio ? { inicio: [inicio.x, inicio.y, inicio.z] as const } : {}),
      lang: this.dono.lang(),
    });
  }

  /** Plano da rampa para o ponto `b`; `clickLength` ausente usa a distância do cursor. */
  private planejar(b: Vec2, clickLength?: number): PlanoRampa | { error: string } {
    const p = this.dono.env.project();
    const inicio = this.inicio!;
    const { type, opts } = this.dono.dados();
    if (!type) return { error: this.dono.texto('tl_msg_no_ramp_type') };
    const dir = sub(b, { x: inicio.x, y: inicio.y });
    const click = clickLength ?? len(dir);
    if (!(click > MIN_DIRECTION)) return { error: this.dono.texto('tl_msg_move_cursor_direction') };
    const baseRel = inicio.zRel + (opts.baseOffset ?? 0);
    const draft = draftRamp(p, { ...opts, shape: 'straight', baseOffset: baseRel }, inicio.levelId);
    if (!draft) return { error: this.dono.texto('tl_msg_no_ramp_type') };
    const H = rampRise(p, draft);
    if (!(H > 0)) return { error: this.dono.texto('tl_msg_no_top_level') };
    const mode = opts.mode;
    const slope = opts.slope ?? type.defaultSlope;
    const plan = planRamp({
      start: { x: inicio.x, y: inicio.y }, dir, H, type, shape: 'straight', turn: opts.turn,
      width: opts.width ?? type.defaultWidth, mode,
      ...(mode === 'length' ? { length: click } : { slope }),
      lang: this.dono.lang(),
    });
    if ('error' in plan) return plan;
    const lang = this.dono.lang();
    const max = rampMaxSlope(type);
    const inclinacao = textoResultaInclinacao(plan.slope, max, 0, lang);
    const warning = max !== null && plan.slope > max + 1e-6 ? inclinacao : '';
    let note = '';
    if (mode === 'slope') {
      const pct = formatRampPercent(plan.slope);
      if (click > plan.pathLength + CLICK_EPS) note = this.dono.texto('tl_msg_slope_ends_before', { pct, d: mText(plan.pathLength, lang), c: mText(click, lang) });
      else if (click < plan.pathLength - CLICK_EPS) note = this.dono.texto('tl_msg_slope_passes', { pct, d: mText(plan.pathLength, lang), c: mText(click, lang) });
    }
    const label = `${flightsText(plan.flights, lang)} · ${mText(plan.pathLength, lang)} m · ${inclinacao}${note ? ` · ${note}` : ''}`;
    return {
      plan,
      input: {
        typeId: type.id, levelId: inicio.levelId, shape: 'straight', turn: opts.turn, inputMode: mode,
        slopeTarget: mode === 'slope' ? slope : null,
        topLevelId: opts.topLevelId, baseOffset: baseRel, topOffset: opts.topOffset, height: opts.height,
        mark: this.dono.env.options().placementMark ?? '', comments: this.dono.env.options().placementComments ?? '',
      },
      label,
      note,
      warning,
    };
  }

  mover(p: PointerInfo): void {
    this.ponteiro = p;
    const r = this.resolver(p);
    this.resultado = r;
    const inicio = this.inicio;
    if (!inicio) {
      const ponto: [number, number, number] = [r.x, r.y, r.ponto[2]];
      this.segs = [...r.guias, { a: ponto, b: ponto, point: ponto }];
      this.dono.env.say(this.dono.texto('tl_3d_ramp_hint'));
      return;
    }
    const b: Vec2 = { x: r.x, y: r.y };
    const plano = this.planejar(b, dist({ x: inicio.x, y: inicio.y }, b));
    if ('error' in plano) {
      this.atual = null;
      this.segs = [...r.guias];
      this.dono.env.say(plano.error);
      return;
    }
    this.atual = plano;
    const p2 = this.dono.env.project();
    const baseAbs = levelElevation(p2, inicio.levelId) + (plano.input.baseOffset ?? 0);
    const fim: [number, number, number] = [b.x, b.y, r.ponto[2]];
    this.segs = [
      ...r.guias.filter((s) => !s.point),
      { a: [inicio.x, inicio.y, inicio.z], b: fim, dashed: true },
      { a: fim, b: fim, point: fim, label: `${r.rotulo}${r.rotulo ? ' · ' : ''}${plano.label}` },
      ...volumeDaRampa(plano.plan, baseAbs),
    ];
    this.dono.env.say(plano.warning || this.dono.texto('tl_3d_ramp_dir'));
  }

  /** Clique no 3D: o 1º fixa o início; o 2º grava a rampa do plano que a prévia mostrou. */
  clique(p: PointerInfo): void {
    const agora = Date.now();
    if (!this.inicio && agora < this.ignorarCliqueAte) return;
    this.mover(p);
    const r = this.resultado;
    if (!r) return;
    const inicio = this.inicio;
    if (!inicio) {
      this.inicio = { x: r.x, y: r.y, z: r.ponto[2], zRel: r.z, levelId: r.levelId };
      this.dono.env.say(this.dono.texto('tl_3d_ramp_dir'));
      return;
    }
    const plano = this.atual;
    if (!plano) return;
    const g = this.dono.gravar(plano.plan, plano.input);
    if ('error' in g) {
      this.dono.env.say(this.dono.texto('tl_msg_ramp_fail', { error: g.error }));
      return;
    }
    const aviso = rampIssuesOf(this.dono.env.project(), g.id).find((i) => i.severity === 'warning');
    const lang = this.dono.lang();
    this.dono.env.say(this.dono.texto('tl_msg_ramp_created', {
      flights: flightsText(plano.plan.flights, lang),
      slope: formatRampSlope(plano.plan.slope),
      length: mText(plano.plan.pathLength, lang),
      note: plano.note ? ` ${plano.note}` : '',
      warning: aviso ? ` Aviso: ${aviso.message}` : '',
    }));
    this.encerrar();
    this.ignorarCliqueAte = agora + 350;
  }

  tecla(tecla: string): boolean {
    if (!this.inicio) return false;
    const eixo = this.snap.tecla(tecla);
    if (!eixo) return false;
    this.dono.env.say(this.dono.texto('tl_3d_axis_locked', { eixo: eixo.toUpperCase() }));
    if (this.ponteiro) this.mover(this.ponteiro);
    return true;
  }

  tab(): string {
    const msg = this.snap.tab(this.dono.lang());
    if (this.ponteiro) this.mover(this.ponteiro);
    return msg;
  }

  prompt(): string {
    return this.snap.prompt(this.dono.lang());
  }

  /** Comprimento digitado: grava a rampa com o valor exato, pelo mesmo caminho do clique. */
  digitou(text: string): boolean {
    const inicio = this.inicio;
    const r = this.resultado;
    if (!inicio || !r) return false;
    const alvo = this.snap.digitar(this.dono.env, text, [inicio.x, inicio.y, inicio.z], [r.x, r.y, inicio.z], this.dono.lang());
    if (!alvo) return false;
    if ('erro' in alvo) {
      this.dono.env.say(alvo.erro);
      return false;
    }
    const b: Vec2 = { x: alvo.xyz[0], y: alvo.xyz[1] };
    if (dist({ x: inicio.x, y: inicio.y }, b) < MIN_DIRECTION) return false;
    const plano = this.planejar(b, dist({ x: inicio.x, y: inicio.y }, b));
    if ('error' in plano) {
      this.dono.env.say(plano.error);
      return false;
    }
    const g = this.dono.gravar(plano.plan, plano.input);
    if ('error' in g) {
      this.dono.env.say(this.dono.texto('tl_msg_ramp_fail', { error: g.error }));
      return false;
    }
    const lang = this.dono.lang();
    this.dono.env.say(this.dono.texto('tl_msg_ramp_created', {
      flights: flightsText(plano.plan.flights, lang),
      slope: formatRampSlope(plano.plan.slope),
      length: mText(plano.plan.pathLength, lang),
      note: plano.note ? ` ${plano.note}` : '',
      warning: '',
    }));
    this.encerrar();
    return true;
  }
}

/** Grava a rampa em UMA transação (usada pelos donos das ferramentas). */
export function gravarRampa3d(env: ToolEnv, plan: RampPlan, input: RampCreateInput, undoLabel: string): { id: Id } | { error: string } {
  let out: { id: Id } | { error: string } | undefined;
  env.transaction(undoLabel, () => { out = createRampFromPlan(env, plan, input); });
  return out ?? { error: 'Não foi possível gravar a rampa.' };
}
