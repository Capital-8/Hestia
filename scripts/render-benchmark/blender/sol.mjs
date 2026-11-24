// W23a — posição do sol da bancada do Blender.
//
// Porte **literal** de `apps/web/src/ui/render/panel/sunPosition.ts` (modelo NOAA/Meeus
// simplificado, sem equação do tempo, sem `Date`). O TypeScript não é importável pelo Node
// sem transpilação; a fórmula abaixo mantém as mesmas constantes e a mesma ordem de operações,
// e os testes comparam com valores literais independentes (equinócio no Equador etc.).
//
// Convenção do azimute: graus a partir do **norte**, no sentido horário (0° = norte,
// 90° = leste, 180° = sul, 270° = oeste). O `atmosphere.trueNorthOffset` do projeto gira o norte
// verdadeiro no mesmo sentido (graus, horário a partir de +Y), então o azimute no mundo do projeto
// é `azimuteSolar + trueNorthOffset`.
//
// Céu Nishita do Blender (conferido em `cycles/source/kernel/svm/sky.h` e
// `cycles/source/util/projection.h`):
//   sun_dir = geographical_to_direction(elev, rot) = spherical_to_direction(elev − π/2, rot − π/2)
//           = (−cos(elev)·sin(rot), cos(elev)·cos(rot), sin(elev))
// com X = leste e Y = norte. Logo o azimute horário a partir do norte é `−sun_rotation`;
// `rotacaoNishitaGraus = −azimuteProjetoGraus`.

import { ErroDeUso } from '../comum.mjs';

const RAD = Math.PI / 180;
const GRAUS = 180 / Math.PI;

/** Sol do benchmark (BENCHMARK §1.2): 21/mar 15:00, São Paulo, UTC−3. */
export const SOL_BANCADA = Object.freeze({
  timeOfDay: 15,
  date: '2026-03-21',
  timeZone: -3,
  latitude: -23.55,
  longitude: -46.63,
  trueNorthOffset: 0,
  sunIntensity: 1,
});

const cumulativos = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];

