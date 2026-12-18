/*
 * Geometria pura do desenho da placa na planta (face rebatida, símbolo com código, fixações e chamada).
 */
import type { Lang } from '../../i18n.ts';
import type { Component } from '../../types.ts';
import { corFundoPlaca, facePlaca } from './placaFace.ts';
import type { ModoPlantaPlaca } from './placaFaceTipos.ts';
import {
  FONTE_CHAMADA_PLACA_MM,
  FONTE_CODIGO_PLACA_MM,
  FONTE_DIMENSOES_PLACA_MM,
  LARGURA_PAPEL_PLACA_MM,
  RAIO_CHAMADA_PLACA_MM,
  RAIO_CODIGO_PLACA_MM,
  RAIO_FIXACAO_PLACA_MM,
  codigoPlacaConteudo,
  formaSimboloCodigoPlaca,
  textoAnotacaoIluminadaPlaca,
  textoDimensoesPlaca,
  type DadosPlacaDesenho,
} from './placaDesenhoBase.ts';

export interface FormaDesenhoPlaca {
  anel: [number, number][];
  furos?: [number, number][][];
  cor: string;
}
export interface TracoDesenhoPlaca {
  pts: [number, number][];
  fechado: boolean;
  cor: string;
  /** Peso em mm de papel. */
  pesoMm: number;
  tracejado?: boolean;
}
export interface TextoDesenhoPlaca {
  at: [number, number];
  texto: string;
  cor: string;
  /** Corpo em mm de papel. */
  fonteMm: number;
  centro?: boolean;
  /** Graus (anti-horário), como o label da planta. */
  rotacao?: number;
}
export interface ChamadaDesenhoPlaca {
  numero: number;
  centro: [number, number];
  ancora: [number, number];
  raioMm: number;
  textoIluminada?: { texto: string; at: [number, number] };
}
export interface DesenhoPlacaPlanta {
  modo: ModoPlantaPlaca;
  fills: FormaDesenhoPlaca[];
  strokes: TracoDesenhoPlaca[];
  texts: TextoDesenhoPlaca[];
  fixacoes: [number, number][];
  ancora: [number, number];
  chamada: ChamadaDesenhoPlaca;
  caixa: [number, number][];
  larguraModelo: number;
  alturaModelo: number;
}

export interface OpcoesDesenhoPlacaPlanta {
  /** Denominador da escala da vista (100 = 1:100). */
  escala: number;
  modo?: ModoPlantaPlaca;
  numero: number;
  lang?: Lang;
  corTinta?: string;
  /** Maior lado do símbolo em mm de papel (padrão `LARGURA_PAPEL_PLACA_MM`); ajustável por quem desenha. */
  larguraPapelMm?: number;
  /** Largura do vão (m) da porta que hospeda a placa (montagem sobre a porta): o símbolo sai do vão para não cobrir a folha. */
  vaoPortaM?: number;
  /** Versão simplificada (planta afastada): só o retângulo na cor de fundo, sem glifos nem chamada. */
  simplificada?: boolean;
}

/** Cache do desenho por instância (imutável) e parâmetros; mover/editar uma placa não refaz as demais. */
const cacheDesenhosPlanta = new WeakMap<Component, Map<string, DesenhoPlacaPlanta>>();
const TETO_CACHE_DESENHO_PLANTA = 8;

function chaveDesenhoPlanta(c: Component, dados: DadosPlacaDesenho, opcoes: OpcoesDesenhoPlacaPlanta): string {
  return JSON.stringify([
    c.x, c.y, c.z, c.rotation, c.mirrored, c.chamadaPlaca?.x ?? null, c.chamadaPlaca?.y ?? null,
    dados.conteudo, dados.modo, dados.texto, dados.texto2 ?? null, dados.lang, dados.tecnologia,
    dados.face, dados.montagem, dados.larguraMm, dados.alturaMm, dados.baseMm,
    dados.alturaAnotacaoM, dados.fluxoLm, dados.potenciaW, dados.seta, dados.planoYMm ?? null, dados.posteMm ?? null,
    opcoes.escala, opcoes.modo ?? 'deitada', opcoes.numero, opcoes.lang ?? dados.lang,
    opcoes.corTinta ?? '#16181c', opcoes.simplificada === true, opcoes.larguraPapelMm ?? null, opcoes.vaoPortaM ?? null,
  ]);
}

