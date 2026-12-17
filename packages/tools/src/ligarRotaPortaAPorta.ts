import { planejarCaminhoEmbutido, type RotaDoTubo } from '@hestia/engine';
import { isComponent, type Project } from '@hestia/model';
import { caimentoDaRota } from './ligarRotaCaimento.ts';
import { cadeiaPelaLaje, cadeiasDoPlanejador, contextoDoTubo, verificarRotaComCaixas } from './ligarRotaTubo.ts';
import { temConexoes, type LigacaoAberta } from './tuboApoio.ts';
import { eixoDaDirecao, eixoOposto, EIXOS, enumerarCaminhosOrtogonais, ordenarCaminhosOrtogonais, planejarCaminhoNaBase, type Eixo } from './tuboCaminho.ts';
import { extremosDoTubo, type PontoTubo } from './tuboGeometria.ts';
import { recuosDoJoelho } from './tuboPrumada.ts';
import { conferirCadeia, verificarTraco, type EntradaRota, type PlanoCadeia, type Verificacao } from './tuboRota.ts';

/*
 * Ligação porta a porta da ferramenta Ligar (ficha M12): candidatos de caminho entre duas portas. Quem decide o caminho é o tipo do
 * tubo (planejador por tipo de tubo em `ligarRotaTubo.ts`); o traçado solto em eixos fica como alternativa.
 */

const MARGEM_JOELHOS = 0.02;
const DESVIO_PADRAO = 0.1;

/** Cadeias conferidas que vieram do planejador por tipo de tubo (a ordenação as põe na frente). */
export const CADEIAS_DO_TUBO = new WeakSet<Verificacao>();

export const ehTuboDeProjeto = (p: Project, c: { familyId: string } & Parameters<typeof extremosDoTubo>[1]): boolean => {
  const cat = p.componentFamilies?.[c.familyId]?.categoria;
  return (cat === 'tubulacao' || cat === 'eletroduto') && extremosDoTubo(p, c) !== null;
};

export const chaveRota = (pts: readonly PontoTubo[]): string =>
  pts.map((q) => `${Math.round(q.xyz[0] * 1000)},${Math.round(q.xyz[1] * 1000)},${Math.round(q.xyz[2] * 1000)}`).join('|');

/** Alguma porta da ligação aponta fora dos eixos do mundo (parede em ângulo que não é múltiplo de 90°). */
function portaObliqua(a: PontoTubo, b: PontoTubo): boolean {
  const obliqua = (d: readonly number[] | undefined): boolean => d !== undefined && eixoDaDirecao(d as [number, number, number]) === null;
  return obliqua(a.direcao) || obliqua(b.direcao);
}

function saidasEChegadas(p: Project, a: PontoTubo, b: PontoTubo, orig: LigacaoAberta, dest: LigacaoAberta | null, famTuboId: string): { saidas: readonly Eixo[] | null; chegadas: readonly Eixo[] | null } {
  const eixoA = eixoDaDirecao(orig.lig.direcaoMundo);
  const cO = p.elements[orig.componentId];
  const ehTuboO = isComponent(cO) && cO.familyId === famTuboId && ehTuboDeProjeto(p, cO);
  const saidas = a.direcao ? (eixoA ? [eixoA] : null) : ehTuboO && eixoA ? EIXOS.filter((e) => e !== eixoOposto(eixoA)) : null;
  let chegadas: readonly Eixo[] | null = null;
  if (dest) {
    const eixoB = eixoDaDirecao(dest.lig.direcaoMundo);
    const cD = p.elements[dest.componentId];
    const ehTuboD = isComponent(cD) && cD.familyId === famTuboId && ehTuboDeProjeto(p, cD);
    if (b.direcao) chegadas = eixoB ? [eixoOposto(eixoB)] : null;
    else if (ehTuboD && eixoB) chegadas = EIXOS.filter((e) => e !== eixoB);
  }
  return { saidas, chegadas };
}

