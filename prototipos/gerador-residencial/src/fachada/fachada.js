// Gramática de fachada: grade de eixos + elementos de composição conforme o estilo.
// Não altera comodos, paredes nem aberturas; só escreve em layout.fachadas.
import { resolverEstilo, faceRealDaRua } from './estilo.js';
import { calcularEixos, validarLayout } from './eixos.js';
import { elementosProtecaoSolar } from './protecao.js';
import {
  elementosHierarquia, elementosVidro, elementoEntrada, elementoPainelDestaque,
  elementosCobertura, elementoVolumetria,
} from './composicao.js';

/**
 * @returns {object} novo layout (a entrada não é mutada) com fachadas.estilo/eixos/elementos.
 */
export function gerarFachada(layout, brief, regras) {
  validarLayout(layout);
  if (!brief || typeof brief !== 'object' || !brief.lote) throw new Error('brief inválido: "lote" ausente');
  if (!regras || typeof regras.valor !== 'function') throw new Error('regras inválidas: objeto de Regras esperado');

  const estilo = resolverEstilo(brief);
  const faceRua = faceRealDaRua(brief);
  const { eixos, porFace } = calcularEixos(layout, regras);
  const indices = layout.pavimentos.map((p) => p.indice).sort((a, b) => a - b);

  const entrada = elementoEntrada(layout, porFace, faceRua, regras);
  const elementos = [
    ...elementosHierarquia(porFace, faceRua),
    ...(entrada ? [entrada] : []),
    ...elementosVidro(estilo.densidade_aberturas, porFace, faceRua, regras),
    ...elementosProtecaoSolar(estilo.protecao_solar, porFace, indices, regras),
    ...[elementoPainelDestaque(estilo.material_destaque, entrada, estilo.volumetria)].filter(Boolean),
    ...elementosCobertura(estilo.cobertura, porFace, regras),
    ...[elementoVolumetria(estilo.volumetria, faceRua, porFace, regras)].filter(Boolean),
  ];

  const saida = structuredClone(layout);
  saida.fachadas = { estilo, eixos, elementos };
  return saida;
}
