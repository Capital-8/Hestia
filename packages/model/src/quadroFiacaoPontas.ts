/*
 * Pontas físicas da fiação do quadro (ficha quadro-ligacoes-visiveis). Os pontos lógicos de saída de circuito, de
 * neutro/terra de circuito e do alimentador viram bocas de eletroduto dentro da caixa: cada condutor tem o seu lugar na
 * boca, na posição do eletroduto ligado no modelo quando há um. Só cálculo plano (mm), puro e determinístico.
 */
import { espalhar } from './quadroFiacaoCurvas.ts';
import type { FioQuadro } from './quadroFiacao.ts';

/** Parede da caixa e recuo da boca, iguais aos do corpo 3D. */
const PAREDE_DA_CAIXA_MM = 13;
import type { Component, Id } from './types.ts';
import type { PontoLigacaoQuadro } from './quadroLigacoes.ts';
import type { PontoRoteavelFiacao } from './quadroFiacaoRoteadorTipos.ts';

export type FaceDoQuadro = 'cima' | 'baixo' | 'esquerda' | 'direita';

/** Toco de eletroduto desenhado dentro da caixa. */
export interface TocoDoQuadro {
  id: string;
  face: FaceDoQuadro;
  /** Centro da boca (mm, plano frontal do quadro). */
  x: number;
  z: number;
  /** Largura ocupada pelos condutores na boca. */
  largura: number;
  alimentacao: boolean;
  circuitos: Id[];
}

export interface PontasDaFiacao {
  /** Ponto de cada ponta, por id usado em `fios`. */
  pontos: Map<string, PontoRoteavelFiacao>;
  /** `tronco`: o borne de origem de um pente (um condutor só que alimenta várias entradas de módulo). */
  fios: Array<{ fio: FioQuadro; de: string; para: string; tronco?: string }>;
  tocos: TocoDoQuadro[];
}

export interface EntradaDasPontas {
  L: number;
  A: number;
  pontos: ReadonlyMap<string, PontoLigacaoQuadro>;
  pontosSaida: ReadonlyArray<{ id: string; posicao: [number, number, number]; direcao: [number, number, number]; fuga: { dx: number; dz: number } }>;
  fios: readonly FioQuadro[];
}

/** Distância da boca até a borda da tampa (o corpo da caixa começa 10 mm para dentro). */
const BOCA_BAIXO_MM = 17;
const BOCA_CIMA_MM = 17;
const BOCA_LADO_MM = 17;
const PROFUNDIDADES_NA_BOCA_MM = [6, 0, -6] as const;

const SEM_DERIVACAO = new Set(['DR2P', 'DR4P', 'GERAL', 'SECCIONADOR', 'SECCIONADORA', 'DPS', 'CONTATOR', 'RELE', 'RELE_IMPULSO', 'RELE_DE_IMPULSO']);

const ehAlimentador = (id: string): boolean => id === 'entrada_geral' || id.startsWith('entrada_geral_');

/** Circuito que sai por este ponto lógico (borne de carga ou derivação de neutro/terra), se for o caso. */
function circuitoDaPonta(id: string, pt: PontoLigacaoQuadro, c: Component, pontos: ReadonlyMap<string, PontoLigacaoQuadro>): Id | undefined {
  if (pt.categoria === 'circuito') return pt.circuitoId;
  for (const prefixo of ['borne_neutro_', 'borne_terra_']) {
    if (!id.startsWith(prefixo)) continue;
    const m = c.modulos?.find((q) => `${prefixo}${q.id}` === id);
    if (!m || m.circuitoId === undefined || SEM_DERIVACAO.has(String(m.tipo).toUpperCase())) return undefined;
    // Polo neutro real do disjuntor tem também o borne de saída; a derivação não.
    if (prefixo === 'borne_neutro_' && pontos.has(`borne_neutro_saida_${m.id}`)) return undefined;
    return m.circuitoId;
  }
  return undefined;
}

interface Porta {
  id: string;
  face: FaceDoQuadro;
  x: number;
  z: number;
}

function portaEm(id: string, posicao: readonly [number, number, number], direcao: readonly [number, number, number], L: number, A: number): Porta {
  const [x, , z] = posicao;
  if (direcao[2] > 0.5) return { id, face: 'cima', x, z: A - BOCA_CIMA_MM };
  if (direcao[2] < -0.5) return { id, face: 'baixo', x, z: BOCA_BAIXO_MM };
  if (direcao[0] < 0) return { id, face: 'esquerda', x: BOCA_LADO_MM, z };
  return { id, face: 'direita', x: L - BOCA_LADO_MM, z };
}

