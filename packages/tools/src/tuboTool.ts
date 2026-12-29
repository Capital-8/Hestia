/* eslint-disable max-lines -- traçado 3D: a máquina de cliques, os campos digitados e a prévia compartilham o estado da ferramenta; a inferência pura está em `traco3d.ts`. */
import type { Vec2 } from '@hestia/geom';
import { avaliarEncontro, bitolaPermitida, declividadePadraoDoTubo, dominioDaFamiliaDeTubo, tipoSemConexoes, type RegrasConexao, type TrechoEncontro } from '@hestia/engine';
import { familiaDaBiblioteca, formatQuantity, isComponent, notaDe, unitsOf, type Component, type Id } from '@hestia/model';
import { ToolBase } from './base.ts';
import { contextoDeTraco } from './desenhoPolilinha.ts';
import { extremosDoTubo, type PontoTubo } from './tuboGeometria.ts';
import { CONFIG_TUBO, ehFamiliaDeTuboContinuo, type ConfigTraco, type OpcoesTraco } from './tuboToolConfig.ts';
import { alertaDeAngulo, avisoComSugestao, itensDoBloqueio, type BloqueioTubo } from './tuboBloqueio.ts';
import { faceDaSuperficie, type Eixo3D, type Face3D } from './traco3d.ts';
import { guiasSegmentos3d, textoCotaAbsoluta3d } from './tuboEixo3dGuias.ts';
import { eixoDaSeta, mensagemDoCampo, promptDoCampo, proximoCampo, resolverDigitacao3d, type CampoValor3D } from './tuboTraco3dDigitacao.ts';
import { dominioDaPorta, ehFamiliaDeTrechoDeTubo, fantasmaDoTrecho, ligacaoProxima, ligacoesAbertasDoDominio, podeEncaixeDnNaPorta, pontasDoTubo, regrasDoDominio, secaoDoDuto, semOrigem, temConexoes, type ContextoTraco, type LigacaoAberta } from './tuboApoio.ts';
import { itensDePortas } from './tuboPortas.ts';
import { encaixarDnNaPorta } from './tuboEncaixeDn.ts';
import { acertarRolagem, aparar, derivarNoMeio, derivarSobreConexao, garantirFamilias, inserirConexao, type Aparo } from './tuboDerivacao.ts';
import { dxMaximoDaReducao } from './tuboExcentrica.ts';
import { itensDoMeio, meioDeTubo, semDerivacao, type MeioDeTubo } from './tuboMeio.ts';
import { conferirCadeia, verificarTraco, type EntradaRota, type Verificacao } from './tuboRota.ts';
import { eixosHospedeirosNoPonto, pontosParedeCurva, snapDirecaoHospedeiro } from './tuboEixoHospedeiro.ts';
import { toleranciaDaCaptura3d } from './snapPlano3d.ts';
import { marcadoresPortas3d, resolvePontoTubo3d, segmentosVerificacao3d } from './planoTresD.ts';
import { elevacaoDoNivel, paraAbsoluto } from './quadroZ.ts';
import { cotaDoFim } from './tuboCota.ts';
import { previewTuboNaVista, quadroAtivo, resolvePontoTuboNaVista } from './tuboCorteHelper.ts';
import type { PointerInfo, SegmentoPrevia3D, ToolEnv } from './types.ts';

export { pontasDoTubo };

export { CONFIG_TUBO, FAMILIA_TUBO_BIBLIOTECA, FAMILIA_TUBO_PADRAO, FAMILIAS_FORA_DO_TRACO_DE_TUBO, ehFamiliaDeTuboContinuo, opcoesTubo, type ConfigTraco, type OpcoesTraco } from './tuboToolConfig.ts';

/** Tolerância mínima (m) da captura de ligação aberta; cresce com o zoom (8 px). */
const TOLERANCIA_MINIMA = 0.05;
/** Captura de porta, meio de tubo e aparelho em pixels de tela, como os demais snaps (planta e corte). */
const TOLERANCIA_PORTA_PX = 10;
/** Desvio (cosseno) a partir do qual o trecho corre por cima do tubo ligado: menos de ~6° de folga, sem peça que faça isso. */
const COSSENO_SOBREPOSTO = 0.995;

/**
 * Ferramenta Tubo (ficha C5): dois cliques criam UMA instância da família de tubo entre os pontos (`trechoDeTubo`) e a conectam às
 * pontas encaixadas (`connectComponents`). A cadeia continua: o fim do trecho vira o início do próximo; Esc encerra. Shift trava no
 * eixo; um número digitado + Enter fixa o comprimento na direção do cursor.
 */
export class TuboTool extends ToolBase {
  readonly id: string;
  readonly label: string;
  readonly hint: string;
  readonly pick3d = true;
  readonly hover3d = true;
  protected inicio: PontoTubo | null = null;
  private aparos: Aparo[] = [];
  protected bloqueio: BloqueioTubo | null = null;
  private porta: LigacaoAberta | null = null;
  private meio: MeioDeTubo | null = null;
  private reuso: readonly Component[] = [];
  /** Último trecho conferido: mover o cursor dentro do mesmo trecho (ou clicar logo após a prévia) não refaz a rota. */
  private verificacaoCache: { projeto: object; chave: string; avisos: string[]; verificacao: Verificacao } | null = null;
  private cursor3d: [number, number, number] | null = null;
  private segs3d: SegmentoPrevia3D[] = [];
  private eixoAtivo: { origem: Vec2; ponto: Vec2; rotulo: string } | null = null;
  /** Campo numérico ativo (Tab alterna comprimento/ângulo/altura). */
  private campo: CampoValor3D = 'comprimento';
  /** Eixo escolhido pelas setas; Shift trava o último eixo inferido. */
  private eixoForcado: Eixo3D | null = null;
  private ultimoEixo: Eixo3D | null = null;
  /** Eixo do mundo que a inferência do ponto atual escolheu (a prévia pinta a guia: X vermelho, Y verde, Z azul). */
  private eixoDaGuia: Eixo3D | null = null;
  /** Travamento vertical (tecla V / botão Vertical): o ponto segue o eixo Z do início. */
  private verticalTravado = false;
  /** Sentido do eixo Z travado pela seta: ↑ sobe (+1), ↓ desce (-1). */
  private sentidoVertical: 1 | -1 = 1;
  /** Guias de eixo do ponto inicial cacheadas por início/escala/idioma (sem refazer a cada quadro). */
  private guiasCache: { chave: string; segs: SegmentoPrevia3D[] } | null = null;
  /** Último deslocamento vertical mostrado (m), para o campo Subir/Descer da barra de opções. */
  private alturaVerticalAtual = 0;
  /** Cota da ferramenta quando o ponto inicial do trecho foi fixado: se o usuário a mudar, ela vale como cota pedida. */
  private cotaRef: number | null = null;
  /** Cota em que a cadeia está depois do último trecho (inclui subidas pelo eixo Z); `null` no começo do traçado. */
  private cotaDaCadeia: number | null = null;
  /** Face do primeiro clique: o traçado continua no plano dela enquanto o cursor não apontar outra face. */
  private face3d: Face3D | null = null;
  /** Dica da inferência 3D (eixo, face, referência) para a prévia. */
  private rotulo3d: string | null = null;
  /** Último clique 3D: base do duplo clique que encerra a polilinha. */
  private ultimoClique: { xyz: [number, number, number]; t: number } | null = null;
  /** Depois de encerrar por duplo clique, engole o segundo clique do par (senão ele iniciaria outro traçado). */
  private ignorarCliqueAte = 0;
  protected readonly opc: OpcoesTraco;

  constructor(env: ToolEnv, protected readonly cfg: ConfigTraco = CONFIG_TUBO) {
    super(env);
    this.id = cfg.id;
    this.label = cfg.nome;
    this.hint = cfg.hint;
    this.opc = cfg.opcoes;
  }

