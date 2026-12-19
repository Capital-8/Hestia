import type { PecaResolvida } from '@hestia/engine';
import type { VaoResolvido } from '@hestia/model';

/*
 * Redimensionar peça arrastando uma face (estilo empurrar/puxar). Funções puras: faces da peça, alvos de encaixe (snap),
 * grade de 10 mm, cota ao vivo e medida digitada. O visualizador só mostra a prévia; o valor gravado sai daqui, então
 * prévia e gravação usam o MESMO número (em mm). Tudo em mm e nos eixos X, Y, Z (0, 1, 2) da família.
 */

export type EixoPeca3 = 0 | 1 | 2;
export type FaceDoArrasto = 'min' | 'max';

/** Grade padrão do arrasto (mm); com Shift, 1 mm. */
export const GRADE_MM = 10;
/** Distância (mm) até a qual a face "gruda" num alvo de encaixe. */
export const LIMIAR_SNAP_MM = 12;
/** Menor medida (mm) que o arrasto deixa. */
export const MEDIDA_MINIMA_MM = 1;

const mm = (m: number): number => {
  const v = Math.round(m * 1e6) / 1e3;
  return v === 0 ? 0 : v;
};

export interface FaceDaPeca {
  eixo: EixoPeca3;
  face: FaceDoArrasto;
  /** Posição da face no eixo (mm). */
  posMm: number;
  /** Centro da face (m). */
  centroM: [number, number, number];
}

/** As seis faces da caixa da peça, na ordem X-, X+, Y-, Y+, Z-, Z+. */
export function facesDaPeca(peca: Pick<PecaResolvida, 'origem' | 'extensao'>): FaceDaPeca[] {
  const faces: FaceDaPeca[] = [];
  for (const eixo of [0, 1, 2] as const) {
    for (const face of ['min', 'max'] as const) {
      const centroM: [number, number, number] = [0, 0, 0];
      for (const i of [0, 1, 2] as const) centroM[i] = peca.origem[i]! + peca.extensao[i]! / 2;
      centroM[eixo] = peca.origem[eixo]! + (face === 'max' ? peca.extensao[eixo]! : 0);
      faces.push({ eixo, face, posMm: mm(centroM[eixo]), centroM });
    }
  }
  return faces;
}

/** Posição (mm) e extensão (mm) da peça no eixo. */
export function faixaDaPeca(peca: Pick<PecaResolvida, 'origem' | 'extensao'>, eixo: EixoPeca3): { minMm: number; maxMm: number; extensaoMm: number } {
  const minMm = mm(peca.origem[eixo]!);
  const extensaoMm = mm(peca.extensao[eixo]!);
  return { minMm, maxMm: Math.round((minMm + extensaoMm) * 1000) / 1000, extensaoMm };
}

export type TipoAlvoSnap = 'face' | 'meio' | 'espaco_borda' | 'espaco_meio';

export interface AlvoSnap {
  eixo: EixoPeca3;
  posMm: number;
  tipo: TipoAlvoSnap;
  /** Nome da peça de origem (tipos `face` e `meio`). */
  nome?: string;
  /** Caixa (m) da peça ou do espaço que originou o alvo, para o destaque. */
  caixaM: { min: [number, number, number]; max: [number, number, number] };
}

/**
 * Alvos de encaixe no eixo: faces (e, projetadas no eixo, as arestas) das outras peças, o meio de cada peça, as bordas e o
 * meio de cada espaço da caixaria. Ignora a própria peça e peças vazias. Em um arraste de um eixo as arestas de outra peça
 * caem no mesmo plano das faces dela, então "face ou aresta" é um só alvo (a face mais próxima dentro do limiar).
 */
export function alvosDeSnap(
  pecas: readonly PecaResolvida[],
  vaos: readonly VaoResolvido[],
  eixo: EixoPeca3,
  ignorarId: string,
): AlvoSnap[] {
  const alvos: AlvoSnap[] = [];
  for (const p of pecas) {
    if (p.id === ignorarId || p.vazio) continue;
    const { minMm, maxMm } = faixaDaPeca(p, eixo);
    const caixaM = {
      min: [p.origem[0]!, p.origem[1]!, p.origem[2]!] as [number, number, number],
      max: [p.origem[0]! + p.extensao[0]!, p.origem[1]! + p.extensao[1]!, p.origem[2]! + p.extensao[2]!] as [number, number, number],
    };
    alvos.push({ eixo, posMm: minMm, tipo: 'face', nome: p.nome, caixaM }, { eixo, posMm: maxMm, tipo: 'face', nome: p.nome, caixaM });
    alvos.push({ eixo, posMm: Math.round(((minMm + maxMm) / 2) * 1000) / 1000, tipo: 'meio', nome: p.nome, caixaM });
  }
  for (const v of vaos) {
    const minMm = mm(v.min[eixo]!);
    const maxMm = mm(v.max[eixo]!);
    const caixaM = { min: [...v.min] as [number, number, number], max: [...v.max] as [number, number, number] };
    alvos.push({ eixo, posMm: minMm, tipo: 'espaco_borda', caixaM }, { eixo, posMm: maxMm, tipo: 'espaco_borda', caixaM });
    alvos.push({ eixo, posMm: Math.round(((minMm + maxMm) / 2) * 1000) / 1000, tipo: 'espaco_meio', caixaM });
  }
  return alvos;
}