const FUGA: Record<FaceDoQuadro, { dx: number; dz: number }> = {
  cima: { dx: 0, dz: -12 },
  baixo: { dx: 0, dz: 12 },
  esquerda: { dx: 12, dz: 0 },
  direita: { dx: -12, dz: 0 },
};

/**
 * Por onde sai cada circuito sem eletroduto ligado, e em que ordem da esquerda para a direita. Com três fileiras ou
 * mais, os das fileiras de cima saem por cima e os demais por baixo (com menos, todos por baixo: o alimentador entra
 * por cima). Quem precisa contornar outra fileira fica nas bocas das pontas, junto do corredor lateral por onde desce
 * ou sobe, sem cruzar quem sai reto pelo meio.
 */
export function ordemDasSaidas(
  circuitos: ReadonlyArray<{ id: Id; x: number; z: number }>,
  alturasDosModulos: readonly number[],
  L: number,
  A: number,
): { cima: Id[]; baixo: Id[] } {
  const tresOuMais = alturasDosModulos.length > 0 && Math.max(...alturasDosModulos) - Math.min(...alturasDosModulos) > 200;
  const porCima = (q: { z: number }): boolean => tresOuMais && q.z > A / 2 + 1;
  const face = (lado: 'cima' | 'baixo'): Id[] => {
    const lista = circuitos.filter((q) => porCima(q) === (lado === 'cima'));
    const junto = lado === 'cima' ? Math.max(...lista.map((q) => q.z)) : Math.min(...lista.map((q) => q.z));
    const setor = (q: { x: number; z: number }): number => (Math.abs(q.z - junto) <= 40 ? 1 : q.x < L / 2 ? 0 : 2);
    if (lado === 'cima') {
      // Dão a volta pela lateral: quem está mais perto dela faz a curva de dentro e chega à boca mais longe dela.
      return [...lista].sort((a, b) => Number(a.x >= L / 2) - Number(b.x >= L / 2) || b.x - a.x || a.id.localeCompare(b.id)).map((q) => q.id);
    }
    return [...lista].sort((a, b) => setor(a) - setor(b) || a.x - b.x || a.id.localeCompare(b.id)).map((q) => q.id);
  };
  return { cima: face('cima'), baixo: face('baixo') };
}

/**
 * Resolve as duas pontas de cada fio. `portas` diz por qual entrada (id do ponto, `eletroduto_…`) sai cada circuito com
 * eletroduto ligado no modelo; os demais se distribuem pelas entradas de baixo, na ordem dos módulos.
 */