  protected reset(): void {
    this.items = [];
    this.verificacaoCache = null;
    this.inf = null;
    this.inicio = null;
    this.bloqueio = null;
    this.cursor3d = null;
    this.segs3d = [];
    this.eixoAtivo = null;
    this.campo = 'comprimento';
    this.eixoForcado = null;
    this.ultimoEixo = null;
    this.verticalTravado = false;
    this.sentidoVertical = 1;
    this.guiasCache = null;
    this.alturaVerticalAtual = 0;
    this.cotaRef = null;
    this.cotaDaCadeia = null;
    this.face3d = null;
    this.rotulo3d = null;
    this.ultimoClique = null;
    this.ignorarCliqueAte = 0;
  }

  /** Há ponto inicial do trecho (habilita o campo Subir/Descer na barra de opções). */
  temInicio(): boolean {
    return this.inicio !== null;
  }

  /** Travamento no eixo Z está ativo? */
  verticalAtivo(): boolean {
    return this.verticalTravado;
  }

  /** Deslocamento vertical corrente (m) relativo ao ponto inicial, mostrado no campo numérico. */
  alturaVerticalAtualM(): number {
    return this.alturaVerticalAtual;
  }

  /** Tecla V / botão Vertical: alterna o travamento no eixo Z; com ele ativo, o mouse sobe/desce pela projeção do raio no eixo. */
  alternarVertical(ativo?: boolean): boolean {
    const novo = ativo ?? !this.verticalTravado;
    this.verticalTravado = novo;
    if (novo) {
      this.eixoForcado = null;
      this.sentidoVertical = 1;
      if (this.campo === 'angulo') this.campo = 'altura';
    }
    this.env.say(this.t(novo ? 'tl_3d_vertical_on' : 'tl_3d_vertical_off'));
    if (this.ultimoPonteiro) this.move(this.ultimoPonteiro);
    return novo;
  }

  /** Eixo Z travado (seta ↑/↓ ou tecla V): o próximo valor digitado no campo altura é o deslocamento vertical. */
  private zTravado(): boolean {
    return this.eixoForcado === 'z' || this.verticalTravado;
  }

  /** Campo Subir/Descer (m): aplica um deslocamento relativo ao ponto inicial (negativo desce) pelo mesmo motor do clique. */
  aplicarAltura(delta: number): boolean {
    if (!this.inicio || !Number.isFinite(delta) || Math.abs(delta) < 1e-6) return false;
    const ctx = this.contexto();
    if (!ctx) return false;
    const de = this.inicio;
    const alvo: PontoTubo = { xyz: [de.xyz[0], de.xyz[1], de.xyz[2] + delta], alvo: null };
    const ok = this.criar(ctx, de, alvo);
    if (ok) {
      this.eixoForcado = null;
      this.ultimoEixo = 'z';
      this.sentidoVertical = 1;
      this.alturaVerticalAtual = 0;
      if (this.ultimoPonteiro) this.move(this.ultimoPonteiro);
    }
    return ok;
  }

  private get dica3d(): 'tl_3d_pipe_hint' | 'tl_3d_duto_hint' {
    return this.cfg.dica3d ?? 'tl_3d_pipe_hint';
  }

  /** Ajuda certa por vista: no 3D a dica de eixo/cota; na planta/corte, a dica de dois cliques. */
  private dicaDaVista(): string {
    return this.env.is3dView?.() ? `${this.cfg.nome}: ${this.t(this.dica3d)}` : this.cfg.hint;
  }

  override start(): void {
    this.reset();
    this.env.say(this.dicaDaVista());
  }

  preview3d(): SegmentoPrevia3D[] {
    return this.segs3d;
  }

  protected busy(): boolean {
    return this.inicio !== null;
  }

  override inputPrompt(): string | null {
    return this.inicio ? promptDoCampo(this.campo, this.uiLang()) : null;
  }

  /**
   * Tab alterna comprimento/ângulo/altura do próximo trecho. O valor digitado e confirmado com Enter vale no campo
   * mostrado; a coordenada relativa `x;y;z` vale em qualquer campo.
   */
  override tab(): void {
    if (!this.inicio) {
      this.env.say(this.t('tl_3d_polyline_hint'));
      return;
    }
    // Com o eixo Z travado, Tab foca a altura (Subir/Descer): o ângulo não pode inclinar o trecho vertical.
    this.campo = this.zTravado() ? 'altura' : proximoCampo(this.campo);
    this.env.say(mensagemDoCampo(this.campo, this.uiLang()));
    if (this.ultimoPonteiro) this.move(this.ultimoPonteiro);
  }

  /**
   * Setas escolhem o eixo do traçado (cima/baixo = Z; esquerda/direita percorrem X→Y→Z). O próximo clique fica preso
   * nesse eixo; Shift trava o último eixo inferido.
   */
  onKey(tecla: string): boolean {
    if (tecla === 'v' || tecla === 'V') {
      this.alternarVertical();
      return true;
    }
    if (!this.inicio) return false;
    const eixo = eixoDaSeta(tecla, this.eixoForcado);
    if (!eixo) return false;
    this.eixoForcado = eixo;
    this.ultimoEixo = eixo;
    this.sentidoVertical = tecla === 'ArrowDown' ? -1 : 1;
    if (eixo === 'z' && this.campo === 'angulo') this.campo = 'altura';
    this.env.say(this.t('tl_3d_axis_locked', { eixo: eixo.toUpperCase() }));
    if (this.ultimoPonteiro) this.move(this.ultimoPonteiro);
    return true;
  }

  /** Atalho contextual: tecla L dentro de Tubo ou Eletroduto abre a ferramenta Ligar sem roubar o L do perfil simples. */
  key(tecla: string, shift = false): boolean {
    if (!shift && (tecla === 'v' || tecla === 'V')) {
      this.alternarVertical();
      return true;
    }
    if (!shift && (tecla === 'l' || tecla === 'L') && this.env.trocarFerramenta) {
      this.env.trocarFerramenta('ligar');
      return true;
    }
    return false;
  }

  private contextoCache: { projeto: object; chave: string; valor: ContextoTraco } | null = null;

  /** Família escolhida (opções) ou a padrão do domínio, e as pontas dela; avisa e devolve null se faltar algo. */
  protected contexto(): ContextoTraco | null {
    const projeto = this.env.project();
    const fams = projeto.componentFamilies;
    const id = this.cfg.familiaInicial(fams, this.env.options().componentFamilyId);
    if (!ehFamiliaDeTuboContinuo(id)) {
      this.env.say(`${this.cfg.nome}: ${this.t('tl_msg_tubo_pontalete_nao_continuo', { nome: familiaDaBiblioteca(id)?.nome ?? id })}`);
      return null;
    }
    const chave = `${this.cfg.id}|${id}|${this.opc.dn}|${this.opc.dutoLargura ?? ''}x${this.opc.dutoAltura ?? ''}|${this.env.options().componentFamilyId ?? ''}|${fams?.[id] !== undefined ? 'p' : 'b'}`;
    const cache = this.contextoCache;
    if (cache && cache.projeto === projeto && cache.chave === chave) return cache.valor;
    // Sem a família no projeto, usa a da biblioteca MEP (ela entra no projeto junto com o primeiro trecho, em `criar`).
    const familia = fams?.[id] ?? familiaDaBiblioteca(id);
    if (!familia) {
      this.env.say(`${this.cfg.nome}: escolha uma família de tubo no painel (a família de tubo padrão ainda não está no projeto).`);
      return null;
    }
    const bitola = bitolaPermitida(familia.id, this.opc.dn);
    if (!bitola.ok) {
      this.env.say(`${this.cfg.nome}: ${bitola.motivo}`);
      return null;
    }
    const secaoDuto = secaoDoDuto(familia, this.opc);
    const pontas = pontasDoTubo(familia, this.opc.dn, secaoDuto);
    if (!pontas) {
      this.env.say(`${this.cfg.nome}: a família escolhida precisa de duas ligações (início e fim).`);
      return null;
    }
    // A ponta do trecho em curso nasce com o DN do painel. Sem ele a captura de porta compararia o diâmetro do tubo (DN, 20 mm)
    // com o `De` da caixa/dispositivo (25 mm para o DN 20) e recusaria a entrada mesmo com bitola nominal igual.
    const comDn = (l: typeof pontas.inicio): typeof pontas.inicio => ({ ...l, dnNominal: this.opc.dn });
    const valor: ContextoTraco = { familia, pontas: { inicio: comDn(pontas.inicio), fim: comDn(pontas.fim) }, conexoesCorrugado: this.cfg.id !== 'eletroduto', ...(secaoDuto ? { secaoDuto } : {}) };
    this.contextoCache = { projeto, chave, valor };
    return valor;
  }