const PRIORIDADE: Record<TipoAlvoSnap, number> = { face: 0, espaco_borda: 1, meio: 2, espaco_meio: 3 };

/** Alvo mais próximo de `posMm` dentro de `limiarMm`; no empate vale face > borda do espaço > meio da peça > meio do espaço. */
export function alvoMaisProximo(posMm: number, alvos: readonly AlvoSnap[], limiarMm: number = LIMIAR_SNAP_MM): AlvoSnap | null {
  let melhor: AlvoSnap | null = null;
  let distMelhor = Infinity;
  for (const a of alvos) {
    const d = Math.abs(a.posMm - posMm);
    if (d > limiarMm) continue;
    if (d < distMelhor - 1e-9 || (Math.abs(d - distMelhor) <= 1e-9 && melhor !== null && PRIORIDADE[a.tipo] < PRIORIDADE[melhor.tipo])) {
      melhor = a;
      distMelhor = d;
    }
  }
  return melhor;
}

/** Arredonda ao múltiplo de `grade` (mm), sem `-0`. */
export function arredondarNaGrade(valorMm: number, grade: number = GRADE_MM): number {
  const g = grade > 0 ? grade : 1;
  const r = Math.round(valorMm / g) * g;
  return r === 0 ? 0 : r;
}

export interface EntradaArrasto {
  eixo: EixoPeca3;
  face: FaceDoArrasto;
  /** Extensão da peça no eixo antes do arrasto (mm). */
  extensaoMm: number;
  /** Posição da face arrastada antes do arrasto (mm). */
  faceMm: number;
  /** Quanto a face andou, bruto do ponteiro, no sentido +eixo (mm). */
  brutoMm: number;
  alvos: readonly AlvoSnap[];
  /** Grade (mm): 10 por padrão; 1 com Shift. */
  grade?: number;
  /** Falso (Alt) desliga o encaixe em outras peças; a grade continua. */
  snapAtivo?: boolean;
  limiarMm?: number;
  /** Prende a medida total (mm) ao espaço livre entre as peças vizinhas; devolve o total final. */
  limitar?: (totalMm: number) => number;
}

export interface ResultadoArrasto {
  /** Quanto a face anda, no sentido +eixo (mm): é o que `ajustarPecaCaixaria` recebe. */
  deltaMm: number;
  /** Variação da medida (mm): positivo = a peça cresce. */
  variacaoMm: number;
  /** Medida final da peça no eixo (mm). */
  totalMm: number;
  alvo: AlvoSnap | null;
  /** A face bateu no vizinho e o arrasto foi limitado ao espaço livre. */
  travado?: boolean;
}

/**
 * Total máximo (mm) da peça no eixo para a face arrastada não invadir a peça vizinha mais próxima: conta só vizinhos que
 * se sobrepõem nas outras duas dimensões e começam/terminam no lado em que a face cresce. Encostar é permitido; sem
 * vizinho na frente, `Infinity`. Feita uma vez no início do arrasto (O(n), sem resolver o móvel): o movimento do ponteiro
 * só compara o total com este número.
 */
