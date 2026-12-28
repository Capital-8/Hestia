import type { Vec2 } from '@hestia/geom';
import { isComponent, type Id, type Project } from '@hestia/model';
import { ToolBase } from './base.ts';
import { opcoesEletroduto } from './eletrodutoTool.ts';
import { embutidasPrimeiro, origemPelaAlca, pontoDoDestino, portaPelaCaixa, saidaVoltadaPara, type PortaNaCaixa } from './ligarCaixaLuminaria.ts';
import { meioDeTuboSobCursor } from './ligarMeioSobCursor.ts';
import { planejarLigacao, type AlternativaLigacao, type DestinoLigacao } from './ligarRota.ts';
import { componentAt } from './pick.ts';
import { alvoLigar3d, marcadoresPortas3d } from './planoTresD.ts';
import { elevacaoDoNivel, nivelDoComponente, posicaoAbsolutaDaLigacao } from './quadroZ.ts';
import { mundoParaVista, type QuadroVista } from './planoVista.ts';
import { pickRoomAt } from './roomPick.ts';
import { dnDaPortaNoMundo, ligacoesAbertas, semOrigem, type LigacaoAberta } from './tuboApoio.ts';
import { itensPlanoNaVista, itensPortasNaVista, meioDeTuboNaVista, portaNaVistaEm, quadroAtivo } from './tuboCorteHelper.ts';
import type { MeioDeTubo } from './tuboMeio.ts';
import { DOMINIOS_DE_TUBO } from './tuboOrigem.ts';
import { aplicarPlanoTrecho, itensDoPlanoTrecho } from './tuboPegadoresPlano.ts';
import { planejarPecaEmLinha } from './pecaLinhaPlano.ts';
import { dnDaPortaTexto, itensDePortas } from './tuboPortas.ts';
import type { PointerInfo, PreviewItem, SegmentoPrevia3D } from './types.ts';

/**
 * Ferramenta Ligar (ficha M12): 2 cliques com rota automática e prévia fantasma.
 * 1º clique escolhe a ponta/porta de origem; 2º clique trava o destino (ponta, meio de tubo,
 * aparelho/quadro ou ambiente); Tab alterna até 4 alternativas; Enter ou clique confirma; Esc volta.
 */

const TOLERANCIA_PORTA_M = 0.15;
/** Família inserida pelo "Inserir caixa de passagem aqui" quando a derivação no meio do eletroduto é bloqueada. */
const FAMILIA_CAIXA_PASSAGEM = 'fam_caixa_passagem';
const PX_PORTA = 14;
const RAIO_HALO = 8;

/** O que o clique prefere quando portas de peças diferentes caem no mesmo ponto da planta. */
export interface PreferenciaPorta {
  /** Componente sob o cursor: as portas dele valem mais que as de um componente sobreposto (interruptor dentro da caixa). */
  componentId?: Id;
  /** DN da ferramenta/porta de origem: a porta de mesmo DN evita redução desnecessária. */
  dn?: number;
  /** Sistema (domínio/sistema da porta) da ferramenta: prefere a porta do mesmo sistema. */
  sistema?: string;
  /** Domínio obrigatório (com origem definida, a ferramenta Ligar só considera portas do mesmo sistema). */
  dominio?: string;
}

/**
 * Porta de tubulação/eletroduto sob o cursor (no plano), com desempate por componente, DN e sistema. Portas no mesmo ponto em planta
 * (base e topo de uma prumada) empatam em planta: desempata pela cota, então a origem acima pega o topo e a origem abaixo pega a base
 * (`zRef`, cota da origem).
 */
