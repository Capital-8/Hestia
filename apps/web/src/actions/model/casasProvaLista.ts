/**
 * Lista das 12 casas de prova (C1..C5, S1..S7) compartilhada pelo teste de prova e pelo script de imagens
 * (tools/vitrine/prova-casas-imagens.mts). Só descreve os casos; não contém lógica de geração nem de checagem.
 */
import type { JsonValue } from '@hestia/action-api';

export interface Caso {
  id: string;
  acao: 'casa.criar' | 'sobrado.criar';
  params: Readonly<Record<string, JsonValue>>;
  desc: string;
  /** Checagens que hoje falham (defeitos do gerador registrados em docs/arquiteto/PROVA-CASAS-031.md). */
  falhasConhecidas: readonly string[];
}

export const C = {
  cobertura: 'cobertura cobre o pavimento superior com beiral',
  chegada: 'chegada da escada rente à borda do furo/laje',
  vergas: 'vergas alinhadas a 2,60 m em cada pavimento (exceto rasgos de detalhe)',
  dobradica: 'portas de giro com a dobradiça junto à parede adjacente (≤ 0,30 m)',
  externas: 'portas externas de giro abrindo para fora',
  dims: 'dimensões dentro da faixa de alto padrão',
  servicoLav: 'serviço: lavanderia ligada à cozinha e com saída externa',
  gourmet: 'gourmet: cozinha ligada à varanda gourmet/deck (exterior) por portas de correr',
  corredor: 'corredor íntimo entre 0,90 e 1,20 m',
  vistaEntrada: 'da entrada não se vê porta de banho/lavabo/quarto',
  guarda:
    'GEOMETRIA REAL: guarda-corpos com a base sobre placa na cota e cada ponta aberta encostada na parede real ou em outro guarda-corpo (≤ 1 cm)',
  escadaCirc: 'íntimo: escada → circulação',
  socialEntrada: 'social: entrada → hall',
  quartoTerreo2: 'íntimo: circulação → Quarto Térreo 2 direto (só por circulação)',
  privacidade: 'íntimo: closet e banho só dentro da própria suíte (circulação → quarto → closet → banho)',
  critPass: 'crítico: circ.passagem_indevida',
} as const;