export function limiteTotalDaFace(
  pecas: readonly PecaResolvida[],
  pecaId: string,
  eixo: EixoPeca3,
  face: FaceDoArrasto,
  toleranciaMm = 1e-3,
): number {
  const alvo = pecas.find((p) => p.id === pecaId);
  if (alvo === undefined) return Infinity;
  const faixa = faixaDaPeca(alvo, eixo);
  const faceMm = face === 'max' ? faixa.maxMm : faixa.minMm;
  const outrosEixos: readonly EixoPeca3[] = eixo === 0 ? [1, 2] : eixo === 1 ? [0, 2] : [0, 1];
  const tolM = toleranciaMm / 1000;
  let menorFolga = Infinity;
  for (const p of pecas) {
    if (p.id === pecaId || p.vazio) continue;
    let sobrepoe = true;
    for (const e of outrosEixos) {
      const a0 = alvo.origem[e]!;
      const a1 = a0 + alvo.extensao[e]!;
      const b0 = p.origem[e]!;
      const b1 = b0 + p.extensao[e]!;
      if (Math.min(a1, b1) - Math.max(a0, b0) <= tolM) { sobrepoe = false; break; }
    }
    if (!sobrepoe) continue;
    const outra = faixaDaPeca(p, eixo);
    const bloqueia = face === 'max' ? outra.minMm >= faceMm - toleranciaMm : outra.maxMm <= faceMm + toleranciaMm;
    if (!bloqueia) continue;
    const folga = face === 'max' ? Math.max(0, outra.minMm - faceMm) : Math.max(0, faceMm - outra.maxMm);
    if (folga < menorFolga) menorFolga = folga;
  }
  return Number.isFinite(menorFolga) ? Math.round((faixa.extensaoMm + menorFolga) * 1000) / 1000 : Infinity;
}

const arred3 = (v: number): number => {
  const r = Math.round(v * 1000) / 1000;
  return r === 0 ? 0 : r;
};

/**
 * Resultado do arrasto: a face gruda no alvo de encaixe mais próximo (dentro do limiar); sem alvo, a MEDIDA TOTAL da peça
 * arredonda à grade (10 mm), com a face oposta fixa. A medida nunca fica abaixo de 1 mm e não passa do limite de espaço
 * livre (`limitar`), que zera o alvo e marca `travado` quando corta o arrasto.
 */
export function calcularArrasto(e: EntradaArrasto): ResultadoArrasto {
  const sinal = e.face === 'max' ? 1 : -1;
  const faceBruta = e.faceMm + e.brutoMm;
  const alvo = e.snapAtivo === false ? null : alvoMaisProximo(faceBruta, e.alvos, e.limiarMm);
  let totalMm: number;
  let usado: AlvoSnap | null = null;
  if (alvo !== null) {
    totalMm = e.extensaoMm + sinal * (alvo.posMm - e.faceMm);
    usado = alvo;
  } else {
    totalMm = arredondarNaGrade(e.extensaoMm + sinal * e.brutoMm, e.grade ?? GRADE_MM);
  }
  let travado = false;
  if (e.limitar !== undefined) {
    const limitado = e.limitar(totalMm);
    if (limitado < totalMm - 1e-9) {
      totalMm = limitado;
      usado = null;
      travado = true;
    }
  }
  if (totalMm < MEDIDA_MINIMA_MM) {
    totalMm = MEDIDA_MINIMA_MM;
    usado = null;
  }
  totalMm = arred3(totalMm);
  const variacaoMm = arred3(totalMm - e.extensaoMm);
  return { deltaMm: arred3(sinal * variacaoMm), variacaoMm, totalMm, alvo: usado, ...(travado ? { travado: true } : {}) };
}

/** Medida digitada como TOTAL (`600`) ou como VARIAÇÃO (`+50`, `-20`), em mm. `null` se inválida ou abaixo de 1 mm. */
export function interpretarMedidaDigitada(texto: string, extensaoMm: number): number | null {
  const limpo = texto.trim().replace(/\s+/g, '').replace(',', '.').replace(/mm$/i, '');
  if (limpo === '' || !/^[+-]?\d+(\.\d+)?$/.test(limpo)) return null;
  const n = Number(limpo);
  if (!Number.isFinite(n)) return null;
  const total = /^[+-]/.test(limpo) ? extensaoMm + n : n;
  return total >= MEDIDA_MINIMA_MM ? arred3(total) : null;
}

/** Texto curto da cota ao vivo: `+37 mm, total 600 mm`. */
export function rotuloDaCota(variacaoMm: number, totalMm: number): string {
  const v = Math.round(variacaoMm * 10) / 10;
  const sinal = v > 0 ? '+' : '';
  return `${sinal}${v} mm, total ${Math.round(totalMm * 10) / 10} mm`;
}

/** Medida da peça no eixo como rótulo (X largura, Y profundidade, Z altura). */
export const NOME_DO_EIXO: Readonly<Record<EixoPeca3, 'largura' | 'profundidade' | 'altura'>> = { 0: 'largura', 1: 'profundidade', 2: 'altura' };

