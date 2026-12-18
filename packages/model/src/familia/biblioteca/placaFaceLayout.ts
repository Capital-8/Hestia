/*
 * Composição das faces das placas: moldura clara, posição das figuras e das palavras na chapa (mm, origem no canto inferior
 * esquerdo). Recebe o texto e as cores já escolhidos; não lê idioma nem guarda cache. Sem nomes de normas ou de terceiros.
 */
import { CORES_PLACA } from './placaFaceCores.ts';
import {
  composicaoSaida,
  figuraDoConteudo,
  pessoasReunidas,
  saidaParaEsquerda,
  setaDaSaida,
  direcaoSaida,
  type TintaFigura,
} from './placaFaceFiguras.ts';
import { plantaEsquematicaVoceAqui, QUADRO_PLANTA_VOCE_AQUI } from './placaFaceFigurasPlanta.ts';
import { formasDoTexto, larguraTextoPlaca } from './placaFaceFonte.ts';
import { ajustarFormas, caixaDasFormas, mapearFormas, poligono, retangulo, retanguloPontos, type CaixaFace } from './placaFaceGeom.ts';
import { ajustarTexto } from './placaFaceTextoLay.ts';
import type { ConteudoFace, ConteudoPlaca, FormaFace, ModoFace, TecnologiaFace } from './placaFaceTipos.ts';

/** Largura da moldura clara, em fração do menor lado da placa. */
export const FRACAO_MOLDURA_PLACA = 0.07;
/** Altura da maiúscula em relação à altura da figura na linha "palavra + figura" (placa real e planta). */
const MAIUSCULA_NA_LINHA = 0.52;
const MAIUSCULA_NA_LINHA_PLANTA = 0.7;

export interface PedidoLayout {
  conteudo: ConteudoFace;
  modo: ModoFace;
  tecnologia: TecnologiaFace;
  largura: number;
  altura: number;
  tinta: TintaFigura;
  /** Texto principal já resolvido (o informado ou o padrão do idioma). */
  texto: string;
  texto2?: string;
  prioridadeTexto: boolean;
}

export interface LayoutPlaca {
  /** Camada de baixo: moldura e quadros claros (nunca são figura nem palavra). */
  moldura: FormaFace[];
  figura: FormaFace[];
  texto: FormaFace[];
  texto2: FormaFace[];
  caixaFigura?: CaixaFace;
  caixaTexto?: CaixaFace;
  escalaTexto?: number;
  linhasTexto?: string[];
}

const ehSaida = (c: ConteudoFace): c is Extract<ConteudoPlaca, `saida_${string}`> => c.startsWith('saida_');
const ehAvisoClaro = (c: ConteudoFace): boolean => c.startsWith('proibido_') || c === 'risco_choque_eletrico';

/** Moldura clara nas placas de fundo verde e vermelho; proibição, alerta e o modo texto iluminado ficam como eram. */
export function temMolduraClara(conteudo: ConteudoFace, tecnologia: TecnologiaFace, modo: ModoFace): boolean {
  if (ehAvisoClaro(conteudo) || conteudo === 'voce_aqui') return false;
  return !(ehSaida(conteudo) && modo === 'texto' && tecnologia === 'iluminada');
}

const largura = (c: CaixaFace): number => c.x1 - c.x0;
const altura = (c: CaixaFace): number => c.y1 - c.y0;

function encolher(c: CaixaFace, dx: number, dy = dx): CaixaFace {
  return { x0: c.x0 + dx, y0: c.y0 + dy, x1: c.x1 - dx, y1: c.y1 - dy };
}

/** Leva o quadro local (`origem`) para dentro de `destino`, sem distorcer e centralizado: as margens do quadro são mantidas. */
function encaixarQuadro(formas: FormaFace[], origem: CaixaFace, destino: CaixaFace): FormaFace[] {
  const w = largura(origem);
  const h = altura(origem);
  if (w <= 0 || h <= 0) return [];
  const k = Math.min(largura(destino) / w, altura(destino) / h);
  if (!(k > 0)) return [];
  const dx = destino.x0 + (largura(destino) - w * k) / 2 - origem.x0 * k;
  const dy = destino.y0 + (altura(destino) - h * k) / 2 - origem.y0 * k;
  return mapearFormas(formas, ([x, y]) => [x * k + dx, y * k + dy]);
}

const QUADRO_100: CaixaFace = { x0: 0, y0: 0, x1: 100, y1: 100 };

