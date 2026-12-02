// Resolução do estilo de fachada (padrões) e da face real da rua.
import {
  ESTILO_PADRAO, ESTILO_ENUM, RUMO_LADO, GRAUS_VOLTA, GRAUS_QUADRANTE, FACE_POR_QUADRANTE,
  FACE_OPOSTA,
} from './constantes.js';

/** Aplica padrões sobre brief.estilo_fachada e valida os enums. */
export function resolverEstilo(brief) {
  const dado = brief?.estilo_fachada ?? {};
  if (typeof dado !== 'object' || Array.isArray(dado)) throw new Error('brief: estilo_fachada deve ser um objeto');
  const estilo = { ...ESTILO_PADRAO };
  for (const [k, v] of Object.entries(dado)) {
    if (!(k in ESTILO_ENUM)) throw new Error(`brief: estilo_fachada.${k} desconhecido`);
    if (!ESTILO_ENUM[k].includes(v)) {
      throw new Error(`brief: estilo_fachada.${k} inválido ("${v}"); use um de: ${ESTILO_ENUM[k].join(', ')}`);
    }
    estilo[k] = v;
  }
  return estilo;
}

/**
 * Face real (N/S/L/O) do lado do lote voltado para a rua, considerando norte_graus
 * (rotação do norte verdadeiro em relação a +y, sentido horário).
 */
export function faceRealDaRua(brief) {
  const rua = brief?.lote?.rua;
  if (!(rua in RUMO_LADO)) throw new Error('brief: lote.rua deve ser N, S, L ou O');
  const norte = brief.lote.norte_graus ?? 0;
  if (typeof norte !== 'number' || !Number.isFinite(norte)) throw new Error('brief: lote.norte_graus deve ser número');
  const rumo = (((RUMO_LADO[rua] - norte) % GRAUS_VOLTA) + GRAUS_VOLTA) % GRAUS_VOLTA;
  return FACE_POR_QUADRANTE[Math.round(rumo / GRAUS_QUADRANTE) % FACE_POR_QUADRANTE.length];
}

/** Papel da face na hierarquia: rua, fundos ou lateral. */
export function papelDaFace(face, faceRua) {
  if (face === faceRua) return 'rua';
  if (face === FACE_OPOSTA[faceRua]) return 'fundos';
  return 'lateral';
}
