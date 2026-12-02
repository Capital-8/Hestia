import type { Vec2 } from '@hestia/geom';
import type { Id } from '@hestia/model';
import { formatQuantity, unitsOf } from '@hestia/model';
import { parseQuantityText } from './numeric.ts';
import { pickLineTarget } from './ringTarget.ts';
import { aplicarPlanoTrecho, itensDoPlanoTrecho, textoDoPlanoTrecho, type PlanoTrecho } from './tuboPegadoresPlano.ts';
import { centroACentro, distanciaDoCursor, medidaDoCursor, planejarParalelo, type MedidaParalelo } from './tuboParalelo.ts';
import { trechoDoProjeto, trechoEm } from './tuboTrecho.ts';
import type { PointerInfo, PreviewItem, ToolEnv } from './types.ts';

/*
 * Deslocar e Paralelo sobre tubo e eletroduto (F6a, PARTE 2): as partes de tubo de `OffsetTool` e `ParallelTool`.
 * - Deslocar: um clique no trecho; a distância é a da barra (`offsetDistance`), do lado do cursor; `offsetCopy` copia em vez de mover.
 * - Paralelo: 1º clique no trecho base; o cursor ou o número digitado dá a distância; o 2º clique cria a CÓPIA (Tab troca o lado).
 */

const medida = (env: ToolEnv): MedidaParalelo => (env.options().offsetFrom ?? 'face') === 'axis' ? 'eixo' : 'face';

function tuboEm(env: ToolEnv, at: Vec2, tol = Math.max(0.02, 6 * env.metersPerPixel())): Id | null {
  return trechoEm(env.project(), env.levelId(), at, tol)?.id ?? null;
}

/** Alcance (m) do clique do Deslocar em torno do eixo: o lado do cursor decide para onde vai; uma parede mais perto tem prioridade. */
const ALCANCE_DESLOCAR = 0.4;

function aplicar(env: ToolEnv, plano: PlanoTrecho, rotulo: string, ok: string): boolean {
  const r = aplicarPlanoTrecho(env, plano, rotulo);
  if (!r.ok) {
    env.say(`Bloqueado: ${r.motivo}`);
    return false;
  }
  env.say(`${ok} ${[...r.avisos].join(' ')}`.trim());
  const texto = textoDoPlanoTrecho(plano);
  if (texto !== '' && env.alert) env.alert(texto);
  return true;
}

const conjuntoDe = (env: ToolEnv, base: Id): readonly Id[] | undefined => (env.selection().includes(base) ? [...env.selection()] : undefined);

/** Deslocar sobre tubo: a parte de tubo da `OffsetTool`. */
export class DeslocaTubo {
  constructor(private readonly env: ToolEnv) {}

  private alvo(at: Vec2): Id | null {
    if (pickLineTarget(this.env.project(), this.env.levelId(), at, this.env.metersPerPixel(), this.env)?.kind === 'wall') return null;
    return tuboEm(this.env, at, ALCANCE_DESLOCAR);
  }

  trata(at: Vec2): boolean {
    return this.alvo(at) !== null;
  }

  private plano(at: Vec2, alt: boolean): PlanoTrecho | null {
    const id = this.alvo(at);
    const T = id ? trechoDoProjeto(this.env.project(), id) : null;
    if (!id || !T) return null;
    const lado = distanciaDoCursor(T, at) >= 0 ? 1 : -1;
    const centro = centroACentro(this.env.project(), T, this.env.options().offsetDistance, medida(this.env));
    return planejarParalelo(this.env.project(), { base: id, lado, centro, copiar: !!this.env.options().offsetCopy, conjunto: conjuntoDe(this.env, id), solta: alt });
  }

  move(p: PointerInfo): PreviewItem[] {
    const id = this.alvo(p.raw);
    const plano = this.plano(p.raw, p.alt);
    if (plano?.bloqueado !== undefined) this.env.say(`Bloqueado: ${plano.bloqueado}${plano.sugestao ? ' ' + plano.sugestao : ''}`);
    return [{ kind: 'highlight', ids: id ? [id] : [] }, ...itensDoPlanoTrecho(this.env.project(), plano)];
  }

