import type { Lang } from '../../i18n.ts';
import type { Component } from '../../types.ts';

/*
 * Chamada numerada dos itens do preventivo de incêndio na planta (extintores, hidrantes, detectores, alarme,
 * iluminação de emergência e demais famílias da legenda). Reaproveita o mesmo desenho e a mesma posição arrastável
 * (`chamadaPlaca`) das placas: círculo com o número, traço até o símbolo e anotação opcional (NI/P/H do bloco de
 * emergência). A geometria sai em metros no plano do nível, como `desenharPlacaPlanta`.
 */

import { FONTE_CHAMADA_MM, RAIO_CHAMADA_MM } from './chamadaBalao.ts';

/** Raio do círculo da chamada numerada, em mm de papel (alias da constante única do balão). */
export const RAIO_CHAMADA_PREVENTIVO_MM = RAIO_CHAMADA_MM;
/** Corpo do número da chamada, em mm de papel (alias da constante única do balão). */
export const FONTE_CHAMADA_PREVENTIVO_MM = FONTE_CHAMADA_MM;
/** Corpo da anotação de emergência, em mm de papel. */
export const FONTE_ANOTACAO_PREVENTIVO_MM = 1.8;

export interface FormaChamadaPreventivo {
  anel: [number, number][];
  cor: string;
}
export interface TracoChamadaPreventivo {
  pts: [number, number][];
  fechado: boolean;
  cor: string;
  pesoMm: number;
}
export interface TextoChamadaPreventivo {
  at: [number, number];
  texto: string;
  cor: string;
  fonteMm: number;
  centro?: boolean;
}
export interface DesenhoChamadaPreventivo {
  numero: number;
  centro: [number, number];
  ancora: [number, number];
  raioMm: number;
  fills: FormaChamadaPreventivo[];
  strokes: TracoChamadaPreventivo[];
  texts: TextoChamadaPreventivo[];
  textoAnotacao?: { texto: string; at: [number, number] };
}

export interface OpcoesDesenhoChamadaPreventivo {
  /** Denominador da escala da vista (100 = 1:100). */
  escala: number;
  numero: number;
  /** Ponto do símbolo ao qual a chamada se liga (m, no plano do nível). */
  ancora: [number, number];
  lang?: Lang;
  corTinta?: string;
  /** Texto da anotação ao lado da chamada (bloco de emergência); ausente ou vazio = sem anotação. */
  anotacao?: string | null;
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

/** Centro da chamada: a posição arrastável gravada no componente (`chamadaPlaca`) ou o deslocamento padrão. */
export function centroChamadaPreventivo(c: Pick<Component, 'chamadaPlaca'>, ancora: [number, number], escala: number): [number, number] {
  const informada = c.chamadaPlaca;
  if (informada !== undefined && Number.isFinite(informada.x) && Number.isFinite(informada.y)) return [informada.x, informada.y];
  const s = escala > 0 ? escala : 100;
  return [ancora[0] + mmParaModelo(10, s), ancora[1] + mmParaModelo(6, s)];
}

/** Desenho da chamada numerada (círculo, traço até o símbolo, número e anotação opcional) em metros. */
export function desenharChamadaPreventivo(c: Pick<Component, 'chamadaPlaca'>, opcoes: OpcoesDesenhoChamadaPreventivo): DesenhoChamadaPreventivo {
  const escala = opcoes.escala > 0 ? opcoes.escala : 100;
  const tinta = opcoes.corTinta ?? '#16181c';
  const ancora = opcoes.ancora;
  const centro = centroChamadaPreventivo(c, ancora, escala);
  const raioModelo = mmParaModelo(RAIO_CHAMADA_MM, escala);
  const circulo = circuloPontos(centro, raioModelo, 24);
  const fills: FormaChamadaPreventivo[] = [{ anel: circulo, cor: '#ffffff' }];
  const strokes: TracoChamadaPreventivo[] = [{ pts: [...circulo, circulo[0]!], fechado: true, cor: tinta, pesoMm: 0.18 }];
  const dx = ancora[0] - centro[0];
  const dy = ancora[1] - centro[1];
  const dist = Math.hypot(dx, dy);
  if (dist > raioModelo + 1e-9) {
    const inicio: [number, number] = [centro[0] + (dx / dist) * raioModelo, centro[1] + (dy / dist) * raioModelo];
    strokes.push({ pts: [inicio, ancora], fechado: false, cor: tinta, pesoMm: 0.15 });
  }
  const texts: TextoChamadaPreventivo[] = [{ at: centro, texto: String(opcoes.numero), cor: tinta, fonteMm: FONTE_CHAMADA_MM, centro: true }];
  const out: DesenhoChamadaPreventivo = {
    numero: opcoes.numero,
    centro,
    ancora,
    raioMm: RAIO_CHAMADA_MM,
    fills,
    strokes,
    texts,
  };
  const anot = opcoes.anotacao?.trim() ?? '';
  if (anot !== '') {
    const at: [number, number] = [
      centro[0] + raioModelo + mmParaModelo(1.5, escala),
      centro[1] - raioModelo - mmParaModelo(1.5, escala),
    ];
    out.textoAnotacao = { texto: anot, at };
    texts.push({ at, texto: anot, cor: tinta, fonteMm: FONTE_ANOTACAO_PREVENTIVO_MM });
  }
  return out;
}

/** Posição da chamada arrastável: devolve o componente com a chamada no ponto dado (atualização aditiva, sem mutar). */
export function comChamadaPreventivo(c: Component, at: { x: number; y: number }): Component {
  return { ...c, chamadaPlaca: { x: at.x, y: at.y } };
}