export function portaSobCursor(
  p: Project,
  at: Vec2,
  levelId: Id,
  tol: number,
  excluirCompId?: Id,
  preferir: PreferenciaPorta = {},
  zRef?: number,
): LigacaoAberta | null {
  let melhor: LigacaoAberta | null = null;
  let dMin = Infinity;
  let dzMin = Infinity;
  let prefMin = -1;
  const mesmaPreferencia = (c: LigacaoAberta): number => {
    if (preferir.componentId !== undefined && c.componentId === preferir.componentId) return 3;
    let n = 0;
    if (preferir.dn !== undefined && Math.abs(dnDaPortaNoMundo(c.lig) - preferir.dn) <= 0.5) n += 1;
    if (preferir.sistema !== undefined && c.lig.sistema === preferir.sistema) n += 1;
    return n;
  };
  for (const l of ligacoesAbertas(p)) {
    if (excluirCompId && l.componentId === excluirCompId) continue;
    const c = p.elements[l.componentId];
    if (!isComponent(c) || c.levelId !== levelId) continue;
    if (!DOMINIOS_DE_TUBO.has(l.lig.dominio) || (preferir.dominio !== undefined && l.lig.dominio !== preferir.dominio)) continue;
    const d = Math.hypot(l.lig.posicaoMundo[0] - at.x, l.lig.posicaoMundo[1] - at.y);
    if (d > tol) continue;
    const dz = zRef === undefined ? 0 : Math.abs(l.lig.posicaoMundo[2] - zRef);
    const pontuacao = mesmaPreferencia(l);
    const empate = Math.abs(d - dMin) <= 1e-9;
    const vencePorPreferencia = empate && pontuacao > prefMin;
    const vencePorCota = empate && pontuacao === prefMin && dz < dzMin;
    if (d < dMin - 1e-9 || vencePorPreferencia || vencePorCota) {
      dMin = d;
      dzMin = dz;
      prefMin = pontuacao;
      melhor = l;
    }
  }
  return melhor;
}

function halo(at: Vec2, r: number): PreviewItem {
  const pts: Vec2[] = [];
  for (let i = 0; i < 16; i++) {
    const a = (2 * Math.PI * i) / 16;
    pts.push({ x: at.x + r * Math.cos(a), y: at.y + r * Math.sin(a) });
  }
  return { kind: 'polygon', ring: pts };
}

export const TEXTO_INSERIR_CAIXA = 'Pressione C para Inserir caixa de passagem aqui.';

function chaveDestino(d: DestinoLigacao | null): string {
  if (!d) return '';
  if (d.tipo === 'porta') return `p:${d.alvo.componentId}:${d.alvo.lig.id}`;
  if (d.tipo === 'meio') return `m:${d.meio.c.id}:${Math.round(d.meio.xyz[0] * 100)}:${Math.round(d.meio.xyz[1] * 100)}`;
  return `a:${d.levelId}:${Math.round(d.at.x * 10)}:${Math.round(d.at.y * 10)}`;
}

export class LigarTool extends ToolBase {
  readonly id = 'ligar';
  readonly label = 'Ligar';
  readonly hint = 'Ligar: clique na ponta aberta ou porta de origem. Esc sai.';
  readonly pick3d = true;
  readonly hover3d = true;

  private origem: LigacaoAberta | null = null;
  /** Origem escolhida pela luminária: a saída da caixa acompanha o destino. `null` = porta clicada pela pessoa. */
  private origemNaCaixa: Id | null = null;
  private alternativas: AlternativaLigacao[] = [];
  private indice = 0;
  private chaveAlvo = '';
  /** Último destino planejado: a troca do tipo do tubo nas propriedades recalcula a prévia sobre ele, mesmo com o destino travado. */
  private destinoAtual: DestinoLigacao | null = null;
  private travado = false;
  /** Destino no meio de um eletroduto cuja derivação foi bloqueada: ali dá para inserir uma caixa de passagem (tecla C). */
  private meioBloqueado: MeioDeTubo | null = null;
  private hoverPorta: LigacaoAberta | null = null;
  private lastPtr3d: { cursor: readonly [number, number, number] } | null = null;

  protected reset(): void {
    this.origem = null;
    this.origemNaCaixa = null;
    this.alternativas = [];
    this.indice = 0;
    this.chaveAlvo = '';
    this.travado = false;
    this.meioBloqueado = null;
    this.hoverPorta = null;
    this.lastPtr3d = null;
    this.items = [];
    this.inf = null;
  }

  protected busy(): boolean {
    return this.origem !== null;
  }

  private tolerancia(): number {
    return Math.max(TOLERANCIA_PORTA_M, PX_PORTA * this.env.metersPerPixel());
  }

  private atual(): AlternativaLigacao | null {
    return this.alternativas[this.indice] ?? null;
  }

