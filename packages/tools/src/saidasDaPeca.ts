import { lajeAcima, ligacoesDoComponenteNoMundo, resolverComponente } from '@hestia/engine';
import { isComponent, levelElevation, type Component, type DominioLigacao, type Id, type Project } from '@hestia/model';
import { t as translate, type Lang } from './i18n.ts';
import { caixaDaLuminaria, saidaVoltadaPara } from './ligarCaixaLuminaria.ts';
import { dnDaPortaNoMundo, ehFamiliaDeTrechoDeTubo, ligacoesAbertas, type LigacaoAberta } from './tuboApoio.ts';
import { DOMINIOS_DE_TUBO } from './tuboOrigem.ts';

/*
 * Saídas de elétrica e hidráulica da peça selecionada, comuns à planta e ao 3D: a lista (a luminária de teto mostra as da caixa dela),
 * o desenho das alças em pixels de tela (sem sobreposição) e os alvos compatíveis enquanto se puxa uma delas.
 */

export interface SaidaDaPeca {
  componentId: Id;
  ligacaoId: string;
  dominio: DominioLigacao;
  /** Posição (m), z absoluto. */
  pos: [number, number, number];
  dir: [number, number, number];
  dn: number;
  ocupada: boolean;
}

/** Peça que recebe os tubos quando a pessoa aponta `id`: a caixa da luminária de teto, ou a própria peça. */
export function donoDasSaidas(p: Project, id: Id): Id {
  return caixaDaLuminaria(p, id) ?? id;
}

/** Saída de cima numa peça embutida na laje: o tubo sairia pela face de cima, então não é oferecida. */
export function saiPelaFaceDeCima(p: Project, c: Component, lig: { direcaoMundo: readonly number[]; posicaoMundo: readonly number[] }): boolean {
  if (lig.direcaoMundo[2]! <= 0.7) return false;
  const [x, y, z] = lig.posicaoMundo;
  const za = z! + levelElevation(p, c.levelId);
  const laje = lajeAcima(p, { x: x!, y: y! }, za - 0.2);
  return laje !== null && za >= laje.fundo - 0.02;
}

const SAIDAS = new WeakMap<Project, Map<Id, SaidaDaPeca[]>>();

/** Todas as saídas (livres e ocupadas) da peça selecionada; vazio para trecho de tubo, que tem os pegadores próprios. */
export function saidasDaPeca(p: Project, selecionada: Id): SaidaDaPeca[] {
  let mapa = SAIDAS.get(p);
  if (!mapa) SAIDAS.set(p, (mapa = new Map()));
  let lista = mapa.get(selecionada);
  if (lista) return lista;
  lista = [];
  const c = p.elements[donoDasSaidas(p, selecionada)];
  const fam = isComponent(c) ? p.componentFamilies?.[c.familyId] : undefined;
  if (isComponent(c) && fam?.ligacoes?.length && !ehFamiliaDeTrechoDeTubo(fam)) {
    const elev = levelElevation(p, c.levelId);
    for (const l of ligacoesDoComponenteNoMundo(resolverComponente(p, c), c)) {
      if (!DOMINIOS_DE_TUBO.has(l.dominio) || saiPelaFaceDeCima(p, c, l)) continue;
      const [x, y, z] = l.posicaoMundo;
      const [dx, dy, dz] = l.direcaoMundo;
      lista.push({ componentId: c.id, ligacaoId: l.id, dominio: l.dominio, pos: [x, y, z + elev], dir: [dx, dy, dz], dn: Math.round(dnDaPortaNoMundo(l)), ocupada: c.ligacoes?.[l.id] !== undefined });
    }
  }
  mapa.set(selecionada, lista);
  return lista;
}

/** "Esgoto DN 100". */
export function rotuloDaSaida(dominio: DominioLigacao, dn: number, lang: Lang): string {
  const nome = translate(lang, `tl_saida_${dominio}` as Parameters<typeof translate>[1]);
  return dn > 0 ? `${nome} DN ${dn}` : nome;
}

/** Comprimento (px) da alça e distância mínima (px) entre as pontas vizinhas. */
export const COMPRIMENTO_ALCA_PX = 30;
export const SEPARACAO_ALCAS_PX = 18;

export interface PontoNaTela {
  x: number;
  y: number;
  /** Direção unitária da saída na tela; (0, 0) quando ela aponta para o observador. */
  dx: number;
  dy: number;
}

/**
 * Pontas das alças em pixels: cada uma sai na direção da saída. Quando duas cairiam uma sobre a outra (caixa de 10 cm),
 * elas são redistribuídas em leque em volta do centro, mantendo a ordem dos ângulos.
 */
