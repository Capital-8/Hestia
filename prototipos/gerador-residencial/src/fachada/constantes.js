// Constantes da gramática de fachada. Todo valor aqui marcado "TODO regra" deve virar regra
// em dados/regras.*.json (o id sugerido vem na constante ID_*). Enquanto a regra não existir,
// `valorOu` devolve o padrão daqui; se a regra existir, ela vence.

export const FACES = ['N', 'S', 'L', 'O'];
export const FACE_OPOSTA = { N: 'S', S: 'N', L: 'O', O: 'L' };

/** Rumo (graus, horário a partir de +y do lote) do lado do lote. */
export const RUMO_LADO = { N: 0, L: 90, S: 180, O: 270 };
export const GRAUS_VOLTA = 360;
export const GRAUS_QUADRANTE = 90;
export const FACE_POR_QUADRANTE = ['N', 'L', 'S', 'O'];

export const GEOM_EPS = 1e-6; // ruído numérico (não é regra de projeto)
export const CASAS_ARREDONDAMENTO = 1e4; // posições com 4 casas decimais
export const CASAS_RAZAO = 1e3;

// TODO regra: fachada.hemisferio ('sul' | 'norte'); não há latitude no brief.
export const HEMISFERIO = 'sul';

// Cômodos que não exigem janela de fachada (não geram eixo).
// TODO regra: lista por tipo em regras (comodo.<tipo>.janela_exigida).
export const TIPOS_SEM_JANELA = ['escada', 'circulacao', 'hall', 'despensa', 'closet', 'garagem'];
// Quando 'comodo.janela_exigida' é false, só estes geram eixo.
export const TIPOS_JANELA_SEMPRE = ['sala', 'quarto', 'suite', 'cozinha', 'escritorio'];

// Preferência do cômodo da porta de entrada.
export const ENTRADA_PREFERENCIA = ['hall', 'sala', 'varanda', 'circulacao', 'escritorio'];

export const ID_MODULO = 'fachada.modulo_ritmo';
export const PADRAO_MODULO = 0.5; // TODO regra: módulo (m) do ritmo da grade de eixos

export const ID_JANELA_MEIA_LARGURA = 'fachada.janela_meia_largura_min';
export const PADRAO_JANELA_MEIA_LARGURA = 0.3; // TODO regra: metade da menor janela (m)

// Razão alvo de vidro (área de vidro / área de parede) por densidade.
export const PADRAO_RAZAO_VIDRO = { fechada: 0.12, equilibrada: 0.22, envidracada: 0.4 }; // TODO regra: fachada.vidro_razao.<densidade>
// Fator por papel da face: rua mais rica, fundos mais simples.
export const PADRAO_FATOR_PAPEL = { rua: 1.15, lateral: 1.0, fundos: 0.8 }; // TODO regra: fachada.vidro_fator.<papel>
export const RIQUEZA_PAPEL = { rua: 3, lateral: 2, fundos: 1 };

// Nível de insolação por face real. Hemisfério sul: N e O recebem mais sol.
export const NIVEL_SOL = {
  sul: { N: 2, O: 2, L: 1, S: 0 },
  norte: { S: 2, O: 2, L: 1, N: 0 },
};

// Profundidade (m) por variante e nível de insolação. TODO regra: fachada.protecao.<variante>.<nivel>
export const PADRAO_PROFUNDIDADE = {
  beiral: { 0: 0.45, 1: 0.6, 2: 0.9 },
  brise_vertical: { 1: 0.3, 2: 0.4 },
  brise_horizontal: { 1: 0.3, 2: 0.4 },
  pergolado: { 1: 0.8, 2: 1.2 },
};

export const PADRAO_PLATIBANDA_ALTURA = 0.5; // TODO regra: fachada.platibanda_altura (m)
export const PADRAO_RECUO_VOLUME = { dois_volumes: 1.0, varanda_recuada: 1.5 }; // TODO regra: fachada.recuo.<volumetria> (m)

export const ESTILO_PADRAO = {
  volumetria: 'caixa',
  cobertura: 'platibanda',
  material_dominante: 'reboco',
  material_destaque: 'nenhum',
  densidade_aberturas: 'equilibrada',
  protecao_solar: 'beiral',
};
export const ESTILO_ENUM = {
  volumetria: ['caixa', 'dois_volumes', 'varanda_recuada'],
  cobertura: ['telhado_aparente', 'platibanda', 'borboleta'],
  material_dominante: ['reboco', 'tijolo_aparente', 'madeira', 'concreto'],
  material_destaque: ['nenhum', 'pedra', 'cobogo', 'ripado', 'metal'],
  densidade_aberturas: ['fechada', 'equilibrada', 'envidracada'],
  protecao_solar: ['nenhuma', 'beiral', 'brise_vertical', 'brise_horizontal', 'pergolado'],
};

/** Valor da regra se existir; senão o padrão nomeado (ver TODO regra acima). */
export function valorOu(regras, id, padrao) {
  return regras.tem && regras.tem(id) ? regras.valor(id) : padrao;
}

export const arredonda = (v, casas = CASAS_ARREDONDAMENTO) => Math.round(v * casas) / casas;