  click(p: PointerInfo): void {
    const plano = this.plano(p.raw, p.alt);
    if (!plano) return;
    aplicar(this.env, plano, this.env.options().offsetCopy ? 'Deslocar e copiar tubo' : 'Deslocar tubo', this.env.options().offsetCopy ? 'Cópia criada.' : 'Trecho deslocado.');
  }
}

/** Paralelo sobre tubo: a parte de tubo da `ParallelTool`. */
export class ParaleloTubo {
  private base: Id | null = null;
  private inverte = false;
  private ultimo: Vec2 | null = null;

  constructor(private readonly env: ToolEnv) {}

  busy(): boolean {
    return this.base !== null;
  }

  reset(): void {
    this.base = null;
    this.inverte = false;
    this.ultimo = null;
  }

  trata(at: Vec2): boolean {
    return this.base !== null || tuboEm(this.env, at) !== null;
  }

  prompt(): string | null {
    return this.base ? `Distância ${medida(this.env) === 'face' ? 'face a face' : 'de centro a centro'}` : null;
  }

  private lado(at: Vec2): 1 | -1 {
    const T = this.base ? trechoDoProjeto(this.env.project(), this.base) : null;
    const s = T && distanciaDoCursor(T, at) >= 0 ? 1 : -1;
    return (this.inverte ? -s : s) as 1 | -1;
  }

  private plano(centro: number, at: Vec2): PlanoTrecho | null {
    return this.base ? planejarParalelo(this.env.project(), { base: this.base, lado: this.lado(at), centro, copiar: true, conjunto: conjuntoDe(this.env, this.base) }) : null;
  }

  move(p: PointerInfo): PreviewItem[] | null {
    this.ultimo = p.raw;
    if (!this.trata(p.raw)) return null;
    if (!this.base) return [{ kind: 'highlight', ids: [tuboEm(this.env, p.raw) as Id] }];
    const T = trechoDoProjeto(this.env.project(), this.base);
    if (!T) return [];
    const centro = Math.abs(distanciaDoCursor(T, p.raw));
    const medido = medidaDoCursor(this.env.project(), T, centro, medida(this.env));
    const plano = medido > 1e-4 ? this.plano(centro, p.raw) : null;
    if (plano?.bloqueado !== undefined) this.env.say(`Bloqueado: ${plano.bloqueado}${plano.sugestao ? ' ' + plano.sugestao : ''}`);
    const rotulo: PreviewItem[] = medido > 1e-4 ? [{ kind: 'label', at: p.raw, text: formatQuantity(unitsOf(this.env.project()), 'length', medido) }] : [];
    return [{ kind: 'highlight', ids: [this.base] }, ...itensDoPlanoTrecho(this.env.project(), plano), ...rotulo];
  }

  click(p: PointerInfo): void {
    if (!this.base) {
      const id = tuboEm(this.env, p.raw);
      if (!id) return;
      this.base = id;
      this.env.say('Paralelo: mova o cursor ou digite a distância; clique para criar a cópia (Tab troca o lado).');
      return;
    }
    const T = trechoDoProjeto(this.env.project(), this.base);
    if (!T) return;
    const centro = Math.abs(distanciaDoCursor(T, p.raw));
    if (medidaDoCursor(this.env.project(), T, centro, medida(this.env)) <= 1e-4) {
      this.env.say('O cursor está dentro do trecho base: afaste-o para o lado.');
      return;
    }
    this.criar(centro, p.raw);
  }

  private criar(centro: number, at: Vec2): void {
    const plano = this.plano(centro, at);
    if (!plano) return;
    if (aplicar(this.env, plano, 'Trecho paralelo', 'Trecho paralelo criado.')) this.reset();
  }

  type(text: string): boolean {
    if (!this.base) return false;
    const T = trechoDoProjeto(this.env.project(), this.base);
    const v = parseQuantityText(text, unitsOf(this.env.project()), 'length');
    if (!T || v === null || v <= 0) {
      this.env.say('Digite uma distância maior que zero.');
      return false;
    }
    this.criar(centroACentro(this.env.project(), T, v, medida(this.env)), this.ultimo ?? { x: T.a[0], y: T.a[1] });
    return true;
  }

  flip(): void {
    this.inverte = !this.inverte;
    this.env.say('Lado do trecho paralelo invertido.');
  }
}