/** Figura do conteúdo dentro de `regiao` (saídas: composição só figura; equipamentos: campo inteiro). */
function figuraEm(pedido: PedidoLayout, conteudo: ConteudoFace, regiao: CaixaFace): FormaFace[] {
  const { tinta } = pedido;
  if (conteudo === 'ponto_encontro') return encaixarQuadro(pessoasReunidas(tinta.cor), QUADRO_100, regiao);
  if (conteudo === 'voce_aqui') return [];
  if (ehSaida(conteudo)) {
    const c = composicaoSaida(conteudo, tinta);
    return encaixarQuadro(c.formas, c.caixa, encolher(regiao, largura(regiao) * 0.03, altura(regiao) * 0.05));
  }
  if (ehAvisoClaro(conteudo)) return ajustarFormas(figuraDoConteudo(conteudo, tinta), regiao);
  if (conteudo === 'acionador_alarme') {
    const lado = Math.min(largura(regiao), altura(regiao));
    return encaixarQuadro(figuraDoConteudo(conteudo, tinta), QUADRO_100, encolher(regiao, (largura(regiao) - lado * 0.8) / 2, (altura(regiao) - lado * 0.8) / 2));
  }
  return encaixarQuadro(figuraDoConteudo(conteudo, tinta), QUADRO_100, regiao);
}

function escrever(pedido: PedidoLayout, regiao: CaixaFace, cor: string, palavrasInteiras = false): Pick<LayoutPlaca, 'texto' | 'texto2' | 'escalaTexto' | 'linhasTexto' | 'caixaTexto'> {
  const a = ajustarTexto(pedido.texto, pedido.texto2, cor, regiao, pedido.altura, pedido.prioridadeTexto, palavrasInteiras);
  return { texto: a.principal, texto2: a.segunda, escalaTexto: a.escala, linhasTexto: a.linhas, caixaTexto: regiao };
}

/** Altura de uma linha (maiúscula = 1), com o que passa acima e abaixo dela. */
function alturaDaLinha(texto: string, cor: string): number {
  const caixa = caixaDasFormas(formasDoTexto(texto, cor));
  return caixa ? Math.max(caixa.y1 - caixa.y0, 1) : 1;
}

/** Palavra(s) ao lado da figura (chapas deitadas, saídas): a linha "SAÍDA + pessoa + seta", centralizada. */
function linhaDeSaida(pedido: PedidoLayout, conteudo: ConteudoPlaca, interno: CaixaFace): Omit<LayoutPlaca, 'moldura'> {
  const { tinta, prioridadeTexto } = pedido;
  const comp = composicaoSaida(conteudo, tinta, true);
  const W = largura(interno);
  const H = altura(interno);
  const proporcao = largura(comp.caixa) / altura(comp.caixa);
  const vao = Math.min(W, H) * (prioridadeTexto ? 0.05 : 0.08);
  const variasLinhas = /\s/.test(pedido.texto.trim()) || (pedido.texto2 !== undefined && pedido.texto2.trim() !== '');
  let alturaFigura: number;
  let larguraTexto: number;
  let alturaTexto: number;
  if (variasLinhas) {
    const minimoTexto = W * (prioridadeTexto ? 0.62 : 0.52);
    alturaFigura = Math.min(H, (W - minimoTexto - vao) / proporcao);
    larguraTexto = W - alturaFigura * proporcao - vao;
    alturaTexto = H;
  } else {
    const razao = prioridadeTexto ? MAIUSCULA_NA_LINHA_PLANTA : MAIUSCULA_NA_LINHA;
    const emMaiusculas = Math.max(larguraTextoPlaca(pedido.texto), 1);
    alturaFigura = Math.min(H, (W - vao) / (emMaiusculas * razao + proporcao));
    larguraTexto = emMaiusculas * razao * alturaFigura;
    // A altura da linha conta o acento e a cedilha: sem isso, uma palavra acentuada sairia menor que a das outras línguas.
    alturaTexto = Math.min(H, razao * alturaFigura * alturaDaLinha(pedido.texto, tinta.cor));
  }
  const larguraFigura = alturaFigura * proporcao;
  const inicio = interno.x0 + (W - larguraTexto - vao - larguraFigura) / 2;
  const meio = (interno.y0 + interno.y1) / 2;
  const esquerda = saidaParaEsquerda(conteudo);
  const xTexto = esquerda ? inicio + larguraFigura + vao : inicio;
  const xFigura = esquerda ? inicio : inicio + larguraTexto + vao;
  const caixaFigura = { x0: xFigura, y0: meio - alturaFigura / 2, x1: xFigura + larguraFigura, y1: meio + alturaFigura / 2 };
  const caixaTexto = { x0: xTexto, y0: meio - alturaTexto / 2, x1: xTexto + larguraTexto, y1: meio + alturaTexto / 2 };
  return { figura: encaixarQuadro(comp.formas, comp.caixa, caixaFigura), caixaFigura, ...escrever(pedido, caixaTexto, tinta.cor) };
}

