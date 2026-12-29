/* eslint-disable max-lines -- planejador determinístico de casa em faixas: geometria, paredes, portas e validação de fluxo na mesma passada. */
/**
 * Planejador determinístico de planta arquitetônica residencial em faixas retas:
 * frente social (sala, cozinha, área de serviço opcional), faixa central de circulação e fundos íntimos
 * (quartos, suítes e banheiros). Gera retângulos de ambientes, segmentos de parede já subdivididos nas junções
 * em T e plano topológico de portas e janelas.
 */

import { ActionError } from '@hestia/action-api';
import type { Vec2 } from '@hestia/geom';
import {
  analisarFluxo,
  defaultUnits,
  descreverViolacaoFluxo,
  formatQuantity,
  mensagemProgramaImpossivel,
  podeLigar,
  proporLigacoes,
  type Lang,
} from '@hestia/model';

/** Texto de comprimento nas unidades padrão (planta sem projeto: mensagem de erro da ação). */
const fmtM = (v: number): string => formatQuantity(defaultUnits(), 'length', v);

export interface ProgramaCasa {
  readonly origem: Vec2;
  readonly quartos: number;
  readonly suites: number;
  readonly banheiros: number;
  readonly cozinhaIntegrada: boolean;
  readonly lavanderia: boolean;
  readonly largura?: number;
  readonly profundidade?: number;
  readonly lang?: Lang;
}

