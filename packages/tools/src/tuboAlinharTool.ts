import type { Vec2 } from '@hestia/geom';
import { isComponent, unitsOf, type Id } from '@hestia/model';
import { parseQuantityText } from './numeric.ts';
import { componentIdsInBox } from './pick.ts';
import { modoPadrao, NOME_DO_MODO, planejarAlinhamento, type ModoAlinha, type RefAlinha } from './tuboAlinhar.ts';
import { aplicarPlanoTrecho, itensDoPlanoTrecho, textoDoPlanoTrecho, type PlanoTrecho } from './tuboPegadoresPlano.ts';
import { trechoEm } from './tuboTrecho.ts';
import type { PointerInfo, PreviewItem, ToolEnv } from './types.ts';

/** Linha de parede escolhida como referência pelo `AlignTool` (ponto e direção em planta). */
export interface LinhaExterna {
  p: Vec2;
  d: Vec2;
}

/**
 * Alinhar sobre tubo e eletroduto (F6a, PARTE 2): a parte de tubo da ferramenta `AlignTool`. 1º clique: a referência (tubo ou peça; uma
 * parede é escolhida pela própria AlignTool). 2º clique: o trecho a mover. Sem modificador, alinha a cota; Shift alinha o eixo em planta;
 * Ctrl leva só a ponta mais perto do clique. Digitar um número com o cursor sobre um trecho alinha a cota dele ao nível digitado.
 */
export class AlinhaTubo {
  private ref: RefAlinha | null = null;
  private sob: Id | null = null;

  constructor(private readonly env: ToolEnv) {}

  busy(): boolean {
    return this.ref !== null;
  }

  reset(): void {
    this.ref = null;
    this.sob = null;
  }

  private tubo(at: Vec2): Id | null {
    return trechoEm(this.env.project(), this.env.levelId(), at, Math.max(0.02, 6 * this.env.metersPerPixel()))?.id ?? null;
  }

  private peca(at: Vec2): Id | null {
    const r = this.env.metersPerPixel() * 4;
    const pr = this.env.project();
    return componentIdsInBox(pr, this.env.levelId(), { x: at.x - r, y: at.y - r }, { x: at.x + r, y: at.y + r }, this.env).find((id) => isComponent(pr.elements[id])) ?? null;
  }

  trata(at: Vec2): boolean {
    // Só assume o gesto quando há trecho sob o cursor ou um trecho já escolhido: sobre um componente comum o Alinhar
    // universal decide (o eixo do componente continua servindo de referência para um tubo no segundo clique).
    return this.ref !== null || this.tubo(at) !== null;
  }

  /** Prompt do campo numérico: o nível, quando o cursor está sobre um trecho e ainda não há referência. */
  prompt(): string | null {
    return this.ref === null && this.sob !== null ? 'Cota do nível (digite para alinhar o trecho)' : null;
  }

  private modo(ref: RefAlinha, p: Pick<PointerInfo, 'shift' | 'ctrl'>): ModoAlinha {
    if (ref.tipo === 'linha') return 'eixo';
    return p.shift ? 'eixo' : p.ctrl ? 'ponta' : modoPadrao(ref);
  }

  private plano(ref: RefAlinha, p: PointerInfo): PlanoTrecho | null {
    const alvo = this.tubo(p.raw);
    if (!alvo) return null;
    const sel = this.env.selection();
    return planejarAlinhamento(this.env.project(), { id: alvo, at: p.raw }, ref, this.modo(ref, p), sel.includes(alvo) ? [...sel] : undefined, p.alt);
  }

  move(p: PointerInfo, externa?: LinhaExterna): PreviewItem[] | null {
    if (!this.trata(p.raw)) {
      this.sob = null;
      return null;
    }
    const sobre = this.tubo(p.raw);
    this.sob = sobre;
    const ref = this.ref ?? (externa ? { tipo: 'linha' as const, ...externa } : null);
    const base: PreviewItem[] = [{ kind: 'highlight', ids: [...(this.ref && 'id' in this.ref ? [this.ref.id] : []), ...(sobre ? [sobre] : [])] }];
    if (!ref) return base;
    const plano = this.plano(ref, p);
    if (plano?.bloqueado !== undefined) this.env.say(`Bloqueado: ${plano.bloqueado}${plano.sugestao ? ' ' + plano.sugestao : ''}`);
    else if (plano) this.env.say(`Alinhar ${NOME_DO_MODO[this.modo(ref, p)]} (Shift: eixo; Ctrl: ponta; Alt: solta as ligações).`);
    return [...base, ...itensDoPlanoTrecho(this.env.project(), plano)];
  }

  private aplicar(plano: PlanoTrecho): void {
    const r = aplicarPlanoTrecho(this.env, plano, 'Alinhar tubo');
    if (!r.ok) {
      this.env.say(`Bloqueado: ${r.motivo}`);
      return;
    }
    this.ref = null;
    const texto = textoDoPlanoTrecho(plano);
    this.env.say(`Trecho alinhado. ${[...r.avisos].join(' ')}`.trim());
    if (texto !== '' && this.env.alert) this.env.alert(texto);
  }

  click(p: PointerInfo, externa?: LinhaExterna): void {
    const ref = this.ref ?? (externa ? { tipo: 'linha' as const, ...externa } : null);
    if (!ref) {
      const t = this.tubo(p.raw);
      const pc = t ? null : this.peca(p.raw);
      const id = t ?? pc;
      if (!id) return;
      this.ref = { tipo: t ? 'tubo' : 'peca', id };
      this.env.say('Alinhar: clique no trecho a mover (Shift: eixo em planta; Ctrl: só a ponta mais perto).');
      return;
    }
    const plano = this.plano(ref, p);
    if (!plano) {
      this.env.say('Escolha o trecho a mover.');
      return;
    }
    if (plano.comandos.length === 0 && plano.rotas.length === 0 && (plano.passos ?? []).length === 0 && plano.bloqueado === undefined) {
      this.env.say(plano.nota ?? 'Nada a alinhar.');
      return;
    }
    this.aplicar(plano);
  }

  /** Nível digitado: alinha a cota do trecho sob o cursor. */
  type(text: string): boolean {
    if (this.ref !== null || this.sob === null) return false;
    const z = parseQuantityText(text, unitsOf(this.env.project()), 'length');
    if (z === null) return false;
    const T = this.env.project().elements[this.sob];
    const plano = planejarAlinhamento(this.env.project(), { id: this.sob, at: { x: isComponent(T) ? T.x : 0, y: isComponent(T) ? T.y : 0 } }, { tipo: 'nivel', z }, 'cota', this.env.selection().includes(this.sob) ? [...this.env.selection()] : undefined);
    if (plano.bloqueado !== undefined) {
      this.env.say(`Bloqueado: ${plano.bloqueado}`);
      return true;
    }
    this.aplicar(plano);
    return true;
  }
}
