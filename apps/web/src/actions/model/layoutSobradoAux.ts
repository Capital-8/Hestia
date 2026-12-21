/**
 * Auxiliares do planejador de sobrado (`layoutSobrado.ts`): pavimento térreo empilhado sob o superior
 * e croqui da escada + guarda-corpo superior.
 */

import type { Vec2 } from '@hestia/geom';
import {
  acharParedeEntre,
  r4,
  subdividirParedes,
  type AmbientePlanejado,
  type CelulaGrid,
  type JanelaPlanejada,
  type ParedePlanejada,
  type PortaPlanejada,
} from './layoutCasa.ts';
import type { PlantaPavimento } from './plantaMaterializar.ts';

export interface CaixaRear {
  readonly x0: number;
  readonly x1: number;
  readonly uso: AmbientePlanejado['uso'];
  readonly chave: string;
}

export interface PlanoEscadaSobrado {
  readonly formato: 'reta' | 'L' | 'U';
  readonly base: Vec2;
  readonly rotation: number;
  readonly width: number;
  readonly turn: 'left' | 'right';
  readonly landingDepth: number;
  readonly gap: number;
  readonly risersFirst?: number;
  readonly openingRect: boolean;
  readonly openingMargin: number;
  readonly guardaCaminho: readonly Vec2[];
}

export interface ParamsTerreoSobrado {
  readonly x0: number;
  readonly y0: number;
  readonly y2: number;
  readonly y3: number;
  readonly xEnd: number;
  readonly xEsc: number;
  readonly frontBathStart: number;
  readonly frontBathCount: number;
  readonly largBanho: number;
  readonly formato: 'reta' | 'L' | 'U';
  readonly lavabo: boolean;
  readonly lavanderia: boolean;
  readonly quartosTerreo: number;
  readonly banheirosSuperior: number;
  readonly xWetRearL: number;
  readonly xWetRearR: number;
  readonly brExtraBox: { x0: number; x1: number } | undefined;
}

export function paredesComJanelas(
  ambs: readonly AmbientePlanejado[],
  paredes: readonly ParedePlanejada[],
  multiJanela: ReadonlySet<string>,
): JanelaPlanejada[] {
  const out: JanelaPlanejada[] = [];
  for (const amb of ambs) {
    if (amb.uso === 'circulacao') continue;
    const ext = paredes.filter((p) => p.externa && (p.entre[0] === amb.chave || p.entre[1] === amb.chave));
    if (ext.length === 0) continue;
    const horiz = ext.find((p) => Math.abs(p.a.y - p.b.y) < 1e-4);
    const prim = horiz ?? ext[0]!;
    const tipoPreferido: JanelaPlanejada['tipoPreferido'] =
      amb.uso === 'banho' || amb.uso === 'lavabo' ? 'banho' : amb.uso === 'sala' ? 'sala' : 'padrao';
    out.push({ paredeChave: prim.chave, ambienteChave: amb.chave, tipoPreferido });
    if (multiJanela.has(amb.chave) && ext.length >= 2) {
      const seg = ext.find((p) => p.chave !== prim.chave && Math.hypot(p.b.x - p.a.x, p.b.y - p.a.y) >= 1.9);
      if (seg) out.push({ paredeChave: seg.chave, ambienteChave: amb.chave, tipoPreferido });
    }
  }
  return out;
}