export function pontasFisicasDaFiacao(
  e: EntradaDasPontas,
  c: Component,
  portas: Readonly<Record<Id, string>>,
  /** Vem de fora: importar a tabela de cabos daqui fecharia um ciclo entre os módulos. */
  diametroDoFio: (secaoMm2: number) => number,
): PontasDaFiacao {
  const { L, A } = e;
  const pontos = new Map<string, PontoRoteavelFiacao>();
  const todasAsPortas = new Map<string, Porta>();
  for (const s of e.pontosSaida) todasAsPortas.set(s.id, portaEm(s.id, s.posicao, s.direcao, L, A));
  for (const [id, pt] of e.pontos) if (pt.categoria === 'eletroduto') todasAsPortas.set(id, portaEm(id, pt.posicao, pt.direcao, L, A));

  const doPonto = (id: string): PontoLigacaoQuadro | undefined => e.pontos.get(id);
  const fixar = (id: string): PontoRoteavelFiacao | undefined => {
    const ja = pontos.get(id);
    if (ja) return ja;
    const pt = doPonto(id);
    if (!pt) return undefined;
    const meiaJanela = id.startsWith('bus_') ? 4 : pt.categoria === 'terra_carcaca' ? 6 : 7;
    const novo: PontoRoteavelFiacao = { id, posicao: pt.posicao, fuga: pt.fuga, meiaJanela };
    pontos.set(id, novo);
    return novo;
  };

  // Circuitos em ordem de posição dos módulos e a entrada de cada um.
  const centroDoCircuito = new Map<Id, { soma: number; n: number }>();
  for (const [id, pt] of e.pontos) {
    const cir = circuitoDaPonta(id, pt, c, e.pontos);
    if (cir === undefined || pt.categoria !== 'circuito') continue;
    const m = c.modulos?.find((q) => id.startsWith(`circuito_${cir}_${q.id}_`));
    const borne = m ? e.pontos.get(`borne_saida_${m.id}`) : undefined;
    const atual = centroDoCircuito.get(cir) ?? { soma: 0, n: 0 };
    atual.soma += borne?.posicao[0] ?? pt.posicao[0];
    atual.n += 1;
    centroDoCircuito.set(cir, atual);
  }
  const bocas = (face: 'cima' | 'baixo'): Porta[] => {
    let lista = [...todasAsPortas.values()].filter((q) => q.face === face && q.id.startsWith('eletroduto_'));
    if (lista.length === 0) lista = [...todasAsPortas.values()].filter((q) => q.face === face);
    return lista.sort((a, b) => a.x - b.x || a.id.localeCompare(b.id));
  };
  const x = (cir: Id): number => centroDoCircuito.get(cir)!.soma / centroDoCircuito.get(cir)!.n;
  const alturaDoModulo = (m: Id): number | undefined => {
    const entrada = e.pontos.get(`borne_entrada_${m}`) ?? e.pontos.get(`borne_entrada_${m}_p2`);
    const saida = e.pontos.get(`borne_saida_${m}`) ?? e.pontos.get(`borne_saida_${m}_p2`);
    return entrada && saida ? (entrada.posicao[2] + saida.posicao[2]) / 2 : undefined;
  };
  const alturas = new Map<Id, number>();
  for (const m of c.modulos ?? []) {
    const z = alturaDoModulo(m.id);
    if (m.circuitoId !== undefined && !SEM_DERIVACAO.has(String(m.tipo).toUpperCase()) && z !== undefined) alturas.set(m.circuitoId, z);
  }
  const todasAlturas = (c.modulos ?? []).map((m) => alturaDoModulo(m.id)).filter((z): z is number => z !== undefined);
  const semPorta = [...centroDoCircuito.keys()].filter((cir) => portas[cir] === undefined || !todasAsPortas.has(portas[cir]!));
  const saidas = ordemDasSaidas(semPorta.map((cir) => ({ id: cir, x: x(cir), z: alturas.get(cir) ?? 0 })), todasAlturas, L, A);
  // Lugar de cada circuito numa boca, com ou sem eletroduto ligado: os condutores do mesmo circuito ficam juntos.
  const geral = ordemDasSaidas([...centroDoCircuito.keys()].map((cir) => ({ id: cir, x: x(cir), z: alturas.get(cir) ?? 0 })), todasAlturas, L, A);
  const vez = new Map([...geral.cima, ...geral.baixo].map((cir, i) => [cir, i] as const));
  const portaDoCircuito = new Map<Id, Porta>();
  for (const cir of centroDoCircuito.keys()) {
    const escolhida = portas[cir] !== undefined ? todasAsPortas.get(portas[cir]!) : undefined;
    if (escolhida) portaDoCircuito.set(cir, escolhida);
  }
  for (const face of ['cima', 'baixo'] as const) {
    const lista = saidas[face];
    const disponiveis = bocas(face).length > 0 ? bocas(face) : bocas(face === 'cima' ? 'baixo' : 'cima');
    lista.forEach((cir, k) => {
      if (disponiveis.length === 0) return;
      portaDoCircuito.set(cir, disponiveis[Math.min(disponiveis.length - 1, Math.floor(((k + 0.5) * disponiveis.length) / lista.length))]!);
    });
  }

  // Fios e o que cada ponta pede: ponto real, lugar numa boca ou alimentador.
  interface Vaga { id: string; fio: FioQuadro; ponta: 'de' | 'para'; outroX: number; circuito?: Id }
  const vagas = new Map<string, Vaga[]>();
  const alimentacao: Vaga[] = [];
  const fios: PontasDaFiacao['fios'] = [];
  for (const fio of e.fios) {
    const par = { fio, de: fio.de, para: fio.para };
    for (const ponta of ['de', 'para'] as const) {
      const id = ponta === 'de' ? fio.de : fio.para;
      const outro = doPonto(ponta === 'de' ? fio.para : fio.de);
      const virtual = `${id}~${fio.id}`;
      const vaga: Vaga = { id: virtual, fio, ponta, outroX: outro?.posicao[0] ?? L / 2 };
      const pt = doPonto(id);
      const cir = pt ? circuitoDaPonta(id, pt, c, e.pontos) : undefined;
      const porta = cir !== undefined ? portaDoCircuito.get(cir) : todasAsPortas.get(id);
      if (ehAlimentador(id)) alimentacao.push(vaga);
      else if (porta) {
        const lista = vagas.get(porta.id) ?? [];
        lista.push({ ...vaga, ...(cir !== undefined ? { circuito: cir } : {}) });
        vagas.set(porta.id, lista);
      } else {
        fixar(id);
        continue;
      }
      par[ponta] = virtual;
    }
    fios.push(par);
  }

  const tocos: TocoDoQuadro[] = [];
  const usadas = [...vagas.keys()].map((id) => todasAsPortas.get(id)!).sort((a, b) => a.face.localeCompare(b.face) || a.x - b.x || a.z - b.z);
  // Primeiro a largura e o lugar desejado de cada toco; depois os tocos de uma mesma face se afastam sem sobrepor.
  const papel = (v: Vaga): number => (v.fio.funcao === 'terra' ? 0 : v.fio.funcao === 'neutro' ? 1 : 2);
  const planos = usadas.map((porta) => {
    const lista = vagas.get(porta.id)!.sort((a, b) => (vez.get(a.circuito ?? '') ?? -1) - (vez.get(b.circuito ?? '') ?? -1) || papel(a) - papel(b) || a.outroX - b.outroX || (a.circuito ?? '').localeCompare(b.circuito ?? '') || a.fio.id.localeCompare(b.fio.id));
    const horizontal = porta.face === 'cima' || porta.face === 'baixo';
    const comprimento = horizontal ? L : A;
    const naFace = usadas.filter((q) => q.face === porta.face);
    const fios = naFace.reduce((soma, q) => soma + vagas.get(q.id)!.length, 0);
    const passo = Math.min(5.5, (comprimento - 34 - naFace.length * 8 - (porta.face === 'cima' ? 60 : 0)) / fios);
    const meia = ((lista.length - 1) * passo) / 2;
    return { porta, lista, horizontal, comprimento, passo, meia, meio: horizontal ? porta.x : porta.z };
  });
  // Onde entra cada condutor do alimentador: reto sobre o borne que alimenta; os demais ao lado, no mesmo toco.
  const alvoDoAlimentador = (v: Vaga): PontoLigacaoQuadro | undefined => doPonto(v.ponta === 'de' ? v.fio.para : v.fio.de);
  const xAlimentador = new Map<Vaga, number>();
  const soltasEmOrdem: Vaga[] = [];
  if (alimentacao.length > 0) {
    for (const v of alimentacao) {
      const t = alvoDoAlimentador(v);
      if (t && t.id.startsWith('borne_entrada_')) xAlimentador.set(v, t.posicao[0]);
    }
    const soltas = alimentacao.filter((v) => !xAlimentador.has(v)).sort((a, b) => a.outroX - b.outroX || a.fio.id.localeCompare(b.fio.id));
    soltasEmOrdem.push(...soltas);
    const diretos = [...xAlimentador.values()];
    const esquerda = diretos.length > 0 ? Math.min(...diretos) : L / 2;
    const direita = diretos.length > 0 ? Math.max(...diretos) : L / 2 - 7;
    // Faixa horizontal ocupada pelas peças: quem vai direto a uma barra desce por fora dela.
    const nasPecas = [...e.pontos.values()].filter((q) => q.categoria === 'modulo_entrada' || q.categoria === 'modulo_saida').map((q) => q.posicao[0]);
    const [antesDasPecas, depoisDasPecas] = [Math.min(...nasPecas) - 16, Math.max(...nasPecas) + 16];
    let porFora = 0;
    soltas.forEach((v, i) => {
      const alvo = alvoDoAlimentador(v);
      if (alvo && nasPecas.length > 0 && (alvo.categoria === 'barramento' || alvo.categoria === 'barramento_entrada')) {
        const x = antesDasPecas - porFora * 6 >= 18 ? antesDasPecas - porFora * 6 : depoisDasPecas + porFora * 6;
        porFora += 1;
        xAlimentador.set(v, x);
        return;
      }
      // Alterna os lados conforme o destino, para não cruzar os condutores que descem retos.
      const paraEsquerda = v.outroX < (esquerda + direita) / 2;
      const n = soltas.slice(0, i).filter((u) => (u.outroX < (esquerda + direita) / 2) === paraEsquerda).length;
      xAlimentador.set(v, paraEsquerda ? esquerda - 10 - n * 6 : direita + 10 + n * 6);
    });
    for (const [v, x] of xAlimentador) {
      // O corpo do condutor (eixo e raio) fica inteiro dentro da caixa, afastado da parede.
      const margem = Math.max(18, PAREDE_DA_CAIXA_MM + diametroDoFio(v.fio.secaoMm2) / 2 + 0.5);
      xAlimentador.set(v, Math.min(L - margem, Math.max(margem, x)));
    }
  }
  const reservado = xAlimentador.size > 0 ? [Math.min(...xAlimentador.values()) - 6, Math.max(...xAlimentador.values()) + 6] as const : null;

  /** Afasta os tocos de um trecho de parede sem sobrepor e sem sair dele. */
  const acomodar = (daFace: typeof planos, inicio: number, fim: number): void => {
    if (daFace.length === 0) return;
    const vaos = daFace.slice(1).map((q, i) => daFace[i]!.meia + q.meia + 8);
    const xs = espalhar(daFace.map((q) => q.meio), vaos);
    let piso = inicio;
    daFace.forEach((q, i) => {
      q.meio = Math.max(piso + q.meia, xs[i]!);
      piso = q.meio + q.meia + 8;
    });
    let teto = fim;
    for (let i = daFace.length - 1; i >= 0; i--) {
      const q = daFace[i]!;
      q.meio = Math.min(teto - q.meia, q.meio);
      teto = q.meio - q.meia - 8;
    }
  };
  for (const face of ['baixo', 'cima', 'direita', 'esquerda'] as const) {
    const daFace = planos.filter((q) => q.porta.face === face).sort((a, b) => a.meio - b.meio);
    if (daFace.length === 0) continue;
    const comprimento = daFace[0]!.comprimento;
    if (face !== 'cima' || !reservado) {
      acomodar(daFace, 17, comprimento - 17);
      continue;
    }
    // O toco do alimentador ocupa o lugar dele: os de circuito ficam de um lado e do outro.
    const centro = (reservado[0] + reservado[1]) / 2;
    const largura = (q: (typeof planos)[number]): number => 2 * q.meia + 8;
    let livreEsquerda = reservado[0] - 17;
    const antes: typeof planos = [];
    const depois: typeof planos = [];
    for (const q of daFace) {
      if (q.meio < centro && largura(q) <= livreEsquerda) { antes.push(q); livreEsquerda -= largura(q); }
      else depois.push(q);
    }
    acomodar(antes, 17, reservado[0]);
    acomodar(depois, reservado[1], comprimento - 17);
  }
  for (const { porta, lista, horizontal, passo, meio } of planos) {
    lista.forEach((v, i) => {
      const s = meio + (i - (lista.length - 1) / 2) * passo;
      const logico = doPonto(v.ponta === 'de' ? v.fio.de : v.fio.para);
      pontos.set(v.id, {
        id: v.id,
        // Vizinhos na boca em profundidades alternadas: os lugares são mais juntos que a espessura dos condutores.
        posicao: [horizontal ? s : porta.x, (logico?.posicao[1] ?? 40) + PROFUNDIDADES_NA_BOCA_MM[i % 3]!, horizontal ? porta.z : s],
        fuga: FUGA[porta.face],
        meiaJanela: passo * 0.35,
      });
    });
    tocos.push({
      id: porta.id,
      face: porta.face,
      x: horizontal ? meio : porta.x,
      z: horizontal ? porta.z : meio,
      largura: Math.max(12, lista.length * passo + 4),
      alimentacao: false,
      circuitos: [...new Set(lista.map((v) => v.circuito).filter((x): x is Id => x !== undefined))],
    });
  }

  if (alimentacao.length > 0) {
    for (const v of alimentacao) {
      const x = xAlimentador.get(v)!;
      const logico = doPonto(v.ponta === 'de' ? v.fio.de : v.fio.para);
      const t = alvoDoAlimentador(v);
      pontos.set(v.id, {
        id: v.id,
        // Os que entram ao lado dos diretos (neutro e terra, grossos) passam um à frente e outro atrás.
        posicao: [x, t?.id.startsWith('borne_entrada_') ? t.posicao[1] : (logico?.posicao[1] ?? 40) + (soltasEmOrdem.indexOf(v) % 2 === 0 ? -6 : 6), A - BOCA_CIMA_MM],
        fuga: FUGA.cima,
        meiaJanela: t?.id.startsWith('borne_entrada_') ? 6 : 2,
      });
    }
    const todos = [...xAlimentador.values()];
    tocos.push({
      id: 'alimentacao',
      face: 'cima',
      x: (Math.min(...todos) + Math.max(...todos)) / 2,
      z: A - BOCA_CIMA_MM,
      largura: Math.max(...todos) - Math.min(...todos) + 12,
      alimentacao: true,
      circuitos: [],
    });
  }

  // Pente: um borne que alimenta duas ou mais entradas de módulo é um condutor só até se abrir sobre os módulos.
  const porOrigem = new Map<string, number>();
  for (const f of fios) if (f.para.startsWith('borne_entrada_')) porOrigem.set(f.de, (porOrigem.get(f.de) ?? 0) + 1);
  for (const f of fios) if (f.para.startsWith('borne_entrada_') && porOrigem.get(f.de)! >= 2) f.tronco = f.de;

  return { pontos, fios, tocos };
}
