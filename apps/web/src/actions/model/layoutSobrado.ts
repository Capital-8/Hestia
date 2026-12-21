/**
 * Planejador arquitetônico determinístico de sobrado (2 pavimentos alinhados):
 * - Superior íntimo (1 a 4 quartos/suítes, closet master quando amplo, banheiros e circulação compacta);
 * - Térreo social empilhado sob o superior via `planejarTerreoSobrado`;
 * - Escada escolhida automaticamente ou explícita ('U', 'L', 'reta') com guarda-corpo superior.
 */

import { ActionError } from '@hestia/action-api';
import type { Vec2 } from '@hestia/geom';
import { defaultUnits, formatQuantity, type Lang } from '@hestia/model';
import {
  acharParedeEntre,
  distribuir,
  r4,
  subdividirParedes,
  validarFluxoPlanejado,
  type AmbientePlanejado,
  type CelulaGrid,
  type PortaPlanejada,
} from './layoutCasa.ts';
import {
  montarPlanoEscadaSobrado,
  paredesComJanelas,
  planejarTerreoSobrado,
  type PlanoEscadaSobrado,
} from './layoutSobradoAux.ts';
import type { PlantaPavimento } from './plantaMaterializar.ts';

/** Texto de comprimento nas unidades padrão (planta sem projeto: mensagem de erro da ação). */
const fmtM = (v: number): string => formatQuantity(defaultUnits(), 'length', v);

export type { PlanoEscadaSobrado } from './layoutSobradoAux.ts';
export type FormatoEscadaSobrado = 'auto' | 'reta' | 'L' | 'U';

export interface ProgramaSobrado {
  readonly origem: Vec2;
  readonly cozinhaIntegrada: boolean;
  readonly lavabo: boolean;
  readonly lavanderia: boolean;
  readonly quartosTerreo: number;
  readonly quartosSuperior: number;
  readonly suites: number;
  readonly banheirosSuperior: number;
  readonly escadaFormato: FormatoEscadaSobrado;
  readonly espelhos: number;
  readonly piso: number;
  readonly largura?: number;
  readonly profundidade?: number;
  readonly lang?: Lang;
}

export interface PlantaSobrado {
  readonly largura: number;
  readonly profundidade: number;
  readonly terreo: PlantaPavimento;
  readonly superior: PlantaPavimento;
  readonly escada: PlanoEscadaSobrado;
}

interface SlotGrid {
  readonly chave: string;
  readonly nome: string;
  readonly uso: AmbientePlanejado['uso'];
  readonly prefW: number;
  readonly minW: number;
  readonly suiteAlvo?: string;
}

const W_ESCADA = 0.95;
const PATAMAR = 0.95;
const GAP_U = 0.1;
const LARG_BANHO = 1.75;
const LARG_CLOSET = 2.6;

function validarPrograma(prog: ProgramaSobrado): void {
  if (!Number.isInteger(prog.quartosTerreo) || prog.quartosTerreo < 0 || prog.quartosTerreo > 2) {
    throw new ActionError('invalid_params', '"quartosTerreo" deve ser um inteiro entre 0 e 2');
  }
  if (!Number.isInteger(prog.quartosSuperior) || prog.quartosSuperior < 1 || prog.quartosSuperior > 4) {
    throw new ActionError('invalid_params', '"quartosSuperior" deve ser um inteiro entre 1 e 4');
  }
  if (!Number.isInteger(prog.suites) || prog.suites < 0 || prog.suites > prog.quartosSuperior) {
    throw new ActionError('invalid_params', '"suites" deve ser um inteiro entre 0 e "quartosSuperior"');
  }
  const banMin = Math.max(1, prog.suites);
  if (!Number.isInteger(prog.banheirosSuperior) || prog.banheirosSuperior < banMin || prog.banheirosSuperior > 4) {
    throw new ActionError('invalid_params', `"banheirosSuperior" deve ser um inteiro entre ${banMin} e 4`);
  }
  if (prog.espelhos < 4) {
    throw new ActionError('invalid_params', 'desnível entre pavimentos exige ao menos 4 espelhos para escada de sobrado');
  }
}

function escolherFormato(prog: ProgramaSobrado): 'reta' | 'L' | 'U' {
  if (prog.escadaFormato !== 'auto') return prog.escadaFormato;
  if (prog.largura !== undefined && prog.largura >= 11.4 && prog.profundidade !== undefined && prog.profundidade <= 8.6) {
    return 'L';
  }
  return 'U';
}