/** Lê `AAAA-MM-DD` validando o calendário; `null` = data inválida. */
export function partesDaData(data) {
  if (typeof data !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(data.trim());
  if (!match) return null;
  const ano = Number(match[1]);
  const mes = Number(match[2]);
  const dia = Number(match[3]);
  if (ano < 1 || mes < 1 || mes > 12 || dia < 1) return null;
  const bissexto = ano % 4 === 0 && (ano % 100 !== 0 || ano % 400 === 0);
  const diasNoMes = [31, bissexto ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return dia <= (diasNoMes[mes - 1] ?? 0) ? { ano, mes, dia } : null;
}

/** Dia do ano (1–366); `null` quando a data é inválida. */
export function diaDoAno(data) {
  const partes = partesDaData(data);
  if (!partes) return null;
  const bissexto = partes.ano % 4 === 0 && (partes.ano % 100 !== 0 || partes.ano % 400 === 0);
  return (cumulativos[partes.mes - 1] ?? 0) + partes.dia + (bissexto && partes.mes > 2 ? 1 : 0);
}

/** Normaliza uma hora para a faixa [0, 24). */
export function normalizarHora(hora) {
  return ((hora % 24) + 24) % 24;
}

/** Declinação solar em graus (Fourier do NOAA), para o dia do ano e a hora local. */
export function declinacaoGraus(dia, horaLocal) {
  const gamma = ((2 * Math.PI) / 365) * (dia - 1 + (horaLocal - 12) / 24);
  return (
    (0.006918 -
      0.399912 * Math.cos(gamma) +
      0.070257 * Math.sin(gamma) -
      0.006758 * Math.cos(2 * gamma) +
      0.000907 * Math.sin(2 * gamma) -
      0.002697 * Math.cos(3 * gamma) +
      0.00148 * Math.sin(3 * gamma)) *
    GRAUS
  );
}

/**
 * Posição do sol (graus) para latitude/longitude, data `AAAA-MM-DD`, hora local (0–24) e fuso.
 * Entrada inválida devolve `NaN` nos dois campos, como o painel (nunca inventa sol).
 */
export function posicaoDoSol(latitude, longitude, data, horaLocal, fuso) {
  const dia = diaDoAno(data);
  if (
    dia === null ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    !Number.isFinite(horaLocal) ||
    !Number.isFinite(fuso)
  ) {
    return { elevacaoGraus: Number.NaN, azimuteGraus: Number.NaN };
  }
  const phi = latitude * RAD;
  const declinacao = declinacaoGraus(dia, horaLocal) * RAD;
  // Hora solar média: hora local + (longitude − 15·fuso)/15. Sem equação do tempo (ver doc.).
  const horaSolar = horaLocal + (longitude - 15 * fuso) / 15;
  const anguloHorario = (horaSolar - 12) * 15 * RAD;
  const senElevacao =
    Math.sin(phi) * Math.sin(declinacao) + Math.cos(phi) * Math.cos(declinacao) * Math.cos(anguloHorario);
  const elevacaoGraus = Math.asin(Math.min(1, Math.max(-1, senElevacao))) * GRAUS;
  const leste = -Math.cos(declinacao) * Math.sin(anguloHorario);
  const norte =
    Math.sin(declinacao) * Math.cos(phi) - Math.cos(declinacao) * Math.sin(phi) * Math.cos(anguloHorario);
  const azimuteGraus = ((Math.atan2(leste, norte) * GRAUS) % 360 + 360) % 360;
  return { elevacaoGraus, azimuteGraus };
}

/** Normaliza um ângulo para (−180, 180]. */
export function normalizarAngulo(graus) {
  const a = ((graus + 180) % 360 + 360) % 360 - 180;
  return a === -180 ? 180 : a;
}

function numero(valor, rotulo, { min = -Infinity, max = Infinity } = {}) {
  if (typeof valor !== 'number' || !Number.isFinite(valor) || valor < min || valor > max) {
    throw new ErroDeUso(`sol: ${rotulo} inválido: ${JSON.stringify(valor)} (esperava número entre ${min} e ${max})`);
  }
  return valor;
}

/** `"15:00"` ou decimal 0–24 -> hora decimal. */
export function horaParaDecimal(valor) {
  if (typeof valor === 'number') {
    if (!Number.isFinite(valor) || valor < 0 || valor > 24) throw new ErroDeUso(`sol: hora inválida: ${valor}`);
    return valor;
  }
  if (typeof valor === 'string' && /^\d{1,2}:\d{2}$/.test(valor.trim())) {
    const [h, m] = valor.trim().split(':');
    const hh = Number.parseInt(h, 10);
    const mm = Number.parseInt(m, 10);
    if (hh < 0 || hh > 24 || mm < 0 || mm > 59) throw new ErroDeUso(`sol: hora inválida: "${valor}"`);
    return hh + mm / 60;
  }
  throw new ErroDeUso(`sol: hora inválida: ${JSON.stringify(valor)} (esperava "HH:MM" ou decimal 0–24)`);
}

function texto(obj, chaves) {
  for (const chave of chaves) {
    if (typeof obj?.[chave] === 'string') return obj[chave];
  }
  return undefined;
}

function valor(obj, chaves) {
  for (const chave of chaves) {
    if (obj?.[chave] !== undefined && obj?.[chave] !== null) return obj[chave];
  }
  return undefined;
}

function primeiroObjeto(...candidatos) {
  for (const candidato of candidatos) {
    if (candidato && typeof candidato === 'object' && !Array.isArray(candidato)) return candidato;
  }
  return null;
}

/**
 * Aceita o settings do render (`{ atmosphere }` ou `{ settings: { atmosphere } }`), um
 * `atmosphere` cru, ou o formato do `case.json` da captura (`date`/`hour`/`lat`/`lon`/`tz`/
 * `trueNorthDeg`). Campos ausentes herdam `SOL_BANCADA` e viram `padroes` no retorno.
 */
export function normalizarAtmosfera(entrada) {
  const bruto = primeiroObjeto(entrada);
  if (!bruto) throw new ErroDeUso('sol: settings/atmosphere ausente');
  // O `case.json` tem um bloco `atmosphere` só com metadados (nuvem/névoa) e o sol em `sun`;
  // por isso só aceitamos um objeto como atmosfera quando ele tem algum campo de sol.
  const pareceAtmosfera = (valor) =>
    valor &&
    typeof valor === 'object' &&
    !Array.isArray(valor) &&
    ['timeOfDay', 'hour', 'hora', 'time', 'date', 'data', 'latitude', 'lat', 'longitude', 'lon', 'timeZone', 'tz'].some(
      (chave) => valor[chave] !== undefined,
    );
  const atmosfera =
    [bruto.settings?.atmosphere, bruto.render?.atmosphere, bruto.atmosphere, bruto.sun, bruto].find(pareceAtmosfera) ??
    primeiroObjeto(bruto.atmosphere, bruto.sun, bruto) ??
    {};

  const padroes = [];
  const pegar = (chaves, padrao, rotulo) => {
    const achado = valor(atmosfera, chaves);
    if (achado !== undefined) return achado;
    padroes.push(rotulo);
    return padrao;
  };

  const horaBruta = pegar(['timeOfDay', 'hour', 'hora', 'time'], SOL_BANCADA.timeOfDay, 'timeOfDay');
  const timeOfDay = typeof horaBruta === 'string' ? horaParaDecimal(horaBruta) : numero(horaBruta, 'hora do dia', { min: 0, max: 24 });
  const date = texto(atmosfera, ['date', 'data']);
  if (date === undefined) {
    padroes.push('date');
  }
  const dataEfetiva = date ?? SOL_BANCADA.date;
  if (!partesDaData(dataEfetiva)) {
    throw new ErroDeUso(`sol: data inválida: ${JSON.stringify(dataEfetiva)} (esperava YYYY-MM-DD existente)`);
  }
  const timeZone = numero(
    pegar(['timeZone', 'tz', 'utcOffset', 'utc_offset'], SOL_BANCADA.timeZone, 'timeZone'),
    'fuso',
    { min: -12, max: 14 },
  );
  const latitude = numero(
    pegar(['latitude', 'lat'], SOL_BANCADA.latitude, 'latitude'),
    'latitude',
    { min: -90, max: 90 },
  );
  const longitude = numero(
    pegar(['longitude', 'lon'], SOL_BANCADA.longitude, 'longitude'),
    'longitude',
    { min: -180, max: 180 },
  );
  const trueNorthOffset = numero(
    pegar(
      ['trueNorthOffset', 'trueNorthDeg', 'norteVerdadeiro', 'north'],
      SOL_BANCADA.trueNorthOffset,
      'trueNorthOffset',
    ),
    'norte verdadeiro',
    { min: -180, max: 180 },
  );
  const intensidadeBruta = valor(atmosfera, ['sunIntensity']) ?? atmosfera.sun?.intensity;
  let sunIntensity;
  if (intensidadeBruta === undefined) {
    padroes.push('sun.intensity');
    sunIntensity = SOL_BANCADA.sunIntensity;
  } else {
    sunIntensity = numero(intensidadeBruta, 'intensidade do sol', { min: 0, max: 10 });
  }

  return {
    timeOfDay,
    date: dataEfetiva,
    timeZone,
    latitude,
    longitude,
    trueNorthOffset,
    sunIntensity,
    padroes: padroes.filter((p, i) => padroes.indexOf(p) === i),
  };
}

/**
 * Calcula elevação/azimute e a rotação do Nishita para a atmosfera normalizada.
 * Devolve também a direção do sol no mundo do projeto (X leste, Y norte, Z cima).
 */
export function calcularSol(atmosfera) {
  const posicao = posicaoDoSol(
    atmosfera.latitude,
    atmosfera.longitude,
    atmosfera.date,
    atmosfera.timeOfDay,
    atmosfera.timeZone,
  );
  if (!Number.isFinite(posicao.elevacaoGraus) || !Number.isFinite(posicao.azimuteGraus)) {
    throw new ErroDeUso('sol: a posição calculada não é finita (confira data, hora, latitude e fuso)');
  }
  const azimuteProjetoGraus = ((posicao.azimuteGraus + atmosfera.trueNorthOffset) % 360 + 360) % 360;
  const elevacao = posicao.elevacaoGraus;
  const eleRad = elevacao * RAD;
  const aziRad = azimuteProjetoGraus * RAD;
  const direcao = [Math.sin(aziRad) * Math.cos(eleRad), Math.cos(aziRad) * Math.cos(eleRad), Math.sin(eleRad)];
  const avisos = [];
  if (elevacao <= 0) {
    avisos.push(
      `sol abaixo do horizonte (elevação ${elevacao.toFixed(2)}°): a cena do Cycles fica sem luz direta; a curva só mede céu`,
    );
  }
  return {
    elevacaoGraus: elevacao,
    azimuteSolarGraus: posicao.azimuteGraus,
    azimuteProjetoGraus,
    rotacaoNishitaGraus: normalizarAngulo(-azimuteProjetoGraus),
    direcao,
    intensidade: atmosfera.sunIntensity,
    avisos,
  };
}

/** Atalho: settings/case -> atmosfera normalizada + sol calculado. */
export function solDosSettings(entrada) {
  const atmosfera = normalizarAtmosfera(entrada);
  return { atmosfera, sol: calcularSol(atmosfera) };
}
