import {
  barramentosDoQuadro,
  infoDoBarramento,
  chegadaDoQuadro,
  ehEloDePente,
  numeracaoDosFios,
  pentesDasLigacoes,
  dimensoesMontagemDoQuadro,
  ehModuloDePotencia,
  ocupacaoDosModulos,
  polosOcupados,
  PONTOS_FASE_CHEGADA,
  pontosDeConexaoDoQuadro,
  resolverFluxoDoQuadro,
  trilhosDoQuadro,
  type BarramentoQuadro,
  type Component,
  type LigacaoInternaQuadro,
  type ModuloQuadro,
  type PontoLigacaoQuadro,
  type Project,
} from '@hestia/model';
import {
  ALTURA_MODULO,
  LARGURA_POSICAO,
  type BarraEsquema,
  type Esquema,
  type FaceTerminal,
  type FioEsquema,
  type PenteEsquema,
  type ModuloEsquema,
  type SaidaEsquema,
  type TerminalEsquema,
  type TrilhoEsquema,
} from './esquemaTipos.ts';
import { caminhoArredondado, planejarRotas, type FioParaRotear } from './esquemaRotas.ts';

/*
 * Monta o desenho do quadro em faixas empilhadas (chegada, barras de cima, fileiras, barras de baixo e saídas dos
 * circuitos), com uma canaleta entre cada duas. A canaleta e os dutos crescem com a quantidade de fios.
 */

const MARGEM = 18;
/** Folga ao lado das fileiras e das barras para os nomes ("Trilho 1", "Neutro") caberem inteiros. */
const MARGEM_TRILHO = 68;
const MARGEM_BARRA = 92;
const PASSO_BARRA_MIN = 19;
const PASSO_BARRA_MAX = 30;
const PASSO_SAIDA = 26;
/** Cabe a etiqueta de destino ("ND·29") sob cada ponta. */
const PASSO_SAIDA_CURTO = 32;
/** Acima disso os fios das saídas começam recolhidos. */
const CIRCUITOS_PARA_RECOLHER = 10;
const ENTRE_PENTES = 7;
const FASES = ['faseR', 'faseS', 'faseT'];
/** Um nome só para cada fase, em todo o desenho e nos documentos. */
export const NOME_DA_FASE: Readonly<Record<string, string>> = { faseR: 'L1', faseS: 'L2', faseT: 'L3' };

interface TerminalDeFaixa extends Omit<TerminalEsquema, 'y' | 'canal'> { dy: number }

interface Faixa {
  altura: number;
  terminais: TerminalDeFaixa[];
  posicionar: (y: number, dx: number) => void;
}

function terminalDoPonto(pt: PontoLigacaoQuadro, x: number, dy: number, face: FaceTerminal, extra: Partial<TerminalDeFaixa> = {}): TerminalDeFaixa {
  return {
    id: pt.id,
    x,
    dy,
    face,
    papel: pt.papel,
    funcao: pt.funcao ?? (pt.papel === 'fase' ? 'faseR' : pt.papel),
    rotulo: pt.papel === 'fase' ? NOME_DA_FASE[pt.funcao ?? ''] ?? pt.rotulo ?? '' : pt.rotulo ?? '',
    nome: pt.nome,
    categoria: pt.categoria,
    ...(pt.moduloId !== undefined ? { moduloId: pt.moduloId } : {}),
    ...(pt.barramentoId !== undefined ? { barramentoId: pt.barramentoId } : {}),
    ...(pt.circuitoId !== undefined ? { circuitoId: pt.circuitoId } : {}),
    ...extra,
  };
}

/** Borne auxiliar do circuito (neutro e terra que seguem direto para o eletroduto), fora do corpo do módulo. */
export function ehBorneAuxiliar(pt: Pick<PontoLigacaoQuadro, 'funcaoBorne' | 'moduloId'>, tipoModulo: string | undefined): boolean {
  if (pt.moduloId === undefined) return false;
  return pt.funcaoBorne === 'neutro' || (pt.funcaoBorne === 'terra' && tipoModulo !== 'DPS');
}

