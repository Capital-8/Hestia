/** O quadro de resultado lê e salva a captura pelo host do projeto aberto, o mesmo da galeria. */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { RenderViewCompletedCapture } from '../../editor/renderView.ts';

const { hostDaGaleria, criarHostGaleria } = vi.hoisted(() => ({
  hostDaGaleria: vi.fn(() => ({ disponivel: () => true, salvarComo: async () => null })),
  criarHostGaleria: vi.fn(),
}));
vi.mock('./galeria/host.ts', () => ({ hostDaGaleria, criarHostGaleria }));

import { ResultadoCaptura } from './ResultadoCaptura.tsx';

describe('ResultadoCaptura', () => {
  it('usa o host com a pasta do projeto, não um host sem projeto', () => {
    const capture = { jobId: 'j1', fileName: 'render-1.png', width: 1920, height: 1080, elapsedMs: 51200 } as RenderViewCompletedCapture;
    renderToStaticMarkup(<ResultadoCaptura capture={capture} />);
    expect(hostDaGaleria).toHaveBeenCalled();
    expect(criarHostGaleria).not.toHaveBeenCalled();
  });
});
