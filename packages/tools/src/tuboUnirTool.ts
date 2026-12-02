import type { Vec2 } from '@hestia/geom';
import type { Id } from '@hestia/model';
import { aplicarPlanoTrecho, itensDoPlanoTrecho, textoDoPlanoTrecho, type PlanoTrecho } from './tuboPegadoresPlano.ts';
import { trechoEm } from './tuboTrecho.ts';
import { planejarUniao } from './tuboUnir.ts';
import type { PointerInfo, PreviewItem, ToolEnv } from './types.ts';

/** Unir sobre tubo e eletroduto (F6a, PARTE 2): a parte de tubo da ferramenta `JoinTool`; dois cliques, um perto da ponta de cada trecho. */
export class UneTubo {
  private primeiro: { id: Id; at: Vec2 } | null = null;

  constructor(private readonly env: ToolEnv) {}

  busy(): boolean {
    return this.primeiro !== null;
  }

  reset(): void {
    this.primeiro = null;
  }

  private tubo(at: Vec2): Id | null {
    return trechoEm(this.env.project(), this.env.levelId(), at, Math.max(0.02, 6 * this.env.metersPerPixel()))?.id ?? null;
  }

  trata(at: Vec2): boolean {
    return this.primeiro !== null || this.tubo(at) !== null;
  }

  private plano(at: Vec2): PlanoTrecho | null {
    const alvo = this.tubo(at);
    return this.primeiro && alvo && alvo !== this.primeiro.id ? planejarUniao(this.env.project(), this.primeiro, { id: alvo, at }) : null;
  }

  move(p: PointerInfo): PreviewItem[] | null {
    if (!this.trata(p.raw)) return null;
    const pr = this.env.project();
    const sob = this.tubo(p.raw);
    const plano = this.plano(p.raw);
    if (plano?.bloqueado !== undefined) this.env.say(`Bloqueado: ${plano.bloqueado}${plano.sugestao ? ' ' + plano.sugestao : ''}`);
    return [{ kind: 'highlight', ids: [...(this.primeiro ? [this.primeiro.id] : []), ...(sob ? [sob] : [])] }, ...itensDoPlanoTrecho(pr, plano)];
  }

  click(p: PointerInfo): void {
    const alvo = this.tubo(p.raw);
    if (!this.primeiro) {
      if (!alvo) return;
      this.primeiro = { id: alvo, at: p.raw };
      this.env.say('Unir: clique no outro trecho, perto da ponta que deve ser unida.');
      return;
    }
    const plano = this.plano(p.raw);
    if (!plano) {
      this.env.say('Escolha outro trecho.');
      return;
    }
    const r = aplicarPlanoTrecho(this.env, plano, 'Unir tubos');
    if (!r.ok) {
      this.env.say(`Bloqueado: ${r.motivo}`);
      return;
    }
    this.primeiro = null;
    const texto = textoDoPlanoTrecho(plano);
    this.env.say(`Trechos unidos. ${[...r.avisos].join(' ')}`.trim());
    if (texto !== '' && this.env.alert) this.env.alert(texto);
  }
}