  private falarStatus(): void {
    const alt = this.atual();
    if (!alt) return;
    if (alt.bloqueado !== undefined) {
      const oferta = this.meioBloqueado ? ` ${TEXTO_INSERIR_CAIXA}` : '';
      this.env.say(`Bloqueado: ${alt.bloqueado}${alt.sugestao ? ' ' + alt.sugestao : ''}${oferta}`);
      return;
    }
    const n = this.alternativas.length;
    const peca = alt.rotuloPeca === 'Tê 90°' || alt.rotuloPeca === 'Junção 45°' ? `Ramal — ${alt.rotuloPeca}` : alt.rotuloPeca;
    const sufixo = this.travado ? 'Tab alterna; Enter ou clique para confirmar; Esc volta.' : 'Clique para escolher destino.';
    this.env.say(`Ligar: Opção ${this.indice + 1} de ${n} (${peca}). ${sufixo}`);
  }

  private quadroVista(): QuadroVista | null {
    return quadroAtivo(this.env);
  }

  private montarPrevia(): void {
    const p = this.env.project();
    const mpp = this.env.metersPerPixel();
    const q = this.quadroVista();
    const itens: PreviewItem[] = [];
    if (this.origem) {
      const c = q ? (() => { const mv = mundoParaVista(q, this.origem!.lig.posicaoMundo); return { x: mv.t, y: mv.z }; })() : { x: this.origem.lig.posicaoMundo[0], y: this.origem.lig.posicaoMundo[1] };
      const abertasCompativeis = semOrigem(ligacoesAbertas(p), this.origem.lig.posicaoMundo).filter(
        (ab) => ab.componentId !== this.origem!.componentId && ab.lig.dominio === this.origem!.lig.dominio,
      );
      if (q) {
        itens.push(
          ...itensPortasNaVista(p, q, this.raw, null, this.hoverPorta, mpp, true, this.origem.lig.posicaoMundo, this.env.section?.()?.hidden?.(), this.origem.componentId)
            .filter((item) => {
              if (item.kind !== 'polygon') return true;
              const cx = item.ring.reduce((s, pt) => s + pt.x, 0) / Math.max(item.ring.length, 1);
              const cy = item.ring.reduce((s, pt) => s + pt.y, 0) / Math.max(item.ring.length, 1);
              return abertasCompativeis.some((ab) => {
                const mv = mundoParaVista(q, ab.lig.posicaoMundo);
                return Math.hypot(mv.t - cx, mv.z - cy) < 0.02;
              });
            }),
        );
      } else {
        itens.push(...itensDePortas(this.raw, null, abertasCompativeis, this.hoverPorta, mpp, true));
      }
      itens.push(halo(c, RAIO_HALO * mpp));
      itens.push({ kind: 'highlight', ids: [this.origem.componentId] });
    }
    const alt = this.atual();
    if (alt) itens.push(...(q ? itensPlanoNaVista(p, q, alt) : itensDoPlanoTrecho(p, alt)));
    this.items = itens;
  }

  /** Porta sob o cursor. Numa luminária de teto com caixa, vale a saída livre da caixa voltada para a outra ponta. */
  private buscarPorta(p: Project, at: Vec2, excluirCompId?: Id, ptr?: PointerInfo): LigacaoAberta | null {
    return this.portaDaCaixa(p, at, excluirCompId, this.buscarPortaDireta(p, at, excluirCompId, ptr)).porta;
  }

  private portaDaCaixa(p: Project, at: Vec2, excluirCompId: Id | undefined, direta: LigacaoAberta | null): PortaNaCaixa {
    const sob = this.quadroVista() ? null : componentAt(p, this.env.levelId(), at, this.env.metersPerPixel());
    return portaPelaCaixa(p, { at, sob, direta, excluirCompId, origem: this.origem });
  }

