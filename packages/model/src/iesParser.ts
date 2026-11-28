/**
 * Parser IESNA LM-63 (1986/1991/1995/2002) e perfis fotométricos embutidos em CPU.
 *
 * Funções puras (sem I/O, GPU ou aleatoriedade): lê texto `.ies`, valida ângulos e candelas,
 * normaliza pelo pico (0..1), detecta simetria azimutal e fornece interpolação bilinear + 4 perfis
 * arquitetônicos embutidos (`downlight_aberto`, `spot_fechado`, `wall_washer`, `difuso`).
 */

export const PERFIS_DE_LUZ = ['downlight_aberto', 'spot_fechado', 'wall_washer', 'difuso'] as const;

export type PerfilDeLuz = (typeof PERFIS_DE_LUZ)[number];

export type PerfilDeLuzContrato = 'downlight_open' | 'spot_narrow' | 'wall_washer' | 'diffuse';

export type SimetriaIes = 'nenhuma' | 'quadrante' | 'bilateral' | 'axial';

/** Limite de tamanho do arquivo IES aceito no modelo (256 KiB). */
export const IES_MAX_BYTES = 256 * 1024;
const MAX_ANGULOS = 1024;
const MAX_CANDELAS = 262_144;
const TOLERANCIA_SIMETRIA_GRAUS = 1e-3;

export interface PerfilIesParseado {
  readonly angulosVerticais: readonly number[];
  readonly angulosHorizontais: readonly number[];
  /** Grade normalizada pelo pico (`0..1`), linearizada em `[horizontal][vertical]`. */
  readonly candelas: readonly number[];
  /** Pico absoluto em candelas já multiplicado pelo fator de candela e lastro. */
  readonly picoCandela: number;
  readonly simetria: SimetriaIes;
}

const CONTRATO_POR_PERFIL: Record<PerfilDeLuz, PerfilDeLuzContrato> = {
  downlight_aberto: 'downlight_open',
  spot_fechado: 'spot_narrow',
  wall_washer: 'wall_washer',
  difuso: 'diffuse',
};

export function perfilDeLuzParaContrato(perfil: PerfilDeLuz): PerfilDeLuzContrato {
  return CONTRATO_POR_PERFIL[perfil];
}

function tokenizarDados(linhas: readonly string[]): string[] {
  const tokens: string[] = [];
  for (const linha of linhas) {
    const partes = linha.trim().split(/[\s,]+/);
    for (const parte of partes) {
      if (parte !== '') tokens.push(parte);
    }
  }
  return tokens;
}

function lerNumero(tokens: readonly string[], pos: { i: number }, campo: string): number {
  if (pos.i >= tokens.length) throw new Error(`Arquivo IES truncado em ${campo}.`);
  const raw = tokens[pos.i++]!;
  const valor = Number(raw);
  if (!Number.isFinite(valor)) throw new Error(`Número inválido em ${campo}: ${raw}.`);
  return valor;
}

function lerInteiro(tokens: readonly string[], pos: { i: number }, campo: string, min: number, max: number): number {
  const v = lerNumero(tokens, pos, campo);
  if (!Number.isInteger(v) || v < min || v > max) {
    throw new Error(`Valor fora da faixa [${min}, ${max}] em ${campo}: ${v}.`);
  }
  return v;
}

function lerFaixa(tokens: readonly string[], pos: { i: number }, campo: string, min: number, max: number): number {
  const v = lerNumero(tokens, pos, campo);
  if (v < min || v > max) {
    throw new Error(`Valor fora da faixa [${min}, ${max}] em ${campo}: ${v}.`);
  }
  return v;
}

function detectarSimetria(horizontais: readonly number[]): SimetriaIes {
  const first = horizontais[0]!;
  const last = horizontais[horizontais.length - 1]!;
  if (horizontais.length === 1 && Math.abs(first) <= TOLERANCIA_SIMETRIA_GRAUS) return 'axial';
  if (horizontais.length >= 2 && Math.abs(first) <= TOLERANCIA_SIMETRIA_GRAUS) {
    if (Math.abs(last - 90) <= TOLERANCIA_SIMETRIA_GRAUS) return 'quadrante';
    if (Math.abs(last - 180) <= TOLERANCIA_SIMETRIA_GRAUS) return 'bilateral';
  }
  return 'nenhuma';
}