/** Planeja o pavimento térreo com prumadas alinhadas sob os banheiros e cozinhas do superior. */
export function planejarTerreoSobrado(o: ParamsTerreoSobrado): PlantaPavimento {
  const { x0, y0, y2, y3, xEnd, xEsc, frontBathStart, frontBathCount, largBanho, formato, xWetRearL, xWetRearR } = o;
  const xLavL = frontBathCount > 0 ? frontBathStart : formato === 'reta' ? x0 : xEsc;
  const xLavR = r4(xLavL + largBanho);
  const temBanhoTerreo = o.lavabo || o.quartosTerreo > 0 || frontBathCount > 0;
  const yLavTop = r4(y0 + (o.quartosTerreo > 0 ? 2.4 : 2.15));
  const separarHall = (formato === 'U' || formato === 'L') && temBanhoTerreo && xEnd - xLavR >= 3.2;
  // Quartos no térreo sempre abrem para uma circulação/hall: uma faixa de hall corre junto à faixa dos fundos.
  const yHallFundo = r4(y2 - 1.0);
  const temHallFundo = o.quartosTerreo > 0 && yHallFundo > yLavTop + 0.2;
  const yFrenteFim = temHallFundo ? yHallFundo : y2;

  const celulasTer: CelulaGrid[] = [];
  const ambsTer: AmbientePlanejado[] = [];
  let frenteTemJantar = false;

  if (separarHall) {
    celulasTer.push({ chave: 'lavabo', x0: xLavL, y0, x1: xLavR, y1: yLavTop });
    ambsTer.push({
      chave: 'lavabo',
      nome: o.quartosTerreo > 0 ? 'Banheiro Social' : 'Lavabo',
      uso: o.quartosTerreo > 0 ? 'banho' : 'lavabo',
      x0: xLavL,
      y0,
      x1: xLavR,
      y1: yLavTop,
    });
    celulasTer.push({ chave: 'hall_ter', x0, y0, x1: xLavL, y1: yLavTop });
    celulasTer.push({ chave: 'hall_ter', x0, y0: yLavTop, x1: xLavR, y1: yFrenteFim });
    if (temHallFundo) celulasTer.push({ chave: 'hall_ter', x0, y0: yHallFundo, x1: xEnd, y1: y2 });
    ambsTer.push({
      chave: 'hall_ter',
      nome: 'Hall da Escada',
      uso: 'circulacao',
      x0,
      y0,
      x1: temHallFundo ? xEnd : xLavR,
      y1: y2,
      semente: { x: r4((xLavL + xLavR) / 2), y: r4((yLavTop + yFrenteFim) / 2) },
    });

    frenteTemJantar = xEnd - xLavR >= 7.6;
    const xSalaSplit = frenteTemJantar ? r4(Math.min(xEnd - 2.8, xLavR + 4.2)) : xEnd;
    celulasTer.push({ chave: 'sala', x0: xLavR, y0, x1: xSalaSplit, y1: yFrenteFim });
    ambsTer.push({ chave: 'sala', nome: 'Sala de Estar', uso: 'sala', x0: xLavR, y0, x1: xSalaSplit, y1: yFrenteFim });
    if (frenteTemJantar) {
      celulasTer.push({ chave: 'jantar', x0: xSalaSplit, y0, x1: xEnd, y1: yFrenteFim });
      ambsTer.push({ chave: 'jantar', nome: 'Sala de Jantar', uso: 'jantar', x0: xSalaSplit, y0, x1: xEnd, y1: yFrenteFim });
    }
  } else {
    frenteTemJantar = xEnd - xLavR >= 5.45;
    const xSalaSplit = frenteTemJantar ? r4(Math.min(xEnd - 2.65, Math.max(xLavR + 2.8, r4(x0 + (xEnd - x0) * 0.65)))) : xEnd;
    if (temBanhoTerreo) {
      celulasTer.push({ chave: 'lavabo', x0: xLavL, y0, x1: xLavR, y1: yLavTop });
      ambsTer.push({
        chave: 'lavabo',
        nome: o.quartosTerreo > 0 ? 'Banheiro Social' : 'Lavabo',
        uso: o.quartosTerreo > 0 ? 'banho' : 'lavabo',
        x0: xLavL,
        y0,
        x1: xLavR,
        y1: yLavTop,
      });
      if (xLavL > x0 + 1e-4) celulasTer.push({ chave: 'sala', x0, y0, x1: xLavL, y1: yLavTop });
      celulasTer.push({ chave: 'sala', x0: xLavR, y0, x1: xSalaSplit, y1: yLavTop });
      if (yFrenteFim > yLavTop + 1e-4) celulasTer.push({ chave: 'sala', x0, y0: yLavTop, x1: xSalaSplit, y1: yFrenteFim });
    } else {
      celulasTer.push({ chave: 'sala', x0, y0, x1: xSalaSplit, y1: yFrenteFim });
    }
    const xSemente = temBanhoTerreo ? r4((xLavR + xSalaSplit) / 2) : r4((x0 + xSalaSplit) / 2);
    ambsTer.push({
      chave: 'sala',
      nome: 'Sala de Estar',
      uso: 'sala',
      x0,
      y0,
      x1: xSalaSplit,
      y1: yFrenteFim,
      semente: { x: xSemente, y: r4((y0 + yFrenteFim) / 2) },
    });
    if (frenteTemJantar) {
      celulasTer.push({ chave: 'jantar', x0: xSalaSplit, y0, x1: xEnd, y1: yFrenteFim });
      ambsTer.push({ chave: 'jantar', nome: 'Sala de Jantar', uso: 'jantar', x0: xSalaSplit, y0, x1: xEnd, y1: yFrenteFim });
    }
    if (temHallFundo) {
      celulasTer.push({ chave: 'hall_ter', x0, y0: yHallFundo, x1: xEnd, y1: y2 });
      ambsTer.push({
        chave: 'hall_ter',
        nome: 'Hall da Escada',
        uso: 'circulacao',
        x0,
        y0: yHallFundo,
        x1: xEnd,
        y1: y2,
        semente: { x: r4((x0 + xEnd) / 2), y: r4((yHallFundo + y2) / 2) },
      });
    }
  }

  if (xWetRearL > x0 + 1e-4) {
    const ch = o.quartosTerreo >= 1 ? 'ter_q1' : 'ter_est';
    const nm = o.quartosTerreo >= 1 ? 'Quarto Térreo' : 'Escritório';
    celulasTer.push({ chave: ch, x0, y0: y2, x1: xWetRearL, y1: y3 });
    ambsTer.push({ chave: ch, nome: nm, uso: o.quartosTerreo >= 1 ? 'quarto' : 'escritorio', x0, y0: y2, x1: xWetRearL, y1: y3 });
  }

  const temServEast = o.lavanderia || o.banheirosSuperior >= 4;
  const xServAuto = r4(Math.min(xEnd - 2.15, Math.max(xWetRearL + 2.45, xEnd - 2.2)));
  const xServL = o.brExtraBox ? o.brExtraBox.x0 : xServAuto;
  const xServR = o.brExtraBox ? o.brExtraBox.x1 : xEnd;
  const cozFinalX1 = temServEast
    ? xServL
    : o.quartosTerreo >= 2
      ? Math.max(xWetRearR, r4(xEnd - 3.2))
      : xEnd - xWetRearR >= 2.8
        ? xWetRearR
        : xEnd;

  celulasTer.push({ chave: 'cozinha', x0: xWetRearL, y0: y2, x1: cozFinalX1, y1: y3 });
  ambsTer.push({ chave: 'cozinha', nome: 'Cozinha', uso: 'cozinha', x0: xWetRearL, y0: y2, x1: cozFinalX1, y1: y3 });

  if (temServEast) {
    celulasTer.push({ chave: 'servico', x0: xServL, y0: y2, x1: xServR, y1: y3 });
    ambsTer.push({ chave: 'servico', nome: 'Área de Serviço', uso: 'servico', x0: xServL, y0: y2, x1: xServR, y1: y3 });
    if (xServR < xEnd - 1e-4) {
      const chE = o.quartosTerreo >= 2 ? 'ter_q2' : 'ter_var';
      const nmE = o.quartosTerreo >= 2 ? 'Quarto Térreo 2' : 'Varanda Gourmet';
      celulasTer.push({ chave: chE, x0: xServR, y0: y2, x1: xEnd, y1: y3 });
      ambsTer.push({ chave: chE, nome: nmE, uso: o.quartosTerreo >= 2 ? 'quarto' : 'sala', x0: xServR, y0: y2, x1: xEnd, y1: y3 });
    }
  } else if (cozFinalX1 < xEnd - 1e-4) {
    const chE = o.quartosTerreo >= 2 ? 'ter_q2' : 'ter_jan_tras';
    const nmE = o.quartosTerreo >= 2 ? 'Quarto Térreo 2' : frenteTemJantar ? 'Varanda Gourmet' : 'Sala de Jantar';
    const usoE: AmbientePlanejado['uso'] = o.quartosTerreo >= 2 ? 'quarto' : frenteTemJantar ? 'sala' : 'jantar';
    celulasTer.push({ chave: chE, x0: cozFinalX1, y0: y2, x1: xEnd, y1: y3 });
    ambsTer.push({ chave: chE, nome: nmE, uso: usoE, x0: cozFinalX1, y0: y2, x1: xEnd, y1: y3 });
  }

  const paredesTer = subdividirParedes(celulasTer);
  const portasTer: PortaPlanejada[] = [];
  const sulSala = paredesTer
    .filter(
      (p) =>
        p.externa &&
        Math.abs(p.a.y - y0) < 1e-4 &&
        Math.abs(p.b.y - y0) < 1e-4 &&
        (p.entre[0] === 'sala' || p.entre[1] === 'sala') &&
        Math.min(p.a.x, p.b.x) >= xLavR - 1e-4,
    )
    .sort((a, b) => Math.abs(b.b.x - b.a.x) - Math.abs(a.b.x - a.a.x))[0];
  const pEnt = sulSala ?? acharParedeEntre(paredesTer, 'sala', 'exterior');
  if (pEnt) {
    portasTer.push({
      paredeChave: pEnt.chave,
      ambienteDestino: 'sala',
      tipoPreferido: 'entrada',
      alinhamento: sulSala ? 'inicio' : formato === 'reta' ? 'fim' : 'centro',
      afastamento: 0.2,
    });
  }
  const pHallSala = ambsTer.some((a) => a.chave === 'hall_ter') ? acharParedeEntre(paredesTer, 'hall_ter', 'sala') : undefined;
  if (pHallSala) portasTer.push({ paredeChave: pHallSala.chave, ambienteDestino: 'sala', tipoPreferido: 'vao', alinhamento: 'fim', afastamento: 0.2 });

  const pSalaJan = acharParedeEntre(paredesTer, 'sala', 'jantar');
  if (pSalaJan) portasTer.push({ paredeChave: pSalaJan.chave, ambienteDestino: 'jantar', tipoPreferido: 'vao', alinhamento: 'centro', afastamento: 0.2 });

  const pCozSala =
    acharParedeEntre(paredesTer, 'cozinha', 'sala') ??
    acharParedeEntre(paredesTer, 'cozinha', 'jantar') ??
    acharParedeEntre(paredesTer, 'cozinha', 'hall_ter');
  if (pCozSala) portasTer.push({ paredeChave: pCozSala.chave, ambienteDestino: 'cozinha', tipoPreferido: 'vao', alinhamento: 'centro', afastamento: 0.2 });

  if (temBanhoTerreo) {
    if (separarHall) {
      const pLav =
        paredesTer.find(
          (p) =>
            Math.abs(p.a.y - yLavTop) < 1e-4 &&
            Math.abs(p.b.y - yLavTop) < 1e-4 &&
            ((p.entre[0] === 'lavabo' && p.entre[1] === 'hall_ter') || (p.entre[1] === 'lavabo' && p.entre[0] === 'hall_ter')),
        ) ?? acharParedeEntre(paredesTer, 'lavabo', 'hall_ter');
      if (pLav) portasTer.push({ paredeChave: pLav.chave, ambienteDestino: 'lavabo', tipoPreferido: 'banho', alinhamento: 'centro', afastamento: 0.15 });
    } else {
      const pLav =
        paredesTer.find(
          (p) =>
            Math.abs(p.a.x - xLavR) < 1e-4 &&
            Math.abs(p.b.x - xLavR) < 1e-4 &&
            ((p.entre[0] === 'lavabo' && p.entre[1] === 'sala') || (p.entre[1] === 'lavabo' && p.entre[0] === 'sala')),
        ) ?? acharParedeEntre(paredesTer, 'lavabo', 'sala');
      if (pLav) portasTer.push({ paredeChave: pLav.chave, ambienteDestino: 'lavabo', tipoPreferido: 'banho', alinhamento: 'inicio', afastamento: 0.15 });
    }
  }

  for (const ch of ['ter_q1', 'ter_est', 'ter_q2', 'ter_jan_tras', 'ter_var']) {
    if (!ambsTer.some((a) => a.chave === ch)) continue;
    const p =
      (ch === 'ter_jan_tras' ? acharParedeEntre(paredesTer, ch, 'sala') ?? acharParedeEntre(paredesTer, ch, 'cozinha') : undefined) ??
      acharParedeEntre(paredesTer, ch, 'hall_ter') ??
      acharParedeEntre(paredesTer, ch, 'sala') ??
      acharParedeEntre(paredesTer, ch, 'jantar');
    if (p) {
      portasTer.push({
        paredeChave: p.chave,
        ambienteDestino: ch,
        tipoPreferido: ch === 'ter_jan_tras' || ch === 'ter_var' ? 'vao' : 'interna',
        alinhamento: ch === 'ter_q1' || ch === 'ter_est' ? 'fim' : 'centro',
        afastamento: 0.15,
      });
    }
  }
  if (temServEast) {
    const pSC = acharParedeEntre(paredesTer, 'servico', 'cozinha');
    if (pSC) portasTer.push({ paredeChave: pSC.chave, ambienteDestino: 'servico', tipoPreferido: 'interna', alinhamento: 'centro', afastamento: 0.15 });
    const pSE = acharParedeEntre(paredesTer, 'servico', 'exterior');
    if (pSE) portasTer.push({ paredeChave: pSE.chave, ambienteDestino: 'servico', tipoPreferido: 'interna', alinhamento: 'inicio', afastamento: 0.15 });
  }

  return {
    ambientes: ambsTer,
    paredes: paredesTer,
    portas: portasTer,
    janelas: paredesComJanelas(ambsTer, paredesTer, new Set(['sala', 'jantar'])),
  };
}