  private buscarPortaDireta(p: Project, at: Vec2, excluirCompId?: Id, ptr?: PointerInfo): LigacaoAberta | null {
    const q = this.quadroVista();
    if (q) {
      return portaNaVistaEm(p, q, at, this.tolerancia(), null, true, {
        excluirCompId,
        hidden: this.env.section?.()?.hidden?.(),
        zRef: this.origem?.lig.posicaoMundo[2], dominio: this.origem?.lig.dominio,
      });
    }
    if (ptr && (ptr.ray3d || ptr.hitZ !== undefined)) {
      return alvoLigar3d(this.env, ptr, this.tolerancia(), excluirCompId, this.origem?.lig.dominio).porta;
    }
    // Sem origem: prefere a porta do componente sob o cursor. Com origem: prefere o DN e o sistema dela (portas sobrepostas) e
    // desempata pela cota da origem (base e topo de uma prumada caem no mesmo ponto da planta).
    const preferir: PreferenciaPorta = this.origem
      ? { dn: dnDaPortaNoMundo(this.origem.lig), sistema: this.origem.lig.sistema ?? undefined, dominio: this.origem.lig.dominio }
      : { componentId: componentAt(p, this.env.levelId(), at, this.env.metersPerPixel()) ?? undefined };
    return portaSobCursor(p, at, this.env.levelId(), this.tolerancia(), excluirCompId, preferir, this.origem?.lig.posicaoMundo[2]);
  }

  private resolverDestino(p: Project, ptr: PointerInfo, permitirAmbiente: boolean): DestinoLigacao | null {
    if (!this.origem) return null;
    const at = ptr.raw;
    const tol = this.tolerancia();
    const levelId = this.env.levelId();
    const q = this.quadroVista();
    if (!q && (ptr.ray3d || ptr.hitZ !== undefined)) {
      const a3d = alvoLigar3d(this.env, ptr, tol, this.origem.componentId, this.origem.lig.dominio);
      const naCaixa = a3d.porta ? this.portaDaCaixa(p, at, this.origem.componentId, a3d.porta).porta : null;
      if (naCaixa) return { tipo: 'porta', alvo: naCaixa };
      if (a3d.meio) return { tipo: 'meio', meio: a3d.meio };
      return null;
    }
    const porta = this.buscarPorta(p, at, this.origem.componentId);
    if (porta) return { tipo: 'porta', alvo: porta };
    const meio = q
      ? meioDeTuboNaVista(p, q, at, tol, { excluirCompId: this.origem.componentId, hidden: this.env.section?.()?.hidden?.() })
      : meioDeTuboSobCursor(p, at, levelId, tol, this.origem.componentId);
    if (meio) return { tipo: 'meio', meio };
    if (q) return null;
    if (permitirAmbiente || pickRoomAt(p, levelId, at) !== null) {
      return { tipo: 'ambiente', at, levelId };
    }
    return null;
  }

  private atualizarAlternativas(dest: DestinoLigacao | null): void {
    if (!this.origem || !dest) {
      if (!this.travado) {
        this.alternativas = [];
        this.indice = 0;
        this.chaveAlvo = '';
      }
      return;
    }
    const familiaId = opcoesEletroduto.familiaId;
    const chave = `${chaveDestino(dest)}|${familiaId ?? ''}`;
    if (chave === this.chaveAlvo && this.alternativas.length > 0) return;
    this.chaveAlvo = chave;
    this.destinoAtual = dest;
    const proj = this.env.project();
    if (this.origemNaCaixa !== null) this.origem = saidaVoltadaPara(proj, this.origemNaCaixa, pontoDoDestino(dest)) ?? this.origem;
    this.alternativas = embutidasPrimeiro(proj, this.origem, planejarLigacao(proj, this.origem, dest, { lang: this.uiLang(), ...(familiaId ? { familiaId } : {}) }));
    this.indice = 0;
    // Derivar do meio do eletroduto é proibido: o aviso oferece a caixa de passagem no ponto (D3).
    this.meioBloqueado = dest.tipo === 'meio' && this.alternativas.length > 0 && this.alternativas.every((a) => a.bloqueado !== undefined) && this.eletroduto(dest.meio) ? dest.meio : null;
    this.falarStatus();
  }

  private eletroduto(m: MeioDeTubo): boolean {
    return this.env.project().componentFamilies?.[m.c.familyId]?.categoria === 'eletroduto';
  }

