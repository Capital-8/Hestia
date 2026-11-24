/**
 * Posição do sol e janela do dia (W10a; `UI §7.4`).
 *
 * Modelo NOAA/Meeus **simplificado**, sem dependências e sem `Date` (determinístico):
 * - declinação pelo ajuste de Fourier do NOAA;
 * - ângulo horário a partir da hora solar média: hora local corrigida por longitude e fuso.
 *
 * A equação do tempo é desprezada de propósito (±16 min, até ~4° no azimute): o meio-dia local é lido
 * como meio-dia solar. Isso mantém o modelo curto e estável para o painel; o valor exibido serve para
 * orientar o usuário, não para calibrar o céu físico. Azimute em graus a partir do norte, horário
 * (0° = norte, 90° = leste, 180° = sul, 270° = oeste). Elevação negativa = sol abaixo do horizonte.
 */

/** Posição aparente do sol para um instante e lugar. */
export interface PosicaoSol {
  elevacaoGraus: number;
  azimuteGraus: number;
}

/** Horas locais do nascer e do pôr do sol; `null` nos dois = dia/noite polar. */
export interface JanelaSol {
  nascer: number | null;
  por: number | null;
}

/** Atualizações do estudo solar por segundo (teto de `W10a` §3: ≤10/s). */
export const SOLAR_STUDY_INTERVAL_MS = 100;
/** Duração do estudo solar do nascer ao pôr do sol (`W10a` §3: ~10 s). */
export const SOLAR_STUDY_DURATION_S = 10;

const RAD = Math.PI / 180;
const GRAUS = 180 / Math.PI;
/** Altitude aparente do centro do sol no nascer/pôr (refração + semidiâmetro). */
const ALTITUDE_NASCER_GRAUS = -0.833;

const limitar = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

const cumulativos = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334] as const;

interface DataCivil {
  ano: number;
  mes: number;
  dia: number;
}

/** Lê `AAAA-MM-DD` validando o calendário (ano bissexto incluso); `null` = data inválida. */
export function partesDaData(data: string): DataCivil | null {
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

/** Normaliza uma hora local para a faixa [0, 24) (o schema grava só essa faixa). */
export function normalizarHora(hora: number): number {
  return ((hora % 24) + 24) % 24;
}

/** `true` quando o texto é uma data civil `AAAA-MM-DD` existente. */
export function dataCivilValida(data: string): boolean {
  return partesDaData(data) !== null;
}

/** Dia do ano (1–366); `null` quando a data é inválida. */
export function diaDoAno(data: string): number | null {
  const partes = partesDaData(data);
  if (!partes) return null;
  const bissexto = partes.ano % 4 === 0 && (partes.ano % 100 !== 0 || partes.ano % 400 === 0);
  return (cumulativos[partes.mes - 1] ?? 0) + partes.dia + (bissexto && partes.mes > 2 ? 1 : 0);
}

/** Declinação solar em graus (Fourier do NOAA), para o dia do ano e a hora local. */
export function declinacaoGraus(dia: number, horaLocal: number): number {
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
 * Posição do sol para latitude/longitude em graus, data `AAAA-MM-DD`, hora local (0–24) e fuso em
 * horas. Entrada inválida devolve `NaN` nos dois campos (o painel mostra “—” e não inventa sol).
 */
export function posicaoDoSol(
  latitude: number,
  longitude: number,
  data: string,
  horaLocal: number,
  fuso: number,
): PosicaoSol {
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
  const elevacaoGraus = Math.asin(limitar(senElevacao, -1, 1)) * GRAUS;
  // Vetor ENU: leste e norte definem o azimute horário a partir do norte.
  const leste = -Math.cos(declinacao) * Math.sin(anguloHorario);
  const norte =
    Math.sin(declinacao) * Math.cos(phi) - Math.cos(declinacao) * Math.sin(phi) * Math.cos(anguloHorario);
  const azimuteGraus = ((Math.atan2(leste, norte) * GRAUS) % 360 + 360) % 360;
  return { elevacaoGraus, azimuteGraus };
}

/**
 * Janela do dia em horas locais: nascer e pôr do sol para a data e o lugar, convertendo a hora solar
 * média para o relógio local. Dia/noite polar devolve `null` nos dois campos.
 */
export function janelaDoSol(latitude: number, longitude: number, data: string, fuso: number): JanelaSol {
  const dia = diaDoAno(data);
  if (dia === null || !Number.isFinite(latitude) || !Number.isFinite(longitude) || !Number.isFinite(fuso)) {
    return { nascer: null, por: null };
  }
  const phi = latitude * RAD;
  const declinacao = declinacaoGraus(dia, 12) * RAD;
  const denominador = Math.cos(phi) * Math.cos(declinacao);
  if (Math.abs(denominador) < 1e-12) return { nascer: null, por: null };
  const cosH0 = (Math.sin(ALTITUDE_NASCER_GRAUS * RAD) - Math.sin(phi) * Math.sin(declinacao)) / denominador;
  if (!Number.isFinite(cosH0) || cosH0 >= 1 || cosH0 <= -1) return { nascer: null, por: null };
  const h0Graus = Math.acos(cosH0) * GRAUS;
  const deslocamento = (longitude - 15 * fuso) / 15;
  return { nascer: 12 - h0Graus / 15 - deslocamento, por: 12 + h0Graus / 15 - deslocamento };
}

/** Resultado de um passo do estudo solar. */
export interface PassoEstudo {
  hora: number;
  terminou: boolean;
}

/**
 * Próximo instante do estudo: percorre `nascer…por` em `duracaoS` segundos, com um passo por
 * `intervaloMs` (100 ms ⇒ 100 passos, ≤10 atualizações/s). Chegando ao fim, devolve `terminou`.
 */
export function passoDoEstudo(
  hora: number,
  nascer: number,
  por: number,
  intervaloMs: number = SOLAR_STUDY_INTERVAL_MS,
  duracaoS: number = SOLAR_STUDY_DURATION_S,
): PassoEstudo {
  const total = Math.max(1, Math.round((duracaoS * 1000) / intervaloMs));
  const passo = (por - nascer) / total;
  const proximo = hora + passo;
  if (!Number.isFinite(proximo) || proximo >= por - 1e-9) return { hora: por, terminou: true };
  return { hora: proximo, terminou: false };
}