export function montarPlanoEscadaSobrado(o: {
  formato: 'reta' | 'L' | 'U';
  x0: number;
  y0: number;
  y1: number;
  uLen: number;
  retaLen: number;
  n1U: number;
  n1L: number;
  n2L: number;
  piso: number;
  wEscada: number;
  patamar: number;
  gapU: number;
}): PlanoEscadaSobrado {
  const { formato, x0, y0, y1, uLen, retaLen, n1U, n1L, n2L, piso, wEscada, patamar, gapU } = o;
  if (formato === 'U') {
    const yBase = r4(y0 + 0.22 + uLen);
    return {
      formato: 'U',
      base: { x: r4(x0 + 0.22 + wEscada / 2), y: yBase },
      rotation: -Math.PI / 2,
      width: wEscada,
      turn: 'left',
      landingDepth: patamar,
      gap: gapU,
      risersFirst: n1U,
      openingRect: true,
      openingMargin: 0.05,
      guardaCaminho: [
        { x: r4(x0 + 0.16), y: r4(yBase + 0.08) },
        { x: r4(x0 + 0.22 + wEscada + gapU / 2), y: r4(yBase + 0.08) },
        { x: r4(x0 + 0.22 + wEscada + gapU / 2), y: r4(yBase - piso) },
      ],
    };
  }
  if (formato === 'L') {
    const yBase = r4(y0 + 0.22 + uLen);
    const xArr = r4(x0 + 0.22 + wEscada + (n2L - 1) * piso);
    return {
      formato: 'L',
      base: { x: r4(x0 + 0.22 + wEscada / 2), y: yBase },
      rotation: -Math.PI / 2,
      width: wEscada,
      turn: 'left',
      landingDepth: patamar,
      gap: 0,
      risersFirst: n1L,
      openingRect: false,
      openingMargin: 0.05,
      guardaCaminho: [
        { x: r4(x0 + 0.16), y: r4(yBase + 0.08) },
        { x: r4(x0 + 0.22 + wEscada + 0.08), y: r4(yBase + 0.08) },
        { x: r4(x0 + 0.22 + wEscada + 0.08), y: r4(y0 + 0.22 + wEscada + 0.08) },
        { x: r4(xArr - 0.02), y: r4(y0 + 0.22 + wEscada + 0.08) },
      ],
    };
  }
  const xPe = r4(x0 + 1.3);
  const xArr = r4(xPe + retaLen);
  const yMid = r4(y1 + 0.15 + wEscada / 2);
  const yGuarda = r4(y1 + 0.15 + wEscada + 0.08);
  return {
    formato: 'reta',
    base: { x: xPe, y: yMid },
    rotation: 0,
    width: wEscada,
    turn: 'left',
    landingDepth: patamar,
    gap: 0,
    openingRect: true,
    openingMargin: 0.05,
    guardaCaminho: [
      { x: r4(xPe - 0.05), y: r4(y1 + 0.12) },
      { x: r4(xPe - 0.05), y: yGuarda },
      { x: r4(xArr), y: yGuarda },
    ],
  };
}