  /**
   * "Inserir caixa de passagem aqui": com a derivação no meio de um eletroduto bloqueada, a tecla C parte o eletroduto no ponto e
   * põe a caixa de passagem em linha (uma transação, um Ctrl+Z). A origem continua escolhida: o próximo clique pode ser numa porta da caixa.
   */
  inserirCaixaAqui(): boolean {
    const meio = this.meioBloqueado;
    if (!this.origem || !meio) return false;
    const plano = planejarPecaEmLinha(this.env.project(), meio.c.id, FAMILIA_CAIXA_PASSAGEM, { at: { x: meio.xyz[0], y: meio.xyz[1] } });
    if (plano.bloqueado !== undefined) {
      this.env.say(`Bloqueado: ${plano.bloqueado}${plano.sugestao ? ' ' + plano.sugestao : ''}`);
      return true;
    }
    const res = aplicarPlanoTrecho(this.env, plano, 'Inserir caixa de passagem aqui');
    if (!res.ok) {
      this.env.say(`Bloqueado: ${res.motivo}`);
      return true;
    }
    this.travado = false;
    this.alternativas = [];
    this.indice = 0;
    this.chaveAlvo = '';
    this.meioBloqueado = null;
    this.montarPrevia();
    this.env.say('Caixa de passagem inserida. Clique numa porta livre dela para ligar.');
    return true;
  }

  /** C com a derivação bloqueada no meio do eletroduto: insere a caixa de passagem ali. */
  key(tecla: string, shift = false): boolean {
    if (tecla.toLowerCase() === 'c' && !shift && this.meioBloqueado) return this.inserirCaixaAqui();
    return false;
  }

  blocked(): boolean {
    const alt = this.atual();
    return alt?.bloqueado !== undefined;
  }

  override move(p: PointerInfo): void {
    this.raw = p.raw;
    const proj = this.env.project();
    const mpp = this.env.metersPerPixel();
    if (p.ray3d || p.hitZ !== undefined) {
      const zCursor = p.hitZ ?? (this.origem ? posicaoAbsolutaDaLigacao(proj, this.origem)[2] : 0);
      this.lastPtr3d = { cursor: [p.raw.x, p.raw.y, zCursor] };
    } else {
      this.lastPtr3d = null;
    }
    if (!this.origem) {
      const sob = this.buscarPorta(proj, p.raw, undefined, p);
      this.hoverPorta = sob;
      const q = this.quadroVista();
      const hidden = this.env.section?.()?.hidden?.();
      this.items = q
        ? itensPortasNaVista(proj, q, p.raw, null, sob, mpp, true, undefined, hidden)
        : itensDePortas(p.raw, null, ligacoesAbertas(proj), sob, mpp, true);
      if (sob) {
        const pos = q ? (() => { const mv = mundoParaVista(q, sob.lig.posicaoMundo); return { x: mv.t, y: mv.z }; })() : { x: sob.lig.posicaoMundo[0], y: sob.lig.posicaoMundo[1] };
        const hasLabel = this.items.some((it) => it.kind === 'label');
        if (!hasLabel) this.items.push({ kind: 'label', at: pos, text: `Porta: ${sob.lig.nome}${dnDaPortaTexto(sob.lig)}` });
      }
      return;
    }
    this.hoverPorta = this.buscarPorta(proj, p.raw, this.origem.componentId, p);
    if (!this.travado) {
      const dest = this.resolverDestino(proj, p, false);
      this.atualizarAlternativas(dest);
    } else if (this.destinoAtual) {
      this.atualizarAlternativas(this.destinoAtual);
    }
    this.montarPrevia();
  }

