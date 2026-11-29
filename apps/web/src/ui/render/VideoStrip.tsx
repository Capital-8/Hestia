/**
 * Painel/faixa de **Modo vídeo** (`G-video` + `G-profissional`): encapsula [`VideoTimeline`]
 * preservando a compatibilidade com os testes e o contrato da faixa inferior.
 */

import type { ReactElement } from 'react';
import type { RenderSavedView, RenderVideoSettings } from '@hestia/model';
import type { SceneCamera } from '@hestia/plugin-api';
import { VideoTimeline } from './VideoTimeline.tsx';

export interface VideoStripProps {
  cenas: readonly RenderSavedView[];
  video: RenderVideoSettings;
  disabled?: boolean;
  ffmpegAvailable?: boolean;
  videoNotice?: string | null;
  cameraAtual?: () => SceneCamera | null;
  horaAtual?: number;
  focoAtual?: number;
  selectedKeyframeId?: string | null;
  onSelectKeyframe?: (id: string | null) => void;
  onChangeVideo: (next: RenderVideoSettings) => void;
  onPreverFrame: (camera: SceneCamera, hour?: number, focusDistanceM?: number, apertureFStop?: number) => void;
  onGerarVideo: () => void;
  onOpenOptionalComponents?: () => void;
  onDismissNotice?: () => void;
}

export function VideoStrip(props: VideoStripProps): ReactElement {
  return <VideoTimeline {...props} />;
}
