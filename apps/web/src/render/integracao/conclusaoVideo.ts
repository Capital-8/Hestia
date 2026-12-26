/** Fim de um vídeo do render: aviso com a pasta dos quadros e, quando pedido, o MP4 codificado pelo host. */

import { DEFAULT_RENDER_VIDEO, renderOf } from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { t as traduzirI18n, useI18n } from '../../editor/i18n.ts';
import { useRenderView, type RenderPerfil } from '../../editor/renderView.ts';
import { codificarVideoMp4Host } from '../portaTauri.ts';

export function concluirVideo(saida: { path?: string; fps?: number } | undefined, perfil: RenderPerfil): void {
  const videoCfg = renderOf(editor.project).video ?? DEFAULT_RENDER_VIDEO;
  const framesDir = saida?.path;
  const fps = saida?.fps ?? videoCfg.fps;
  if (framesDir && perfil === 'desktop') {
    if (videoCfg.outputFormat === 'png') {
      const lang = useI18n.getState().lang;
      useRenderView.setState({ videoNotice: traduzirI18n(lang, 'rv_video_done_png', { dir: framesDir }) });
    } else {
      const cleanDir = framesDir.replace(/[\\/]+$/, '');
      const mp4Path = `${cleanDir}.mp4`;
      void codificarVideoMp4Host(framesDir, mp4Path, fps)
        .then((res) => {
          const lang = useI18n.getState().lang;
          if (res.encoded && res.mp4Path) {
            useRenderView.setState({ videoNotice: traduzirI18n(lang, 'rv_video_done_mp4', { path: res.mp4Path }) });
          } else if (res.warning === 'ffmpeg_missing') {
            useRenderView.setState({ videoNotice: traduzirI18n(lang, 'rv_video_no_ffmpeg', { dir: res.framesDir }) });
          } else {
            useRenderView.setState({ videoNotice: res.error ?? traduzirI18n(lang, 'rv_video_done_png', { dir: res.framesDir }) });
          }
        })
        .catch(() => undefined);
    }
  }
}
