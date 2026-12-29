import type { Vec2 } from '@hestia/geom';
import { isComponent, type Id, type Project } from '@hestia/model';
import { langOf, t as translate } from './i18n.ts';
import { ehFamiliaDeTrechoDeTubo, ligacoesAbertas, type LigacaoAberta } from './tuboApoio.ts';
import { DOMINIOS_DE_TUBO, origemDaLigacao } from './tuboOrigem.ts';
import { dnDaPortaTexto } from './tuboPortas.ts';
import { opcoesEletroduto } from './eletrodutoTool.ts';
import { embutidasPrimeiro } from './ligarCaixaLuminaria.ts';
import { comQuedaPrimeiro, sobeContraOFluxo } from './ligarQueda.ts';
import { planejarLigacao } from './ligarRota.ts';
import { componentAt } from './pick.ts';
import { alvoNaPeca, alvosDaPuxada, distribuirAlcas, donoDasSaidas, extremosDaPuxada, saidasDaPeca, saiPelaFaceDeCima } from './saidasDaPeca.ts';
import { aplicarPlanoTrecho } from './tuboPegadoresPlano.ts';
import { registrarAlcasDeElemento, type GripHold, type GripProvider } from './selectGrips.ts';
import type { PreviewItem, ToolEnv } from './types.ts';

/*
 * Alças nos pontos de ligação livres: com UM componente selecionado (aparelho, caixa, ralo, reservatório, dispositivo...), cada ponto livre
 * que aceita tubo ou eletroduto mostra uma alça (linha fina de ponta aberta). Clicar ou arrastar a alça começa o traçado naquele ponto, com o DN e o sistema dele; a
 * peça NÃO se move. Trecho de tubo selecionado tem os pegadores próprios (`tuboPegadores.ts`) e fica de fora.
 *
 * A ponta fica alguns pixels para FORA da peça e uma linha curta o liga à porta: numa caixa, a porta de topo projeta no centro do corpo;
 * sem o deslocamento, arrastar o corpo pelo centro começaria um tubo em vez de mover a peça.
 */

/** Raio (px) do desenho da alça "+". */
const DESENHO_PX = 5;
/** Tamanho (px) e abertura (rad) das asas da ponta aberta. */
const ASA_PX = 6;
const ABERTURA = 0.55;
/** Raio (px) do clique na alça. */
const TOL_PX = 8;
/** Afastamento (px) da alça em relação à porta, para fora da peça. */
const AFASTA_PX = 14;
/** Fração para o deslocamento quando a porta coincide com a origem da peça (sem direção radial). */
const DIAGONAL = Math.SQRT1_2;
/** Raio (px) em volta de uma saída compatível em que soltar já liga. */
const SOLTAR_PX = 12;
/** Distância (m) do arrasto que já vale como destino do primeiro trecho; abaixo disso o gesto é um clique. */
const ARRASTO_MIN_M = 0.08;

const anel = (c: Vec2, r: number): Vec2[] => Array.from({ length: 16 }, (_, k) => ({ x: c.x + r * Math.cos((2 * Math.PI * k) / 16), y: c.y + r * Math.sin((2 * Math.PI * k) / 16) }));

/** Porta livre com a posição da alça "+" na planta. */
export interface AlcaDeLigacao {
  aberta: LigacaoAberta;
  /** Ponto da porta (m, planta). */
  porta: Vec2;
  /** Ponto desenhado e clicável da alça (m, planta). */
  at: Vec2;
}

/** Pontos livres de tubo/eletroduto do componente único `selecao`; na luminária de teto, os da caixa dela. */
export function ligacoesComAlca(p: Project, selecao: readonly Id[], levelId: Id): LigacaoAberta[] {
  const sel = selecao.length === 1 ? selecao[0] : undefined;
  const id = sel === undefined ? undefined : donoDasSaidas(p, sel);
  const c = id === undefined ? undefined : p.elements[id];
  if (!isComponent(c) || c.levelId !== levelId) return [];
  const fam = p.componentFamilies?.[c.familyId];
  // Trecho de tubo/eletroduto tem os pegadores das pontas e do meio; a alça de ligação é para as outras peças.
  if (fam !== undefined && ehFamiliaDeTrechoDeTubo(fam)) return [];
  return ligacoesAbertas(p).filter((l) => l.componentId === id && DOMINIOS_DE_TUBO.has(l.lig.dominio) && !saiPelaFaceDeCima(p, c, l.lig));
}

const posicao = (l: LigacaoAberta): Vec2 => ({ x: l.lig.posicaoMundo[0], y: l.lig.posicaoMundo[1] });