export const CASOS: readonly Caso[] = [
  {
    id: 'C1',
    acao: 'casa.criar',
    params: { levelId: 'lv_0', quartos: 1, suites: 0, banheiros: 1, cozinhaIntegrada: false, lavanderia: false, telhado: false, largura: 6.2, profundidade: 7.8 },
    desc: 'casa 1q 0su 1b, cozinha separada, sem lavanderia, sem telhado, 6,2 × 7,8',
    falhasConhecidas: [C.cobertura, C.vergas, C.dims, C.socialEntrada, C.gourmet],
  },
  {
    id: 'C2',
    acao: 'casa.criar',
    params: { levelId: 'lv_0', quartos: 2, suites: 1, banheiros: 2, cozinhaIntegrada: true, lavanderia: true, telhado: true, largura: 14, profundidade: 10 },
    desc: 'casa 2q 1su 2b, cozinha integrada, lavanderia, telhado, 14 × 10',
    falhasConhecidas: [C.vergas, C.dobradica, C.dims, C.gourmet],
  },
  {
    id: 'C3',
    acao: 'casa.criar',
    params: { levelId: 'lv_0', quartos: 3, suites: 2, banheiros: 3, cozinhaIntegrada: false, lavanderia: true, telhado: false },
    desc: 'casa 3q 2su 3b, cozinha separada, lavanderia, sem telhado, dimensões automáticas',
    falhasConhecidas: [C.cobertura, C.vergas, C.dobradica, C.dims, C.gourmet],
  },
  {
    id: 'C4',
    acao: 'casa.criar',
    params: { levelId: 'lv_0', quartos: 4, suites: 3, banheiros: 4, cozinhaIntegrada: true, lavanderia: false, telhado: true, largura: 18.5, profundidade: 11.5 },
    desc: 'casa 4q 3su 4b, cozinha integrada, sem lavanderia, telhado, 18,5 × 11,5',
    falhasConhecidas: [C.vergas, C.dobradica, C.dims, C.socialEntrada, C.gourmet],
  },
  {
    id: 'C5',
    acao: 'casa.criar',
    params: { levelId: 'lv_0', quartos: 3, suites: 3, banheiros: 3, cozinhaIntegrada: false, lavanderia: true, telhado: true, largura: 13.8, profundidade: 8.2 },
    desc: 'casa 3q 3su 3b, cozinha separada, lavanderia, telhado, 13,8 × 8,2',
    falhasConhecidas: [C.vergas, C.dims, C.privacidade, C.gourmet, C.vistaEntrada],
  },
  {
    id: 'S1',
    acao: 'sobrado.criar',
    params: { terreoLevelId: 'lv_0', superiorLevelId: 'lv_1', quartosSuperior: 1, suites: 0, banheirosSuperior: 1, cozinhaIntegrada: false, lavabo: true, lavanderia: false, telhado: false, largura: 6.8, profundidade: 8.4 },
    desc: 'sobrado 1q 0su 1b, cozinha separada, sem lavanderia, sem telhado, 6,8 × 8,4',
    falhasConhecidas: [C.cobertura, C.vergas, C.dobradica, C.guarda, C.dims, C.escadaCirc, C.gourmet, C.corredor],
  },
  {
    id: 'S2',
    acao: 'sobrado.criar',
    params: { terreoLevelId: 'lv_0', superiorLevelId: 'lv_1', quartosSuperior: 2, suites: 1, banheirosSuperior: 2, cozinhaIntegrada: true, lavabo: true, lavanderia: true, telhado: true },
    desc: 'sobrado 2q 1su 2b, cozinha integrada, lavanderia, telhado, dimensões automáticas',
    falhasConhecidas: [C.vergas, C.guarda, C.dims, C.escadaCirc, C.privacidade, 'serviço: garagem → cozinha por dentro, sem atravessar estar/jantar/hall', C.gourmet, 'nenhuma passagem obrigatória indevida (só closet → banho dentro da suíte)', C.corredor, C.vistaEntrada],
  },
  {
    id: 'S3',
    acao: 'sobrado.criar',
    params: { terreoLevelId: 'lv_0', superiorLevelId: 'lv_1', quartosSuperior: 3, suites: 3, banheirosSuperior: 3, cozinhaIntegrada: false, lavabo: true, lavanderia: true, telhado: false, largura: 14, profundidade: 11 },
    desc: 'sobrado 3q 3su 3b, cozinha separada, lavanderia, sem telhado, 14 × 11',
    falhasConhecidas: [C.cobertura, C.vergas, C.dobradica, C.guarda, C.dims, C.escadaCirc, C.privacidade, 'serviço: garagem → cozinha por dentro, sem atravessar estar/jantar/hall', C.gourmet, C.corredor, C.vistaEntrada],
  },
  {
    id: 'S4',
    acao: 'sobrado.criar',
    params: { terreoLevelId: 'lv_0', superiorLevelId: 'lv_1', quartosSuperior: 4, suites: 2, banheirosSuperior: 4, cozinhaIntegrada: true, lavabo: true, lavanderia: false, telhado: true },
    desc: 'sobrado 4q 2su 4b, cozinha integrada, sem lavanderia, telhado, dimensões automáticas',
    falhasConhecidas: [C.vergas, C.guarda, C.dims, C.socialEntrada, C.escadaCirc, 'serviço: garagem → cozinha por dentro, sem atravessar estar/jantar/hall', C.gourmet, C.corredor],
  },
  {
    id: 'S5',
    acao: 'sobrado.criar',
    params: { terreoLevelId: 'lv_0', superiorLevelId: 'lv_1', quartosTerreo: 1, quartosSuperior: 4, suites: 3, banheirosSuperior: 4, cozinhaIntegrada: false, lavabo: true, lavanderia: true, telhado: true, largura: 16, profundidade: 12 },
    desc: 'sobrado 5q (1 térreo + 4 superiores) 3su 4b, cozinha separada, lavanderia, telhado, 16 × 12',
    falhasConhecidas: [C.vergas, C.guarda, C.dims, C.escadaCirc, 'íntimo: circulação → Quarto 4 direto (só por circulação)', 'íntimo: circulação → Suíte 2 direto (só por circulação)', 'íntimo: circulação → Suíte 3 direto (só por circulação)', 'íntimo: circulação → Suíte 1 (Master) direto (só por circulação)', C.privacidade, 'serviço: garagem → cozinha por dentro, sem atravessar estar/jantar/hall', C.gourmet, C.corredor, C.vistaEntrada],
  },
  {
    id: 'S6',
    acao: 'sobrado.criar',
    params: { terreoLevelId: 'lv_0', superiorLevelId: 'lv_1', quartosTerreo: 2, quartosSuperior: 3, suites: 0, banheirosSuperior: 1, cozinhaIntegrada: true, lavabo: false, lavanderia: false, telhado: false },
    desc: 'sobrado 5q (2 térreos + 3 superiores) 0su 1b, cozinha integrada, sem lavanderia, sem telhado, dimensões automáticas',
    falhasConhecidas: [C.cobertura, C.vergas, C.guarda, C.dims, C.escadaCirc, 'íntimo: circulação → Quarto 1 direto (só por circulação)', 'íntimo: circulação → Quarto 3 direto (só por circulação)', 'íntimo: circulação → Quarto 2 direto (só por circulação)', C.privacidade, 'serviço: garagem → cozinha por dentro, sem atravessar estar/jantar/hall', C.gourmet, 'nenhuma passagem obrigatória indevida (só closet → banho dentro da suíte)', C.corredor, C.vistaEntrada],
  },
  {
    id: 'S7',
    acao: 'sobrado.criar',
    params: { terreoLevelId: 'lv_0', superiorLevelId: 'lv_1', quartosSuperior: 1, suites: 1, banheirosSuperior: 1, cozinhaIntegrada: true, lavabo: false, lavanderia: true, telhado: true, largura: 7, profundidade: 8.6 },
    desc: 'sobrado 1q 1su 1b, cozinha integrada, lavanderia, telhado, 7 × 8,6',
    falhasConhecidas: [C.vergas, C.dobradica, C.guarda, C.dims, C.escadaCirc, C.gourmet, C.corredor],
  },
];