export function distribuirAlcas(pontos: readonly PontoNaTela[]): { x: number; y: number }[] {
  const n = pontos.length;
  if (n === 0) return [];
  const cx = pontos.reduce((s, q) => s + q.x, 0) / n;
  const cy = pontos.reduce((s, q) => s + q.y, 0) / n;
  const pontas = pontos.map((q) => {
    let ux = q.dx;
    let uy = q.dy;
    if (Math.hypot(ux, uy) < 0.5) {
      const h = Math.hypot(q.x - cx, q.y - cy);
      [ux, uy] = h > 0.5 ? [(q.x - cx) / h, (q.y - cy) / h] : [Math.SQRT1_2, -Math.SQRT1_2];
    }
    return { x: q.x + ux * COMPRIMENTO_ALCA_PX, y: q.y + uy * COMPRIMENTO_ALCA_PX };
  });
  const juntas = pontas.some((a, i) => pontas.some((b, j) => j > i && Math.hypot(a.x - b.x, a.y - b.y) < SEPARACAO_ALCAS_PX));
  if (!juntas) return pontas;
  const alcance = Math.max(...pontos.map((q) => Math.hypot(q.x - cx, q.y - cy)));
  const r = Math.max(alcance + COMPRIMENTO_ALCA_PX, (n * SEPARACAO_ALCAS_PX * 1.1) / (2 * Math.PI));
  const folga = 2 * Math.asin(Math.min(1, (SEPARACAO_ALCAS_PX * 1.02) / (2 * r)));
  const ordem = pontas.map((q, i) => ({ i, a: Math.atan2(q.y - cy, q.x - cx) })).sort((a, b) => a.a - b.a || a.i - b.i);
  const ang = ordem.map((o) => o.a);
  for (let k = 1; k < n; k++) ang[k] = Math.max(ang[k]!, ang[k - 1]! + folga);
  const desvio = ang.reduce((s, a, k) => s + a - ordem[k]!.a, 0) / n;
  const cheio = ang[n - 1]! - ang[0]! > 2 * Math.PI - folga;
  ordem.forEach((o, k) => {
    const a = cheio ? ordem[0]!.a + (2 * Math.PI * k) / n : ang[k]! - desvio;
    pontas[o.i] = { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
  });
  return pontas;
}

const PEGA_PONTA_PX = 10;
const PEGA_HASTE_PX = 7;
export const PEGA_SAIDA_PX = 20;

function distanciaAoSegmento(pt: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 < 1e-9 ? 0 : Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / l2));
  return Math.hypot(pt.x - a.x - dx * t, pt.y - a.y - dy * t);
}

/** Índice da alça sob `pt` (px): primeiro a ponta, depois a haste e, por último, o círculo da saída; -1 fora de todas. */
export function pegarAlca(alcas: readonly { porta: { x: number; y: number }; ponta: { x: number; y: number } }[], pt: { x: number; y: number }): number {
  const medidas: [(a: (typeof alcas)[number]) => number, number][] = [
    [(a) => Math.hypot(pt.x - a.ponta.x, pt.y - a.ponta.y), PEGA_PONTA_PX],
    [(a) => distanciaAoSegmento(pt, a.porta, a.ponta), PEGA_HASTE_PX],
    [(a) => Math.hypot(pt.x - a.porta.x, pt.y - a.porta.y), PEGA_SAIDA_PX],
  ];
  for (const [medir, tol] of medidas) {
    let melhor = -1;
    let menor = tol;
    alcas.forEach((a, i) => {
      const d = medir(a);
      if (d <= menor) {
        menor = d;
        melhor = i;
      }
    });
    if (melhor >= 0) return melhor;
  }
  return -1;
}

const ALVOS = new WeakMap<Project, Map<string, LigacaoAberta[]>>();

/** Saídas livres das OUTRAS peças que aceitam o que sai de `origem` (luminária com caixa cede a vez à caixa). */
export function alvosDaPuxada(p: Project, origem: { componentId: Id; dominio: string }): LigacaoAberta[] {
  let mapa = ALVOS.get(p);
  if (!mapa) ALVOS.set(p, (mapa = new Map()));
  const chave = `${origem.componentId}|${origem.dominio}`;
  let lista = mapa.get(chave);
  if (!lista) {
    lista = ligacoesAbertas(p).filter((l) => {
      const c = p.elements[l.componentId];
      return l.lig.dominio === origem.dominio && l.componentId !== origem.componentId && donoDasSaidas(p, l.componentId) === l.componentId && isComponent(c) && !saiPelaFaceDeCima(p, c, l.lig);
    });
    mapa.set(chave, lista);
  }
  return lista;
}

/** Saída que vale ao soltar sobre a peça `sob`: na caixa (ou na luminária dela), a livre voltada para a origem. */
export function alvoNaPeca(p: Project, sob: Id, origem: LigacaoAberta): LigacaoAberta | null {
  const caixa = caixaDaLuminaria(p, sob);
  if (caixa === null || origem.lig.dominio !== 'eletroduto' || caixa === origem.componentId) return null;
  return saidaVoltadaPara(p, caixa, origem.lig.posicaoMundo);
}

/**
 * Pontas do eletroduto entre duas peças: na caixa de luminária, em cada extremo vale a saída lateral livre voltada para o outro,
 * qualquer que seja a alça puxada ou o ponto em que se soltou.
 */
export function extremosDaPuxada(p: Project, origem: LigacaoAberta, alvo: LigacaoAberta): { origem: LigacaoAberta; alvo: LigacaoAberta } {
  if (origem.lig.dominio !== 'eletroduto') return { origem, alvo };
  const voltada = (de: LigacaoAberta, para: LigacaoAberta): LigacaoAberta => {
    if (caixaDaLuminaria(p, de.componentId) !== de.componentId) return de;
    return saidaVoltadaPara(p, de.componentId, para.lig.posicaoMundo) ?? de;
  };
  const a = voltada(origem, alvo);
  return { origem: a, alvo: voltada(alvo, a) };
}