/** Interpreta um texto IESNA LM-63 e devolve o perfil normalizado em `[0, 1]`. Lança `Error` se inválido. */
export function parsearIes(texto: string): PerfilIesParseado {
  if (typeof texto !== 'string') throw new Error('Conteúdo IES inválido.');
  const limpo = texto.startsWith('\uFEFF') ? texto.slice(1) : texto;
  if (limpo.trim() === '') throw new Error('Arquivo IES vazio.');
  if (limpo.length > IES_MAX_BYTES) {
    throw new Error(`Arquivo IES acima de ${IES_MAX_BYTES} bytes.`);
  }

  const linhas = limpo.split(/\r?\n/);
  const primeira = linhas.map((l) => l.trim()).find((l) => l.length > 0);
  if (!primeira || (!/^IESNA/i.test(primeira) && !/^TILT=/i.test(primeira))) {
    throw new Error('Cabeçalho IES inválido (esperado IESNA ou TILT=).');
  }

  const tiltIdx = linhas.findIndex((l) => /^TILT=/i.test(l.trim()));
  if (tiltIdx < 0) throw new Error('Arquivo IES sem a linha TILT= obrigatória.');
  const valorTilt = linhas[tiltIdx]!.trim().slice(5).trim();
  const incluirTilt = /^INCLUDE$/i.test(valorTilt);

  const tokens = tokenizarDados(linhas.slice(tiltIdx + 1));
  const pos = { i: 0 };

  let tiltPlanos: Array<Array<[number, number]>> | null = null;
  if (incluirTilt) {
    lerInteiro(tokens, pos, 'TILT.geometria', 1, 3);
    const nPares = lerInteiro(tokens, pos, 'TILT.nPares', 1, MAX_ANGULOS);
    const nPlanos = lerInteiro(tokens, pos, 'TILT.nPlanos', 1, MAX_ANGULOS);
    if (nPares * nPlanos > MAX_CANDELAS) throw new Error('Tabela TILT excede o limite.');
    tiltPlanos = [];
    for (let p = 0; p < nPlanos; p++) {
      const pares: Array<[number, number]> = [];
      let anterior = -Infinity;
      for (let k = 0; k < nPares; k++) {
        const ang = lerFaixa(tokens, pos, 'TILT.angulo', 0, 180);
        if (ang <= anterior) throw new Error('Ângulos TILT não crescentes.');
        anterior = ang;
        const mult = lerFaixa(tokens, pos, 'TILT.multiplicador', 0, 10_000);
        pares.push([ang, mult]);
      }
      tiltPlanos.push(pares);
    }
  }

  lerInteiro(tokens, pos, 'numberOfLamps', 1, 10_000);
  const lumens = lerNumero(tokens, pos, 'lumensPerLamp');
  if (lumens !== -1 && (lumens < 0 || lumens > 10_000_000)) {
    throw new Error(`lumensPerLamp fora da faixa: ${lumens}.`);
  }
  const candelaMultiplier = lerNumero(tokens, pos, 'candelaMultiplier');
  if (!(candelaMultiplier > 0 && candelaMultiplier <= 1_000_000)) {
    throw new Error(`candelaMultiplier inválido: ${candelaMultiplier}.`);
  }
  const nV = lerInteiro(tokens, pos, 'numberOfVerticalAngles', 1, MAX_ANGULOS);
  const nH = lerInteiro(tokens, pos, 'numberOfHorizontalAngles', 1, MAX_ANGULOS);
  if (nV * nH > MAX_CANDELAS) throw new Error('Tabela de candelas excede o limite.');
  if (tiltPlanos && tiltPlanos.length !== 1 && tiltPlanos.length !== nH) {
    throw new Error('TILT incompatível com o número de ângulos horizontais.');
  }
  lerInteiro(tokens, pos, 'photometricType', 1, 3);
  lerInteiro(tokens, pos, 'unitsType', 1, 2);
  lerFaixa(tokens, pos, 'width', 0, 1000);
  lerFaixa(tokens, pos, 'length', 0, 1000);
  lerFaixa(tokens, pos, 'height', 0, 1000);
  const ballastFactor = lerFaixa(tokens, pos, 'ballastFactor', 0, 10);
  const ballastLampFactor = lerFaixa(tokens, pos, 'futureUse', 0, 10);
  lerFaixa(tokens, pos, 'inputWatts', 0, 1_000_000);

  const verticais: number[] = [];
  let prevV = -Infinity;
  for (let v = 0; v < nV; v++) {
    const a = lerFaixa(tokens, pos, 'verticalAngle', 0, 180);
    if (a <= prevV) throw new Error('Ângulos verticais não são estritamente crescentes.');
    prevV = a;
    verticais.push(a);
  }

  const horizontais: number[] = [];
  let prevH = -Infinity;
  for (let h = 0; h < nH; h++) {
    const a = lerFaixa(tokens, pos, 'horizontalAngle', 0, 360);
    if (a <= prevH) throw new Error('Ângulos horizontais não são estritamente crescentes.');
    prevH = a;
    horizontais.push(a);
  }

  const brutas: number[] = [];
  let picoBruto = 0;
  for (let h = 0; h < nH; h++) {
    const planoTilt = tiltPlanos ? (tiltPlanos.length === 1 ? tiltPlanos[0]! : tiltPlanos[h]!) : null;
    for (let v = 0; v < nV; v++) {
      let c = lerFaixa(tokens, pos, 'candela', 0, 1e9);
      if (planoTilt) {
        c *= interpolarTilt(planoTilt, verticais[v]!);
      }
      if (c > picoBruto) picoBruto = c;
      brutas.push(c);
    }
  }
  if (!(picoBruto > 0)) throw new Error('Tabela de candelas zerada.');

  const candelas = brutas.map((c) => Math.min(1, Math.max(0, c / picoBruto)));
  return {
    angulosVerticais: verticais,
    angulosHorizontais: horizontais,
    candelas,
    picoCandela: picoBruto * candelaMultiplier * ballastFactor * ballastLampFactor,
    simetria: detectarSimetria(horizontais),
  };
}

