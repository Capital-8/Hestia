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
  anguloLeituraPlaca,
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
    dados.alturaAnotacaoM, dados.fluxoLm, dados.potenciaW, dados.seta,
    opcoes.escala, opcoes.modo ?? 'deitada', opcoes.numero, opcoes.lang ?? dados.lang,
    opcoes.corTinta ?? '#16181c', opcoes.simplificada === true,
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
  const ang = anguloLeituraPlaca(c.rotation);
  const cos = Math.cos(ang);
  const sin = Math.sin(ang);
  const paraMundo = (lx: number, ly: number): [number, number] => {
    const sx = c.mirrored ? -lx : lx;
    return [c.x + sx * cos - ly * sin, c.y + sx * sin + ly * cos];
  };
  const L = dados.larguraMm;
  const A = dados.alturaMm;
  const maxDim = Math.max(L, A);
  const larguraPapel = (L / maxDim) * LARGURA_PAPEL_PLACA_MM;
  const alturaPapel = (A / maxDim) * LARGURA_PAPEL_PLACA_MM;
  const larguraM = mmParaModelo(larguraPapel, escala);
  const alturaM = mmParaModelo(alturaPapel, escala);

  const banda = dados.montagem === 'bandeira';
  const pontoDaFace = (uMm: number, vMm: number): [number, number] => {
    if (banda) {
      // Bandeira: a face é perpendicular à parede (plano yz local); rebatida, sai da parede para dentro do ambiente.
      const lx = (vMm / A - 0.5) * alturaM;
      const ly = -(uMm / L) * larguraM;
      return paraMundo(lx, ly);
    }
    const lx = L / 2000 + (uMm / L - 0.5) * larguraM;
    const ly = -(vMm / A) * alturaM;
    return paraMundo(lx, ly);
  };

  const fills: FormaDesenhoPlaca[] = [];
  const strokes: TracoDesenhoPlaca[] = [];
  const texts: TextoDesenhoPlaca[] = [];
  const fixacoes: [number, number][] = [];
  let caixa: [number, number][];
  let ancora: [number, number];

  if (opcoes.simplificada === true) {
    const fundo = [pontoDaFace(0, 0), pontoDaFace(L, 0), pontoDaFace(L, A), pontoDaFace(0, A)];
    const cor = modo === 'codigo' ? '#ffffff' : corFundoPlaca(dados.conteudo, dados.tecnologia, dados.modo);
    fills.push({ anel: fundo, cor });
    strokes.push({ pts: [...fundo, fundo[0]!], fechado: true, cor: tinta, pesoMm: 0.2 });
    ancora = pontoDaFace(L / 2, A / 2);
    const chamada: ChamadaDesenhoPlaca = {
      numero: opcoes.numero,
      centro: ancora,
      ancora,
      raioMm: RAIO_CHAMADA_PLACA_MM,
    };
    return {
      modo,
      fills,
      strokes,
      texts,
      fixacoes,
      ancora,
      chamada,
      caixa: fundo,
      larguraModelo: modo === 'codigo' ? mmParaModelo(12, escala) : larguraM,
      alturaModelo: modo === 'codigo' ? mmParaModelo(12, escala) : alturaM,
    };
  }

  if (modo === 'codigo') {
    ancora = pontoDaFace(L / 2, A / 2);
    const raio = mmParaModelo(6, escala);
    const forma = formaSimboloCodigoPlaca(dados.baseMm / 1000);
    // Pontos locais em torno de `ancora`: a rotação acompanha a leitura da placa.
    const emVolta = (x: number, y: number): [number, number] => {
      const sx = c.mirrored ? -x : x;
      return [ancora[0] + sx * cos - y * sin, ancora[1] + sx * sin + y * cos];
    };
    const formaPts: [number, number][] = [];
    if (forma === 'circulo') {
      for (let i = 0; i < 24; i++) {
        const a = (2 * Math.PI * i) / 24;
        formaPts.push(emVolta(raio * Math.cos(a), raio * Math.sin(a)));
      }
    } else if (forma === 'quadrado') {
      formaPts.push(emVolta(-raio, -raio), emVolta(raio, -raio), emVolta(raio, raio), emVolta(-raio, raio));
    } else {
      formaPts.push(emVolta(0, raio), emVolta(raio, 0), emVolta(0, -raio), emVolta(-raio, 0));
    }
    fills.push({ anel: formaPts, cor: '#ffffff' });
    strokes.push({ pts: [...formaPts, formaPts[0]!], fechado: true, cor: tinta, pesoMm: 0.25 });
    const divEsq = emVolta(-raio, 0);
    const divDir = emVolta(raio, 0);
    strokes.push({ pts: [divEsq, divDir], fechado: false, cor: tinta, pesoMm: 0.15 });
    const rotDeg = (ang * 180) / Math.PI;
    const posCodigo = emVolta(0, raio * 0.42);
    const posDim = emVolta(0, -raio * 0.42);
    texts.push({ at: posCodigo, texto: codigoPlacaConteudo(dados.conteudo, lang), cor: tinta, fonteMm: FONTE_CODIGO_PLACA_MM, centro: true, rotacao: rotDeg });
    texts.push({ at: posDim, texto: textoDimensoesPlaca(L, A), cor: tinta, fonteMm: FONTE_DIMENSOES_PLACA_MM, centro: true, rotacao: rotDeg });
    caixa = [emVolta(-raio, -raio), emVolta(raio, -raio), emVolta(raio, raio), emVolta(-raio, raio)];
    const rFix = mmParaModelo(0.55, escala);
    for (const [fx, fy] of [[-raio * 0.55, raio * 0.62], [raio * 0.55, raio * 0.62]] as [number, number][]) {
      const p = emVolta(fx, fy);
      fixacoes.push(p);
      fills.push({ anel: circuloPontos(p, rFix, 12), cor: tinta });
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
    });
    const fundo = [pontoDaFace(0, 0), pontoDaFace(L, 0), pontoDaFace(L, A), pontoDaFace(0, A)];
    fills.push({ anel: fundo, cor: face.corFundo });
    for (const forma of face.formas) {
      const anel = forma.pontos.map(([x, y]) => pontoDaFace(x, y));
      const furos = forma.furos?.map((f) => f.map(([x, y]) => pontoDaFace(x, y)));
      fills.push({ anel, ...(furos && furos.length > 0 ? { furos } : {}), cor: forma.cor });
    }
    strokes.push({ pts: [...fundo, fundo[0]!], fechado: true, cor: tinta, pesoMm: 0.2 });
    const rFix = mmParaModelo(0.7, escala);
    for (const [u, v] of [[L * 0.16, A * 0.86], [L * 0.84, A * 0.86]] as [number, number][]) {
      const p = pontoDaFace(u, v);
      fixacoes.push(p);
      fills.push({ anel: circuloPontos(p, rFix, 12), cor: tinta });
      strokes.push({ pts: [...circuloPontos(p, rFix, 12), circuloPontos(p, rFix, 12)[0]!], fechado: true, cor: '#ffffff', pesoMm: 0.08 });
    }
    caixa = fundo;
    ancora = pontoDaFace(L / 2, A / 2);
  }

  // Chamada numerada: círculo com o número, traço até o item; posição arrastável gravada no componente (`chamadaPlaca`).
  const posicaoInformada = c.chamadaPlaca;
  const informada = posicaoInformada !== undefined && Number.isFinite(posicaoInformada.x) && Number.isFinite(posicaoInformada.y);
  const centroChamada: [number, number] = informada
    ? [posicaoInformada.x, posicaoInformada.y]
    : [ancora[0] + mmParaModelo(10, escala), ancora[1] + mmParaModelo(6, escala)];
  const raioModelo = mmParaModelo(RAIO_CHAMADA_PLACA_MM, escala);
  const circulo = circuloPontos(centroChamada, raioModelo, 24);
  fills.push({ anel: circulo, cor: '#ffffff' });
  strokes.push({ pts: [...circulo, circulo[0]!], fechado: true, cor: tinta, pesoMm: 0.18 });
  const dx = ancora[0] - centroChamada[0];
  const dy = ancora[1] - centroChamada[1];
  const dist = Math.hypot(dx, dy);
  if (dist > raioModelo + 1e-9) {
    const inicio: [number, number] = [centroChamada[0] + (dx / dist) * raioModelo, centroChamada[1] + (dy / dist) * raioModelo];
    strokes.push({ pts: [inicio, ancora], fechado: false, cor: tinta, pesoMm: 0.15 });
  }
  texts.push({ at: centroChamada, texto: String(opcoes.numero), cor: tinta, fonteMm: FONTE_CHAMADA_PLACA_MM, centro: true });
  const chamada: ChamadaDesenhoPlaca = {
    numero: opcoes.numero,
    centro: centroChamada,
    ancora,
    raioMm: RAIO_CHAMADA_PLACA_MM,
  };
  if (dados.tecnologia === 'iluminada') {
    const textoIlum = textoAnotacaoIluminadaPlaca(dados);
    const at: [number, number] = [
      centroChamada[0] + raioModelo + mmParaModelo(1.5, escala),
      centroChamada[1] - raioModelo - mmParaModelo(1.5, escala),
    ];
    chamada.textoIluminada = { texto: textoIlum, at };
    texts.push({ at, texto: textoIlum, cor: tinta, fonteMm: 1.8, centro: false });
  }

  return {
    modo,
    fills,
    strokes,
    texts,
    fixacoes,
    ancora,
    chamada,
    caixa,
    larguraModelo: modo === 'codigo' ? mmParaModelo(12, escala) : larguraM,
    alturaModelo: modo === 'codigo' ? mmParaModelo(12, escala) : alturaM,
  };
}

/** Posição da chamada arrastável: devolve o componente com a chamada no ponto dado (atualização aditiva, sem mutar). */
export function comChamadaPlaca(c: Component, at: { x: number; y: number }): Component {
  return { ...c, chamadaPlaca: { x: at.x, y: at.y } };
}
