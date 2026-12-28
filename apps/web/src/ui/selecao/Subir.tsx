import { useRef, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';
import { caixaLocalDoComponente } from '@hestia/engine';
import { parseQuantityText, type Contorno } from '@hestia/tools';
import { formatQuantity, isComponent, unitsOf, type Id } from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { seta } from './seta.ts';
import type { Projetor, Pt } from './projecao.ts';
import { Valor } from './Valor.tsx';

/** Grava a cota da peça (m, sobre o nível); a mesma `sessao` junta um arrasto num passo de desfazer. */
function cotar(id: Id, z: number, sessao: object): void {
  editor.store.transaction('Mover componente', () => {
    editor.store.exec({ type: 'updateComponent', id, patch: { z } });
  }, sessao);
  useUi.setState((s) => ({ previewTick: s.previewTick + 1 }));
}

/** Seta vertical do Mover na 3D: arrastar sobe ou desce a peça; a etiqueta mostra e aceita a elevação. */
export function Subir({ projetor, id, contorno }: { projetor: Projetor; id: Id; contorno: Contorno }): ReactElement | null {
  const { t, lang } = useT();
  const arrasto = useRef<{ y: Pt; z: number; porMetro: Pt; sessao: object } | null>(null);
  const comp = editor.project.elements[id];
  if (!isComponent(comp)) return null;
  const centro = {
    x: contorno.ring.reduce((s, q) => s + q.x, 0) / contorno.ring.length,
    y: contorno.ring.reduce((s, q) => s + q.y, 0) / contorno.ring.length,
  };
  const em = projetor.tela(centro, contorno.z1);
  const acima = projetor.tela(centro, contorno.z1 + 1);
  if (!em || !acima) return null;
  const porMetro = { x: acima.x - em.x, y: acima.y - em.y };
  const n = Math.hypot(porMetro.x, porMetro.y);
  if (n < 1) return null;
  const s = seta(em, { x: porMetro.x / n, y: porMetro.y / n });
  // Mostra a altura da base sobre o nível (conta a altura de instalação da família), não só o deslocamento.
  // É a mesma medida da propriedade "Altura de instalação": base da caixa da família, sem sifão nem canoplas.
  const base = comp.z + (caixaLocalDoComponente(editor.project, comp)?.min[2] ?? 0);
  const valor = formatQuantity(unitsOf(editor.project), 'length', base, { lang });
  const soltar = (e: ReactPointerEvent): void => {
    e.stopPropagation();
    arrasto.current = null;
  };
  return (
    <>
      <svg className="sel-svg">
        <path className="sel-seta" d={s.d} />
        <path
          data-alca="Z"
          className="sel-pega sel-toque"
          d={`M${em.x} ${em.y}L${s.ponta.x} ${s.ponta.y}`}
          onPointerDown={(e) => {
            e.stopPropagation();
            if (e.button !== 0) return;
            arrasto.current = { y: { x: e.clientX, y: e.clientY }, z: comp.z, porMetro, sessao: {} };
            e.currentTarget.setPointerCapture(e.pointerId);
            useUi.setState({ hover: null });
          }}
          onPointerMove={(e) => {
            const g = arrasto.current;
            if (!g) return;
            e.stopPropagation();
            const m = g.porMetro;
            const dz = ((e.clientX - g.y.x) * m.x + (e.clientY - g.y.y) * m.y) / (m.x * m.x + m.y * m.y);
            const passo = e.shiftKey ? 0.001 : 0.01;
            cotar(id, Math.round((g.z + dz) / passo) * passo, g.sessao);
          }}
          onPointerUp={soltar}
          onPointerCancel={soltar}
        />
      </svg>
      <Valor
        em={{ x: s.ponta.x + 46, y: s.ponta.y - 6 }}
        texto={valor}
        inicial={valor.replace(/[^\d.,-]/g, '')}
        titulo={t('ui_sel_elevacao')}
        aplicar={(txt) => {
          const v = parseQuantityText(txt, unitsOf(editor.project), 'length');
          if (v !== null) cotar(id, comp.z + v - base, {});
        }}
      />
    </>
  );
}
