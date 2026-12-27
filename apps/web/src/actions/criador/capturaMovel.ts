/** Captura `movel`: a foto do móvel isolado, para a IA conferir com os próprios olhos o que montou. */

import { ActionError, type CaptureCamera, type CaptureResult, type NormalizedCapture } from '@hestia/action-api';
import type { Project } from '@hestia/model';
import { solidosDe } from './geometria.ts';
import { TOMADAS, type Tomada, type V3 } from './camera.ts';

const VISTAS: Record<NonNullable<NormalizedCapture['vista']>, Tomada> = { ...TOMADAS, baixo: { azimute: 0, elevacao: -78, fov: 18 } };

function tomadaDeCamera(camera: CaptureCamera): Tomada {
  const dx = camera.eye.x - camera.target.x;
  const dy = camera.eye.y - camera.target.y;
  const dz = camera.eye.z - camera.target.z;
  const h = Math.hypot(dx, dy);
  const azimute = (Math.atan2(dx, -dy) * 180) / Math.PI;
  const elevacao = (Math.atan2(dz, h || 1e-6) * 180) / Math.PI;
  return { azimute, elevacao, ...(camera.fov ? { fov: camera.fov } : {}) };
}

export async function capturarMovel(projeto: Project, n: NormalizedCapture): Promise<CaptureResult> {
  const familia = projeto.componentFamilies?.[n.familiaId!];
  if (!familia) throw new ActionError('not_found', `móvel inexistente: "${n.familiaId}". Use o id devolvido por criador.criar.`);
  if (solidosDe(familia).solidos.length === 0) {
    throw new ActionError('not_found', `nada para fotografar: o móvel "${familia.nome}" (${familia.id}) não tem nenhum corpo (a criação falhou ou nada foi gravado). Confira o erro da última ação.`);
  }
  // Carregado só quando pedido: o visualizador 3D não entra nas outras capturas.
  const { fotografar } = await import('./foto.ts');
  const tomada: Tomada = n.camera ? tomadaDeCamera(n.camera) : VISTAS[n.vista ?? 'perspectiva'];
  const cameraExplicita = n.camera
    ? {
        olho: [n.camera.eye.x, n.camera.eye.y, n.camera.eye.z] as V3,
        alvo: [n.camera.target.x, n.camera.target.y, n.camera.target.z] as V3,
        fov: n.camera.fov ?? 30,
      }
    : undefined;
  const [url] = await fotografar(familia, [tomada], {
    largura: n.width,
    altura: n.height,
    materiais: Object.values(projeto.materials ?? {}),
    ...(cameraExplicita ? { cameraExplicita } : {}),
  });
  return { kind: 'movel', mime: 'image/png', base64: url!.slice(url!.indexOf(',') + 1), width: n.width, height: n.height };
}