  /** Há redução no projeto: a captura de porta ignora a bitola. */
  private bitolaLivre(ctx: ContextoTraco): boolean {
    const regras = regrasDoDominio(ctx, this.env.project(), this.opc.dn);
    return regras !== null && this.env.project().componentFamilies?.[regras.reducao] !== undefined;
  }

  /** Porta de outra família (aparelho, ralo, caixa, tê...) com redução disponível no tipo: o snap pode aceitar DN diferente. */
  private aceitaDnDiferenteNaPorta(ctx: ContextoTraco, componentId: Id): boolean {
    const p = this.env.project();
    if (!podeEncaixeDnNaPorta(p, componentId)) return false;
    const idRed = regrasDoDominio(ctx, p, this.opc.dn)?.reducao;
    return idRed !== null && idRed !== undefined && idRed !== '' && (p.componentFamilies?.[idRed] ?? familiaDaBiblioteca(idRed)) !== undefined;
  }

  /** Ponto do cursor: captura geral, trava de eixo (Shift ou Orto) e encaixe numa ligação aberta compatível. */
  private ponto(p: PointerInfo, ctx: ContextoTraco, ehFim: boolean): PontoTubo {
    this.eixoAtivo = null;
    this.eixoDaGuia = null;
    this.rotulo3d = null;
    this.alturaVerticalAtual = 0;
    const q = quadroAtivo(this.env);
    if (q) {
      this.cursor3d = null;
      const tol = TOLERANCIA_PORTA_PX * this.env.metersPerPixel();
      const r = resolvePontoTuboNaVista(this.env, q, p, ctx, this.inicio, ehFim, (pt, ex) => this.snap(pt as PointerInfo, ex).point, tol, this.bitolaLivre(ctx), true);
      this.porta = r.porta; this.meio = r.meio;
      if (!ehFim || !this.inicio || r.pt.alvo || r.pt.derivacao || (this.declividade(ctx) === 0 && this.cotaPedida() === null)) return r.pt;
      // Corte/elevação: apontar outra altura que não a do caimento é pedir essa cota.
      const pelaQueda = cotaDoFim(this.inicio.xyz, r.pt.xyz[0], r.pt.xyz[1], this.declividade(ctx), null, this.opc.modoCota).z;
      const apontada = Math.abs(r.pt.xyz[2] - pelaQueda) > Math.max(tol, TOLERANCIA_MINIMA) ? r.pt.xyz[2] : this.cotaPedida();
      return this.comCota(ctx, r.pt, apontada);
    }
    if (p.ray3d || p.hitZ !== undefined) {
      // 3D: tolerância em pixels de tela na profundidade do cursor (a escala da planta não vale na perspectiva).
      const tol = p.tela3d ? toleranciaDaCaptura3d(p, [p.raw.x, p.raw.y, p.hitZ ?? 0]) : Math.max(TOLERANCIA_MINIMA, 10 * this.env.metersPerPixel());
      const eixoForcado = p.shift ? (this.eixoForcado ?? this.ultimoEixo) : this.eixoForcado;
      const r = resolvePontoTubo3d(this.env, p, ctx, this.inicio, ehFim, tol, this.bitolaLivre(ctx), (ehFim ? this.cotaPedida() ?? this.cotaDaCadeia : null) ?? this.opc.z, {
        eixoForcado,
        face: this.face3d,
        lang: this.uiLang(),
        travarVertical: this.verticalTravado,
        ...(ehFim && this.cotaPedida() !== null ? { cotaPedida: this.opc.z } : {}),
      });
      this.porta = r.porta; this.meio = r.meio; this.cursor3d = r.cursor3d;
      this.rotulo3d = r.rotulo ?? null;
      this.eixoDaGuia = r.eixo ?? null;
      if (this.inicio && (this.verticalTravado || r.eixo === 'z')) this.alturaVerticalAtual = r.pt.xyz[2] - this.inicio.xyz[2];
      if (r.eixo) this.ultimoEixo = r.eixo;
      if (r.face) this.face3d = r.face;
      if (r.rotuloEixo && this.inicio) {
        this.eixoAtivo = { origem: { x: this.inicio.xyz[0], y: this.inicio.xyz[1] }, ponto: { x: r.pt.xyz[0], y: r.pt.xyz[1] }, rotulo: r.rotuloEixo };
      }
      // Ponto livre fora do eixo Z: a cota segue a mesma regra da planta (cota pedida vence; senão, o caimento).
      const h = this.inicio ? Math.hypot(r.pt.xyz[0] - this.inicio.xyz[0], r.pt.xyz[1] - this.inicio.xyz[1]) : 0;
      const eixoZ = this.verticalTravado || r.eixo === 'z' || eixoForcado === 'z' || (h < 1e-3 && this.cotaPedida() === null);
      if (!ehFim || !this.inicio || r.pt.alvo || r.pt.derivacao || eixoZ || p.ctrl) return r.pt;
      if (this.declividade(ctx) === 0 && this.cotaPedida() === null) return r.pt;
      const pt = this.comCota(ctx, r.pt, this.cotaPedida());
      this.cursor3d = paraAbsoluto(this.env.project(), this.env.levelId(), pt.xyz);
      return pt;
    }
    this.cursor3d = null;
    const tol = TOLERANCIA_PORTA_PX * this.env.metersPerPixel();
    const projeto = this.env.project();
    const regras = regrasDoDominio(ctx, projeto, this.opc.dn);
    const pontaAtual = ehFim ? ctx.pontas.fim : ctx.pontas.inicio;
    const abertas = semOrigem(ligacoesAbertasDoDominio(projeto, pontaAtual.dominio), this.inicio?.xyz);
    const diretoNaPorta = !p.shift ? ligacaoProxima(p.raw.x, p.raw.y, pontaAtual, abertas, tol, this.bitolaLivre(ctx), this.opc.z, (id) => this.aceitaDnDiferenteNaPorta(ctx, id)) : null;
    const de = this.inicio ? { x: this.inicio.xyz[0], y: this.inicio.xyz[1] } : undefined;
    let at: Vec2;
    if (diretoNaPorta) {
      at = { x: diretoNaPorta.lig.posicaoMundo[0], y: diretoNaPorta.lig.posicaoMundo[1] };
      this.inf = { point: at, kind: 'endpoint', guides: [] };
    } else {
      const snapped = this.snap(p, contextoDeTraco(de)).point;
      if (de && (p.shift || this.env.options().orthoLock)) {
        at = Math.abs(snapped.x - de.x) >= Math.abs(snapped.y - de.y) ? { x: snapped.x, y: de.y } : { x: de.x, y: snapped.y };
      } else if (de) {
        const candidatos = [
          ...eixosHospedeirosNoPonto(projeto, this.env.levelId(), de),
          ...eixosHospedeirosNoPonto(projeto, this.env.levelId(), p.raw),
        ];
        const snapEixo = snapDirecaoHospedeiro(de, p.raw, candidatos);
        if (snapEixo) {
          at = snapEixo.ponto;
          this.eixoAtivo = { origem: de, ponto: at, rotulo: snapEixo.rotulo };
          this.inf = { point: at, kind: 'polar', guides: [{ from: de, to: at, kind: 'polar' }] };
        } else {
          at = snapped;
        }
      } else {
        at = snapped;
      }
    }
    const achada = diretoNaPorta ?? ligacaoProxima(at.x, at.y, pontaAtual, abertas, tol, this.bitolaLivre(ctx), this.opc.z, (id) => this.aceitaDnDiferenteNaPorta(ctx, id));
    if (achada) this.eixoAtivo = null;
    this.porta = achada;
    this.meio = null;
    if (achada) {
      const [x, y, z] = achada.lig.posicaoMundo;
      // F3/F5: ponto, luminária, caixa, quadro e aparelho (dono que não é tubo nem peça de tubulação) exigem chegar de frente para a porta; a rota de derivação respeita isso nas duas ferramentas.
      const dono = (projeto.elements[achada.componentId] as Component).familyId;
      const categoria = projeto.componentFamilies?.[dono]?.categoria;
      const comEntrada = categoria !== 'eletroduto' && categoria !== 'tubulacao' && categoria !== 'conexao_tubo';
      // F6c: porta de tubo da mesma família: a saída do eixo diz ao resolvedor se o trecho resultante é paralelo e deslocado (desvio com duas curvas).
      const dir = achada.lig.direcaoMundo;
      const donoComp = projeto.elements[achada.componentId] as Component;
      const donoFam = projeto.componentFamilies?.[donoComp.familyId];
      const daFamilia = donoFam !== undefined && ehFamiliaDeTrechoDeTubo(donoFam) && extremosDoTubo(projeto, donoComp) !== null;
      return { xyz: [x, y, z], alvo: { componentId: achada.componentId, ligacaoId: achada.lig.id }, ...(comEntrada ? { direcao: achada.lig.direcaoMundo } : {}), ...(daFamilia ? { saidaDeTubo: [dir[0] ?? 0, dir[1] ?? 0, dir[2] ?? 0] as [number, number, number] } : {}) };
    }
    // No meio de um tubo existente (Alt desliga): derivação com tê ou junção 45°, quando o tipo as tem; o snap pega o ponto do EIXO em planta, qualquer cota.
    const sob = p.alt ? null : this.meioSob(at, ctx, regras, tol);
    this.meio = sob;
    if (sob) return { xyz: sob.xyz, alvo: null, derivacao: true };
    // Declividade (M2): o ponto FINAL livre sobe ou desce em % da distância em planta; ponto encaixado ou derivação mantém a cota do alvo.
    const livre: PontoTubo = { xyz: [at.x, at.y, this.cotaBase(ctx, ehFim)], alvo: null };
    if (!ehFim || !this.inicio || (this.declividade(ctx) === 0 && this.cotaPedida() === null)) return livre;
    return this.comCota(ctx, livre, this.cotaPedida());
  }