export interface OpcoesDoEsquema {
  /** Desenha também os fios das saídas de um quadro cheio. */
  todosOsFios?: boolean;
}

/** Barra de uma fase de um pente: os bornes com dente e o fio que a alimenta. */
export interface BarraDePente {
  id: string;
  pente: string;
  funcao: string;
  trilho: number;
  nivel: number;
  dentes: string[];
  /** Elos (ligações) desta barra. */
  elos: LigacaoInternaQuadro[];
  alimentacao?: LigacaoInternaQuadro;
}

export function barrasDePente(
  ligacoes: readonly LigacaoInternaQuadro[],
  pontos: ReadonlyMap<string, PontoLigacaoQuadro>,
  trilhoDe: (moduloId: string) => number,
): BarraDePente[] {
  const out: BarraDePente[] = [];
  for (const pente of pentesDasLigacoes(ligacoes, pontos)) {
    let nivel = 0;
    for (const funcao of FASES) {
      const dentes = pente.bornes.filter((id) => pontos.get(id)?.funcao === funcao);
      if (dentes.length === 0) continue;
      const meus = new Set(dentes);
      const elos = ligacoes.filter((l) => l.pente === pente.id && meus.has(l.origem));
      const alimentacao = ligacoes.find((l) => {
        if (ehEloDePente(l) || (!meus.has(l.origem) && !meus.has(l.destino))) return false;
        const outro = pontos.get(meus.has(l.origem) ? l.destino : l.origem);
        return outro !== undefined && outro.funcao === funcao && outro.categoria !== 'barramento_entrada' && outro.categoria !== 'circuito';
      });
      out.push({
        id: `${pente.id}_${funcao}`, pente: pente.id, funcao, trilho: trilhoDe(pontos.get(dentes[0]!)!.moduloId!), nivel, dentes, elos,
        ...(alimentacao ? { alimentacao } : {}),
      });
      nivel += 1;
    }
  }
  return out;
}