/** Peça que aceita o arraste: peça da caixaria (`cx_*`), sem vínculo desfeito, uma só instância e não vazia. */
export function pecaPodeSerArrastada(
  id: string,
  pecas: readonly PecaResolvida[],
  desvinculadas: readonly string[] | undefined,
): boolean {
  if (!id.startsWith('cx_') || (desvinculadas?.includes(id) ?? false)) return false;
  const instancias = pecas.filter((p) => p.id === id);
  return instancias.length === 1 && !instancias[0]!.vazio && instancias[0]!.deAninhado === null;
}

/**
 * Eixo da espessura da peça no mundo (a face grande oposta ao `mover`): x → 0, y → 1, z → 2.
 * Com `extensao`, vale o menor dos três lados: numa peça maciça (perna 40 × 40 × 420) a espessura é 40, não a altura.
 */
export function eixoDaEspessura(
  peca: Pick<PecaResolvida, 'eixo'> & Partial<Pick<PecaResolvida, 'extensao'>>,
): EixoPeca3 {
  const doEixo: EixoPeca3 = peca.eixo === 'x' ? 0 : peca.eixo === 'y' ? 1 : 2;
  const extensao = peca.extensao;
  if (extensao === undefined) return doEixo;
  let menor = doEixo;
  for (let eixo = 0; eixo < 3; eixo++) {
    if (extensao[eixo]! < extensao[menor]!) menor = eixo as EixoPeca3;
  }
  return menor;
}

/** Peça que é prateleira ou divisória da caixaria (ganha a alça de mover no eixo da espessura). */
export function ehDivisaoMovel(peca: Pick<PecaResolvida, 'id' | 'papel'>): boolean {
  return peca.id.startsWith('cx_prat_') || peca.id.startsWith('cx_div_');
}

export interface EntradaMover {
  /** Posição do início do espaço (vão) no eixo (mm). */
  inicioMm: number;
  /** Espaço (mm) entre o início do espaço e a face de baixo (ou da esquerda) da chapa, antes do arraste. */
  espacoMm: number;
  /** Espessura da chapa (mm). */
  espessuraMm: number;
  /** Quanto o ponteiro andou no eixo (mm), bruto. */
  brutoMm: number;
  alvos: readonly AlvoSnap[];
  /** Prende o espaço na faixa permitida (vizinhos e bordas); devolve o espaço final. */
  limitar: (espacoMm: number) => number;
  grade?: number;
  snapAtivo?: boolean;
  limiarMm?: number;
}

export interface ResultadoMover {
  /** Novo espaço antes da chapa (mm). */
  espacoMm: number;
  /** Quanto a chapa andou em relação à posição inicial (mm). */
  deltaMm: number;
  alvo: AlvoSnap | null;
  /** Qual face da chapa gruda no alvo. */
  faceDoAlvo: FaceDoArrasto | null;
}

/**
 * Mover prateleira ou divisória: a face de baixo ou a de cima da chapa gruda no alvo mais próximo (dentro do limiar); sem
 * alvo o ESPAÇO antes da chapa arredonda à grade (10 mm). O resultado é preso à faixa permitida pelos vizinhos.
 */
export function calcularMover(e: EntradaMover): ResultadoMover {
  const bruto = e.espacoMm + e.brutoMm;
  let espaco = bruto;
  let alvo: AlvoSnap | null = null;
  let faceDoAlvo: FaceDoArrasto | null = null;
  if (e.snapAtivo !== false) {
    const baixo = alvoMaisProximo(e.inicioMm + bruto, e.alvos, e.limiarMm);
    const cima = alvoMaisProximo(e.inicioMm + bruto + e.espessuraMm, e.alvos, e.limiarMm);
    const dBaixo = baixo === null ? Infinity : Math.abs(baixo.posMm - (e.inicioMm + bruto));
    const dCima = cima === null ? Infinity : Math.abs(cima.posMm - (e.inicioMm + bruto + e.espessuraMm));
    if (baixo !== null && dBaixo <= dCima) {
      espaco = baixo.posMm - e.inicioMm;
      alvo = baixo;
      faceDoAlvo = 'min';
    } else if (cima !== null) {
      espaco = cima.posMm - e.espessuraMm - e.inicioMm;
      alvo = cima;
      faceDoAlvo = 'max';
    }
  }
  if (alvo === null) espaco = arredondarNaGrade(bruto, e.grade ?? GRADE_MM);
  const limitado = e.limitar(espaco);
  if (limitado !== espaco) {
    alvo = null;
    faceDoAlvo = null;
  }
  const final = arred3(limitado);
  return { espacoMm: final, deltaMm: arred3(final - e.espacoMm), alvo, faceDoAlvo };
}