  /** Cota que o usuário mudou depois de fixar o ponto inicial, ou `null` se segue a mesma. */
  private cotaPedida(): number | null {
    return this.cotaRef !== null && Math.abs(this.opc.z - this.cotaRef) > 1e-4 ? this.opc.z : null;
  }

  /** Cota do ponto livre sem declividade: a pedida, a da cadeia em curso ou a da ferramenta. */
  private cotaBase(ctx: ContextoTraco, ehFim: boolean): number {
    return this.cotaPedida() ?? (ehFim ? this.cotaDaCadeia : null) ?? this.cotaLivre(ctx, ehFim);
  }

  /** Ponto final livre com a cota da regra única (`tuboCota.ts`). */
  private comCota(ctx: ContextoTraco, pt: PontoTubo, pedida: number | null): PontoTubo {
    const a = (this.inicio as PontoTubo).xyz;
    const [x, y] = pt.xyz;
    const decl = this.declividade(ctx);
    if (decl === 0 && pedida === null) return pt;
    const c = cotaDoFim(a, x, y, decl, pedida, this.opc.modoCota);
    return { ...pt, xyz: [x, y, c.z], ...(c.patamar !== undefined ? { patamar: c.patamar } : {}) };
  }

  /**
   * Cota do ponto livre. Saindo da ponta aberta de um tubo cujo eixo a redução excêntrica deslocou (B6b), a cota da ferramenta difere da ponta por
   * até Dx do catálogo: é o mesmo nível (o programa deslocou o eixo), não uma prumada de poucos milímetros. Fora disso vale a da ferramenta.
   */
  private cotaLivre(ctx: ContextoTraco, ehFim: boolean): number {
    const projeto = this.env.project();
    const dono = ehFim && this.inicio?.alvo ? projeto.elements[this.inicio.alvo.componentId] : undefined;
    if (!isComponent(dono) || dono.familyId !== ctx.familia.id || !this.inicio) return this.opc.z;
    const tol = dxMaximoDaReducao(projeto, regrasDoDominio(ctx, this.env.project(), this.opc.dn));
    return tol > 0 && Math.abs(this.opc.z - this.inicio.xyz[2]) <= tol + 1e-4 ? this.inicio.xyz[2] : this.opc.z;
  }

  /** Tubo da mesma família sob `at`: qualquer cota se o tipo deriva; só na cota da ferramenta se não deriva (o bloqueio avisa o motivo). */
  private meioSob(at: Vec2, ctx: ContextoTraco, regras: RegrasConexao | null, tol: number): MeioDeTubo | null {
    const projeto = this.env.project();
    const sem = tipoSemConexoes(ctx.familia.id) !== undefined && ctx.conexoesCorrugado !== true;
    if (!sem && !(regras && temConexoes(projeto, regras))) return null;
    const deriva = !sem && regras !== null && (regras.te !== '' || regras.juncao45 !== '');
    return meioDeTubo(projeto, ctx.familia.id, at, this.opc.z, tol, tol, deriva ? Infinity : tol, this.inicio?.alvo?.componentId);
  }

  /** Ficha F5, 'Criar tubo a partir daqui': começa o traçado em `origem` (porta livre ou meio de tubo), como se o primeiro clique fosse ali. */
  iniciarEm(origem: PontoTubo): void {
    this.inicio = origem;
    this.cotaRef = this.opc.z;
    this.cotaDaCadeia = null;
    this.bloqueio = null;
    this.env.say(`${this.cfg.nome}: clique o ponto final${origem.derivacao ? ' (a partir do meio do tubo: o tubo será dividido e entra o tê ou a junção)' : ''}.`);
  }