const mmParaModelo = (mm: number, escala: number): number => (mm * escala) / 1000;

function circuloPontos(centro: [number, number], raio: number, n = 24): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    out.push([centro[0] + raio * Math.cos(a), centro[1] + raio * Math.sin(a)]);
  }
  return out;
}

/** Caixa do conteúdo (m): o componente e a posição da chamada, para enquadrar a vista. */
export function caixaDesenhoPlaca(d: DesenhoPlacaPlanta): [number, number, number, number] {
  const pts = [...d.caixa, ...(d.chamada.centro ? [d.chamada.centro] : []), ...d.strokes.flatMap((s) => s.pts), ...d.texts.map((t) => t.at)];
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/**
 * Desenho da placa na planta em metros (coordenadas do mundo do nível).
 * - `deitada` (padrão): a face de `facePlaca` rebatida no plano, encostada na parede/porta, com tamanho fixo de papel
 *   (não o tamanho real), girada para leitura e com dois pontos de fixação.
 * - `codigo`: forma dividida na horizontal (código em cima e largura × altura em mm embaixo), círculo/quadrado/losango
 *   conforme a altura da base.
 * Sempre acrescenta a chamada numerada (mesmo número da legenda) e, na placa iluminada, a anotação de fluxo/potência/altura.
 */
export function desenharPlacaPlanta(c: Component, dados: DadosPlacaDesenho, opcoes: OpcoesDesenhoPlacaPlanta): DesenhoPlacaPlanta {
  const chave = chaveDesenhoPlanta(c, dados, opcoes);
  let porChave = cacheDesenhosPlanta.get(c);
  if (!porChave) {
    porChave = new Map();
    cacheDesenhosPlanta.set(c, porChave);
  }
  const guardado = porChave.get(chave);
  if (guardado !== undefined) {
    porChave.delete(chave);
    porChave.set(chave, guardado);
    return guardado;
  }
  const desenho = calcularPlacaPlanta(c, dados, opcoes);
  porChave.set(chave, desenho);
  if (porChave.size > TETO_CACHE_DESENHO_PLANTA) {
    const maisAntiga = porChave.keys().next().value;
    if (maisAntiga !== undefined) porChave.delete(maisAntiga);
  }
  return desenho;
}

function calcularPlacaPlanta(c: Component, dados: DadosPlacaDesenho, opcoes: OpcoesDesenhoPlacaPlanta): DesenhoPlacaPlanta {
  const escala = opcoes.escala > 0 ? opcoes.escala : 100;
  const modo = opcoes.modo ?? 'deitada';
  const lang = opcoes.lang ?? dados.lang;
  const tinta = opcoes.corTinta ?? '#16181c';
  const rot = c.rotation;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  /** Local da placa (x ao longo da parede, y para a frente = −y) para o mundo, com a rotação REAL do componente. */
  const paraMundo = (lx: number, ly: number): [number, number] => {
    const sx = c.mirrored ? -lx : lx;
    return [c.x + sx * cos - ly * sin, c.y + sx * sin + ly * cos];
  };
  /** Inverso de `paraMundo`. */
  const paraLocal = (wx: number, wy: number): [number, number] => {
    const dx = wx - c.x;
    const dy = wy - c.y;
    const sx = dx * cos + dy * sin;
    return [c.mirrored ? -sx : sx, -dx * sin + dy * cos];
  };
  const L = dados.larguraMm;
  const A = dados.alturaMm;
  const maxDim = Math.max(L, A);
  const papelMm = opcoes.larguraPapelMm !== undefined && opcoes.larguraPapelMm > 0 ? opcoes.larguraPapelMm : LARGURA_PAPEL_PLACA_MM;
  const larguraM = mmParaModelo((L / maxDim) * papelMm, escala);
  const alturaM = mmParaModelo((A / maxDim) * papelMm, escala);
  const banda = dados.montagem === 'bandeira';
  const modoCodigo = modo === 'codigo';

  // Retângulo do símbolo no sistema local, ENCOSTADO na face da parede (y = 0) e para o lado de leitura (−y, a frente da placa).
  // Deitada comum: largura ao longo da parede, altura para fora; bandeira: perpendicular à parede.
  const raioCodigo = mmParaModelo(RAIO_CODIGO_PLACA_MM, escala);
  const larguraAoLongo = modoCodigo ? 2 * raioCodigo : banda ? alturaM : larguraM;
  const profundidade = modoCodigo ? 2 * raioCodigo : banda ? larguraM : alturaM;
  // Sobre uma porta o símbolo sai do vão (ao lado) para não cobrir a folha nem o arco de abertura; a chamada continua na placa.
  const vaoM = !banda && opcoes.vaoPortaM !== undefined && opcoes.vaoPortaM > 0 ? opcoes.vaoPortaM : 0;
  const folgaVao = mmParaModelo(0.6, escala);
  const deslocamento = vaoM > 0 ? (vaoM + larguraAoLongo) / 2 + folgaVao : 0;
  const centroX = banda ? 0 : L / 2000 + deslocamento;
  const x0 = centroX - larguraAoLongo / 2;
  const x1 = centroX + larguraAoLongo / 2;
  const y1 = (dados.planoYMm ?? 0) / 1000;
  const y0 = y1 - profundidade;
  const rectLocal: [number, number][] = [[x0, y1], [x1, y1], [x1, y0], [x0, y0]];
  const caixa = rectLocal.map(([lx, ly]) => paraMundo(lx, ly));
  const centro = paraMundo(centroX, y1 - profundidade / 2);

  // Leitura: a direção do texto (u) no mundo fica entre −90° (exclusive) e 90°; fora disso o conteúdo gira 180° dentro do retângulo.
  const u0 = paraMundo(0, 0);
  const u1 = banda ? paraMundo(0, -1) : paraMundo(1, 0);
  const ux = u1[0] - u0[0];
  const uy = u1[1] - u0[1];
  const legivel = ux > 1e-6 || (Math.abs(ux) <= 1e-6 && uy > 0);
  const angLeitura = Math.atan2(legivel ? uy : -uy, legivel ? ux : -ux);

  const pontoDaFace = (uMm: number, vMm: number): [number, number] => {
    const u = legivel ? uMm : L - uMm;
    const v = legivel ? vMm : A - vMm;
    if (banda) {
      // Bandeira: a face é perpendicular à parede (plano yz local); rebatida, sai da parede para dentro do ambiente.
      return paraMundo((c.mirrored ? 0.5 - v / A : v / A - 0.5) * alturaM, -(u / L) * larguraM);
    }
    // Sem espelhar: no mundo, (direção de leitura, "para cima" da face) tem de formar o mesmo sentido de (x, y). Com y para cima isso põe o
    // TOPO da face do lado da parede (a face rebatida para o plano) e a base para fora; no componente espelhado o x local já inverte o sentido.
    const afastamento = c.mirrored ? v / A : 1 - v / A;
    return paraMundo(x0 + (u / L) * larguraAoLongo, y1 - afastamento * profundidade);
  };
  /** Ponto no sistema do símbolo com código (x à direita da leitura, y para cima), em torno do centro do círculo. */
  const cosL = Math.cos(angLeitura);
  const sinL = Math.sin(angLeitura);
  const emVolta = (x: number, y: number): [number, number] => [centro[0] + x * cosL - y * sinL, centro[1] + x * sinL + y * cosL];

  const fills: FormaDesenhoPlaca[] = [];
  const strokes: TracoDesenhoPlaca[] = [];
  const texts: TextoDesenhoPlaca[] = [];
  const fixacoes: [number, number][] = [];

  const larguraModelo = larguraAoLongo;
  const alturaModelo = profundidade;
  const raioChamada = mmParaModelo(RAIO_CHAMADA_PLACA_MM, escala);

  // Poste que sustenta a placa (ponto de encontro): quadrado cheio no tamanho real, nunca menor que a marca de fixação.
  if (dados.posteMm) {
    const [px, py, lado] = dados.posteMm;
    const meio = Math.max(lado / 2000, mmParaModelo(0.45, escala));
    const [cx, cy] = [px / 1000, py / 1000];
    fills.push({
      anel: [paraMundo(cx - meio, cy - meio), paraMundo(cx + meio, cy - meio), paraMundo(cx + meio, cy + meio), paraMundo(cx - meio, cy + meio)],
      cor: tinta,
    });
  }

  if (opcoes.simplificada === true) {
    const cor = modoCodigo ? '#ffffff' : corFundoPlaca(dados.conteudo, dados.tecnologia, dados.modo);
    fills.push({ anel: caixa, cor });
    strokes.push({ pts: [...caixa, caixa[0]!], fechado: true, cor: tinta, pesoMm: 0.2 });
    const chamada: ChamadaDesenhoPlaca = { numero: opcoes.numero, centro, ancora: centro, raioMm: RAIO_CHAMADA_PLACA_MM };
    return { modo, fills, strokes, texts, fixacoes, ancora: centro, chamada, caixa, larguraModelo, alturaModelo };
  }

  if (modoCodigo) {
    const forma = formaSimboloCodigoPlaca(dados.baseMm / 1000);
    const formaPts: [number, number][] = [];
    if (forma === 'circulo') {
      for (let i = 0; i < 24; i++) {
        const a = (2 * Math.PI * i) / 24;
        formaPts.push(emVolta(raioCodigo * Math.cos(a), raioCodigo * Math.sin(a)));
      }
    } else if (forma === 'quadrado') {
      formaPts.push(emVolta(-raioCodigo, -raioCodigo), emVolta(raioCodigo, -raioCodigo), emVolta(raioCodigo, raioCodigo), emVolta(-raioCodigo, raioCodigo));
    } else {
      formaPts.push(emVolta(0, raioCodigo), emVolta(raioCodigo, 0), emVolta(0, -raioCodigo), emVolta(-raioCodigo, 0));
    }
    fills.push({ anel: formaPts, cor: '#ffffff' });
    strokes.push({ pts: [...formaPts, formaPts[0]!], fechado: true, cor: tinta, pesoMm: 0.25 });
    strokes.push({ pts: [emVolta(-raioCodigo, 0), emVolta(raioCodigo, 0)], fechado: false, cor: tinta, pesoMm: 0.15 });
    const rotDeg = (angLeitura * 180) / Math.PI;
    texts.push({ at: emVolta(0, raioCodigo * 0.42), texto: codigoPlacaConteudo(dados.conteudo, lang), cor: tinta, fonteMm: FONTE_CODIGO_PLACA_MM, centro: true, rotacao: rotDeg });
    texts.push({ at: emVolta(0, -raioCodigo * 0.42), texto: textoDimensoesPlaca(L, A), cor: tinta, fonteMm: FONTE_DIMENSOES_PLACA_MM, centro: true, rotacao: rotDeg });
    const rFix = mmParaModelo(0.25, escala);
    for (const [fx, fy] of [[-raioCodigo * 0.55, raioCodigo * 0.7], [raioCodigo * 0.55, raioCodigo * 0.7]] as [number, number][]) {
      const pt = emVolta(fx, fy);
      fixacoes.push(pt);
      fills.push({ anel: circuloPontos(pt, rFix, 8), cor: tinta });
    }
  } else {
    const face = facePlaca({
      conteudo: dados.conteudo,
      modo: dados.modo,
      texto: dados.texto,
      ...(dados.texto2 !== undefined ? { texto2: dados.texto2 } : {}),
      lang,
      largura: L,
      altura: A,
      tecnologia: dados.tecnologia,
      // Papel de poucos mm: o texto tem prioridade sobre a figura e as margens (letras legíveis, em maiúsculas).
      prioridadeTexto: true,
    });
    const fundo = [pontoDaFace(0, 0), pontoDaFace(L, 0), pontoDaFace(L, A), pontoDaFace(0, A)];
    fills.push({ anel: fundo, cor: face.corFundo });
    for (const forma of face.formas) {
      const anel = forma.pontos.map(([x, y]) => pontoDaFace(x, y));
      const furos = forma.furos?.map((f) => f.map(([x, y]) => pontoDaFace(x, y)));
      fills.push({ anel, ...(furos && furos.length > 0 ? { furos } : {}), cor: forma.cor });
    }
    strokes.push({ pts: [...fundo, fundo[0]!], fechado: true, cor: tinta, pesoMm: 0.2 });
    // Pontos de fixação: marcas mínimas nos cantos inferiores da face (nunca bolas grandes sobre o desenho).
    const rFix = mmParaModelo(RAIO_FIXACAO_PLACA_MM, escala);
    for (const [u, v] of [[L * 0.06, A * 0.94], [L * 0.94, A * 0.94]] as [number, number][]) {
      const pt = pontoDaFace(u, v);
      fixacoes.push(pt);
      fills.push({ anel: circuloPontos(pt, rFix, 8), cor: tinta });
    }
  }

  // Chamada numerada: círculo com o número, traço da borda do círculo até a BORDA do símbolo (nunca atravessa a placa).
  // Posição arrastável gravada no componente (`chamadaPlaca`); padrão = além da borda externa do símbolo, no meio.
  const posicaoInformada = c.chamadaPlaca;
  const informada = posicaoInformada !== undefined && Number.isFinite(posicaoInformada.x) && Number.isFinite(posicaoInformada.y);
  const fora = paraMundo(0, -1);
  const origem = paraMundo(0, 0);
  const nfx = fora[0] - origem[0];
  const nfy = fora[1] - origem[1];
  const folgaChamada = mmParaModelo(1.2, escala);
  const centroChamada: [number, number] = informada
    ? [posicaoInformada.x, posicaoInformada.y]
    : [centro[0] + nfx * (profundidade / 2 + raioChamada + folgaChamada), centro[1] + nfy * (profundidade / 2 + raioChamada + folgaChamada)];
  const circulo = circuloPontos(centroChamada, raioChamada, 20);
  fills.push({ anel: circulo, cor: '#ffffff' });
  strokes.push({ pts: [...circulo, circulo[0]!], fechado: true, cor: tinta, pesoMm: 0.18 });
  // Ponto mais próximo do retângulo (no sistema local, pelo grampo) = onde o traço encosta na placa.
  const [clx, cly] = paraLocal(centroChamada[0], centroChamada[1]);
  const ancora = paraMundo(Math.min(Math.max(clx, x0), x1), Math.min(Math.max(cly, y0), y1));
  const dx = ancora[0] - centroChamada[0];
  const dy = ancora[1] - centroChamada[1];
  const dist = Math.hypot(dx, dy);
  if (dist > raioChamada + 1e-9) {
    const inicio: [number, number] = [centroChamada[0] + (dx / dist) * raioChamada, centroChamada[1] + (dy / dist) * raioChamada];
    strokes.push({ pts: [inicio, ancora], fechado: false, cor: tinta, pesoMm: 0.15 });
  }
  texts.push({ at: centroChamada, texto: String(opcoes.numero), cor: tinta, fonteMm: FONTE_CHAMADA_PLACA_MM, centro: true });
  const chamada: ChamadaDesenhoPlaca = { numero: opcoes.numero, centro: centroChamada, ancora, raioMm: RAIO_CHAMADA_PLACA_MM };
  if (dados.tecnologia === 'iluminada') {
    const textoIlum = textoAnotacaoIluminadaPlaca(dados);
    const at: [number, number] = [
      centroChamada[0] + raioChamada + mmParaModelo(1.2, escala),
      centroChamada[1] - raioChamada - mmParaModelo(1.2, escala),
    ];
    chamada.textoIluminada = { texto: textoIlum, at };
    texts.push({ at, texto: textoIlum, cor: tinta, fonteMm: 1.6, centro: false });
  }

  return { modo, fills, strokes, texts, fixacoes, ancora, chamada, caixa, larguraModelo, alturaModelo };
}

/** Posição da chamada arrastável: devolve o componente com a chamada no ponto dado (atualização aditiva, sem mutar). */
export function comChamadaPlaca(c: Component, at: { x: number; y: number }): Component {
  return { ...c, chamadaPlaca: { x: at.x, y: at.y } };
}
