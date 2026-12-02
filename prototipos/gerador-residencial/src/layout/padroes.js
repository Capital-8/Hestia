// Valores que o motor de layout precisa e que NÃO existem em dados/regras.br-generico.json.
// Cada entrada é uma regra faltante: `// TODO regra`. Quando o id passar a existir no JSON de
// regras, o valor do JSON prevalece (ver `criarConsulta`). Nenhum valor aqui foi revisado.

export const PADROES = {
  // TODO regra: áreas mínimas dos tipos que o JSON não cobre (m²)
  'comodo.lavabo.area_min': 1.5,
  'comodo.area_servico.area_min': 2.5,
  'comodo.garagem.area_min': 12,
  'comodo.varanda.area_min': 3,
  'comodo.escritorio.area_min': 6,
  'comodo.closet.area_min': 2,
  'comodo.circulacao.area_min': 2,
  'comodo.despensa.area_min': 1.5,
  'comodo.hall.area_min': 2.5,
  // TODO regra: área alvo padrão por tipo quando o brief omite (m²)
  'comodo.sala.area_alvo': 16,
  'comodo.cozinha.area_alvo': 9,
  'comodo.quarto.area_alvo': 10,
  'comodo.suite.area_alvo': 13,
  'comodo.banheiro.area_alvo': 4,
  'comodo.lavabo.area_alvo': 2.2,
  'comodo.area_servico.area_alvo': 4,
  'comodo.garagem.area_alvo': 15,
  'comodo.varanda.area_alvo': 6,
  'comodo.escritorio.area_alvo': 8,
  'comodo.closet.area_alvo': 4,
  'comodo.circulacao.area_alvo': 3,
  'comodo.despensa.area_alvo': 2,
  'comodo.hall.area_alvo': 3.5,
  // TODO regra: lado mínimo reduzido (m) para cômodos pequenos (o JSON só cita banheiro no texto)
  'comodo.banheiro.lado_min': 1.2,
  'comodo.lavabo.lado_min': 1.2,
  'comodo.closet.lado_min': 1.2,
  'comodo.despensa.lado_min': 1.2,
  // TODO regra: quais tipos exigem janela (o JSON só tem um booleano global)
  'comodo.sala.exige_janela': true,
  'comodo.cozinha.exige_janela': true,
  'comodo.quarto.exige_janela': true,
  'comodo.suite.exige_janela': true,
  'comodo.escritorio.exige_janela': true,
  // TODO regra: dimensões de janela usadas para decidir se a parede externa serve (m)
  'janela.largura_min': 0.6,
  'janela.altura_padrao': 1.2,
  // TODO regra: recuos padrão quando o brief omite (m)
  'lote.recuo_fundos': 1.5,
  'lote.recuo_laterais': 0,
  // TODO regra: patamar de chegada da escada = largura mínima da escada (razão)
  'escada.patamar_razao_largura': 1,
  // TODO regra: parâmetros de projeto do layout
  'layout.fator_paredes': 0.12, // folga de área do volume para paredes
  'layout.margem_area_min': 1.15, // peso do treemap = max(alvo, min * margem)
  'layout.aspecto_min': 0.6, // largura/profundidade do volume
  'layout.aspecto_max': 1.8,
  'layout.limiar_reducao_superior': 0.85,
  'layout.prob_corte_longo': 0.85,
  'layout.prob_perturbar_pavimento': 0.3,
  'layout.forca_balanceamento': 4,
  'layout.tentativas_base': 500,
  'layout.tentativas_por_candidato': 150,
  'layout.semente_padrao': 1,
  'layout.gravidade_violacao': 100,
  // TODO regra: pesos das penalidades suaves sem regra no JSON
  'layout.peso_orientacao': 2,
  'layout.peso_circulacao': 1,
  'layout.peso_adjacencia_desejavel': 2,
  'layout.peso_area_alvo': 1,
  'layout.tol_area_alvo': 0.35,
  'layout.peso_buraco': 20,
  'layout.peso_entrada': 3,
  'layout.peso_janela_servico': 1,
  'layout.fracao_umidas_empilhadas': 0.5,
  'layout.saltos_inalcancavel': 5,
};

// TODO regra: classificações de tipo (heurísticas de projeto, não números)
export const TIPOS_UMIDOS = ['cozinha', 'banheiro', 'lavabo', 'area_servico'];
export const TIPOS_ENTRADA = ['sala', 'hall', 'varanda', 'circulacao'];
export const TIPOS_ANEXO = ['banheiro', 'lavabo', 'closet', 'despensa'];
export const TIPOS_JANELA_DESEJAVEL = ['banheiro', 'lavabo', 'area_servico'];
export const TIPOS_SEM_PROPORCAO = ['circulacao', 'escada'];
/** 'terreo' | 'superior' | 'seguir' (acompanha o cômodo ligado) */
export const PREFERENCIA_PAVIMENTO = {
  sala: 'terreo', cozinha: 'terreo', garagem: 'terreo', area_servico: 'terreo', lavabo: 'terreo',
  varanda: 'terreo', despensa: 'terreo', hall: 'terreo', escritorio: 'terreo', circulacao: 'terreo',
  quarto: 'superior', suite: 'superior', closet: 'seguir', banheiro: 'seguir',
};
export const FLEXIVEIS_PAVIMENTO = ['quarto', 'escritorio', 'banheiro', 'area_servico', 'varanda', 'despensa', 'closet', 'hall', 'circulacao'];
export const ORDEM_SUBIR = ['suite', 'quarto', 'closet', 'escritorio', 'banheiro', 'varanda', 'area_servico', 'lavabo', 'despensa', 'hall', 'circulacao', 'sala', 'cozinha', 'garagem'];
export const ANCORAS_VOLUME = [0, 0.5, 1];
export const ESTILO_PADRAO = {
  volumetria: 'caixa', cobertura: 'platibanda', material_dominante: 'reboco',
  material_destaque: 'nenhum', densidade_aberturas: 'equilibrada', protecao_solar: 'beiral',
};

/** Consulta regra no JSON e, se faltar, no PADROES. Lança se não houver em nenhum. */
export function criarConsulta(regras) {
  return (id) => {
    if (regras.tem ? regras.tem(id) : false) return regras.valor(id);
    if (id in PADROES) return PADROES[id];
    throw new Error(`layout: regra sem valor em dados nem em padroes: ${id}`);
  };
}