  override move(p: PointerInfo): void {
    this.items = [];
    this.raw = p.raw;
    this.ultimoPonteiro = p;
    const ctx = this.contexto();
    if (!ctx) return;
    const pt = this.ponto(p, ctx, this.inicio !== null);
    const q = quadroAtivo(this.env);
    if (q) {
      this.segs3d = [];
      const v = this.inicio ? this.verificar(ctx, this.inicio, pt, []) : null;
      this.items = previewTuboNaVista(this.env.project(), q, ctx, this.inf?.point ?? p.raw, this.inicio, pt, this.porta, this.meio, v, this.bloqueio, this.opc.dn, this.env.metersPerPixel(), this.bitolaLivre(ctx), this.env.section?.()?.hidden?.());
      return;
    }
    const v = this.inicio ? this.verificar(ctx, this.inicio, pt, []) : null;
    const pontaAtual = this.inicio ? ctx.pontas.fim : ctx.pontas.inicio;
    const abertas = semOrigem(ligacoesAbertasDoDominio(this.env.project(), pontaAtual.dominio), this.inicio?.xyz);
    const aceitaDn = (id: Id): boolean => this.aceitaDnDiferenteNaPorta(ctx, id);
    if (p.ray3d || p.hitZ !== undefined) {
      this.segs3d = [
        ...segmentosVerificacao3d(this.inicio, pt, v, elevacaoDoNivel(this.env.project(), this.env.levelId())),
        ...marcadoresPortas3d(this.env, this.cursor3d ?? paraAbsoluto(this.env.project(), this.env.levelId(), pt.xyz), pontaAtual, this.porta, this.bitolaLivre(ctx), {
          excluirOrigem: this.inicio ? paraAbsoluto(this.env.project(), this.env.levelId(), this.inicio.xyz) : undefined,
          excluirCompId: this.inicio?.alvo?.componentId,
          dominio: pontaAtual.dominio,
        }),
      ];
      if (this.inicio) {
        const projeto = this.env.project();
        const nivel = this.env.levelId();
        const comprimento = Math.hypot(pt.xyz[0] - this.inicio.xyz[0], pt.xyz[1] - this.inicio.xyz[1], pt.xyz[2] - this.inicio.xyz[2]);
        const medida = formatQuantity(unitsOf(projeto), 'length', comprimento);
        const inicioAbs = paraAbsoluto(projeto, nivel, this.inicio.xyz);
        const ptAbs = paraAbsoluto(projeto, nivel, pt.xyz);
        if (this.eixoDaGuia) this.segs3d.push({ a: inicioAbs, b: ptAbs, eixo: this.eixoDaGuia });
        const vertical = Math.abs(ptAbs[2] - inicioAbs[2]) > 1e-4
          && (this.verticalTravado || this.eixoDaGuia === 'z' || Math.hypot(ptAbs[0] - inicioAbs[0], ptAbs[1] - inicioAbs[1]) < 1e-4);
        const cota = vertical ? ` · ${textoCotaAbsoluta3d(projeto, ptAbs[2], this.uiLang())}` : '';
        this.segs3d.push({ a: ptAbs, b: ptAbs, point: ptAbs, label: `${this.rotulo3d ? `${this.rotulo3d} · ` : ''}${medida}${cota}` });
        // Guias de eixo a partir do ponto inicial (Z azul para cima e para baixo, X vermelho, Y verde, mais finas).
        // Cache por início/escala/idioma: o comprimento em pixels continua legível sem refazer a conta a cada quadro.
        const mpp = p.tela3d ? p.tela3d.metrosPorPixel(inicioAbs) : undefined;
        // units-ok: chave interna de cache das guias, não é texto de interface.
        const chaveGuias = `${inicioAbs[0].toFixed(4)},${inicioAbs[1].toFixed(4)},${inicioAbs[2].toFixed(4)}|${mpp !== undefined && Number.isFinite(mpp) && mpp > 0 ? mpp.toFixed(6) : ''}|${this.uiLang()}`;
        if (!this.guiasCache || this.guiasCache.chave !== chaveGuias) {
          this.guiasCache = { chave: chaveGuias, segs: guiasSegmentos3d(inicioAbs, this.uiLang(), mpp !== undefined ? { metrosPorPixel: mpp } : undefined) };
        }
        this.segs3d.push(...this.guiasCache.segs);
      }
    } else {
      this.segs3d = [];
    }
    const cursorPlan = { x: pt.xyz[0], y: pt.xyz[1] };
    this.items.push(
      ...itensDePortas(cursorPlan, pontaAtual, abertas, this.porta, this.env.metersPerPixel(), this.bitolaLivre(ctx), aceitaDn),
      { kind: 'point', at: cursorPlan },
    );
    if (this.meio) {
      const sem = semDerivacao(ctx.familia.id, regrasDoDominio(ctx, this.env.project(), this.opc.dn), ctx.pontas.inicio.dominio);
      this.items.push(...itensDoMeio(this.meio, this.env.metersPerPixel(), sem ? 'Sem derivação neste tipo' : `Derivar aqui (DN ${this.meio.ext.dn})`));
    }
    const hover = v?.bloqueio ?? null;
    if (this.inicio && hover) this.items.push(...itensDoBloqueio({ a: { x: this.inicio.xyz[0], y: this.inicio.xyz[1] }, b: { x: pt.xyz[0], y: pt.xyz[1] }, motivo: hover.motivo, sugestao: hover.sugestao }, true));
    else if (this.inicio && v) {
      const rota = v.pts.length > 2 ? v.pts : [this.inicio, pt];
      rota.slice(1).forEach((q, k) => this.items.push(...fantasmaDoTrecho(this.env.project(), v.dns?.[k] ?? this.opc.dn, (rota[k] as PontoTubo).xyz, q.xyz)));
      const angulo = alertaDeAngulo(this.env.project(), ctx.familia.id, this.opc.dn, regrasDoDominio(ctx, this.env.project(), this.opc.dn), this.inicio, pt);
      if (angulo) this.items.push({ kind: 'label', at: { x: this.inicio.xyz[0], y: this.inicio.xyz[1] }, text: angulo });
      else if (this.eixoAtivo) {
        this.items.push(
          { kind: 'line', a: this.eixoAtivo.origem, b: this.eixoAtivo.ponto, dashed: true },
          { kind: 'label', at: this.eixoAtivo.ponto, text: this.eixoAtivo.rotulo },
        );
      }
    }
    if (this.bloqueio && !hover) this.items.push(...itensDoBloqueio(this.bloqueio));
  }

  override click(p: PointerInfo): void {
    const ctx = this.contexto();
    if (!ctx) return;
    const pt = this.ponto(p, ctx, this.inicio !== null);
    const agora = Date.now();
    if (this.inicio === null && agora < this.ignorarCliqueAte) return;
    const repetido = this.ultimoClique
      && Math.hypot(pt.xyz[0] - this.ultimoClique.xyz[0], pt.xyz[1] - this.ultimoClique.xyz[1], pt.xyz[2] - this.ultimoClique.xyz[2]) < 1e-6
      && agora - this.ultimoClique.t < 450;
    if (repetido) {
      this.reset();
      this.ignorarCliqueAte = agora + 350;
      this.env.say(this.t('tl_3d_polyline_done'));
      return;
    }
    if (!this.inicio) {
      this.inicio = pt;
      this.cotaRef = this.opc.z;
      this.cotaDaCadeia = null;
      this.sentidoVertical = 1;
      this.guiasCache = null;
      const face = p.superficies3d?.[0];
      this.face3d = face ? faceDaSuperficie(this.env.project(), face) : null;
      this.ultimoClique = { xyz: [...pt.xyz], t: agora };
      const sobreFace = this.face3d ? ` ${this.t('tl_3d_on_face_hint')}` : '';
      this.env.say(`${this.dicaDaVista()}${sobreFace}`);
      return;
    }
    const criou = this.criar(ctx, this.inicio, pt);
    this.ultimoClique = criou ? { xyz: [...pt.xyz], t: agora } : null;
    // O eixo escolhido pelas setas vale para o trecho confirmado; o próximo vértice volta a ser livre.
    this.eixoForcado = null;
    this.ultimoEixo = null;
    this.sentidoVertical = 1;
  }

  private tentarSobreLuva(ctx: ContextoTraco, id: Id, minha: string, ponta: 'a' | 'b', pt: PontoTubo, novo: TrechoEncontro, regras: RegrasConexao, avisos: string[]): boolean {
    const antes = this.env.project();
    const ok = derivarSobreConexao(this.env, ctx, id, minha, ponta, pt, novo, regras, avisos);
    return ok && this.env.project() !== antes;
  }