export function candidatosPortaAPorta(p: Project, e: EntradaRota, a: PontoTubo, b: PontoTubo, orig: LigacaoAberta, dest: LigacaoAberta, famTuboId: string): Verificacao[] {
  const { saidas, chegadas } = saidasEChegadas(p, a, b, orig, dest, famTuboId);
  const regras = e.regras;
  const [r0, r1] = regras ? recuosDoJoelho(p, regras, e.dn, [0, 0, 0], [1, 0, 0], [1, 1, 0]) : [0, 0];
  const recuo = Math.max(r0, r1);
  const minimo = recuo > 0 ? 2 * recuo + MARGEM_JOELHOS : 0.05;
  // O desvio em U/Z também é um trecho entre dois joelhos: nunca menor que o mínimo (em bitola pequena 3×recuo fica abaixo).
  const desvio = recuo > 0 ? Math.max(3 * recuo, minimo) : DESVIO_PADRAO;
  const cadeias: PlanoCadeia[] = [];
  const vistos = new Set<string>();
  const adicionarPts = (pts: PontoTubo[]): void => {
    const k = chaveRota(pts);
    if (vistos.has(k)) return;
    vistos.add(k);
    cadeias.push({ pts, dns: pts.slice(1).map(() => e.dn) });
  };
  const { flexivel, raioM, usaPlanejador } = contextoDoTubo(p, e);
  // O tubo flexível faz o canto num arco: o trecho entre dois cantos precisa caber as duas tangentes.
  const minimoFlex = 2 * raioM + 0.01;
  const doDominioEletroduto = e.respeitaEntradas && e.embutido !== false && e.ctx.pontas.inicio.dominio === 'eletroduto';
  const doTubo = new Set<PlanoCadeia>();
  // Quem decide o caminho é o TIPO do tubo (rígido × flexível), igual para qualquer par de pontas (ver `ligarRotaTubo.ts`).
  const comCaixas = new Map<PlanoCadeia, RotaDoTubo>();
  const adicionarDoTubo = (planos: readonly PlanoCadeia[]): void => {
    for (const plano of planos) {
      const k = chaveRota(plano.pts);
      if (vistos.has(k)) continue;
      vistos.add(k);
      cadeias.push(plano);
      doTubo.add(plano);
    }
  };
  if (usaPlanejador) {
    const doPlanejador = cadeiasDoPlanejador(p, e, a, b, { flexivel, raioM, usaPlanejador });
    for (const { plano, rota } of doPlanejador) if (rota.caixas && rota.caixas.length > 0) comCaixas.set(plano, rota);
    adicionarDoTubo(doPlanejador.map((x) => x.plano));
  }
  // Mesma parede: a opção padrão é seguir embutido dentro da espessura (ficha fix-embutido), com a direção das portas.
  if (doDominioEletroduto && !flexivel) {
    const embutido = planejarCaminhoEmbutido(p, e.levelId, a, b, { flexivel: false });
    if (embutido && embutido.pontos.length >= 2) {
      adicionarPts(embutido.pontos.map((q): PontoTubo => ({ xyz: [q[0], q[1], q[2]], alvo: null })));
    }
  }
  const adicionarEmAr = (): void => {
    const minimoAr = flexivel ? Math.max(minimo, minimoFlex) : minimo;
    const desvioAr = flexivel ? Math.max(desvio, minimoFlex) : desvio;
    // Porta oblíqua (parede em outro ângulo): o trecho sai e chega alinhado à direção da própria porta. Os eixos do mundo não servem
    // (o encaixe recusa a rede: "ligações precisam apontar uma para a outra"), então a busca gira para a base da porta.
    if (portaObliqua(a, b)) {
      for (const modo of ['subir_primeiro', 'andar_primeiro'] as const) {
        const c = planejarCaminhoNaBase(a.xyz, b.xyz, a.direcao ?? null, b.direcao ?? null, modo, minimoAr, desvioAr);
        if (c) adicionarPts([a, ...c.intermediarios.map((q): PontoTubo => ({ xyz: [q[0], q[1], q[2]], alvo: null })), b]);
      }
      return;
    }
    // A busca dos caminhos é a mesma para os dois modos: enumera uma vez e só reordena.
    const todos = enumerarCaminhosOrtogonais(a.xyz, b.xyz, saidas, chegadas, minimoAr, desvioAr);
    for (const modo of ['subir_primeiro', 'andar_primeiro'] as const) {
      for (const c of ordenarCaminhosOrtogonais(todos, modo, 12)) {
        adicionarPts([a, ...c.intermediarios.map((q): PontoTubo => ({ xyz: [q[0], q[1], q[2]], alvo: null })), b]);
      }
    }
  };
  // O flexível só desce ao traçado solto pelo ar quando o planejador por tipo de tubo não achou nenhuma rota viável.
  if (!flexivel) adicionarEmAr();
  const viaveis: Verificacao[] = [];
  let primeiroErro: Verificacao | null = null;
  const conferirLista = (lista: readonly PlanoCadeia[]): void => {
    // Com declividade, a rota ortogonal (que respeita a direção das portas) ganha a cota do caimento a partir da origem.
    for (const c0 of lista) {
      if (viaveis.length >= 6) break;
      const rotaCaixas = comCaixas.get(c0);
      if (rotaCaixas) {
        // Mudança de direção sem curva no tipo: caixa de passagem de ângulo no vértice (o tubo chega reto e sai reto).
        const vc = verificarRotaComCaixas(e, a, b, rotaCaixas, Boolean(regras && temConexoes(p, regras)));
        if (vc) { viaveis.push(vc); CADEIAS_DO_TUBO.add(vc); }
        continue;
      }
      const c = e.declividade === 0 ? c0 : { ...c0, pts: caimentoDaRota(c0.pts, e.declividade) };
      const v = conferirCadeia(e, c, [], Boolean(regras && temConexoes(p, regras)));
      if (!v.bloqueio) {
        viaveis.push(v);
        if (doTubo.has(c0)) CADEIAS_DO_TUBO.add(v);
      } else primeiroErro ??= v;
    }
  };
  if (flexivel) {
    conferirLista(cadeias);
    if (viaveis.length === 0) {
      const antes = cadeias.length;
      // Sem parede que leve o caminho (luminária no meio do ambiente): por dentro da laje, que o flexível percorre de ponta a ponta.
      const laje = doDominioEletroduto ? cadeiaPelaLaje(p, e, a, b, orig, dest) : null;
      if (laje) adicionarDoTubo([laje]);
      adicionarEmAr();
      conferirLista(cadeias.slice(antes));
    }
  } else {
    if (cadeias.length === 0) return [verificarTraco({ ...e, respeitaEntradas: true }, a, b, [])];
    conferirLista(cadeias);
  }
  return viaveis.length > 0 ? viaveis : [primeiroErro ?? verificarTraco(e, a, b, [])];
}

