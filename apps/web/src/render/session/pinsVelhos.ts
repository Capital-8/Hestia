/**
 * Rede de segurança dos pins do still/vídeo: o backend recusou `stale_scene`/`stale_camera`/`stale_settings` antes de
 * qualquer trabalho. Aqui só se decide o que reenviar; quem refaz o pedido (uma vez) é o store.
 */

import type { RenderCamera, RenderSettings } from '@hestia/plugin-api';
import type { CanalCena } from './canalCena.ts';

export interface AcoesPinsVelhos {
  canal: CanalCena;
  enviar(mensagem: Record<string, unknown>): void;
  camera(): RenderCamera;
  settings(): RenderSettings | null;
  /** Avançam o contador local e devolvem a nova revisão (a mesma que vai no fio). */
  novaCameraRev(): number;
  novaSettingsRev(): number;
}

/** `true` quando o pin recusado foi reenviado e vale refazer o pedido. */
export function reenviarPinVelho(codigo: string, a: AcoesPinsVelhos): boolean {
  if (codigo === 'stale_scene') return a.canal.reenviarSnapshotCompleto();
  if (codigo === 'stale_camera') {
    a.enviar({ t: 'camera.update', camera: a.camera(), cameraRev: a.novaCameraRev(), origin: 'hestia' });
    return true;
  }
  if (codigo === 'stale_settings') {
    const settings = a.settings();
    if (!settings) return false;
    a.enviar({ t: 'render.settings.set', settingsRev: a.novaSettingsRev(), settings });
    return true;
  }
  return false;
}

/** Guarda a regra "uma tentativa por pedido": o store chama `novoPedido()` a cada captura e `tentar()` a cada falha de job. */
export class RecuperadorDePins {
  private tentou = false;

  constructor(private readonly acoes: AcoesPinsVelhos) {}

  novoPedido(): void {
    this.tentou = false;
  }

  /** `true` quando o pin foi reenviado e o pedido deve ser refeito; na 2ª falha devolve `false` (o erro aparece). */
  tentar(falha: { scope: string; code: string }): boolean {
    if (this.tentou || falha.scope !== 'job' || !reenviarPinVelho(falha.code, this.acoes)) return false;
    this.tentou = true;
    return true;
  }
}