  /** Liga a ponta `ponta` ('a' início, 'b' fim) do trecho novo `id` ao que há no ponto `pt`: tubo aberto (curva, redução, luva) ou meio de tubo (tê). */
  protected ligarPonta(ctx: ContextoTraco, id: Id, ponta: 'a' | 'b', pt: PontoTubo, novo: TrechoEncontro, avisos: string[]): void {
    const minha = ponta === 'a' ? ctx.pontas.inicio.id : ctx.pontas.fim.id;
    const projeto = this.env.project();
    const regras = regrasDoDominio(ctx, this.env.project(), this.opc.dn);
    const meuDominio = ctx.pontas.inicio.dominio;
    if (pt.derivacao) {
      if (regras && this.tentarSobreLuva(ctx, id, minha, ponta, pt, novo, regras, avisos)) return;
      if (regras) derivarNoMeio(this.env, ctx, id, minha, ponta, pt, novo, regras, this.aparos, avisos);
      return;
    }
    if (!pt.alvo && regras && this.tentarSobreLuva(ctx, id, minha, ponta, pt, novo, regras, avisos)) return;
    if (!pt.alvo) return;
    // Tubos só se conectam com o MESMO sistema: alvo de outro domínio passa sem peça e sem ligação.
    const dominioAlvo = dominioDaPorta(projeto, pt.alvo.componentId, pt.alvo.ligacaoId);
    if (dominioAlvo !== null && dominioAlvo !== meuDominio) return;
    const direto = (): void => this.env.exec({ type: 'connectComponents', a: id, ligacaoA: minha, b: pt.alvo!.componentId, ligacaoB: pt.alvo!.ligacaoId });
    if (pt.emenda === 'sem_peca') {
      direto();
      return;
    }
    const outro = projeto.elements[pt.alvo.componentId];
    const outroFam = isComponent(outro) ? projeto.componentFamilies?.[outro.familyId] : undefined;
    const domOutro = isComponent(outro) ? (dominioDaFamiliaDeTubo(outro.familyId, projeto) ?? dominioAlvo) : null;
    const mesmoSistema = isComponent(outro) && (domOutro === null ? outro.familyId === ctx.familia.id : domOutro === meuDominio);
    const ext = mesmoSistema && outroFam !== undefined && ehFamiliaDeTrechoDeTubo(outroFam) ? extremosDoTubo(projeto, outro) : null;
    if (!ext || !regras) {
      const enc = encaixarDnNaPorta(this.env, id, minha, { componenteId: pt.alvo.componentId, ligacaoId: pt.alvo.ligacaoId });
      if (enc.tratado) {
        if (enc.aviso) avisos.push(enc.aviso);
        return;
      }
      return direto();
    }
    const domReg = domOutro ?? undefined;
    const secaoNovo = novo.secao ?? ctx.secaoDuto;
    const r = avaliarEncontro(
      { a: ext.a, b: ext.b, dn: ext.dn, ...(domReg ? { dominio: domReg } : {}), ...(ext.secao ? { secao: ext.secao } : {}) },
      pt.alvo.ligacaoId === ext.idA ? 'a' : 'b',
      { a: novo.a, b: novo.b, dn: novo.dn, dominio: meuDominio, ...(secaoNovo ? { secao: secaoNovo } : {}) },
      ponta,
      regras,
      projeto.componentFamilies,
    );
    if (r.conexao?.tipo === 'reducao' && ctx.pontas.inicio.dominio === 'esgoto' && isComponent(outro) && ext) {
      const farNovo = ponta === 'a' ? novo.b : novo.a;
      const farVelho = Math.hypot(ext.a[0] - pt.xyz[0], ext.a[1] - pt.xyz[1], ext.a[2] - pt.xyz[2]) > Math.hypot(ext.b[0] - pt.xyz[0], ext.b[1] - pt.xyz[1], ext.b[2] - pt.xyz[2]) ? ext.a : ext.b;
      if (farVelho[2] - farNovo[2] > 0.002 && novo.dn < ext.dn) {
        avisos.push(`No esgoto o diâmetro não pode diminuir a jusante (DN ${Math.round(ext.dn)} → DN ${Math.round(novo.dn)}): use o mesmo DN ou reduza antes da descida.`);
      }
    }
    if (r.aviso && !r.direto) {
      avisos.push(r.codigo === 'angulo_sem_peca' && ponta === 'a' ? avisoComSugestao(r.aviso, regras, { xyz: [...novo.a], alvo: null }, { xyz: [...novo.b], alvo: null }) : r.aviso);
      // Catálogo sem a luva da bitola (o tipo existe no projeto, mas sem essa ligação): mantém o aviso histórico de que
      // os trechos ficam ligados direto, além do motivo do catálogo (que nomeia a peça e as bitolas vendidas).
      if (!r.conexao && r.motivoPeca?.peca === 'luva') avisos.push(`A família ${regras.luva} não tem as ligações esperadas: trechos ligados direto.`);
    }
    // Sem nenhuma conexão do domínio no projeto o tubo liga direto (como antes); com elas, ângulo sem regra fica sem ligação.
    // Luva que o catálogo não tem na bitola: a fala já diz que os trechos ficam ligados direto, então a união é feita sem peça
    // (antes a união ficava sem NENHUMA ligação, com as duas pontas abertas).
    if (!r.conexao) {
      if (r.direto || r.motivoPeca?.peca === 'luva') return direto();
      return temConexoes(projeto, regras) ? undefined : direto();
    }
    // Luva: trechos em linha reta e do mesmo DN se ligam direto (o tubo é contínuo, não precisa de peça).
    // Emenda entre barras (F6b): 'bolsa_direta' liga sem peça; 'luva' entra mesmo no tipo cujo traçado em linha reta liga direto.
    if (pt.emenda === 'bolsa_direta' || (r.conexao.tipo === 'luva' && !this.cfg.luvaEmLinha && pt.emenda !== 'luva')) return direto();
    const alvos = [{ componentId: pt.alvo.componentId, ligacaoId: pt.alvo.ligacaoId }, { componentId: id, ligacaoId: minha }];
    // `pt.xyz` está no eixo do trecho NOVO (índice 1 da conexão); na redução excêntrica a peça fica no eixo do trecho maior (B6b).
    const pos = inserirConexao(this.env, r.conexao, pt.xyz, alvos, avisos, 1);
    if (!pos) return direto();
    // Tubo entra na bolsa (ficha P2): cada trecho recua do encontro até a ponta ficar dentro da bolsa.
    // Luva/emenda por luva (F6b): recuo COM sinal (a luva do esgoto tem uma bolsa mais funda que a meia luva: o tubo daquele lado alonga, como no Dividir).
    const rc = pt.emenda === 'luva' || r.conexao.tipo === 'luva' ? pos.recuosComSinal : pos.recuos;
    this.aparos.push({ id: pt.alvo.componentId, ponta: pt.alvo.ligacaoId === ext.idA ? 'a' : 'b', recuo: rc[0] ?? 0 }, { id, ponta, recuo: rc[1] ?? 0 });
  }

  /** Guarda o bloqueio (prévia vermelha; a fala leva a sugestão só quando `naFala`, senão o motivo do ângulo fica como sempre). */
  private bloquear(a: PontoTubo, b: PontoTubo, motivo: string, sugestao: string | null, naFala: boolean): void {
    this.env.say('Bloqueado: ' + motivo + (naFala && sugestao ? ' ' + sugestao : ''));
    this.bloqueio = { a: { x: a.xyz[0], y: a.xyz[1] }, b: { x: b.xyz[0], y: b.xyz[1] }, motivo, sugestao };
    this.items = itensDoBloqueio(this.bloqueio);
  }

