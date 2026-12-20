/*
 * Tabela única das alturas de instalação padrão (base, em mm) das peças elétricas de parede e seus tipos.
 * Todas as famílias, os tipos por altura e os valores padrão leem daqui, para não repetir o mesmo número em cada arquivo.
 * Valores típicos de mercado (conferir), editáveis na instância pelo parâmetro `hInst`.
 */
export const ALTURAS_PADRAO_ELETRICA = {
  /** Base da tomada baixa de uso geral e dos pontos de comunicação baixos. */
  baixa: 300,
  /** Base da tomada de bancada e dos pontos de uso médio. */
  media: 1100,
  /** Base dos pontos altos (tomada alta, comunicação alta e primeiro tipo da placa modular). */
  alta: 2000,
  /** Base do interruptor e do ponto de comando (alinhado à caixa 4×4 padrão, também em 1,10 m). */
  interruptor: 1100,
  /** Base do sensor de presença de parede. */
  sensorPresenca: 2200,
  /** Base da tomada de ar-condicionado. */
  tomadaArCondicionado: 2200,
  /** Base da tomada de forno. */
  tomadaForno: 1100,
} as const;

export type ChaveAlturaPadraoEletrica = keyof typeof ALTURAS_PADRAO_ELETRICA;