/** Posição da alça: a porta empurrada para fora da origem da peça, para a ponta ficar longe do corpo. */
export function posicaoDaAlca(porta: Vec2, origemDaPeca: Vec2, mpp: number): Vec2 {
  const dx = porta.x - origemDaPeca.x;
  const dy = porta.y - origemDaPeca.y;
  const h = Math.hypot(dx, dy);
  const ux = h > 1e-9 ? dx / h : DIAGONAL;
  const uy = h > 1e-9 ? dy / h : DIAGONAL;
  return { x: porta.x + ux * AFASTA_PX * mpp, y: porta.y + uy * AFASTA_PX * mpp };
}

/** Alças das portas livres da peça selecionada, apontando para onde o tubo sai e sem se sobrepor. */
export function alcasDeLigacao(p: Project, selecao: readonly Id[], levelId: Id, mpp: number): AlcaDeLigacao[] {
  const abertas = ligacoesComAlca(p, selecao, levelId);
  const dono = abertas[0] ? p.elements[abertas[0].componentId] : undefined;
  if (!isComponent(dono)) return [];
  const pontos = abertas.map((l) => {
    const [dx, dy] = l.lig.direcaoMundo;
    const h = Math.hypot(dx, dy);
    const porta = posicao(l);
    // Sem direção em planta (topo ou base): sai do centro da peça para fora.
    const rx = porta.x - dono.x;
    const ry = porta.y - dono.y;
    const r = Math.hypot(rx, ry);
    const [ux, uy] = h > 0.5 ? [dx / h, dy / h] : r > 1e-9 ? [rx / r, ry / r] : [DIAGONAL, DIAGONAL];
    return { x: porta.x / mpp, y: porta.y / mpp, dx: ux, dy: uy };
  });
  return distribuirAlcas(pontos).map((q, i) => ({ aberta: abertas[i]!, porta: posicao(abertas[i]!), at: { x: q.x * mpp, y: q.y * mpp } }));
}

/** Alça sob `at` (planta), dentro do raio de clique, entre os pontos livres do selecionado. */
export function alcaDeLigacaoEm(p: Project, selecao: readonly Id[], levelId: Id, at: Vec2, mpp: number): LigacaoAberta | null {
  const tol = TOL_PX * mpp;
  let melhor: LigacaoAberta | null = null;
  let dMin = Infinity;
  for (const alca of alcasDeLigacao(p, selecao, levelId, mpp)) {
    const d = Math.hypot(alca.at.x - at.x, alca.at.y - at.y);
    if (d <= tol && d < dMin) {
      dMin = d;
      melhor = alca.aberta;
    }
  }
  return melhor;
}

/** Pontos livres de tubulação do componente selecionado (vazio se a seleção não é um único componente que não seja trecho de tubo). */
export function ligacoesLivresDoSelecionado(env: ToolEnv): LigacaoAberta[] {
  if (env.areaPlanId?.() != null) return [];
  return ligacoesComAlca(env.project(), env.selection(), env.levelId());
}

/** Alças das portas livres da peça selecionada, já com a posição desenhada. */
export function alcasDeLigacaoDoSelecionado(env: ToolEnv): AlcaDeLigacao[] {
  if (env.areaPlanId?.() != null) return [];
  return alcasDeLigacao(env.project(), env.selection(), env.levelId(), env.metersPerPixel());
}

const rotuloDaPorta = (l: LigacaoAberta): string => `Puxar: ${l.lig.nome}${dnDaPortaTexto(l.lig)}`;

/** Arrasto solto sobre a saída compatível de outra peça: liga as duas, com o caminho da ferramenta Ligar. */
function ligarAoSoltar(env: ToolEnv, origem: LigacaoAberta, at: Vec2): boolean {
  const p = env.project();
  const tol = SOLTAR_PX * env.metersPerPixel();
  let alvo: LigacaoAberta | null = null;
  let menor = tol;
  for (const l of alvosDaPuxada(p, { componentId: origem.componentId, dominio: origem.lig.dominio })) {
    const c = p.elements[l.componentId];
    const d = Math.hypot(l.lig.posicaoMundo[0] - at.x, l.lig.posicaoMundo[1] - at.y);
    if (d <= menor && isComponent(c) && c.levelId === env.levelId()) {
      menor = d;
      alvo = l;
    }
  }
  const sob = componentAt(p, env.levelId(), at, env.metersPerPixel());
  if (sob) alvo = alvoNaPeca(p, sob, origem) ?? alvo;
  if (!alvo) return false;
  const pontas = extremosDaPuxada(p, origem, alvo);
  const familiaId = origem.lig.dominio === 'eletroduto' ? opcoesEletroduto.familiaId : undefined;
  const alternativas = planejarLigacao(p, pontas.origem, { tipo: 'porta', alvo: pontas.alvo }, { lang: langOf(env), ...(familiaId ? { familiaId } : {}) });
  const plano = comQuedaPrimeiro(p, pontas.origem, pontas.alvo, embutidasPrimeiro(p, pontas.origem, alternativas))[0];
  if (!plano) return false;
  const res = aplicarPlanoTrecho(env, plano, 'Ligar pontos');
  if (!res.ok) env.say(res.motivo);
  else if (sobeContraOFluxo(p, pontas.origem, pontas.alvo, plano)) env.say(translate(langOf(env), 'tl_saida_sobe'));
  return true;
}