  /**
   * Declividade (%) do traçado: com `usarDeclividadePadrao`, a padrão do tipo para o DN (notas de projeto ou edição do tipo, ficha M30;
   * 0 se o tipo não tem); senão a digitada em `opc.declividade`. Digitar um valor desliga o padrão (ver `TuboProperties`).
   */
  private declividade(ctx: ContextoTraco): number {
    if (this.opc.usarDeclividadePadrao !== true) return this.opc.declividade;
    const padrao = declividadePadraoDoTubo(ctx.familia.id, this.opc.dn, this.env.project());
    if (padrao !== null) return padrao;
    // Família de esgoto sem tipo próprio (genérica): vale a nota de declividade do sistema pelo DN, descendo no sentido do traçado.
    if (ctx.pontas.inicio.dominio === 'esgoto') {
      const nota = notaDe(this.env.project(), this.opc.dn <= 75 ? 'decl.esgoto.ateDn75' : 'decl.esgoto.dn100ouMais');
      if (Number.isFinite(nota)) return -Math.abs(nota);
    }
    return 0;
  }

  /** Entrada da conferência (ficha F5, `tuboRota.ts`): o que a ferramenta sabe agora, sem gravar nada. */
  private entrada(ctx: ContextoTraco): EntradaRota {
    return { projeto: this.env.project(), ctx, regras: regrasDoDominio(ctx, this.env.project(), this.opc.dn), levelId: this.env.levelId(), dn: this.opc.dn, modo: this.opc.modoCota, declividade: this.declividade(ctx), luvaEmLinha: this.cfg.luvaEmLinha, respeitaEntradas: this.cfg.respeitaEntradas === true, embutido: this.opc.embutido !== false, lang: this.uiLang() };
  }

  /**
   * Plano e viabilidade do trecho `a`→`b` SEM gravar (o clique e a prévia usam a mesma conta): a cadeia de pontos e de instâncias, ou o
   * bloqueio com motivo e sugestão (`naFala`: a sugestão entra na fala). Com meio de tubo na origem ou no alvo, a rota até lá (F5).
   */
  private chaveVerificacao(ctx: ContextoTraco, a: PontoTubo, b: PontoTubo): string {
    const ponto = (q: PontoTubo): string =>
      `${q.xyz.join(',')}|${q.derivacao === true ? 'd' : ''}|${q.alvo !== null ? `${q.alvo.componentId}:${q.alvo.ligacaoId}` : ''}|${q.direcao?.join(',') ?? ''}|${q.emenda ?? ''}|${q.patamar ?? ''}|${q.saidaDeTubo?.join(',') ?? ''}`;
    return [
      this.id, ctx.familia.id, ctx.pontas.inicio.id, ctx.pontas.fim.id,
      this.opc.dn, `${ctx.secaoDuto?.L ?? ''}x${ctx.secaoDuto?.A ?? ''}`, this.opc.z, this.opc.modoCota, this.opc.declividade, this.opc.usarDeclividadePadrao === true ? '1' : '0',
      this.opc.embutido === false ? '0' : '1', this.declividade(ctx), this.env.levelId(), this.uiLang(),
      ponto(a), ponto(b),
    ].join('|');
  }

  protected verificar(ctx: ContextoTraco, a: PontoTubo, b: PontoTubo, avisos: string[]): Verificacao {
    const projeto = this.env.project();
    const chave = this.chaveVerificacao(ctx, a, b);
    const cache = this.verificacaoCache;
    if (cache && cache.projeto === projeto && cache.chave === chave) {
      avisos.push(...cache.avisos);
      return cache.verificacao;
    }
    const avisosCalculados: string[] = [];
    const verificacao = this.semVolta(this.calcularTraco(ctx, a, b, avisosCalculados), a, b);
    this.verificacaoCache = { projeto, chave, avisos: avisosCalculados, verificacao };
    avisos.push(...avisosCalculados);
    return verificacao;
  }

  /**
   * Trecho que sai da ponta de um tubo (ou chega nela) andando para DENTRO dele ficaria sobreposto ao que já existe, em qualquer
   * sistema: bloqueia com o motivo, em vez de gravar tubo por cima de tubo.
   */
  protected semVolta(v: Verificacao, a: PontoTubo, b: PontoTubo): Verificacao {
    if (v.bloqueio) return v;
    const pts = v.pts.length >= 2 ? v.pts : [a, b];
    const alinhado = (saida: PontoTubo['saidaDeTubo'], de: PontoTubo, para: PontoTubo): number => {
      if (!saida) return 0;
      const d = [para.xyz[0] - de.xyz[0], para.xyz[1] - de.xyz[1], para.xyz[2] - de.xyz[2]] as const;
      const n = Math.hypot(...d) * Math.hypot(...saida);
      return n > 0 ? (d[0] * saida[0] + d[1] * saida[1] + d[2] * saida[2]) / n : 0;
    };
    const sai = alinhado(a.saidaDeTubo, pts[0] as PontoTubo, pts[1] as PontoTubo) < -COSSENO_SOBREPOSTO;
    const chega = alinhado(b.saidaDeTubo, pts[pts.length - 2] as PontoTubo, pts[pts.length - 1] as PontoTubo) > COSSENO_SOBREPOSTO;
    if (!sai && !chega) return v;
    return { ...v, bloqueio: { motivo: this.t('tl_msg_tubo_volta'), sugestao: this.t('tl_msg_tubo_volta_dica'), naFala: true } };
  }

  /** Conta comum do traçado (Tubo rígido): a rota do trecho entre `a` e `b`, sem gravar. */
  private calcularTraco(ctx: ContextoTraco, a: PontoTubo, b: PontoTubo, avisos: string[]): Verificacao {
    const ent = this.entrada(ctx);
    if ((ctx.conexoesCorrugado === true || !tipoSemConexoes(ctx.familia.id)) && ent.regras) {
      const ptsCurva = pontosParedeCurva(
        ent.projeto,
        ent.levelId,
        a,
        b,
        false,
        ent.regras.curva45 !== '',
        ent.regras.curva90 !== '',
      );
      if (ptsCurva) {
        const resCurva = conferirCadeia(ent, { pts: ptsCurva, dns: ptsCurva.slice(1).map(() => ent.dn) }, avisos, true);
        if (!resCurva.bloqueio) return resCurva;
      }
    }
    return verificarTraco(ent, a, b, avisos);
  }

  /** Ficha F6c: confere a rota `a`→`b` SEM gravar (a conta do clique); `null` se a família não tem as duas ligações. */
  verificarRota(a: PontoTubo, b: PontoTubo, avisos: string[]): Verificacao | null {
    const ctx = this.contexto();
    return ctx ? this.verificar(ctx, a, b, avisos) : null;
  }

  /**
   * Ficha F6a: grava a rota `a`→`b` (prumada, joelhos, tubos curtos) pela MESMA conta do clique, dentro da transação do chamador; devolve se gravou.
   * Ficha F6c: com `reuso`, as barras da rota nascem com os ids (e as propriedades) das barras antigas, na ordem (ids estáveis ao recalcular emendas).
   */
  gravarRota(a: PontoTubo, b: PontoTubo, reuso: readonly Component[] = []): boolean {
    const ctx = this.contexto();
    this.reuso = reuso;
    try {
      return ctx !== null && this.criar(ctx, a, b);
    } finally {
      this.reuso = [];
    }
  }

