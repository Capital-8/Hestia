// Utilitários comuns dos validadores: tolerância, acesso a regras e coletor de achados.

/** Tolerância numérica para comparações de geometria (m). */
export const TOL = 1e-6;

/** Quantos segmentos aproximam o arco de giro de uma porta (precisão geométrica, não regra). */
export const PASSOS_ARCO = 24;

/** Penalidade por violação dura; faz candidatos limpos sempre ganharem (definida na especificação do módulo). */
export const PENALIDADE_VIOLACAO = 1000; // TODO regra: validacao.penalidade_violacao

// ---------------------------------------------------------------------------
// Constantes nomeadas para o que ainda NÃO está em dados/regras.br-generico.json.
// Cada uma deve virar regra em dados; quando o id existir no JSON, o valor do JSON prevalece
// (valorOu / temRegra consultam o JSON primeiro).
// ---------------------------------------------------------------------------

/** Dureza dos ids de regra que ainda não existem no JSON (qualquer outro id ausente é dura). */
export const DUREZA_PADRAO = {
  // TODO regra: adjacencia.desejavel (suave, peso a definir)
  'adjacencia.desejavel': 'suave',
};

/** Tipos de cômodo de permanência prolongada (exigem janela e razão de iluminação). */
export const TIPOS_PERMANENCIA = ['sala', 'quarto', 'suite', 'cozinha', 'escritorio']; // TODO regra: comodo.tipos_permanencia
/** Tipos úmidos (agrupamento hidráulico). */
export const TIPOS_UMIDOS = ['cozinha', 'banheiro', 'lavabo', 'area_servico']; // TODO regra: conforto.tipos_umidos
/** Tipos de banheiro (porta menor, lado mínimo menor, peitoril livre, não abre para cozinha). */
export const TIPOS_BANHEIRO = ['banheiro', 'lavabo']; // TODO regra: comodo.tipos_banheiro
/** Tipos de circulação (lado mínimo vem de circulacao.largura_min; sem limite de proporção). */
export const TIPOS_CIRCULACAO = ['circulacao', 'hall']; // TODO regra: comodo.tipos_circulacao
/** Tipo reservado para o vazio da escada. */
export const TIPO_ESCADA = 'escada';
/** Tipos de abertura que são portas (folha com giro). */
export const TIPOS_PORTA = ['porta', 'porta_entrada', 'porta_balcao'];
/** Tipos de abertura que contam como vidro/iluminação. */
export const TIPOS_VIDRO = ['janela', 'porta_balcao'];

export const LADO_MIN_BANHEIRO = 1.2; // TODO regra: comodo.lado_min_banheiro
export const RECUO_FUNDOS_PADRAO = 1.5; // TODO regra: lote.recuo_fundos
export const RECUO_LATERAIS_PADRAO = 0; // TODO regra: lote.recuo_laterais
/** Tolerância de medidas de escada vindas de arredondamento do gerador (m). */
export const TOL_MEDIDA_ESCADA = 0.005; // TODO regra: escada.tolerancia_medida

// ---------------------------------------------------------------------------

export function temRegra(regras, id) {
  if (typeof regras.tem === 'function') return regras.tem(id);
  return regras.todas().some((r) => r.id === id);
}

/** Valor da regra no JSON, ou o padrão nomeado quando a regra ainda não existe. */
export function valorOu(regras, id, padrao) {
  return temRegra(regras, id) ? regras.valor(id) : padrao;
}

/** { valor, min, max } da regra (min/max podem ser undefined). */
export function limitesRegra(regras, id) {
  const r = regras.todas().find((x) => x.id === id);
  return { valor: r?.valor, min: r?.min, max: r?.max };
}

export const limitar01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** Formata número com vírgula decimal (mensagens em português). */
export const f2 = (x) => (Math.round(x * 100) / 100).toFixed(2).replace('.', ',');

/**
 * Coletor de achados. `registrar` decide violação x aviso pela dureza da regra
 * e calcula penalidade = peso × desvio (0..1) para as suaves.
 */
export function criarSaida(regras) {
  const violacoes = [];
  const avisos = [];
  function registrar(id, mensagem, { elementos, desvio = 1 } = {}) {
    const dura = temRegra(regras, id) ? regras.dura(id) : (DUREZA_PADRAO[id] ?? 'dura') === 'dura';
    const achado = { regra: id, mensagem };
    if (elementos && elementos.length) achado.elementos = [...elementos];
    if (dura) {
      violacoes.push(achado);
      return;
    }
    const peso = typeof regras.peso === 'function' ? regras.peso(id) : 1;
    const penalidade = peso * limitar01(desvio);
    if (penalidade <= 0) return;
    achado.penalidade = penalidade;
    avisos.push(achado);
  }
  return { violacoes, avisos, registrar };
}
