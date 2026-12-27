/** Captura `movel`: a foto do móvel isolado, para a IA conferir com os próprios olhos o que montou. */

import { ActionError, type CaptureResult, type NormalizedCapture } from '@hestia/action-api';
import type { Project } from '@hestia/model';
import { solidosDe } from './geometria.ts';
import { TOMADAS, type Tomada } from './camera.ts';

const VISTAS: Record<NonNullable<NormalizedCapture['vista']>, Tomada> = { ...TOMADAS, baixo: { azimute: 0, elevacao: -78, fov: 18 } };

export async function capturarMovel(projeto: Project, n: NormalizedCapture): Promise<CaptureResult> {
  const familia = projeto.componentFamilies?.[n.familiaId!];
  if (!familia) throw new ActionError('not_found', `móvel inexistente: "${n.familiaId}". Use o id devolvido por criador.criar.`);
  if (solidosDe(familia).solidos.length === 0) {
    throw new ActionError('not_found', `nada para fotografar: o móvel "${familia.name}" (${familia.id}) não tem nenhum corpo (a criação falhou ou nada foi gravado). Confira o erro da última ação.`);
  }
  // Carregado só quando pedido: o visualizador 3D não entra nas outras capturas.
  const { fotografar } = await import('./foto.ts');
  const [url] = await fotografar(familia, [VISTAS[n.vista ?? 'perspectiva']], { largura: n.width, altura: n.height, materiais: Object.values(projeto.materials ?? {}) });
  return { kind: 'movel', mime: 'image/png', base64: url!.slice(url!.indexOf(',') + 1), width: n.width, height: n.height };
}