function interpolarTilt(pares: ReadonlyArray<readonly [number, number]>, theta: number): number {
  if (pares.length === 1 || theta <= pares[0]![0]) return pares[0]![1];
  const last = pares[pares.length - 1]!;
  if (theta >= last[0]) return last[1];
  for (let i = 0; i < pares.length - 1; i++) {
    const [a0, m0] = pares[i]!;
    const [a1, m1] = pares[i + 1]!;
    if (theta <= a1) {
      const t = (theta - a0) / (a1 - a0);
      return m0 * (1 - t) + m1 * t;
    }
  }
  return last[1];
}

function valorNaColuna(perfil: PerfilIesParseado, col: number, theta: number): number {
  const angs = perfil.angulosVerticais;
  const n = angs.length;
  const base = col * n;
  if (n === 1 || theta <= angs[0]!) return perfil.candelas[base]!;
  if (theta >= angs[n - 1]!) return perfil.candelas[base + n - 1]!;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (angs[mid]! <= theta) lo = mid;
    else hi = mid;
  }
  const t = (theta - angs[lo]!) / (angs[hi]! - angs[lo]!);
  return perfil.candelas[base + lo]! * (1 - t) + perfil.candelas[base + hi]! * t;
}

function dobrarAzimute(phiGraus: number, simetria: SimetriaIes): number {
  const p = ((phiGraus % 360) + 360) % 360;
  switch (simetria) {
    case 'axial':
      return 0;
    case 'quadrante':
      if (p <= 90) return p;
      if (p <= 180) return 180 - p;
      if (p <= 270) return p - 180;
      return 360 - p;
    case 'bilateral':
      return p <= 180 ? p : 360 - p;
    case 'nenhuma':
      return p;
  }
}