  preview3d(): SegmentoPrevia3D[] {
    const out: SegmentoPrevia3D[] = [];
    if (this.lastPtr3d) {
      out.push(
        ...marcadoresPortas3d(
          this.env,
          this.lastPtr3d.cursor,
          null,
          this.hoverPorta,
          true,
          {
            excluirOrigem: this.origem ? posicaoAbsolutaDaLigacao(this.env.project(), this.origem) : undefined,
            excluirCompId: this.origem?.componentId,
            dominio: this.origem?.lig.dominio,
          },
        ),
      );
    }
    if (this.origem) {
      const o = posicaoAbsolutaDaLigacao(this.env.project(), this.origem);
      out.push({ a: o, b: o, point: o });
    }
    const alt = this.atual();
    if (!alt) return out;
    // As rotas do Ligar estão no quadro do nível do dono da origem (z relativo); a prévia 3D é absoluta (ver `quadroZ.ts`).
    const nivelRota = nivelDoComponente(this.env.project(), this.origem?.componentId ?? '');
    const dz = nivelRota === null ? 0 : elevacaoDoNivel(this.env.project(), nivelRota);
    const abs = (q: readonly number[]): [number, number, number] => [q[0] ?? 0, q[1] ?? 0, (q[2] ?? 0) + dz];
    if (alt.bloqueado !== undefined && alt.trechoBloqueado) {
      out.push({ a: abs(alt.trechoBloqueado.a), b: abs(alt.trechoBloqueado.b), dashed: true, invalid: true });
      return out;
    }
    for (const s of [...alt.esticados, ...alt.fantasmas]) out.push({ a: abs(s.a), b: abs(s.b), dashed: true });
    return out;
  }

  /** Fixa a porta de origem e reinicia as alternativas (mesmo caminho do 1º clique no plano/3D). */
  private definirOrigem(orig: LigacaoAberta, caixaId: Id | null = null): void {
    this.origem = orig;
    this.origemNaCaixa = caixaId;
    this.travado = false;
    this.alternativas = [];
    this.indice = 0;
    this.chaveAlvo = '';
    this.montarPrevia();
    this.env.say('Ligar: clique na porta de destino, no meio de um tubo ou no ambiente. Esc volta.');
  }

  /**
   * 3D: a vista escolheu a porta livre pela tolerância em PIXELS de tela. Vale como o primeiro clique (a origem),
   * sem trocar de ferramenta nem mexer na peça.
   */
  iniciarNaLigacao(componentId: Id, ligacaoId: string): boolean {
    const aberta = ligacoesAbertas(this.env.project()).find((l) => l.componentId === componentId && l.lig.id === ligacaoId);
    if (!aberta || !DOMINIOS_DE_TUBO.has(aberta.lig.dominio)) return false;
    const { porta, caixaId } = origemPelaAlca(this.env.project(), aberta);
    this.definirOrigem(porta ?? aberta, caixaId);
    return true;
  }

  override click(p: PointerInfo): void {
    this.raw = p.raw;
    const proj = this.env.project();
    if (!this.origem) {
      const { porta: orig, caixaId } = this.portaDaCaixa(proj, p.raw, undefined, this.buscarPortaDireta(proj, p.raw, undefined, p));
      if (!orig) {
        this.env.say('Ligar: clique numa ponta aberta de tubo ou porta livre compatível.');
        return;
      }
      this.definirOrigem(orig, caixaId);
      return;
    }
    if (this.travado) {
      this.aplicarAtual();
      return;
    }
    const dest = this.resolverDestino(proj, p, true);
    if (!dest) {
      this.env.say('Ligar: clique numa porta compatível, no meio de um tubo ou em um ambiente com pontos.');
      return;
    }
    this.chaveAlvo = '';
    this.atualizarAlternativas(dest);
    this.travado = true;
    this.montarPrevia();
    this.falarStatus();
  }

  override tab(reverso = false): void {
    if (!this.origem || this.alternativas.length <= 1) return;
    const n = this.alternativas.length;
    this.indice = reverso ? (this.indice - 1 + n) % n : (this.indice + 1) % n;
    this.montarPrevia();
    this.falarStatus();
  }

  override confirm(): void {
    if (!this.origem) return;
    this.aplicarAtual();
  }

  private aplicarAtual(): void {
    const alt = this.atual();
    if (!alt) return;
    if (alt.bloqueado !== undefined) {
      this.falarStatus();
      return;
    }
    const res = aplicarPlanoTrecho(this.env, alt, 'Ligar pontos');
    if (!res.ok) {
      this.env.say(`Bloqueado: ${res.motivo}`);
      return;
    }
    const avisos = res.avisos.length > 0 ? ` ${res.avisos.join(' ')}` : '';
    this.reset();
    this.env.say(`Ligação criada.${avisos}`);
  }
}
