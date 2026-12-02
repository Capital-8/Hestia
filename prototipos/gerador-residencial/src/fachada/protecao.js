// Proteção solar por face real: mais proteção em N e O no hemisfério sul.
import { HEMISFERIO, NIVEL_SOL, PADRAO_PROFUNDIDADE, valorOu } from './constantes.js';

export const nivelSolar = (face) => NIVEL_SOL[HEMISFERIO][face];

/**
 * @param {string} variante beiral|brise_vertical|brise_horizontal|pergolado|nenhuma
 * @param {object} porFace saída de calcularEixos().porFace
 * @param {number[]} indices pavimentos existentes (ordenados)
 */
export function elementosProtecaoSolar(variante, porFace, indices, regras) {
  if (variante === 'nenhuma' || !indices.length) return [];
  const saida = [];
  for (const face of Object.keys(porFace).sort()) {
    const nivel = nivelSolar(face);
    // Beiral protege todas as faces (chuva); os demais só onde há insolação relevante.
    if (nivel === 0 && variante !== 'beiral') continue;
    const prof = valorOu(regras, `fachada.protecao.${variante}.${nivel}`, PADRAO_PROFUNDIDADE[variante][nivel]);
    const pavimentos = variante === 'beiral' ? [indices[indices.length - 1]]
      : variante === 'pergolado' ? [indices[0]] : indices;
    saida.push({
      tipo: variante, grupo: 'protecao_solar', face, nivel, profundidade: prof, pavimentos,
      eixos: porFace[face].eixos.map((e) => e.id),
    });
  }
  return saida;
}