/** Alça sob `at` entre os pontos livres do selecionado (a mais perto dentro do raio da alça), ou null. */
export const alcaDeLigacao: GripProvider = (env, at) => {
  const mpp = env.metersPerPixel();
  const tol = TOL_PX * mpp;
  let alvo: AlcaDeLigacao | null = null;
  let melhor = Infinity;
  for (const alca of alcasDeLigacaoDoSelecionado(env)) {
    const d = Math.hypot(alca.at.x - at.x, alca.at.y - at.y);
    if (d <= tol && d < melhor) {
      melhor = d;
      alvo = alca;
    }
  }
  if (!alvo) return null;
  const alca = alvo;
  const centro = alca.at;
  const [dx, dy] = alca.aberta.lig.direcaoMundo;
  const h = Math.hypot(dx, dy);
  const hover: PreviewItem[] = [
    { kind: 'polygon', ring: anel(centro, DESENHO_PX * 1.6 * mpp) },
    { kind: 'point', at: alca.porta },
    { kind: 'line', a: alca.porta, b: centro, dashed: true },
    ...(h > 0.5 ? [{ kind: 'line' as const, a: centro, b: { x: centro.x + (dx / h) * 24 * mpp, y: centro.y + (dy / h) * 24 * mpp }, halo: true }] : []),
    { kind: 'label', at: centro, text: rotuloDaPorta(alca.aberta) },
  ];
  const hold: GripHold = {
    at: centro,
    keepsFocus: true,
    hoverItems: hover,
    drag: (p) => [
      { kind: 'line', a: centro, b: p.raw, dashed: true },
      { kind: 'label', at: p.raw, text: rotuloDaPorta(alca.aberta) },
    ],
    release: (p) => {
      const longe = Math.hypot(p.raw.x - centro.x, p.raw.y - centro.y) > ARRASTO_MIN_M;
      const componentId = alca.aberta.componentId;
      const ligacaoId = alca.aberta.lig.id;
      if (longe && ligarAoSoltar(env, alca.aberta, p.raw)) return;
      if (env.iniciarTuboDaLigacao) {
        env.iniciarTuboDaLigacao(componentId, ligacaoId, longe ? p : undefined);
        return;
      }
      // Contrato antigo: a alça informa a origem já resolvida (DN, cota e sistema da porta).
      if (env.iniciarTracadoEm) {
        const o = origemDaLigacao(env.project(), componentId, ligacaoId);
        if ('erro' in o) {
          env.say(o.erro);
          return;
        }
        env.iniciarTracadoEm(o);
        return;
      }
      env.say(translate(langOf(env), 'tl_msg_mep_porta_sem_tracado'));
    },
  };
  return hold;
};

/** Alças desenhadas na planta: círculo vazado na saída, linha fina de ponta aberta; saída ocupada vira um ponto. */
export function previaDasAlcasDeLigacao(env: ToolEnv): PreviewItem[] {
  const mpp = env.metersPerPixel();
  const itens: PreviewItem[] = [];
  const alcas = alcasDeLigacaoDoSelecionado(env);
  for (const { porta, at } of alcas) {
    const a = Math.atan2(at.y - porta.y, at.x - porta.x);
    const asa = (giro: number): Vec2 => ({ x: at.x + ASA_PX * mpp * Math.cos(a + giro), y: at.y + ASA_PX * mpp * Math.sin(a + giro) });
    itens.push(
      { kind: 'polygon', ring: anel(porta, DESENHO_PX * 0.7 * mpp) },
      { kind: 'line', a: porta, b: at },
      { kind: 'line', a: at, b: asa(Math.PI - ABERTURA) },
      { kind: 'line', a: at, b: asa(Math.PI + ABERTURA) },
    );
  }
  const sel = env.selection();
  if (sel.length === 1 && env.areaPlanId?.() == null) {
    const dono = env.project().elements[donoDasSaidas(env.project(), sel[0]!)];
    if (isComponent(dono) && dono.levelId === env.levelId()) {
      for (const s of saidasDaPeca(env.project(), sel[0]!)) if (s.ocupada) itens.push({ kind: 'polygon', ring: anel({ x: s.pos[0], y: s.pos[1] }, mpp * 1.5), tone: 'covered' });
    }
  }
  return itens;
}

let registrada = false;

/** Liga as alças de ligação à ferramenta de seleção (uma vez só; `selectTool` chama ao carregar). */
export function registrarAlcasDeLigacao(): void {
  if (registrada) return;
  registrada = true;
  registrarAlcasDeElemento(alcaDeLigacao, previaDasAlcasDeLigacao);
}
