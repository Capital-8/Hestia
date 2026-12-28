import { conferirDentroDaConstrucao, ehLuminariaDeTeto } from '@hestia/engine';
import { isComponent, type Id, type Project } from '@hestia/model';
import type { AlternativaLigacao, DestinoLigacao } from './ligarRota.ts';
import { dnDaPortaNoMundo, ligacoesAbertas, type LigacaoAberta } from './tuboApoio.ts';

/*
 * Luminária de teto na ferramenta Ligar: quem recebe os eletrodutos é a CAIXA em que ela mora (`caixaId`), que tem várias saídas e
 * fica dentro da laje. Clicar na luminária vale como clicar na caixa: a saída livre voltada para a outra ponta é escolhida sozinha.
 */

/**
 * Caixa que recebe os eletrodutos quando a pessoa aponta `id`: a caixa da luminária de teto, ou a própria caixa quando uma luminária
 * de teto mora nela (em planta as duas ficam uma sobre a outra). `null` nos demais casos.
 */
export function caixaDaLuminaria(p: Project, id: Id | null | undefined): Id | null {
  const c = id ? p.elements[id] : undefined;
  if (!isComponent(c)) return null;
  if (c.caixaId !== undefined) return ehLuminariaDeTeto(p, c) && isComponent(p.elements[c.caixaId]) ? c.caixaId : null;
  return caixasDeLuminaria(p).has(c.id) ? c.id : null;
}

const CAIXAS = new WeakMap<Project, Set<Id>>();

/** Caixas em que mora ao menos uma luminária de teto (guardado por projeto: o cursor consulta a cada movimento). */
function caixasDeLuminaria(p: Project): Set<Id> {
  let caixas = CAIXAS.get(p);
  if (!caixas) {
    caixas = new Set();
    for (const e of Object.values(p.elements)) if (isComponent(e) && e.caixaId !== undefined && ehLuminariaDeTeto(p, e)) caixas.add(e.caixaId);
    CAIXAS.set(p, caixas);
  }
  return caixas;
}

/** Saídas de eletroduto ainda livres da caixa. */
export function saidasLivresDaCaixa(p: Project, caixaId: Id): LigacaoAberta[] {
  return ligacoesAbertas(p).filter((l) => l.componentId === caixaId && l.lig.dominio === 'eletroduto');
}

/**
 * Saída livre da caixa mais voltada para `alvo` (planta). Com o alvo na mesma cota, as laterais vencem a de cima, que fica como
 * último recurso. Sem alvo, a primeira lateral livre. `null` quando a caixa está cheia.
 */
export function saidaVoltadaPara(p: Project, caixaId: Id, alvo: readonly number[] | null): LigacaoAberta | null {
  let melhor: LigacaoAberta | null = null;
  let nota = -Infinity;
  for (const l of saidasLivresDaCaixa(p, caixaId)) {
    const [dx, dy, dz] = l.lig.direcaoMundo;
    const vx = (alvo?.[0] ?? l.lig.posicaoMundo[0]) - l.lig.posicaoMundo[0];
    const vy = (alvo?.[1] ?? l.lig.posicaoMundo[1]) - l.lig.posicaoMundo[1];
    const d = Math.hypot(vx, vy);
    const n = Math.abs(dz) > 0.7 ? -2 : d > 1e-6 ? (dx * vx + dy * vy) / d : 0;
    if (n > nota + 1e-9) {
      nota = n;
      melhor = l;
    }
  }
  return melhor;
}

/** Distância (m) do cursor a uma saída lateral da caixa que já vale como escolha da pessoa. */
const PEGA_SAIDA_M = 0.02;

export interface PortaNaCaixa {
  porta: LigacaoAberta | null;
  /** Caixa da luminária apontada, quando a saída foi escolhida pelo programa; `null` quando a porta é a apontada pela pessoa. */
  caixaId: Id | null;
}

export interface AlvoApontado {
  at: { x: number; y: number };
  /** Peça sob o cursor na planta. */
  sob: Id | null | undefined;
  /** Porta mais próxima do cursor, sem olhar a caixa. */
  direta: LigacaoAberta | null;
  excluirCompId?: Id | undefined;
  origem: LigacaoAberta | null;
}

/** Porta que o clique pega: na luminária de teto, a saída livre da caixa voltada para a outra ponta; nas demais peças, a apontada. */
export function portaPelaCaixa(p: Project, { at, sob, direta, excluirCompId, origem }: AlvoApontado): PortaNaCaixa {
  const apontada: PortaNaCaixa = { porta: direta, caixaId: null };
  if (origem && origem.lig.dominio !== 'eletroduto') return apontada;
  const daDireta = caixaDaLuminaria(p, direta?.componentId);
  if (direta && daDireta === null) return apontada;
  const caixaId = daDireta ?? caixaDaLuminaria(p, sob);
  if (caixaId === null) return apontada;
  if (caixaId === excluirCompId) return { porta: null, caixaId: null };
  // Zoom bem perto, com o cursor em cima de uma saída lateral da caixa: vale a escolhida pela pessoa.
  if (direta?.componentId === caixaId) {
    const [x, y] = direta.lig.posicaoMundo;
    if (Math.abs(direta.lig.direcaoMundo[2]) < 0.7 && Math.hypot(x - at.x, y - at.y) <= PEGA_SAIDA_M) return apontada;
  }
  const saida = saidaVoltadaPara(p, caixaId, origem?.lig.posicaoMundo ?? null);
  return saida ? { porta: saida, caixaId } : apontada;
}

/** Alça "+" do 3D: a da luminária parte da caixa dela; a de uma saída da própria caixa é a escolhida. */
export function origemPelaAlca(p: Project, aberta: LigacaoAberta): PortaNaCaixa {
  const caixaId = caixaDaLuminaria(p, aberta.componentId);
  if (caixaId === null || caixaId === aberta.componentId || aberta.lig.dominio !== 'eletroduto') return { porta: aberta, caixaId: null };
  const saida = saidaVoltadaPara(p, caixaId, null);
  return saida ? { porta: saida, caixaId } : { porta: aberta, caixaId: null };
}

export function pontoDoDestino(d: DestinoLigacao): readonly number[] {
  return d.tipo === 'porta' ? d.alvo.lig.posicaoMundo : d.tipo === 'meio' ? d.meio.xyz : [d.at.x, d.at.y];
}

/** Caminhos de eletroduto que ficam dentro de laje e paredes vêm antes dos que saem delas; a ordem dentro de cada grupo não muda. */
export function embutidasPrimeiro(p: Project, origem: LigacaoAberta, alternativas: AlternativaLigacao[]): AlternativaLigacao[] {
  const dono = p.elements[origem.componentId];
  if (origem.lig.dominio !== 'eletroduto' || !isComponent(dono)) return alternativas;
  const raio = dnDaPortaNoMundo(origem.lig) / 2000;
  const marcadas = alternativas.map((a) => ({ a, fora: a.bloqueado === undefined && conferirDentroDaConstrucao(p, dono.levelId, a.fantasmas, raio) !== null }));
  return [...marcadas.filter((m) => !m.fora), ...marcadas.filter((m) => m.fora)].map((m) => m.a);
}
