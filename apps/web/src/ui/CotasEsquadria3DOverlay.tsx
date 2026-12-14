import { useMemo, useState, type ReactElement } from 'react';
import { formatQuantity, isWall, unitsOf, wallThicknessOf, type Id } from '@hestia/model';
import { cotasDaEsquadriaNo3d, editarCotaEsquadria3d, type CotaEsquadria3D } from '@hestia/tools';
import { editor, useProject } from '../editor/controller.ts';
import { useT } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { useDimContext } from './dims/useSelectionDims.ts';
import { CampoNumero, vars } from './kit/index.ts';
import { projetarParaTela, type VistaDasCotas } from './Cotas3DOverlay.tsx';

/*
 * Cotas temporárias de apoio da porta/janela selecionada, no 3D: as MESMAS da planta (`cotasDaEsquadriaNo3d` reusa o cálculo da
 * planta), desenhadas no plano da parede, do lado da câmera. Clicar no valor abre o campo; Enter aplica pelo mesmo caminho da
 * planta (`TempDim.edit`) num só passo de desfazer, e a esquadria anda. Recalcula a cada mudança do projeto, então acompanha qualquer
 * movimento (arraste, digitação, desfazer).
 */

/** Folga da linha de cota diante da face da parede (m), além da meia espessura. */
const FOLGA_DA_FACE = 0.03;

/** Posição do ponto da cota levada para o lado da parede que a câmera vê. */
function ladoDaCamera(v: VistaDasCotas, c: CotaEsquadria3D, ponto: readonly number[], metade: number): readonly number[] {
  const cam = v.camera.position;
  const lado = Math.sign((cam.x - ponto[0]!) * c.normal[0] + (cam.y - ponto[1]!) * c.normal[1]) || 1;
  const d = (metade + FOLGA_DA_FACE) * lado;
  return [ponto[0]! + c.normal[0] * d, ponto[1]! + c.normal[1] * d, ponto[2]!];
}

export function CotasEsquadria3DOverlay({ vista }: { vista: () => VistaDasCotas | null }): ReactElement | null {
  const { t } = useT();
  const projeto = useProject();
  const ctx = useDimContext();
  const selecao = useUi((s) => s.selection);
  useUi((s) => s.previewTick); // a câmera se move: reprojeta
  const [aberta, setAberta] = useState<string | null>(null);
  const cotas = useMemo(() => cotasDaEsquadriaNo3d(ctx, selecao), [ctx, selecao]);
  const v = vista();
  if (!v || cotas.length === 0) return null;
  const units = unitsOf(projeto);
  const esq = projeto.elements[selecao[0] as Id];
  const hospedeira = esq && 'hostId' in esq ? projeto.elements[esq.hostId] : undefined;
  const tipoParede = hospedeira && isWall(hospedeira) ? projeto.wallTypes[hospedeira.typeId] : undefined;
  const metade = (tipoParede ? wallThicknessOf(tipoParede) : 0.15) / 2;
  const aplicar = (c: CotaEsquadria3D, valorM: number): void => {
    const r = editarCotaEsquadria3d(c, valorM);
    if ('error' in r) {
      useUi.setState({ status: r.error });
      return;
    }
    if (r.commands.length === 0) return;
    const aplicado = editor.applyCommands(t('cvv_dim_undo_edit'), r.commands);
    if (aplicado.status === 'cancelled') return;
    useUi.setState({ status: r.note ?? t('cvv_dim_updated') });
  };
  return (
    <div className="cotas3d" role="group" aria-label={t('eds_cota3d_aria')} data-testid="cotas-esquadria3d">
      <svg width={v.rect.width} height={v.rect.height} style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }}>
        {cotas.map((c) => {
          const pa = projetarParaTela(v.camera, v.rect, ladoDaCamera(v, c, c.a, metade));
          const pb = projetarParaTela(v.camera, v.rect, ladoDaCamera(v, c, c.b, metade));
          return pa && pb ? <line key={c.key} x1={pa.x} y1={pa.y} x2={pb.x} y2={pb.y} stroke="var(--accent)" strokeWidth={1.2} /> : null;
        })}
      </svg>
      {cotas.map((c) => {
        const pa = projetarParaTela(v.camera, v.rect, ladoDaCamera(v, c, c.a, metade));
        const pb = projetarParaTela(v.camera, v.rect, ladoDaCamera(v, c, c.b, metade));
        if (!pa || !pb) return null;
        const estilo = vars({ '--x': `${Math.round((pa.x + pb.x) / 2)}px`, '--y': `${Math.round((pa.y + pb.y) / 2)}px` });
        if (aberta === c.key) {
          return (
            <span key={c.key} className="cota3d cota3d-edita" style={estilo} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setAberta(null); } }} onPointerDown={(e) => e.stopPropagation()}>
              <CampoNumero value={c.valor} quantity="length" onCommit={(valor) => { setAberta(null); if (valor >= 0) aplicar(c, valor); }} />
            </span>
          );
        }
        return (
          <button
            key={c.key}
            type="button"
            className="cota3d"
            style={estilo}
            title={c.editavel ? t('eds_cota3d_editar') : undefined}
            disabled={!c.editavel}
            data-testid="cota-esquadria3d"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => setAberta(c.key)}
          >
            {formatQuantity(units, 'length', c.valor)}
          </button>
        );
      })}
    </div>
  );
}
