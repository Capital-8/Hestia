import { notaDe, type Project } from '@hestia/model';

/*
 * Notas de projeto do PREVENTIVO (ficha M70 e NOTAS-PROJETO.md, seção 6). Os valores padrão moram na tabela `NOTAS_PADRAO` do
 * modelo; este adaptador só lê pela `notaDe` e mantém o contrato do preventivo (valor negativo ou inválido cai no padrão).
 */

export type ChaveNotaPreventivo =
  | 'incendio.extintor.raioCaminhamento'
  | 'incendio.extintor.alturaAlca'
  | 'incendio.extintor.alturaBase'
  | 'incendio.hidrante.alturaRegistro'
  | 'incendio.hidrante.alcanceMangueira'
  | 'incendio.mangotinho.alcance'
  | 'incendio.reservaTecnicaL'
  | 'incendio.sprinkler.espacamentoMax'
  | 'incendio.sprinkler.afastamentoParedeMax'
  | 'incendio.sprinkler.afastamentoParedeMin'
  | 'incendio.sprinkler.distanciaForro'
  | 'incendio.detector.espacamento'
  | 'incendio.detector.afastamentoParede'
  | 'incendio.acionador.altura'
  | 'incendio.acionador.distanciaSaida'
  | 'incendio.avisador.altura'
  | 'incendio.central.altura'
  | 'incendio.emergencia.altura'
  | 'incendio.emergencia.distanciaMax'
  | 'incendio.emergencia.nivelIluminacao'
  | 'incendio.placaSaida.altura'
  | 'incendio.placa.altura'
  | 'incendio.placa.baseMinima'
  | 'incendio.fuga.distanciaMax'
  | 'incendio.fuga.larguraMinSaida'
  | 'incendio.fuga.larguraMinRota'
  | 'incendio.gas.afastamentoPorta'
  | 'incendio.gas.afastamentoJanela'
  | 'incendio.gas.afastamentoRalo'
  | 'incendio.ventilacao.areaMinima'
  | 'incendio.suporteExtintor.alturaMin'
  | 'incendio.suporteExtintor.alturaMax';

/** Valor da nota do projeto (ou o padrão). Valor ausente, não numérico ou negativo cai no padrão; nunca lança. */
export function notaPreventivo(p: Pick<Project, 'notasProjeto'>, chave: ChaveNotaPreventivo): number {
  const v = notaDe(p, chave);
  return Number.isFinite(v) && v >= 0 ? v : notaDe({}, chave);
}