export interface CelulaGrid {
  readonly chave: string;
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export interface AmbientePlanejado {
  readonly chave: string;
  readonly nome: string;
  readonly uso: 'sala' | 'cozinha' | 'servico' | 'circulacao' | 'quarto' | 'banho' | 'lavabo' | 'jantar' | 'escritorio' | 'closet';
  readonly suite?: boolean;
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly semente?: Vec2;
}

export interface ParedePlanejada {
  readonly chave: string;
  readonly a: Vec2;
  readonly b: Vec2;
  readonly externa: boolean;
  readonly entre: readonly [string, string];
}

export interface PortaPlanejada {
  readonly paredeChave: string;
  readonly ambienteDestino: string;
  readonly tipoPreferido: 'entrada' | 'interna' | 'banho' | 'vao';
  readonly alinhamento: 'inicio' | 'fim' | 'centro';
  readonly afastamento: number;
}

export interface JanelaPlanejada {
  readonly paredeChave: string;
  readonly ambienteChave: string;
  readonly tipoPreferido: 'sala' | 'padrao' | 'banho';
}

export interface PlantaCasa {
  readonly largura: number;
  readonly profundidade: number;
  readonly ambientes: readonly AmbientePlanejado[];
  readonly paredes: readonly ParedePlanejada[];
  readonly portas: readonly PortaPlanejada[];
  readonly janelas: readonly JanelaPlanejada[];
}

interface SlotLargura {
  readonly chave: string;
  readonly nome: string;
  readonly uso: AmbientePlanejado['uso'];
  readonly prefW: number;
  readonly minW: number;
  readonly suite?: boolean;
  readonly suiteLigadaA?: string;
}

export const r4 = (v: number): number => Math.round(v * 10000) / 10000;

/**
 * Confere a matriz de fluxo sobre a planta planejada (ambientes + portas + paredes). Se o programa pedido não puder
 * ser atendido sem violar a matriz, lança erro localizado explicando o conflito e a alternativa mais próxima.
 */
export function validarFluxoPlanejado(
  planta: {
    readonly ambientes: readonly AmbientePlanejado[];
    readonly paredes: readonly ParedePlanejada[];
    readonly portas: readonly PortaPlanejada[];
  },
  lang: Lang | undefined,
  pavimentoId = 'p0',
): void {
  const porChave = new Map(planta.ambientes.map((a) => [a.chave, a] as const));
  const paredePorChave = new Map(planta.paredes.map((p) => [p.chave, p] as const));
  const conexoes: Array<{ a: string; b: string; via?: string }> = [];
  for (const pd of planta.portas) {
    const parede = paredePorChave.get(pd.paredeChave);
    if (!parede) continue;
    const dest = pd.ambienteDestino;
    const outro = parede.entre[0] === dest ? parede.entre[1] : parede.entre[1] === dest ? parede.entre[0] : undefined;
    if (!outro || outro === dest) continue;
    if (outro !== 'exterior' && !porChave.has(outro)) continue;
    conexoes.push({ a: dest, b: outro, via: 'porta' });
  }
  const nos = planta.ambientes.map((a) => ({
    id: a.chave,
    uso: a.uso,
    nome: a.nome,
    ...(a.suite ? { suite: true } : {}),
    pavimentoId,
  }));
  const violacoes = analisarFluxo({ ambientes: nos, conexoes }, { exigirAlcance: true });
  if (violacoes.length === 0) return;
  const nomes = new Map(planta.ambientes.map((a) => [a.chave, a.nome] as const));
  const conflito = descreverViolacaoFluxo(lang, violacoes[0]!, nomes);
  const existentes = new Set(
    conexoes
      .filter((c) => c.b !== 'exterior')
      .map((c) => (c.a < c.b ? `${c.a}|${c.b}` : `${c.b}|${c.a}`)),
  );
  const propostas = proporLigacoes(nos);
  const textoLigacao = (l: (typeof propostas)[number]): string => `${nomes.get(l.a) ?? l.a} ↔ ${nomes.get(l.b) ?? l.b}`;
  const novas = propostas.filter((l) => !existentes.has(l.a < l.b ? `${l.a}|${l.b}` : `${l.b}|${l.a}`));
  const alternativa = (novas.length > 0 ? novas : propostas).slice(0, 6).map(textoLigacao).join('; ');
  throw new ActionError(
    'invalid_params',
    mensagemProgramaImpossivel(lang, conflito, alternativa || undefined),
    { conflito: violacoes.map((v) => v.tipo), alternativa: (novas.length > 0 ? novas : propostas).slice(0, 6) },
  );
}

export function distribuir(itens: readonly { pref: number; min: number }[], total: number): number[] {
  const sumMin = itens.reduce((s, i) => s + i.min, 0);
  const sumPref = itens.reduce((s, i) => s + i.pref, 0);
  const cru = itens.map((i) => {
    if (total >= sumPref - 1e-6) return (i.pref / sumPref) * total;
    const spanPref = Math.max(1e-6, sumPref - sumMin);
    return i.min + ((total - sumMin) / spanPref) * (i.pref - i.min);
  });
  const out: number[] = [];
  let acc = 0;
  for (let idx = 0; idx < cru.length; idx++) {
    if (idx === cru.length - 1) {
      out.push(r4(total - acc));
    } else {
      const val = r4(cru[idx]!);
      out.push(val);
      acc += val;
    }
  }
  return out;
}

function slotsTraseiros(quartos: number, suites: number, banheiros: number): SlotLargura[] {
  const slots: SlotLargura[] = [];
  const socialCount = Math.max(0, banheiros - suites);

  for (let i = 1; i <= suites; i++) {
    const qChave = `quarto_${i}`;
    const bChave = suites === 1 ? 'banho_suite' : `banho_suite_${i}`;
    const qNome = suites === 1 && quartos === 1 ? 'Suíte' : `Quarto ${i} (Suíte)`;
    const bNome = suites === 1 ? 'Banheiro Suíte' : `Banheiro Suíte ${i}`;
    slots.push({ chave: bChave, nome: bNome, uso: 'banho', prefW: 1.75, minW: 1.55, suite: true, suiteLigadaA: qChave });
    slots.push({ chave: qChave, nome: qNome, uso: 'quarto', prefW: 3.45, minW: 2.95, suite: true });
  }

  const comuns = quartos - suites;
  let sociaisRestantes = socialCount;
  const inserirSocial = (): void => {
    const idx = socialCount - sociaisRestantes + 1;
    slots.push({
      chave: socialCount === 1 ? 'banho_social' : `banho_social_${idx}`,
      nome: socialCount === 1 ? 'Banheiro' : `Banheiro ${idx}`,
      uso: 'banho',
      prefW: 1.75,
      minW: 1.55,
    });
    sociaisRestantes--;
  };

  if (comuns === 0) {
    while (sociaisRestantes > 0) inserirSocial();
    return slots;
  }

  for (let k = 0; k < comuns; k++) {
    const num = suites + k + 1;
    slots.push({
      chave: `quarto_${num}`,
      nome: quartos === 1 ? 'Quarto' : `Quarto ${num}`,
      uso: 'quarto',
      prefW: 3.4,
      minW: 2.95,
    });
    if (k === 0 && sociaisRestantes > 0) inserirSocial();
  }
  while (sociaisRestantes > 0) inserirSocial();
  return slots;
}

function slotsFrontais(cozinhaIntegrada: boolean, lavanderia: boolean): SlotLargura[] {
  const slots: SlotLargura[] = [];
  if (cozinhaIntegrada) {
    slots.push({ chave: 'sala', nome: 'Sala e Cozinha', uso: 'sala', prefW: 5.8, minW: 4.5 });
  } else {
    slots.push({ chave: 'sala', nome: 'Sala', uso: 'sala', prefW: 4.1, minW: 3.4 });
    slots.push({ chave: 'cozinha', nome: 'Cozinha', uso: 'cozinha', prefW: 2.9, minW: 2.5 });
  }
  if (lavanderia) {
    slots.push({ chave: 'servico', nome: 'Área de Serviço', uso: 'servico', prefW: 1.85, minW: 1.6 });
  }
  return slots;
}

function unicosOrdenados(nums: readonly number[]): number[] {
  const out: number[] = [];
  for (const n of [...nums].sort((a, b) => a - b)) {
    if (out.length === 0 || n - out[out.length - 1]! > 1e-4) out.push(n);
  }
  return out;
}

function retanguloNoPonto(celulas: readonly CelulaGrid[], x: number, y: number): CelulaGrid | undefined {
  return celulas.find((a) => x > a.x0 + 1e-5 && x < a.x1 - 1e-5 && y > a.y0 + 1e-5 && y < a.y1 - 1e-5);
}

/** Subdivide todas as bordas entre células ortogonais nas junções em T, evitando sobreposições. */
export function subdividirParedes(celulas: readonly CelulaGrid[]): ParedePlanejada[] {
  const paredes: ParedePlanejada[] = [];
  let seqP = 0;
  const xs = unicosOrdenados(celulas.flatMap((a) => [a.x0, a.x1]));
  const ys = unicosOrdenados(celulas.flatMap((a) => [a.y0, a.y1]));

  for (const y of ys) {
    const splits = unicosOrdenados(celulas.filter((a) => Math.abs(a.y0 - y) < 1e-4 || Math.abs(a.y1 - y) < 1e-4).flatMap((a) => [a.x0, a.x1]));
    for (let i = 0; i < splits.length - 1; i++) {
      const xa = splits[i]!;
      const xb = splits[i + 1]!;
      const mx = (xa + xb) / 2;
      const baixo = retanguloNoPonto(celulas, mx, y - 0.05)?.chave;
      const cima = retanguloNoPonto(celulas, mx, y + 0.05)?.chave;
      if (!baixo && !cima) continue;
      if (baixo && baixo === cima) continue;
      paredes.push({ chave: `pw_${++seqP}`, a: { x: xa, y }, b: { x: xb, y }, externa: !baixo || !cima, entre: [baixo ?? 'exterior', cima ?? 'exterior'] });
    }
  }

  for (const x of xs) {
    const splits = unicosOrdenados(celulas.filter((a) => Math.abs(a.x0 - x) < 1e-4 || Math.abs(a.x1 - x) < 1e-4).flatMap((a) => [a.y0, a.y1]));
    for (let i = 0; i < splits.length - 1; i++) {
      const ya = splits[i]!;
      const yb = splits[i + 1]!;
      const my = (ya + yb) / 2;
      const esq = retanguloNoPonto(celulas, x - 0.05, my)?.chave;
      const dir = retanguloNoPonto(celulas, x + 0.05, my)?.chave;
      if (!esq && !dir) continue;
      if (esq && esq === dir) continue;
      paredes.push({ chave: `pw_${++seqP}`, a: { x, y: ya }, b: { x, y: yb }, externa: !esq || !dir, entre: [esq ?? 'exterior', dir ?? 'exterior'] });
    }
  }
  return paredes;
}

export function acharParedeEntre(paredes: readonly ParedePlanejada[], a: string, b: string): ParedePlanejada | undefined {
  const cands = paredes.filter((p) => (p.entre[0] === a && p.entre[1] === b) || (p.entre[0] === b && p.entre[1] === a));
  return cands.sort((p1, p2) => Math.hypot(p2.b.x - p2.a.x, p2.b.y - p2.a.y) - Math.hypot(p1.b.x - p1.a.x, p1.b.y - p1.a.y))[0];
}

function planejarTerreoSocial(prog: ProgramaCasa): PlantaCasa {
  const socialFront = prog.cozinhaIntegrada && prog.banheiros === 0 && !prog.lavanderia;
  const slotsTras: SlotLargura[] = [];
  if (prog.banheiros >= 1) slotsTras.push({ chave: 'lavabo', nome: 'Lavabo', uso: 'lavabo', prefW: 1.75, minW: 1.5 });
  if (prog.banheiros >= 2) slotsTras.push({ chave: 'banho_social', nome: 'Banheiro', uso: 'banho', prefW: 1.85, minW: 1.55 });
  if (!socialFront) slotsTras.push({ chave: 'cozinha', nome: 'Cozinha', uso: 'cozinha', prefW: 3.8, minW: 2.8 });
  if (prog.lavanderia) slotsTras.push({ chave: 'servico', nome: 'Área de Serviço', uso: 'servico', prefW: 2.1, minW: 1.65 });

  const W = prog.largura ?? r4(Math.max(6.2, slotsTras.reduce((s, i) => s + i.prefW, 0)));
  const minW = Math.max(4.5, slotsTras.reduce((s, i) => s + i.minW, 0));
  if (W + 1e-4 < minW) {
    throw new ActionError('invalid_params', `largura (${fmtM(W)}) menor que o mínimo (${fmtM(minW)}) para o programa`, { largura: W, minima: r4(minW) });
  }
  const hasTras = slotsTras.length > 0;
  const faixas = hasTras ? [{ pref: 3.9, min: 3.3 }, { pref: 2.55, min: 2.25 }] : [{ pref: 4.5, min: 3.5 }];
  const minD = faixas.reduce((s, f) => s + f.min, 0);
  const D = prog.profundidade ?? r4(faixas.reduce((s, f) => s + f.pref, 0));
  if (D + 1e-4 < minD) {
    throw new ActionError('invalid_params', `profundidade (${fmtM(D)}) menor que o mínimo (${fmtM(minD)}) para o programa`, { profundidade: D, minima: r4(minD) });
  }

  const ds = distribuir(faixas, D);
  const y0 = r4(prog.origem.y);
  const y1 = r4(y0 + ds[0]!);
  const y2 = r4(y0 + D);
  const x0 = r4(prog.origem.x);
  const x1 = r4(x0 + W);

  const ambientes: AmbientePlanejado[] = [
    { chave: 'sala', nome: socialFront ? 'Sala e Cozinha' : 'Sala', uso: 'sala', x0, y0, x1, y1 },
  ];
  if (hasTras) {
    const ws = distribuir(slotsTras.map((s) => ({ pref: s.prefW, min: s.minW })), W);
    let cx = x0;
    slotsTras.forEach((s, i) => {
      const rx1 = i === slotsTras.length - 1 ? x1 : r4(cx + ws[i]!);
      ambientes.push({ chave: s.chave, nome: s.nome, uso: s.uso, x0: cx, y0: y1, x1: rx1, y1: y2 });
      cx = rx1;
    });
  }

  const paredes = subdividirParedes(ambientes);
  const usoPorChave = new Map(ambientes.map((a) => [a.chave, a.uso] as const));
  const podePorta = (a: string, b: string): boolean =>
    b === 'exterior' || a === 'exterior' || podeLigar(usoPorChave.get(a) ?? 'outro', usoPorChave.get(b) ?? 'outro');
  const portas: PortaPlanejada[] = [];
  const pEntrada = acharParedeEntre(paredes, 'sala', 'exterior');
  if (pEntrada) portas.push({ paredeChave: pEntrada.chave, ambienteDestino: 'sala', tipoPreferido: 'entrada', alinhamento: 'inicio', afastamento: 0.25 });
  const pCoz = acharParedeEntre(paredes, 'sala', 'cozinha');
  if (pCoz && podePorta('sala', 'cozinha')) portas.push({ paredeChave: pCoz.chave, ambienteDestino: 'cozinha', tipoPreferido: 'vao', alinhamento: 'centro', afastamento: 0.15 });
  for (const b of slotsTras.filter((s) => s.uso === 'lavabo' || s.uso === 'banho')) {
    const pB = acharParedeEntre(paredes, b.chave, 'sala');
    if (pB && podePorta(b.chave, 'sala')) portas.push({ paredeChave: pB.chave, ambienteDestino: b.chave, tipoPreferido: 'banho', alinhamento: 'inicio', afastamento: 0.15 });
  }
  if (prog.lavanderia) {
    const pServ = acharParedeEntre(paredes, 'cozinha', 'servico') ?? acharParedeEntre(paredes, 'sala', 'servico');
    if (pServ && podePorta('cozinha', 'servico')) {
      portas.push({ paredeChave: pServ.chave, ambienteDestino: 'servico', tipoPreferido: 'interna', alinhamento: 'centro', afastamento: 0.15 });
    }
    const pServExt = acharParedeEntre(paredes, 'servico', 'exterior');
    if (pServExt) {
      portas.push({ paredeChave: pServExt.chave, ambienteDestino: 'servico', tipoPreferido: 'interna', alinhamento: 'inicio', afastamento: 0.15 });
    }
  }

  const janelas: JanelaPlanejada[] = [];
  for (const amb of ambientes) {
    const pw = paredes.find((p) => p.externa && Math.abs(p.a.y - p.b.y) < 1e-4 && (p.entre[0] === amb.chave || p.entre[1] === amb.chave))
      ?? paredes.find((p) => p.externa && (p.entre[0] === amb.chave || p.entre[1] === amb.chave));
    if (!pw) continue;
    janelas.push({
      paredeChave: pw.chave,
      ambienteChave: amb.chave,
      tipoPreferido: amb.uso === 'banho' || amb.uso === 'lavabo' ? 'banho' : amb.uso === 'sala' ? 'sala' : 'padrao',
    });
  }
  const planta: PlantaCasa = { largura: W, profundidade: D, ambientes, paredes, portas, janelas };
  validarFluxoPlanejado(planta, prog.lang);
  return planta;
}

/** Resolve um programa residencial em uma planta ortogonal fechada sem conflitos de parede. */
export function planejarCasa(prog: ProgramaCasa): PlantaCasa {
  if (!Number.isInteger(prog.quartos) || prog.quartos < 0 || prog.quartos > 4) {
    throw new ActionError('invalid_params', '"quartos" deve ser um inteiro entre 0 e 4');
  }
  if (prog.quartos === 0) {
    if (prog.suites !== 0) {
      throw new ActionError('invalid_params', 'com "quartos: 0", "suites" deve ser 0');
    }
    if (!Number.isInteger(prog.banheiros) || prog.banheiros < 0 || prog.banheiros > 2) {
      throw new ActionError('invalid_params', 'com "quartos: 0", "banheiros" deve ser um inteiro entre 0 e 2');
    }
    return planejarTerreoSocial(prog);
  }
  if (!Number.isInteger(prog.suites) || prog.suites < 0 || prog.suites > prog.quartos) {
    throw new ActionError('invalid_params', '"suites" deve ser um inteiro entre 0 e "quartos"');
  }
  const banheirosMin = Math.max(1, prog.suites);
  if (!Number.isInteger(prog.banheiros) || prog.banheiros < banheirosMin || prog.banheiros > 4) {
    throw new ActionError('invalid_params', `"banheiros" deve ser um inteiro entre ${banheirosMin} e 4`);
  }

  const tras = slotsTraseiros(prog.quartos, prog.suites, prog.banheiros);
  const frente = slotsFrontais(prog.cozinhaIntegrada, prog.lavanderia);

  const minW = Math.max(
    tras.reduce((s, i) => s + i.minW, 0),
    frente.reduce((s, i) => s + i.minW, 0),
  );
  const prefW = Math.max(
    tras.reduce((s, i) => s + i.prefW, 0),
    frente.reduce((s, i) => s + i.prefW, 0),
  );
  const faixasPref = [
    { pref: 3.85, min: 3.3 },
    { pref: 1.25, min: 1.15 },
    { pref: 3.45, min: 3.0 },
  ];
  const minD = faixasPref.reduce((s, f) => s + f.min, 0);
  const prefD = faixasPref.reduce((s, f) => s + f.pref, 0);

  const W = prog.largura ?? r4(prefW);
  const D = prog.profundidade ?? r4(prefD);
  if (W + 1e-4 < minW) {
    throw new ActionError('invalid_params', `largura (${fmtM(W)}) menor que o mínimo (${fmtM(minW)}) para o programa`, {
      largura: W,
      minima: r4(minW),
    });
  }
  if (D + 1e-4 < minD) {
    throw new ActionError('invalid_params', `profundidade (${fmtM(D)}) menor que o mínimo (${fmtM(minD)}) para o programa`, {
      profundidade: D,
      minima: r4(minD),
    });
  }

  const [dFrente, dCirc, _dTras] = distribuir(faixasPref, D);
  const y0 = r4(prog.origem.y);
  const y1 = r4(prog.origem.y + dFrente!);
  const y2 = r4(prog.origem.y + dFrente! + dCirc!);
  const y3 = r4(prog.origem.y + D);
  const xStart = r4(prog.origem.x);
  const xEnd = r4(prog.origem.x + W);

  const ambientes: AmbientePlanejado[] = [];

  const wFrente = distribuir(frente.map((s) => ({ pref: s.prefW, min: s.minW })), W);
  let cx = xStart;
  frente.forEach((s, i) => {
    const x1 = i === frente.length - 1 ? xEnd : r4(cx + wFrente[i]!);
    ambientes.push({ chave: s.chave, nome: s.nome, uso: s.uso, x0: cx, y0, x1, y1 });
    cx = x1;
  });

  ambientes.push({ chave: 'circulacao', nome: 'Circulação', uso: 'circulacao', x0: xStart, y0: y1, x1: xEnd, y1: y2 });

  const wTras = distribuir(tras.map((s) => ({ pref: s.prefW, min: s.minW })), W);
  cx = xStart;
  tras.forEach((s, i) => {
    const x1 = i === tras.length - 1 ? xEnd : r4(cx + wTras[i]!);
    ambientes.push({ chave: s.chave, nome: s.nome, uso: s.uso, ...(s.suite ? { suite: true } : {}), x0: cx, y0: y2, x1, y1: y3 });
    cx = x1;
  });

  const paredes = subdividirParedes(ambientes);
  const acharParede = (a: string, b: string): ParedePlanejada | undefined => acharParedeEntre(paredes, a, b);
  const usoPorChave = new Map(ambientes.map((a) => [a.chave, a.uso] as const));
  const podePorta = (a: string, b: string): boolean =>
    b === 'exterior' || a === 'exterior' || podeLigar(usoPorChave.get(a) ?? 'outro', usoPorChave.get(b) ?? 'outro');

  const portas: PortaPlanejada[] = [];
  const pEntrada = acharParede('sala', 'exterior');
  if (pEntrada) {
    portas.push({ paredeChave: pEntrada.chave, ambienteDestino: 'sala', tipoPreferido: 'entrada', alinhamento: 'inicio', afastamento: 0.25 });
  }
  const pSalaCirc = acharParede('sala', 'circulacao');
  if (pSalaCirc && podePorta('sala', 'circulacao')) {
    portas.push({ paredeChave: pSalaCirc.chave, ambienteDestino: 'sala', tipoPreferido: 'vao', alinhamento: 'fim', afastamento: 0.25 });
  }
  if (!prog.cozinhaIntegrada) {
    const pSalaCoz = acharParede('sala', 'cozinha');
    if (pSalaCoz && podePorta('sala', 'cozinha')) {
      portas.push({ paredeChave: pSalaCoz.chave, ambienteDestino: 'cozinha', tipoPreferido: 'vao', alinhamento: 'fim', afastamento: 0.25 });
    }
  }
  if (prog.lavanderia) {
    const origemServ = prog.cozinhaIntegrada ? 'sala' : 'cozinha';
    const pServ = acharParede(origemServ, 'servico');
    if (pServ && podePorta(origemServ, 'servico')) {
      portas.push({ paredeChave: pServ.chave, ambienteDestino: 'servico', tipoPreferido: 'interna', alinhamento: 'centro', afastamento: 0.15 });
    }
    // A área de serviço é terminal na matriz e precisa de saída própria para o exterior.
    const pServExt = acharParede('servico', 'exterior');
    if (pServExt) {
      portas.push({ paredeChave: pServExt.chave, ambienteDestino: 'servico', tipoPreferido: 'interna', alinhamento: 'inicio', afastamento: 0.15 });
    }
  }

  for (const s of tras) {
    if (s.suiteLigadaA) {
      const pSuite = acharParede(s.chave, s.suiteLigadaA);
      if (pSuite && podeLigar(usoPorChave.get(s.chave) ?? 'outro', usoPorChave.get(s.suiteLigadaA) ?? 'outro', { banhoDeSuite: true })) {
        portas.push({ paredeChave: pSuite.chave, ambienteDestino: s.chave, tipoPreferido: 'banho', alinhamento: 'inicio', afastamento: 0.15 });
      }
      continue;
    }
    const pCirc = acharParede(s.chave, 'circulacao');
    if (pCirc && podePorta(s.chave, 'circulacao')) {
      portas.push({
        paredeChave: pCirc.chave,
        ambienteDestino: s.chave,
        tipoPreferido: s.uso === 'banho' ? 'banho' : 'interna',
        alinhamento: 'inicio',
        afastamento: 0.15,
      });
    }
  }

  const janelas: JanelaPlanejada[] = [];
  for (const amb of ambientes) {
    if (amb.uso === 'circulacao') continue;
    const externaHoriz = paredes.find(
      (p) => p.externa && Math.abs(p.a.y - p.b.y) < 1e-4 && (p.entre[0] === amb.chave || p.entre[1] === amb.chave),
    );
    const externaAlt =
      externaHoriz ??
      paredes.find((p) => p.externa && (p.entre[0] === amb.chave || p.entre[1] === amb.chave));
    if (!externaAlt) continue;
    const tipoPreferido: JanelaPlanejada['tipoPreferido'] =
      amb.uso === 'banho' ? 'banho' : amb.uso === 'sala' ? 'sala' : 'padrao';
    janelas.push({ paredeChave: externaAlt.chave, ambienteChave: amb.chave, tipoPreferido });
  }

  const planta: PlantaCasa = { largura: W, profundidade: D, ambientes, paredes, portas, janelas };
  validarFluxoPlanejado(planta, prog.lang);
  return planta;
}
