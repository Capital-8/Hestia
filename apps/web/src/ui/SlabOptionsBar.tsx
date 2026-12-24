import type { ReactElement } from 'react';
import { useProject } from '../editor/controller.ts';
import { useUi } from '../editor/state.ts';
import { useT } from '../editor/i18n.ts';
import { registrarTipoLajeEstruturalEscolhido } from '../editor/lajeEstrutural.ts';
import { editor } from '../editor/controller.ts';
import { SlabTool, temVigasNoNivel } from '@hestia/tools';
import { Alternar, Aviso } from './kit/index.ts';
import { NumField } from './fields.tsx';
import { ListaSuspensa } from './kit/index.ts';
import { slabOptions } from './typeOptions.ts';

/**
 * Opções das ferramentas Laje (tipo e deslocamento do topo) e Inclinação (percentual). A inclinação só aparece na
 * ferramenta Inclinação: a laje não a usa (sai com `slope: null`). Fica fora do OptionsBar para que a barra principal só
 * repasse a escolha da ferramenta.
 */
export function SlabOptionsBar({ tool }: { tool: 'slab' | 'slope' }): ReactElement {
  const p = useProject();
  const o = useUi((s) => s.options);
  const levelId = useUi((s) => s.levelId);
  // Avisos da prévia da laje: só acompanha o contador enquanto a ferramenta Laje está ativa.
  useUi((s) => (tool === 'slab' && s.tool === 'slab' ? s.previewTick : 0));
  const { t } = useT();
  const set = (patch: Partial<typeof o>): void => useUi.setState({ options: { ...useUi.getState().options, ...patch } });
  const ativa = editor.activeTool;
  const warnings = tool === 'slab' && ativa instanceof SlabTool ? ativa.avisosPaineis() : [];
  const hasBeams = tool === 'slab' && temVigasNoNivel(p, levelId);
  const dividir = tool === 'slab' && hasBeams && o.slabSplitByBeams !== false;
  const clicarNoVao = dividir && o.slabClickSpan === true;
  const slope = (
    <label>
      {t('pro_slope')}
      <NumField id="opt-slope" value={o.slabSlopePercent / 100} onCommit={(v) => set({ slabSlopePercent: v * 100 })} quantity="slope" />
    </label>
  );
  if (tool === 'slope') {
    return (
      <>
        {slope}
        <span className="hint">{t('pro_slope_hint')}</span>
      </>
    );
  }
  const tipos = slabOptions(p).map((tp) => ({ valor: tp.id, rotulo: tp.name }));
  return (
    <>
      <label>
        {t('pro_type')}
        <ListaSuspensa
          id="opt-slabtype"
          ariaLabel={t('pro_type')}
          value={o.slabTypeId}
          opcoes={tipos}
          onChange={(v) => { set({ slabTypeId: v }); registrarTipoLajeEstruturalEscolhido(v); }}
        />
      </label>
      <label>
        {t('pro_top_offset')}
        <NumField id="opt-slaboffset" value={o.slabOffset} onCommit={(v) => { set({ slabOffset: v }); editor.bump(); }} quantity="length" />
      </label>
      <Alternar
        id="opt-slab-split-beams"
        checked={dividir}
        disabled={!hasBeams}
        onChange={(v) => { set({ slabSplitByBeams: v, ...(v ? {} : { slabClickSpan: false }) }); editor.bump(); }}
      >
        {t('pro_slab_split_beams')}
      </Alternar>
      <Alternar
        id="opt-slab-click-span"
        checked={clicarNoVao}
        disabled={!dividir}
        onChange={(v) => { set({ slabClickSpan: v }); editor.bump(); }}
      >
        {t('pro_slab_click_span')}
      </Alternar>
      {warnings.length > 0 ? <Aviso nivel="aviso">{warnings.join(' · ')}</Aviso> : null}
    </>
  );
}
