import { useState, type ReactElement } from 'react';
import type { Camera } from 'three';
import { Vector3 } from 'three';
import { formatQuantity, unitsOf } from '@hestia/model';
import type { CotaTemp3D, PlanoTrabalho3D } from '@hestia/tools';
import { useCotas3d } from '../editor/cotas3d.ts';
import { editor } from '../editor/controller.ts';
import { useT } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { CampoNumero, vars } from './kit/index.ts';
import { useDesenhandoNo3d } from './PlanoTrabalho3DBarra.tsx';

/*
 * Cotas temporárias do plano de trabalho no 3D (0.2.9): as distâncias do ponto sob o cursor até parede, quina, borda de laje,
 * abertura, piso e topo, em rótulos legíveis sobre a cena. Clicar num rótulo abre o campo; Enter aplica o valor digitado e o
 * elemento vai para a distância pedida (o mesmo clique da ferramenta, por ponteiro sintético).
 */

const tmp = new Vector3();

/** Posição em pixels do ponto 3D, ou null atrás da câmera. */
export function projetarParaTela(camera: Camera, rect: { width: number; height: number }, p: readonly number[]): { x: number; y: number } | null {
  tmp.set(p[0] ?? 0, p[1] ?? 0, p[2] ?? 0).project(camera);
  if (tmp.z < -1 || tmp.z > 1) return null;
  return { x: (tmp.x * 0.5 + 0.5) * rect.width, y: (-tmp.y * 0.5 + 0.5) * rect.height };
}

export interface VistaDasCotas {
  camera: Camera;
  rect: { width: number; height: number };
}

export function Cotas3DOverlay({ vista, aoDigitar }: { vista: () => VistaDasCotas | null; aoDigitar: (cota: CotaTemp3D, valorM: number, plano: PlanoTrabalho3D) => void }): ReactElement | null {
  const { t } = useT();
  const { cotas, plano } = useCotas3d();
  useUi((s) => s.previewTick); // a câmera e o cursor se movem: reprojeta
  const [aberta, setAberta] = useState<string | null>(null);
  const desenhando = useDesenhandoNo3d();
  const v = vista();
  if (!desenhando || !v || !plano || cotas.length === 0) return null;
  const units = unitsOf(editor.project);
  return (
    <div className="cotas3d" role="group" aria-label={t('eds_cota3d_aria')} data-testid="cotas3d">
      {cotas.map((c) => {
        const meio = [(c.a[0] + c.b[0]) / 2, (c.a[1] + c.b[1]) / 2, (c.a[2] + c.b[2]) / 2];
        const pos = projetarParaTela(v.camera, v.rect, meio);
        if (!pos) return null;
        const estilo = vars({ '--x': `${Math.round(pos.x)}px`, '--y': `${Math.round(pos.y)}px` });
        if (aberta === c.key) {
          return (
            <span key={c.key} className="cota3d cota3d-edita" style={estilo} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setAberta(null); } }} onPointerDown={(e) => e.stopPropagation()}>
              <CampoNumero
                value={c.valor}
                quantity="length"
                onCommit={(valor) => {
                  setAberta(null);
                  if (valor >= 0) aoDigitar(c, valor, plano);
                }}
              />
            </span>
          );
        }
        return (
          <button
            key={c.key}
            type="button"
            className="cota3d"
            style={estilo}
            title={t('eds_cota3d_editar')}
            data-testid={`cota3d-${c.direcao}`}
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