function nomesQuartosSuperior(q: number, suites: number): Array<{ chave: string; nome: string; ehSuite: boolean }> {
  const out: Array<{ chave: string; nome: string; ehSuite: boolean }> = [];
  for (let i = 1; i <= q; i++) {
    const ehSuite = i <= suites;
    const chave = `sup_q${i}`;
    const nome = ehSuite ? (suites === 1 ? 'Suíte Master' : i === 1 ? 'Suíte 1 (Master)' : `Suíte ${i}`) : q === 1 ? 'Quarto' : `Quarto ${i}`;
    out.push({ chave, nome, ehSuite });
  }
  return out;
}

/** Gera a geometria de planta dos dois pavimentos alinhados e o croqui da escada. */
export function planejarSobrado(prog: ProgramaSobrado): PlantaSobrado {
  validarPrograma(prog);
  const formato = escolherFormato(prog);

  const x0 = r4(prog.origem.x);
  const y0 = r4(prog.origem.y);

  const n1U = Math.ceil(prog.espelhos / 2);
  const n1L = Math.min(prog.espelhos - 2, Math.max(2, Math.ceil(prog.espelhos * 0.53)));
  const n2L = prog.espelhos - n1L;
  const uLen = ((formato === 'L' ? n1L : n1U) - 1) * prog.piso + PATAMAR;
  const retaLen = (prog.espelhos - 1) * prog.piso;

  const wEscBay =
    formato === 'U'
      ? Math.max(2.35, r4(2 * W_ESCADA + GAP_U + 0.35))
      : formato === 'L'
        ? Math.max(4.35, r4(0.22 + W_ESCADA + (n2L - 1) * prog.piso + 1.25))
        : 0;

  const dFrentePref = formato === 'reta' ? 3.85 : Math.max(3.6, r4(uLen + 0.42));
  const dFrenteMin = formato === 'reta' ? 3.3 : Math.max(3.5, r4(uLen + 0.32));
  const dCircPref = formato === 'reta' ? 2.4 : 1.25;
  const dCircMin = formato === 'reta' ? 2.3 : 1.2;

  const faixasD = [
    { pref: dFrentePref, min: dFrenteMin },
    { pref: dCircPref, min: dCircMin },
    { pref: 3.45, min: 3.0 },
  ];
  const minD = faixasD.reduce((s, f) => s + f.min, 0);
  const prefD = faixasD.reduce((s, f) => s + f.pref, 0);
  const D = prog.profundidade ?? r4(prefD);
  if (D + 1e-4 < minD) {
    throw new ActionError('invalid_params', `profundidade (${fmtM(D)}) menor que o mínimo (${fmtM(minD)})`, {
      profundidade: D,
      minima: r4(minD),
    });
  }
  const [dFrente, dCirc] = distribuir(faixasD, D);
  const y1 = r4(y0 + dFrente!);
  const y2 = r4(y0 + dFrente! + dCirc!);
  const y3 = r4(y0 + D);

  const qDefs = nomesQuartosSuperior(prog.quartosSuperior, prog.suites);
  const rearBathCount = prog.quartosSuperior === 1 ? 1 : Math.min(2, prog.banheirosSuperior);
  const frontBathCount = prog.quartosSuperior === 1 ? 0 : prog.banheirosSuperior >= 3 ? 1 : 0;

  const rearSupSlots: SlotGrid[] = [];
  if (prog.quartosSuperior === 1) {
    rearSupSlots.push({ chave: 'sup_q1', nome: qDefs[0]!.nome, uso: 'quarto', prefW: 3.8, minW: 3.1 });
    rearSupSlots.push({ chave: 'sup_b1', nome: 'Banheiro', uso: 'banho', prefW: LARG_BANHO, minW: 1.55, suiteAlvo: qDefs[0]!.ehSuite ? 'sup_q1' : undefined });
    rearSupSlots.push({ chave: 'sup_est', nome: 'Escritório', uso: 'escritorio', prefW: 2.6, minW: 2.15 });
  } else {
    rearSupSlots.push({ chave: qDefs[1]!.chave, nome: qDefs[1]!.nome, uso: 'quarto', prefW: 3.45, minW: 3.0 });
    for (let i = 1; i <= rearBathCount; i++) {
      const idxB = frontBathCount + i;
      const ehSuiteB = i === 1 && prog.suites >= 2 ? qDefs[1]!.chave : i === 2 && prog.suites >= 3 ? qDefs[2]?.chave : undefined;
      rearSupSlots.push({
        chave: `sup_br_${i}`,
        nome: ehSuiteB ? `Banheiro ${qDefs[ehSuiteB === qDefs[1]!.chave ? 1 : 2]!.nome}` : rearBathCount === 1 ? 'Banheiro Social' : `Banheiro ${idxB}`,
        uso: 'banho',
        prefW: LARG_BANHO,
        minW: 1.55,
        suiteAlvo: ehSuiteB,
      });
    }
    if (prog.quartosSuperior === 2) {
      rearSupSlots.push({ chave: 'sup_est', nome: 'Escritório', uso: 'escritorio', prefW: 2.8, minW: 2.2 });
    } else if (prog.quartosSuperior === 3) {
      rearSupSlots.push({ chave: qDefs[2]!.chave, nome: qDefs[2]!.nome, uso: 'quarto', prefW: 3.7, minW: 3.1 });
    } else {
      rearSupSlots.push({ chave: qDefs[2]!.chave, nome: qDefs[2]!.nome, uso: 'quarto', prefW: 3.3, minW: 2.9 });
      if (prog.banheirosSuperior >= 4) {
        rearSupSlots.push({
          chave: 'sup_br_extra',
          nome: prog.suites >= 4 ? 'Banheiro Suíte 4' : 'Banheiro Extra',
          uso: 'banho',
          prefW: 2.2,
          minW: 2.15,
          suiteAlvo: prog.suites >= 4 ? qDefs[3]!.chave : undefined,
        });
      }
      rearSupSlots.push({ chave: qDefs[3]!.chave, nome: qDefs[3]!.nome, uso: 'quarto', prefW: 3.55, minW: 3.05 });
    }
  }

  const frontWetW = frontBathCount > 0 ? frontBathCount * LARG_BANHO : prog.lavabo || prog.quartosTerreo > 0 ? LARG_BANHO : 0;
  const minWFront =
    formato === 'reta'
      ? Math.max(1.3 + retaLen + 1.3 + 3.0, frontWetW + 3.4)
      : wEscBay + (frontBathCount > 0 ? frontBathCount * 1.55 : 0) + 3.2;
  const minWRear = rearSupSlots.reduce((s, a) => s + a.minW, 0);
  const minW = Math.max(minWFront, minWRear);
  const prefWRear = rearSupSlots.reduce((s, a) => s + a.prefW, 0);
  const prefWBase = Math.max(minWFront + 0.3, prefWRear);
  const prefW = formato === 'L' ? Math.max(prefWBase, r4(wEscBay + LARG_BANHO + 5.7)) : prefWBase;

  const W = prog.largura ?? r4(prefW);
  if (W + 1e-4 < minW) {
    throw new ActionError('invalid_params', `largura (${fmtM(W)}) menor que o mínimo (${fmtM(minW)})`, {
      largura: W,
      minima: r4(minW),
    });
  }
  const xEnd = r4(x0 + W);

  const wsRear = distribuir(rearSupSlots.map((s) => ({ pref: s.prefW, min: s.minW })), W);
  const rearBoxes = new Map<string, { x0: number; x1: number; slot: SlotGrid }>();
  let cx = x0;
  rearSupSlots.forEach((s, i) => {
    const nx = i === rearSupSlots.length - 1 ? xEnd : r4(cx + wsRear[i]!);
    rearBoxes.set(s.chave, { x0: cx, x1: nx, slot: s });
    cx = nx;
  });

  const xEsc = r4(x0 + wEscBay);
  const frontBathStart = formato === 'reta' ? x0 : xEsc;
  const frontBathEnd = r4(frontBathStart + frontBathCount * LARG_BANHO);

  const eastRearSlot = rearSupSlots[rearSupSlots.length - 1]!;
  const eastRearBox = rearBoxes.get(eastRearSlot.chave)!;
  const xMinCorr = Math.max(formato === 'reta' ? x0 + 1.3 + retaLen + 1.55 : x0 + 3.5, frontBathEnd + 1.45);
  const estendeEastRear = eastRearBox.x1 - eastRearBox.x0 >= 2.85 && eastRearBox.x0 >= xMinCorr;
  const xCorrEnd = estendeEastRear ? eastRearBox.x0 : xEnd;

  const celulasSup: CelulaGrid[] = [];
  const ambsSup: AmbientePlanejado[] = [];
  const frontSpan = xEnd - frontBathEnd;
  // Closet é ligação interna da suíte: só nasce quando o quarto da frente é suíte (nunca ligado à sala íntima).
  const temClosetMaster = prog.quartosSuperior >= 2 && prog.suites >= 1 && frontSpan >= 7.8;
  const closetEnd = temClosetMaster ? r4(frontBathEnd + Math.max(LARG_CLOSET, frontSpan - 7.3)) : frontBathEnd;
  const supFrontKey = prog.quartosSuperior === 1 ? 'sup_estar' : qDefs[0]!.chave;
  const supFrontNome = prog.quartosSuperior === 1 ? 'Sala Íntima' : qDefs[0]!.nome;
  const supFrontUso: AmbientePlanejado['uso'] = prog.quartosSuperior === 1 ? 'sala' : 'quarto';

  if (formato !== 'reta') celulasSup.push({ chave: 'circulacao', x0, y0, x1: xEsc, y1 });
  for (let b = 0; b < frontBathCount; b++) {
    const bx0 = r4(frontBathStart + b * LARG_BANHO);
    const bx1 = b === frontBathCount - 1 ? frontBathEnd : r4(bx0 + LARG_BANHO);
    const bKey = `sup_bf_${b + 1}`;
    const bNome = b === 0 && prog.suites >= 1 && prog.quartosSuperior >= 2 ? `Banheiro ${qDefs[0]!.nome}` : `Banheiro Frontal ${b + 1}`;
    celulasSup.push({ chave: bKey, x0: bx0, y0, x1: bx1, y1 });
    ambsSup.push({ chave: bKey, nome: bNome, uso: 'banho', x0: bx0, y0, x1: bx1, y1 });
  }
  if (temClosetMaster) {
    celulasSup.push({ chave: 'sup_closet', x0: frontBathEnd, y0, x1: closetEnd, y1 });
    ambsSup.push({ chave: 'sup_closet', nome: 'Closet Master', uso: 'closet', x0: frontBathEnd, y0, x1: closetEnd, y1 });
  }
  celulasSup.push({ chave: supFrontKey, x0: closetEnd, y0, x1: xEnd, y1 });
  ambsSup.push({ chave: supFrontKey, nome: supFrontNome, uso: supFrontUso, x0: closetEnd, y0, x1: xEnd, y1 });

  celulasSup.push({ chave: 'circulacao', x0, y0: y1, x1: xCorrEnd, y1: y2 });
  const sementeCirc: Vec2 =
    formato === 'reta'
      ? { x: x0 + 1.3 + retaLen / 2, y: r4(y1 + dCirc! - 0.55) }
      : { x: Math.min(r4((xEsc + xCorrEnd) / 2), r4(xEsc + 0.7)), y: r4((y1 + y2) / 2) };
  ambsSup.push({ chave: 'circulacao', nome: 'Circulação', uso: 'circulacao', x0, y0: y1, x1: xCorrEnd, y1: y2, semente: sementeCirc });

  for (const [k, box] of rearBoxes.entries()) {
    const ry0 = estendeEastRear && k === eastRearSlot.chave ? y1 : y2;
    celulasSup.push({ chave: k, x0: box.x0, y0: ry0, x1: box.x1, y1: y3 });
    ambsSup.push({ chave: k, nome: box.slot.nome, uso: box.slot.uso, x0: box.x0, y0: ry0, x1: box.x1, y1: y3 });
  }

  const paredesSup = subdividirParedes(celulasSup);
  const portasSup: PortaPlanejada[] = [];
  const pFrontQ = acharParedeEntre(paredesSup, supFrontKey, 'circulacao');
  if (pFrontQ) {
    portasSup.push({
      paredeChave: pFrontQ.chave,
      ambienteDestino: supFrontKey,
      tipoPreferido: 'interna',
      alinhamento: formato === 'reta' ? 'fim' : 'inicio',
      afastamento: 0.15,
    });
  }
  if (temClosetMaster) {
    const pCl = acharParedeEntre(paredesSup, 'sup_closet', supFrontKey);
    if (pCl) portasSup.push({ paredeChave: pCl.chave, ambienteDestino: 'sup_closet', tipoPreferido: 'vao', alinhamento: 'inicio', afastamento: 0.25 });
  }
  for (let b = 0; b < frontBathCount; b++) {
    const bKey = `sup_bf_${b + 1}`;
    const alvoSuite = temClosetMaster ? 'sup_closet' : supFrontKey;
    const pSuite = b === frontBathCount - 1 ? acharParedeEntre(paredesSup, bKey, alvoSuite) : undefined;
    const pHorizCirc = paredesSup.find(
      (p) => Math.abs(p.a.y - p.b.y) < 1e-4 && ((p.entre[0] === bKey && p.entre[1] === 'circulacao') || (p.entre[1] === bKey && p.entre[0] === 'circulacao')),
    );
    const pAlt = pSuite ?? pHorizCirc ?? acharParedeEntre(paredesSup, bKey, 'circulacao');
    if (pAlt) portasSup.push({ paredeChave: pAlt.chave, ambienteDestino: bKey, tipoPreferido: 'banho', alinhamento: 'inicio', afastamento: 0.15 });
  }
  for (const [k, box] of rearBoxes.entries()) {
    const alvo = box.slot.suiteAlvo;
    if (alvo) {
      const pS = acharParedeEntre(paredesSup, k, alvo);
      if (pS) {
        portasSup.push({ paredeChave: pS.chave, ambienteDestino: k, tipoPreferido: 'banho', alinhamento: 'inicio', afastamento: 0.15 });
        continue;
      }
    }
    const pC =
      paredesSup.find(
        (p) => Math.abs(p.a.y - p.b.y) < 1e-4 && ((p.entre[0] === k && p.entre[1] === 'circulacao') || (p.entre[1] === k && p.entre[0] === 'circulacao')),
      ) ?? acharParedeEntre(paredesSup, k, 'circulacao');
    if (pC) {
      const vertical = Math.abs(pC.a.x - pC.b.x) < 1e-4;
      const alinhamento = vertical ? 'centro' : k === qDefs[1]?.chave || box.x0 < xEsc + 0.5 ? 'fim' : 'inicio';
      portasSup.push({
        paredeChave: pC.chave,
        ambienteDestino: k,
        tipoPreferido: box.slot.uso === 'banho' ? 'banho' : 'interna',
        alinhamento,
        afastamento: 0.15,
      });
    }
  }

  const firstRearBath = rearSupSlots.find((s) => s.uso === 'banho')!;
  const lastRearBath = [...rearSupSlots].reverse().find((s) => s.uso === 'banho' && s.chave !== 'sup_br_extra')!;
  const brExtraBox = rearBoxes.get('sup_br_extra');

  const terreo = planejarTerreoSobrado({
    x0,
    y0,
    y2,
    y3,
    xEnd,
    xEsc,
    frontBathStart,
    frontBathCount,
    largBanho: LARG_BANHO,
    formato,
    lavabo: prog.lavabo,
    lavanderia: prog.lavanderia,
    quartosTerreo: prog.quartosTerreo,
    banheirosSuperior: prog.banheirosSuperior,
    xWetRearL: rearBoxes.get(firstRearBath.chave)!.x0,
    xWetRearR: rearBoxes.get(lastRearBath.chave)!.x1,
    brExtraBox: brExtraBox ? { x0: brExtraBox.x0, x1: brExtraBox.x1 } : undefined,
  });
  const superior: PlantaPavimento = {
    ambientes: ambsSup,
    paredes: paredesSup,
    portas: portasSup,
    janelas: paredesComJanelas(ambsSup, paredesSup, new Set([supFrontKey, eastRearSlot.chave])),
  };
  validarFluxoPlanejado(terreo, prog.lang, 'terreo');
  validarFluxoPlanejado(superior, prog.lang, 'superior');
  return {
    largura: W,
    profundidade: D,
    terreo,
    superior,
    escada: montarPlanoEscadaSobrado({
      formato,
      x0,
      y0,
      y1,
      uLen,
      retaLen,
      n1U,
      n1L,
      n2L,
      piso: prog.piso,
      wEscada: W_ESCADA,
      patamar: PATAMAR,
      gapU: GAP_U,
    }),
  };
}