export function montarEsquema(p: Project, c: Component, opcoes: OpcoesDoEsquema = {}): Esquema {
  const dim = dimensoesMontagemDoQuadro(p, c);
  const trilhos = trilhosDoQuadro(p, c);
  const modulos = c.modulos ?? [];
  const pontos = pontosDeConexaoDoQuadro(p, c, trilhos);
  const porId = new Map(pontos.map((x) => [x.id, x]));
  const pontosDoModulo = new Map<string, PontoLigacaoQuadro[]>();
  for (const pt of pontos) {
    if (pt.moduloId === undefined) continue;
    const lista = pontosDoModulo.get(pt.moduloId) ?? [];
    lista.push(pt);
    pontosDoModulo.set(pt.moduloId, lista);
  }
  const ligacoes = c.ligacoesQuadro ?? [];
  const comFio = new Set<string>();
  for (const l of ligacoes) { comFio.add(l.origem); comFio.add(l.destino); }
  const barras = barramentosDoQuadro(c);
  const chegada = chegadaDoQuadro(p, c);
  const ocupacao = ocupacaoDosModulos(modulos, dim);
  const combs = barrasDePente(ligacoes, porId, (id) => ocupacao.get(id)?.trilho ?? 0);
  /** Folga acima das peças de um trilho para as barras de pente. */
  const recuoDoTrilho = (numero: number): number => {
    const niveis = Math.max(0, ...combs.filter((g) => g.trilho === numero).map((g) => g.nivel + 1));
    return niveis > 0 ? 4 + niveis * ENTRE_PENTES : 0;
  };

  const posicoesNaFileira = Math.max(12, ...trilhos.map((t) => Math.round(t.comprimentoModulos)));
  const maiorBarra = Math.max(0, ...barras.map((b) => 56 + b.terminais * PASSO_BARRA_MIN + 2 * MARGEM_BARRA));
  const largura = Math.max(posicoesNaFileira * LARGURA_POSICAO + 2 * MARGEM_TRILHO, maiorBarra, 620);

  const esqModulos: ModuloEsquema[] = [];
  const esqTrilhos: TrilhoEsquema[] = [];
  const esqBarras: BarraEsquema[] = [];
  const esqSaidas: SaidaEsquema[] = [];
  const faixas: Faixa[] = [];

  // Chegada do medidor: pontas soltas.
  const chegadaEsq = { x: 0, y: 0, w: 0, h: 58, lado: chegada.lado };
  const faixaChegada = (face: FaceTerminal): Faixa => {
    const ids = [...PONTOS_FASE_CHEGADA.slice(0, chegada.fases), 'entrada_geral_neutro', 'entrada_geral_terra'];
    const w = ids.length * 48 + 24;
    const x0 = chegada.lado === 'esquerda' ? 8 : chegada.lado === 'direita' ? largura - w - 8 : Math.max(8, (largura - w) / 2);
    const terminais: TerminalDeFaixa[] = [];
    ids.forEach((id, i) => {
      const pt = porId.get(id);
      if (pt) terminais.push(terminalDoPonto(pt, x0 + 36 + i * 48, face === 'baixo' ? 44 : 14, face));
    });
    // O parafuso de terra da caixa não chega de fora: fica junto da barra de terra (sem barra, ao lado da chegada).
    const carcaca = porId.get('terra_carcaca');
    if (carcaca && !barraDaCarcaca) terminais.push(terminalDoPonto(carcaca, Math.max(14, x0 - 26), face === 'baixo' ? 44 : 14, face));
    return { altura: 58, terminais, posicionar: (y, dx) => { Object.assign(chegadaEsq, { x: x0 + dx, y, w }); } };
  };

  const barraDaCarcaca = barras.find((b) => b.funcao === 'terra');

  // Barras de neutro, terra e fase.
  const faixaBarra = (b: BarramentoQuadro, face: FaceTerminal): Faixa => {
    const passo = Math.max(PASSO_BARRA_MIN, Math.min(PASSO_BARRA_MAX, (largura - 56 - 2 * MARGEM_BARRA) / Math.max(1, b.terminais)));
    const w = 56 + b.terminais * passo;
    const x0 = Math.max(4, (largura - w) / 2);
    const terminais: TerminalDeFaixa[] = [];
    const entrada = porId.get(`bus_${b.id}_entrada`);
    const dy = face === 'cima' ? 8 : 26;
    if (entrada) terminais.push(terminalDoPonto(entrada, x0 + 16, dy, face));
    for (let t = 1; t <= b.terminais; t += 1) {
      const pt = porId.get(`bus_${b.id}_t${t}`);
      if (pt) terminais.push(terminalDoPonto(pt, x0 + 44 + (t - 0.5) * passo, dy, face));
    }
    const carcaca = porId.get('terra_carcaca');
    if (carcaca && b.id === barraDaCarcaca?.id) terminais.push(terminalDoPonto(carcaca, x0 + w + 72, dy, face));
    return {
      altura: 34,
      terminais,
      posicionar: (y, dx) => {
        const iguais = barras.filter((q) => q.funcao === b.funcao && q.origemDrId === b.origemDrId);
        esqBarras.push({
          ...(iguais.length > 1 ? { indice: iguais.findIndex((q) => q.id === b.id) + 1 } : {}),
          id: b.id, funcao: b.funcao, rotulo: (b.rotulo ?? b.nome ?? '').trim(), x: x0 + dx, y: y + (face === 'cima' ? 4 : 12), w, h: 18,
          ...(b.origemDrId !== undefined ? { dedicadaDr: b.origemDrId } : {}),
        });
      },
    };
  };

  // Bornes de um módulo: os de cima e os de baixo, igualmente espaçados na ordem real.
  const terminaisDoModulo = (m: ModuloQuadro, x: number, w: number, topo: number, altura: number): TerminalDeFaixa[] => {
    const proprios = (pontosDoModulo.get(m.id) ?? []).filter((pt) => !ehBorneAuxiliar(pt, m.tipo) && pt.categoria !== 'circuito');
    const out: TerminalDeFaixa[] = [];
    for (const lado of ['superior', 'inferior'] as const) {
      const face: FaceTerminal = lado === 'superior' ? 'cima' : 'baixo';
      const doLado = proprios.filter((pt) => (pt.lado ?? 'superior') === lado).sort((a, b) => a.posicao[0] - b.posicao[0]);
      doLado.forEach((pt, i) => out.push(terminalDoPonto(pt, x + ((i + 0.5) / doLado.length) * w, lado === 'superior' ? topo : topo + altura, face)));
    }
    return out;
  };

  // A caixa moldada vai na placa, fora dos trilhos.
  const foraDoTrilho = modulos.filter((m) => ehModuloDePotencia(m.tipo));
  const faixaForaDoTrilho = (): Faixa => {
    const itens = foraDoTrilho.map((m, i) => ({ m, x: MARGEM_TRILHO + i * 190, w: 170 }));
    const terminais = itens.flatMap(({ m, x, w }) => terminaisDoModulo(m, x, w, 6, ALTURA_MODULO + 24));
    return {
      altura: ALTURA_MODULO + 36,
      terminais,
      posicionar: (y, dx) => {
        for (const { m, x, w } of itens) esqModulos.push({ id: m.id, tipo: m.tipo, x: x + dx, y: y + 6, w, h: ALTURA_MODULO + 24, trilho: 0, slot: 0, polos: m.polos, foraDoTrilho: true });
      },
    };
  };

  const faixaTrilho = (numero: number): Faixa => {
    const trilho = trilhos[numero - 1]!;
    const comprimento = Math.round(trilho.comprimentoModulos);
    const x0 = (largura - comprimento * LARGURA_POSICAO) / 2;
    const itens = modulos
      .filter((m) => !ehModuloDePotencia(m.tipo) && ocupacao.get(m.id)?.trilho === numero)
      .map((m) => {
        const o = ocupacao.get(m.id)!;
        return { m, slot: o.slot, polos: polosOcupados(m), x: x0 + o.slot * LARGURA_POSICAO, w: Math.max(1, o.polos) * LARGURA_POSICAO };
      });
    const topo = 6 + recuoDoTrilho(numero);
    const terminais = itens.flatMap(({ m, x, w }) => terminaisDoModulo(m, x, w, topo, ALTURA_MODULO));
    return {
      altura: ALTURA_MODULO + 6 + topo,
      terminais,
      posicionar: (y, dx) => {
        esqTrilhos.push({ numero, x: x0 + dx, y: y + topo, w: comprimento * LARGURA_POSICAO, h: ALTURA_MODULO, comprimento });
        for (const { m, x, w, slot, polos } of itens) esqModulos.push({ id: m.id, tipo: m.tipo, x: x + dx, y: y + topo, w, h: ALTURA_MODULO, trilho: numero, slot, polos, foraDoTrilho: false });
      },
    };
  };

  // Saídas: os condutores soltos de cada circuito, na ordem dos disjuntores.
  const fluxo = resolverFluxoDoQuadro(p, c.id);
  interface Grupo { m: ModuloQuadro; pts: PontoLigacaoQuadro[]; w: number }
  const grupos: Grupo[] = modulos
    .filter((m) => m.circuitoId !== undefined)
    .sort((a, b) => {
      const oa = ocupacao.get(a.id);
      const ob = ocupacao.get(b.id);
      return (oa?.trilho ?? 0) - (ob?.trilho ?? 0) || (oa?.slot ?? 0) - (ob?.slot ?? 0);
    })
    .map((m) => {
      const prefixo = `circuito_${m.circuitoId}_${m.id}_`;
      const fases = pontos.filter((pt) => pt.id.startsWith(prefixo));
      const aux = (pontosDoModulo.get(m.id) ?? []).filter((pt) => ehBorneAuxiliar(pt, m.tipo));
      // Circuito fase-fase não leva neutro; o borne só aparece se alguém já ligou um fio nele.
      const querNeutro = polosOcupados(m) === 1;
      const pts = [...fases, ...aux.filter((pt) => pt.papel !== 'neutro' || querNeutro || comFio.has(pt.id))];
      return { m, pts };
    })
    .filter((g) => g.pts.length > 0)
    .map((g, _, todos): Grupo => ({
      ...g,
      w: todos.length > CIRCUITOS_PARA_RECOLHER && !opcoes.todosOsFios ? Math.max(104, g.pts.length * PASSO_SAIDA_CURTO + 24) : Math.max(104, g.pts.length * PASSO_SAIDA + 20),
    }));
  const podeRecolher = grupos.length > CIRCUITOS_PARA_RECOLHER;
  const recolhido = podeRecolher && !opcoes.todosOsFios;
  const passoSaida = recolhido ? PASSO_SAIDA_CURTO : PASSO_SAIDA;
  const alturaSaida = recolhido ? 90 : 80;
  const linhas: Grupo[][] = [];
  let usado = 0;
  for (const g of grupos) {
    if (linhas.length === 0 || usado + g.w + 8 > largura) { linhas.push([]); usado = 0; }
    linhas[linhas.length - 1]!.push(g);
    usado += g.w + 8;
  }
  const faixaSaidas = (linha: Grupo[]): Faixa => {
    const total = linha.reduce((s, g) => s + g.w + 8, -8);
    let x = Math.max(0, (largura - total) / 2);
    const colocados = linha.map((g) => { const item = { g, x }; x += g.w + 8; return item; });
    const terminais = colocados.flatMap(({ g, x: gx }) => g.pts.map((pt, i) => terminalDoPonto(
      pt,
      gx + g.w / 2 + (i - (g.pts.length - 1) / 2) * passoSaida,
      8,
      'cima',
      { moduloId: g.m.id, circuitoId: g.m.circuitoId! },
    )));
    return {
      altura: alturaSaida,
      terminais,
      posicionar: (y, dx) => {
        for (const { g, x: gx } of colocados) {
          esqSaidas.push({ moduloId: g.m.id, circuitoId: g.m.circuitoId!, x: gx + dx, y, w: g.w, h: alturaSaida, eletroduto: fluxo.porCircuito.get(g.m.circuitoId!)?.entradaId ?? null });
        }
      },
    };
  };

  if (chegada.lado !== 'baixo') faixas.push(faixaChegada('baixo'));
  // A barra de distribuição de fase é desenhada logo abaixo da fileira da peça que a alimenta: os fios ficam curtos.
  const ehDeFase = (b: BarramentoQuadro): boolean => b.funcao !== 'neutro' && b.funcao !== 'terra';
  const geralDoQuadro = modulos.find((m) => m.tipo === 'GERAL' || m.tipo === 'SECCIONADOR');
  const fileiraDaFonte = (b: BarramentoQuadro): number => Math.min(trilhos.length, Math.max(1, ocupacao.get(b.origemDrId ?? geralDoQuadro?.id ?? '')?.trilho ?? 1));
  // A barra gravada num vão entre fileiras é desenhada nesse vão, na mesma ordem do 3D.
  const alturaNaCaixa = (b: BarramentoQuadro): number => infoDoBarramento(p, c, b, trilhos).zCentroMm;
  const fileiraDaBarra = (b: BarramentoQuadro): number => {
    const z = alturaNaCaixa(b);
    const acima = trilhos.filter((t) => t.z > z).length;
    return acima > 0 && acima < trilhos.length ? acima : fileiraDaFonte(b);
  };
  for (const b of barras.filter((x) => x.lado === 'topo' && !ehDeFase(x))) faixas.push(faixaBarra(b, 'baixo'));
  if (foraDoTrilho.length > 0) faixas.push(faixaForaDoTrilho());
  for (let n = 1; n <= trilhos.length; n += 1) {
    faixas.push(faixaTrilho(n));
    const daFileira = barras.filter((x) => ehDeFase(x) && fileiraDaBarra(x) === n);
    for (const b of daFileira.sort((a, b) => alturaNaCaixa(b) - alturaNaCaixa(a) || (a.xMm ?? 0) - (b.xMm ?? 0))) faixas.push(faixaBarra(b, 'cima'));
  }
  for (const b of barras.filter((x) => x.lado !== 'topo' && !ehDeFase(x))) faixas.push(faixaBarra(b, 'cima'));
  for (const linha of linhas) faixas.push(faixaSaidas(linha));
  if (chegada.lado === 'baixo') faixas.push(faixaChegada('cima'));

  // Terminais por id, já com a canaleta de cada um (a canaleta i fica acima da faixa i).
  const semY = new Map<string, TerminalEsquema & { faixa: number; dy: number }>();
  /** Polo de uma fase que não chega ao quadro (o diferencial de 4 polos em duas fases): fica sem uso. */
  const sobra = (t: TerminalDeFaixa): boolean => t.papel === 'fase' && t.moduloId !== undefined && FASES.indexOf(t.funcao) >= chegada.fases;
  faixas.forEach((f, i) => {
    for (const t of f.terminais) semY.set(t.id, { ...t, ...(sobra(t) && !comFio.has(t.id) ? { semUso: true } : {}), y: 0, canal: t.face === 'cima' ? i : i + 1, faixa: i });
  });
  const achar = (id: string) => semY.get(id) ?? (id.startsWith('bar_') ? semY.get(`bus_${id.slice(4)}`) : undefined);

  const saidaDe = new Set([...semY.values()].filter((t) => t.categoria === 'circuito' || (t.circuitoId !== undefined && t.categoria !== 'modulo_entrada' && t.categoria !== 'modulo_saida')).map((t) => t.id));
  const dosElos = new Map(combs.flatMap((g) => g.elos.map((l) => [l.id, g] as const)));
  const paraRotear: FioParaRotear[] = [];
  const escondidos: Array<FioParaRotear & { oculto: 'pente' | 'recolhido' }> = [];
  const fiosForaDaVista: string[] = [];
  for (const l of ligacoes) {
    const a = achar(l.origem);
    const b = achar(l.destino);
    if (!a || !b) { fiosForaDaVista.push(l.id); continue; }
    if (dosElos.has(l.id)) escondidos.push({ id: l.id, a, b, oculto: 'pente' });
    else if (recolhido && (saidaDe.has(a.id) || saidaDe.has(b.id))) escondidos.push({ id: l.id, a, b, oculto: 'recolhido' });
    else paraRotear.push({ id: l.id, a, b });
  }
  const plano = planejarRotas(paraRotear, faixas.length + 1, largura);

  // Alturas finais.
  const topoCanal: number[] = [];
  const topoFaixa: number[] = [];
  let y = MARGEM;
  for (let i = 0; i <= faixas.length; i += 1) {
    topoCanal.push(y);
    y += plano.alturaCanal[i]!;
    if (i === faixas.length) break;
    topoFaixa.push(y);
    y += faixas[i]!.altura;
  }
  const xEsq = MARGEM + plano.dutoEsquerdo;
  faixas.forEach((f, i) => f.posicionar(topoFaixa[i]!, xEsq));
  for (const t of semY.values()) t.y = topoFaixa[t.faixa]! + t.dy;

  const porLigacao = new Map(ligacoes.map((l) => [l.id, l]));
  const anilhas = numeracaoDosFios(p, c);
  const fio = (f: FioParaRotear, pts: Array<[number, number]>, oculto?: 'pente' | 'recolhido'): FioEsquema => {
    const l = porLigacao.get(f.id)!;
    const referencia = f.a.moduloId !== undefined ? f.a : f.b;
    return {
      id: l.id, de: f.a.id, para: f.b.id, tipo: l.tipo, funcao: l.tipo === 'fase' ? referencia.funcao : l.tipo,
      secaoMm2: l.secaoMm2, ...(anilhas.has(l.id) ? { numero: anilhas.get(l.id)! } : {}), pontos: pts, d: caminhoArredondado(pts), ...(oculto ? { oculto } : {}),
    };
  };
  const fios = paraRotear.map((f) => fio(f, plano.pontos(f, topoCanal, xEsq, xEsq + largura, xEsq)));

  const terminais = new Map<string, TerminalEsquema>();
  for (const t of semY.values()) terminais.set(t.id, { ...t, x: t.x + xEsq, ...(comFio.has(t.id) ? { ligado: true } : {}) });
  const achado = (id: string): TerminalEsquema => terminais.get(achar(id)!.id)!;

  const pentes: PenteEsquema[] = combs.map((g) => {
    const alimentado = g.alimentacao && (g.dentes.includes(g.alimentacao.destino) ? g.alimentacao.destino : g.alimentacao.origem);
    const dentes = g.dentes
      .map((id) => {
        const t = achado(id);
        const elo = (id === alimentado ? g.alimentacao : undefined) ?? g.elos.find((l) => l.destino === id) ?? g.elos[0]!;
        return { x: t.x, y: t.y, pontoId: id, ligacaoId: elo.id, alimentador: id === alimentado };
      })
      .sort((a, b) => a.x - b.x);
    const acima = achado(g.dentes[0]!).face === 'cima' ? -1 : 1;
    return { id: g.id, funcao: g.funcao, y: dentes[0]!.y + acima * (8 + g.nivel * ENTRE_PENTES), x0: dentes[0]!.x - 7, x1: dentes[dentes.length - 1]!.x + 7, dentes };
  });
  const barraDoElo = new Map(combs.flatMap((g, i) => g.elos.map((l) => [l.id, pentes[i]!] as const)));

  // Etiqueta de cada ponta recolhida: a barra e o parafuso onde o fio termina.
  const indices = new Map(esqBarras.map((b) => [b.id, b]));
  const etiquetaDe = (t: TerminalEsquema): string => {
    const b = t.barramentoId === undefined ? undefined : indices.get(t.barramentoId);
    if (!b) return '';
    const letra = b.dedicadaDr !== undefined ? 'ND' : b.funcao === 'neutro' ? 'N' : b.funcao === 'terra' ? 'T' : 'F';
    const parafuso = /_t(\d+)$/.exec(t.id)?.[1] ?? '';
    return b.indice !== undefined ? `${letra}${b.indice}·${parafuso}` : `${letra}${parafuso}`;
  };
  for (const f of escondidos) {
    const a = terminais.get(f.a.id)!;
    const b = terminais.get(f.b.id)!;
    const barra = barraDoElo.get(f.id);
    if (f.oculto === 'pente' && barra) {
      fios.push(fio(f, [[a.x, a.y], [a.x, barra.y], [b.x, barra.y], [b.x, b.y]], 'pente'));
      continue;
    }
    const meio = (a.y + b.y) / 2;
    fios.push(fio(f, [[a.x, a.y], [a.x, meio], [b.x, meio], [b.x, b.y]], 'recolhido'));
    const [saida, outro] = saidaDe.has(a.id) ? [a, b] : [b, a];
    saida.etiqueta = etiquetaDe(outro);
    saida.fioRecolhido = f.id;
  }

  return {
    largura: xEsq + largura + plano.dutoDireito + MARGEM,
    altura: y + MARGEM,
    modulos: esqModulos,
    trilhos: esqTrilhos,
    barras: esqBarras,
    saidas: esqSaidas,
    chegada: chegadaEsq,
    terminais,
    fios,
    pentes,
    podeRecolher,
    recolhido,
    fiosForaDaVista,
  };
}
