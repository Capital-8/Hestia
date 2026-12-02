// Constantes do módulo de aberturas. Tudo que decide algo e ainda NÃO está em
// dados/regras.br-generico.json vem aqui, nomeado e marcado `TODO regra`. Se o id sugerido
// passar a existir no JSON, `valorOu` usa o valor do JSON (a regra vence o padrão daqui).
import { valorOu } from '../validacao/util.js';

export { valorOu };

// --- precisão numérica / resolução de busca (não são regras de projeto) ---
/** Tolerância geométrica para decidir adjacência cômodo x parede (m). */
export const TOL_GEOM = 1e-3;
/** Passo da busca de posição de porta ao longo da parede (m). */
export const PASSO_BUSCA = 0.05;
/** Grade das larguras de janela (m); larguras são arredondadas PARA CIMA nesta grade. */
export const GRADE_JANELA = 0.05;
/** Passo do alargamento de janelas rumo ao vidro alvo da face (m). */
export const PASSO_ALARGAR = 0.1;
/** Casas decimais gravadas em ao_longo e dimensões. */
export const CASAS = 1e4;
export const arredonda = (v) => Math.round(v * CASAS) / CASAS;

// --- regras faltantes (ids sugeridos) ---
export const ID_JANELA_LARGURA_MIN = 'janela.largura_min';
export const PADRAO_JANELA_LARGURA_MIN = 0.6; // TODO regra janela.largura_min (m)
export const ID_JANELA_LARGURA_MAX = 'janela.largura_max';
export const PADRAO_JANELA_LARGURA_MAX = 3.0; // TODO regra janela.largura_max (m)
export const ID_JANELA_ALTURA_PADRAO = 'janela.altura_padrao';
export const PADRAO_JANELA_ALTURA_PADRAO = 1.2; // TODO regra janela.altura_padrao (m)
export const ID_JANELA_VERGA_MIN = 'janela.verga_min';
export const PADRAO_JANELA_VERGA_MIN = 0.4; // TODO regra janela.verga_min: folga entre o topo da janela e o teto (m)
export const ID_JANELA_ALTURA_BANHEIRO = 'janela.altura_banheiro';
export const PADRAO_JANELA_ALTURA_BANHEIRO = 0.6; // TODO regra janela.altura_banheiro (m)
export const ID_JANELA_LARGURA_BANHEIRO = 'janela.largura_banheiro';
export const PADRAO_JANELA_LARGURA_BANHEIRO = 0.6; // TODO regra janela.largura_banheiro (m)
/** Fração da área mínima de iluminação atendida pela janela da face principal quando há duas faces. */
export const FRACAO_JANELA_PRINCIPAL = 0.6; // TODO regra janela.fracao_face_principal

// --- classificação de tipos (TODO regra: virar listas em dados) ---
/** Cômodos "folha": uma única porta; não servem de passagem. */
export const TIPOS_FOLHA = ['banheiro', 'lavabo', 'closet', 'despensa']; // TODO regra comodo.tipos_folha
export const TIPOS_PRIVADOS = ['quarto', 'suite', 'escritorio']; // TODO regra comodo.tipos_privados
/** Quem recebe a folha da porta: maior ranking = mais privado (a folha abre para dentro dele). */
export const PRIVACIDADE = { // TODO regra porta.privacidade_por_tipo
  banheiro: 6, lavabo: 6, closet: 6, despensa: 6,
  quarto: 5, suite: 5, escritorio: 5,
  area_servico: 4, cozinha: 4,
  sala: 3, varanda: 2, hall: 2, circulacao: 2, garagem: 1, escada: 0,
};
/** Vizinhos naturais de passagem de cozinha / área de serviço / garagem (sem penalidade de trânsito). */
export const VIZINHOS_COZINHA = ['sala', 'area_servico', 'despensa', 'lavabo', 'garagem', 'varanda', 'hall', 'circulacao', 'escada'];
export const VIZINHOS_SERVICO = ['cozinha', 'despensa', 'lavabo', 'garagem', 'area_servico', 'escada'];
export const VIZINHOS_GARAGEM = ['sala', 'cozinha', 'area_servico', 'hall', 'varanda', 'circulacao'];
/** Tipo de abertura para ligação com varanda. */
export const TIPO_VARANDA = 'varanda';
export const TIPO_ESCADA = 'escada';

// --- pesos da heurística de circulação (distância em m + penalidades); não são regras de código ---
export const PEN_TRANSITO_FOLHA = 60; // TODO regra: passar por banheiro/closet para chegar a outro cômodo
export const PEN_TRANSITO_PRIVADO = 25; // TODO regra: passar por quarto para chegar a outro cômodo
export const PEN_TRANSITO_SERVICO = 12; // TODO regra: cozinha/serviço/garagem como passagem
export const PEN_ENTRAR_POR_FOLHA = 60; // TODO regra: entrar num grupo de cômodos por um cômodo folha
export const PEN_BANHEIRO_COZINHA = 1000; // regra circulacao.banheiro_cozinha (dura)
export const PEN_SEPARADO = 500; // brief pede 'separado'
export const PEN_PRIVADO_VIA_COZINHA = 25; // quarto aberto direto para a cozinha
export const PEN_BANHEIRO_VIA_SALA = 6; // banheiro (não lavabo) aberto para a sala
export const PEN_LAVABO_VIA_PRIVADO = 30; // lavabo aberto para quarto
export const PEN_ABRE_NAO_PREFERIDO = 100; // folha abrindo para o cômodo não preferido (último recurso)
export const PESO_CANTO_ENTRADA = 0.01; // desempate de dobradiça junto ao canto na porta de entrada