/** Interpolação bilinear normalizada (`0..1`) em `(thetaGraus, phiGraus)` no mesmo padrão do LM-63 / `render-core::ies`. */
export function interpolarIes(perfil: PerfilIesParseado, thetaGraus: number, phiGraus = 0): number {
  if (!Number.isFinite(thetaGraus) || !Number.isFinite(phiGraus)) return 0;
  const theta = Math.min(180, Math.max(0, thetaGraus));
  if (perfil.simetria === 'axial' || perfil.angulosHorizontais.length <= 1) {
    return valorNaColuna(perfil, 0, theta);
  }
  const angs = perfil.angulosHorizontais;
  const n = angs.length;
  const p = dobrarAzimute(phiGraus, perfil.simetria);
  if (p <= angs[0]!) {
    if (p === angs[0]!) return valorNaColuna(perfil, 0, theta);
    const span = angs[0]! + 360 - angs[n - 1]!;
    if (span <= 0) return valorNaColuna(perfil, n - 1, theta);
    const t = (p + 360 - angs[n - 1]!) / span;
    return valorNaColuna(perfil, n - 1, theta) * (1 - t) + valorNaColuna(perfil, 0, theta) * t;
  }
  if (p >= angs[n - 1]!) {
    if (p === angs[n - 1]!) return valorNaColuna(perfil, n - 1, theta);
    const span = angs[0]! + 360 - angs[n - 1]!;
    if (span <= 0) return valorNaColuna(perfil, n - 1, theta);
    const t = (p - angs[n - 1]!) / span;
    return valorNaColuna(perfil, n - 1, theta) * (1 - t) + valorNaColuna(perfil, 0, theta) * t;
  }
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (angs[mid]! <= p) lo = mid;
    else hi = mid;
  }
  const t = (p - angs[lo]!) / (angs[hi]! - angs[lo]!);
  return valorNaColuna(perfil, lo, theta) * (1 - t) + valorNaColuna(perfil, hi, theta) * t;
}

const THETAS_EMBUTIDO: readonly number[] = [0, 5, 10, 15, 20, 25, 30, 35, 45, 55, 65, 75, 85, 90, 110, 135, 180];

/** Gera a curva normalizada de um dos 4 perfis arquitetônicos embutidos (espelho de `render-core::ies::IesPreset`). */
export function perfilIesEmbutido(tipo: PerfilDeLuz): PerfilIesParseado {
  if (tipo === 'wall_washer') {
    const horizontais = [0, 45, 90, 135, 180];
    const brutas: number[] = [];
    let maxVal = 0;
    for (const phi of horizontais) {
      const cosPhi = Math.cos((phi * Math.PI) / 180);
      const paredeBias = Math.max(0, cosPhi);
      for (const theta of THETAS_EMBUTIDO) {
        const nadir = Math.max(0, Math.cos((theta * Math.PI) / 180));
        // Lóbulo inclinado para a parede (~32° de theta perto de phi=0°) + preenchimento suave abaixo.
        const dAng = theta - 32;
        const kick = paredeBias * Math.exp(-(dAng * dAng) / (2 * 18 * 18));
        const val = theta >= 90 ? 0 : 0.25 * Math.pow(nadir, 1.4) + 0.95 * kick;
        if (val > maxVal) maxVal = val;
        brutas.push(val);
      }
    }
    return {
      angulosVerticais: THETAS_EMBUTIDO,
      angulosHorizontais: horizontais,
      candelas: brutas.map((v) => v / maxVal),
      picoCandela: 1000,
      simetria: 'bilateral',
    };
  }

  const brutas = THETAS_EMBUTIDO.map((theta) => {
    const cosT = Math.cos((theta * Math.PI) / 180);
    switch (tipo) {
      case 'downlight_aberto': {
        if (theta >= 85) return 0;
        const base = Math.pow(Math.max(0, cosT), 1.6);
        const scall = theta < 30 ? 1 : Math.max(0, 1 - Math.pow((theta - 30) / 55, 2));
        return base * scall;
      }
      case 'spot_fechado': {
        if (theta >= 35) return 0;
        const x = theta / 16;
        return Math.max(0, Math.exp(-0.5 * x * x) * (1 - theta / 38));
      }
      case 'difuso':
        return theta <= 90 ? 0.55 + 0.45 * cosT : 0.25 + 0.3 * Math.max(0, 1 - (theta - 90) / 90);
    }
  });
  const pico = Math.max(...brutas, 1e-6);
  return {
    angulosVerticais: THETAS_EMBUTIDO,
    angulosHorizontais: [0],
    candelas: brutas.map((v) => v / pico),
    picoCandela: 1000,
    simetria: 'axial',
  };
}