  protected criar(ctx: ContextoTraco, a: PontoTubo, b: PontoTubo): boolean {
    const avisos: string[] = [];
    const v = this.verificar(ctx, a, b, avisos);
    if (v.bloqueio) {
      this.bloquear(a, b, v.bloqueio.motivo, v.bloqueio.sugestao, v.bloqueio.naFala);
      return false;
    }
    if (v.cadeia.some((c) => !c)) {
      this.env.say(`${this.cfg.nome}: os dois pontos coincidem; escolha um ponto final diferente.`);
      return false;
    }
    const vertical = Math.abs(b.xyz[2] - a.xyz[2]) > 1e-3 && Math.hypot(b.xyz[0] - a.xyz[0], b.xyz[1] - a.xyz[1]) < 1e-3;
    if (vertical) {
      const regras = regrasDoDominio(ctx, this.env.project(), this.opc.dn);
      if (!regras || (tipoSemConexoes(ctx.familia.id) !== undefined && ctx.conexoesCorrugado !== true)) avisos.push(this.t('tl_3d_vertical_no_piece'));
    }
    const { pts } = v;
    const dns = v.dns ?? pts.slice(1).map(() => this.opc.dn);
    const cadeia = (v.cadeia as Component[]).map((c, k): Component => {
      const o = this.reuso[k];
      if (!o) return c;
      const { ligacoes: _semLigacoes, ...resto } = o;
      return { ...resto, x: c.x, y: c.y, z: c.z, rotation: c.rotation, inclinacao: c.inclinacao, values: { ...(o.values ?? {}), ...(c.values ?? {}) } };
    });
    try {
      this.env.transaction(`Desenhar ${this.cfg.nome.toLowerCase()}`, () => {
        garantirFamilias(this.env, ctx, regrasDoDominio(ctx, this.env.project(), this.opc.dn), a.derivacao === true || b.derivacao === true);
        this.aparos = [];
        cadeia.forEach((c, k) => {
          // Pontos REAIS do trecho: o eixo do projeto mais o deslocamento das reduções excêntricas (B6b); sem elas são os pontos clicados.
          const de = (v.trechos?.[k]?.de ?? pts[k]) as PontoTubo;
          const para = (v.trechos?.[k]?.para ?? pts[k + 1]) as PontoTubo;
          const novo: TrechoEncontro = { a: de.xyz, b: para.xyz, dn: dns[k] as number, ...(ctx.secaoDuto ? { secao: ctx.secaoDuto } : {}) };
          this.env.exec({ type: 'addComponent', component: c });
          // O início de cada trecho liga ao fim do anterior pelo mesmo caminho dos cantos em L (`ligarPonta`).
          const anterior = cadeia[k - 1];
          this.ligarPonta(ctx, c.id, 'a', anterior ? { xyz: de.xyz, alvo: { componentId: anterior.id, ligacaoId: ctx.pontas.fim.id }, ...(pts[k]?.emenda ? { emenda: pts[k]?.emenda } : {}) } : de, novo, avisos);
          if (k === cadeia.length - 1) this.ligarPonta(ctx, c.id, 'b', para, novo, avisos);
        });
        // Encurtar antes de alongar (F6b): a barra com os dois recuos não passa do máximo da família no meio da conta.
        for (const ap of [...this.aparos].sort((x, y) => y.recuo - x.recuo)) aparar(this.env, ap.id, ap.ponta, ap.recuo, avisos);
        acertarRolagem(this.env);
      });
    } catch (e) {
      this.env.say(e instanceof Error ? e.message : String(e));
      this.reset();
      return false;
    }
    this.items = [];
    this.bloqueio = null;
    // Nunca deixar tubo solto em silêncio: cada porta aberta da cadeia é listada com o motivo.
    const projetoDepois = this.env.project();
    const checarPonta = (componenteId: Id, ligacaoId: string, ponta: 'inicial' | 'final'): void => {
      const comp = projetoDepois.elements[componenteId];
      if (!isComponent(comp)) return;
      if (comp.ligacoes?.[ligacaoId]?.componenteId) return;
      const ponto = ponta === 'inicial' ? (pts[0] as PontoTubo).xyz : (pts[pts.length - 1] as PontoTubo).xyz;
      const dominio = ctx.pontas.inicio.dominio;
      const perto = ligacoesAbertasDoDominio(projetoDepois, dominio).some((l) =>
        l.componentId !== componenteId &&
        Math.hypot(l.lig.posicaoMundo[0] - ponto[0], l.lig.posicaoMundo[1] - ponto[1]) <= 0.15 && Math.abs(l.lig.posicaoMundo[2] - ponto[2]) <= 0.15,
      );
      avisos.push(`Porta pendente (${ponta}): ${perto ? 'há porta aberta próxima, mas ela não casou com esta ponta.' : `nenhuma porta ou tubo do sistema ${dominio} neste ponto.`}`);
    };
    const primeira = cadeia[0];
    const ultima = cadeia[cadeia.length - 1];
    if (primeira) checarPonta(primeira.id, ctx.pontas.inicio.id, 'inicial');
    if (ultima) checarPonta(ultima.id, ctx.pontas.fim.id, 'final');
    avisos.push(...(this.cfg.avisosDepois?.(this.env.project(), cadeia.map((c) => c.id)) ?? []));
    const extra = avisos.length ? ' ' + avisos.join(' ') : '';
    const id = (cadeia[cadeia.length - 1] as Component).id;
    // Fim REAL da cadeia (a porta vertical pode reposicionar a ponta livre): é dele que o traçado continua.
    const fim = (pts[pts.length - 1] as PontoTubo).xyz;
    this.cotaRef = this.opc.z;
    this.cotaDaCadeia = fim[2];
    if (b.alvo || b.derivacao) {
      this.inicio = null;
      this.env.say(`${this.cfg.nome} ligado à rede. Clique para iniciar outro trecho; Esc sai.` + extra);
    } else {
      const ant = pts[pts.length - 2]?.xyz ?? a.xyz;
      const n = Math.hypot(fim[0] - ant[0], fim[1] - ant[1], fim[2] - ant[2]) || 1;
      this.inicio = { xyz: fim, alvo: { componentId: id, ligacaoId: ctx.pontas.fim.id }, saidaDeTubo: [(fim[0] - ant[0]) / n, (fim[1] - ant[1]) / n, (fim[2] - ant[2]) / n] };
      this.env.say(`${this.cfg.nome} criado. Clique o próximo ponto para continuar; Esc encerra a cadeia.` + extra);
    }
    return true;
  }

  /**
   * Valor digitado: `x;y;z` é sempre coordenada relativa; sem `;`, vale o campo do Tab (comprimento na direção do
   * cursor, ângulo em graus no plano XY, ou altura/cota z absoluta).
   */
  override type(text: string): boolean {
    const ctx = this.contexto();
    if (!ctx || !this.inicio) return false;
    const r = resolverDigitacao3d(this.env, {
      text,
      campo: this.campo,
      inicio: this.inicio.xyz,
      ref: this.cursor3d ? { x: this.cursor3d[0], y: this.cursor3d[1] } : (this.inf?.point ?? this.raw),
      cursor3d: this.cursor3d,
      quadro: quadroAtivo(this.env),
      declividade: this.declividade(ctx),
      cotaLivre: this.cotaBase(ctx, true),
      lang: this.uiLang(),
      ...(this.zTravado() ? { travadoZ: this.sentidoVertical } : {}),
    });
    if (!r) return false;
    if ('erro' in r) {
      this.env.say(r.erro);
      return false;
    }
    const alvo: PontoTubo = { xyz: r.xyz, alvo: null };
    const vertical = this.zTravado() || Math.hypot(r.xyz[0] - this.inicio.xyz[0], r.xyz[1] - this.inicio.xyz[1]) < 1e-3;
    const pedida = r.cota ? r.xyz[2] : this.cotaPedida();
    this.criar(ctx, this.inicio, !vertical ? this.comCota(ctx, alvo, pedida) : alvo);
    this.eixoForcado = null;
    this.sentidoVertical = 1;
    return true;
  }
}