/** Figura e palavras lado a lado (chapa deitada) ou figura em cima (chapa em pé ou quadrada). */
function figuraETexto(pedido: PedidoLayout, interno: CaixaFace): Omit<LayoutPlaca, 'moldura'> {
  const { conteudo, prioridadeTexto, tinta } = pedido;
  const vao = Math.min(pedido.largura, pedido.altura) * (prioridadeTexto ? 0.025 : 0.035);
  let caixaFigura: CaixaFace;
  let caixaTexto: CaixaFace;
  if (pedido.largura >= pedido.altura * 1.15) {
    if (ehSaida(conteudo)) return linhaDeSaida(pedido, conteudo, interno);
    const figW = (largura(interno) - vao) * (prioridadeTexto ? 0.34 : 0.45);
    caixaTexto = { ...interno, x1: interno.x1 - figW - vao };
    caixaFigura = { ...interno, x0: interno.x1 - figW };
  } else {
    const figH = (altura(interno) - vao) * (prioridadeTexto ? 0.42 : 0.5);
    caixaFigura = { ...interno, y0: interno.y1 - figH };
    caixaTexto = { ...interno, y1: interno.y1 - figH - vao };
  }
  let figura: FormaFace[];
  if (ehSaida(conteudo)) {
    const comp = composicaoSaida(conteudo, tinta, true);
    figura = encaixarQuadro(comp.formas, comp.caixa, caixaFigura);
  } else if (ehAvisoClaro(conteudo)) {
    figura = figuraEm(pedido, conteudo, caixaFigura);
  } else {
    figura = encaixarQuadro(figuraDoConteudo(conteudo as ConteudoPlaca, tinta), QUADRO_100, caixaFigura);
  }
  return { figura, caixaFigura, ...escrever(pedido, caixaTexto, tinta.cor) };
}

/*
 * Figura sobre as palavras (acionador, com quadro claro; ponto de encontro, direto no verde). Medidas no quadro da chapa em pé:
 * largura 100; a figura ocupa `figura` e o texto `quadro`, numa altura total `total`. Deitada: figura à esquerda, texto à direita.
 */
interface ComQuadroDeTexto {
  total: number;
  figura: CaixaFace;
  quadro: CaixaFace;
  formas: FormaFace[];
  origemFormas: CaixaFace;
  corTexto: string;
  /** O texto vai num quadro claro (e não direto no fundo da placa). */
  quadroClaro: boolean;
}

function figuraComQuadro(pedido: PedidoLayout, campo: CaixaFace, d: ComQuadroDeTexto): LayoutPlaca {
  let caixaFigura: CaixaFace;
  let quadro: CaixaFace;
  if (pedido.largura < pedido.altura * 1.15) {
    const k = Math.min(largura(campo) / 100, altura(campo) / d.total);
    const x0 = campo.x0 + (largura(campo) - 100 * k) / 2;
    const y0 = campo.y0 + (altura(campo) - d.total * k) / 2;
    const levar = (c: CaixaFace): CaixaFace => ({ x0: x0 + c.x0 * k, y0: y0 + c.y0 * k, x1: x0 + c.x1 * k, y1: y0 + c.y1 * k });
    caixaFigura = levar(d.figura);
    // Sem quadro claro, as palavras usam a largura toda do campo.
    quadro = d.quadroClaro ? levar(d.quadro) : { ...levar(d.quadro), x0: campo.x0, x1: campo.x1 };
  } else {
    const h = altura(campo);
    const lado = Math.min(h * 0.88, largura(campo) * 0.48);
    const y0 = campo.y0 + (h - lado) / 2;
    caixaFigura = { x0: campo.x0 + h * 0.06, y0, x1: campo.x0 + h * 0.06 + lado, y1: y0 + lado };
    quadro = { x0: caixaFigura.x1 + h * 0.06, y0: campo.y0 + h * 0.16, x1: campo.x1 - h * 0.06, y1: campo.y1 - h * 0.16 };
  }
  const folga = pedido.prioridadeTexto ? 0.04 : 0.07;
  const regiaoTexto = encolher(quadro, largura(quadro) * (folga / 2), altura(quadro) * folga);
  return {
    moldura: d.quadroClaro ? [retangulo(quadro.x0, quadro.y0, quadro.x1, quadro.y1, pedido.tinta.cor)] : [],
    figura: encaixarQuadro(d.formas, d.origemFormas, caixaFigura),
    caixaFigura,
    ...escrever(pedido, regiaoTexto, d.corTexto, true),
  };
}

/** "Você está aqui": quadro claro, moldura verde, faixa com o título e a planta genérica. */
function voceEstaAqui(pedido: PedidoLayout): LayoutPlaca {
  const { largura: L, altura: A, modo, tinta } = pedido;
  const s = Math.min(L, A);
  const borda = s * 0.04;
  const campo: CaixaFace = { x0: borda, y0: borda, x1: L - borda, y1: A - borda };
  const moldura: FormaFace[] = [
    poligono(retanguloPontos(0, 0, L, A), CORES_PLACA.verde, [retanguloPontos(campo.x0, campo.y0, campo.x1, campo.y1)]),
  ];
  const folga = s * 0.045;
  let areaPlanta = encolher(campo, folga);
  let titulo: ReturnType<typeof escrever> | undefined;
  if (modo === 'figura_texto') {
    const faixa: CaixaFace = { ...campo, y0: campo.y1 - altura(campo) * 0.2 };
    moldura.push(retangulo(faixa.x0, faixa.y0, faixa.x1, faixa.y1, CORES_PLACA.verde));
    titulo = escrever(pedido, encolher(faixa, folga, altura(faixa) * 0.2), CORES_PLACA.branco);
    areaPlanta = encolher({ ...campo, y1: faixa.y0 }, folga);
  } else if (modo === 'texto') {
    titulo = escrever(pedido, areaPlanta, tinta.cor);
  }
  let figura: FormaFace[] = [];
  if (modo !== 'texto') {
    figura = encaixarQuadro(
      plantaEsquematicaVoceAqui(tinta.cor, CORES_PLACA.verde, CORES_PLACA.vermelho),
      { x0: 0, y0: 0, x1: QUADRO_PLANTA_VOCE_AQUI.largura, y1: QUADRO_PLANTA_VOCE_AQUI.altura },
      areaPlanta,
    );
  }
  return { moldura, figura, texto: [], texto2: [], ...(modo === 'texto' ? {} : { caixaFigura: areaPlanta }), ...titulo };
}

/** Monta as camadas da face. */
export function layoutDaPlaca(pedido: PedidoLayout): LayoutPlaca {
  const { conteudo, modo, tecnologia, largura: L, altura: A, tinta, prioridadeTexto } = pedido;
  if (conteudo === 'voce_aqui') return voceEstaAqui(pedido);
  const s = Math.min(L, A);
  const comMoldura = temMolduraClara(conteudo, tecnologia, modo);
  const borda = comMoldura ? s * FRACAO_MOLDURA_PLACA : 0;
  const campo: CaixaFace = { x0: borda, y0: borda, x1: L - borda, y1: A - borda };
  const moldura: FormaFace[] = comMoldura
    ? [poligono(retanguloPontos(0, 0, L, A), tinta.cor, [retanguloPontos(campo.x0, campo.y0, campo.x1, campo.y1)])]
    : [];
  const vazio: LayoutPlaca = { moldura, figura: [], texto: [], texto2: [] };

  if (modo === 'figura') return { ...vazio, figura: figuraEm(pedido, conteudo, campo), caixaFigura: campo };

  const interno = encolher(campo, s * (comMoldura ? (prioridadeTexto ? 0.02 : 0.035) : prioridadeTexto ? 0.04 : 0.06));
  if (modo === 'texto') {
    if (ehSaida(conteudo) && direcaoSaida(conteudo) !== null) {
      const h = altura(interno);
      const setaH = h * 0.28;
      const caixaSeta = { ...interno, y1: interno.y0 + setaH };
      const caixaTexto = { ...interno, y0: interno.y0 + setaH + h * 0.07 };
      return { ...vazio, figura: ajustarFormas(setaDaSaida(conteudo, tinta.cor), caixaSeta), caixaFigura: caixaSeta, ...escrever(pedido, caixaTexto, tinta.cor) };
    }
    return { ...vazio, ...escrever(pedido, interno, tinta.cor) };
  }

  if (conteudo === 'acionador_alarme') {
    const r = figuraComQuadro(pedido, campo, {
      total: 149.4,
      figura: { x0: 9.8, y0: 59.8, x1: 90.2, y1: 140.2 },
      quadro: { x0: 4.9, y0: 5.1, x1: 95.1, y1: 49.6 },
      formas: figuraDoConteudo(conteudo, tinta),
      origemFormas: QUADRO_100,
      corTexto: tinta.fundo,
      quadroClaro: true,
    });
    return { ...r, moldura: [...moldura, ...r.moldura] };
  }
  if (conteudo === 'ponto_encontro') {
    const r = figuraComQuadro(pedido, campo, {
      total: 140,
      figura: { x0: 0, y0: 40, x1: 100, y1: 140 },
      quadro: { x0: 4, y0: 4, x1: 96, y1: 40 },
      formas: pessoasReunidas(tinta.cor),
      origemFormas: QUADRO_100,
      corTexto: tinta.cor,
      quadroClaro: false,
    });
    return { ...r, moldura: [...moldura, ...r.moldura] };
  }
  return { ...vazio, ...figuraETexto(pedido, interno) };
}
