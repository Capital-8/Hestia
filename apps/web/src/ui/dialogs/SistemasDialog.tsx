import { useRef, useState, type PointerEvent as RPointerEvent, type ReactElement } from 'react';
import { editor } from '../../editor/controller.ts';
import { concluirEdicaoSistema } from '../../editor/edicaoSistema.ts';
import { useUi } from '../../editor/state.ts';
import { SistemasView } from '../sistemas/SistemasView.tsx';
import '../circuitos/circuitos.css';
import '../sistemas/sistemas.css';

/*
 * Navegador de sistemas (ficha F7): janela FLUTUANTE e não modal, como o painel Circuitos: abre ancorada à direita, a planta
 * segue clicável, a barra de título arrasta e o botão de recolher deixa só a barra. Texto fixo em português.
 */

const LARGURA = 380;
const TOPO_INICIAL = 150;
const MARGEM_DIREITA = 16;
const LARGURA_UTIL = `min(${LARGURA}px, calc(100vw - 32px))`;

export function SistemasDialog(): ReactElement {
  const close = (): void => useUi.setState({ dialog: null });
  const [recolhida, setRecolhida] = useState(false);
  const [posicao, setPosicao] = useState<{ x: number; y: number } | null>(null);
  const arraste = useRef<{ dx: number; dy: number } | null>(null);

  const iniciar = (e: RPointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button')) return;
    const r = e.currentTarget.parentElement?.getBoundingClientRect();
    if (!r) return;
    arraste.current = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    setPosicao({ x: r.left, y: r.top });
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const mover = (e: RPointerEvent<HTMLDivElement>): void => {
    const inicio = arraste.current;
    if (!inicio) return;
    setPosicao({ x: Math.max(0, e.clientX - inicio.dx), y: Math.max(0, e.clientY - inicio.dy) });
  };
  const soltar = (e: RPointerEvent<HTMLDivElement>): void => {
    arraste.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  const estilo = posicao ? { left: posicao.x, top: posicao.y, width: LARGURA_UTIL } : { right: MARGEM_DIREITA, top: TOPO_INICIAL, width: LARGURA_UTIL };

  return (
    <div
      className={`circ-janela sis-janela${recolhida ? ' recolhida' : ''}`}
      role="dialog"
      aria-label="Navegador de sistemas"
      style={estilo}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          // No modo de edição do sistema, Esc conclui o modo (mostra o resumo); fora dele, fecha o navegador.
          if (useUi.getState().edicaoSistema) concluirEdicaoSistema(editor.project);
          else close();
        }
      }}
    >
      <div className="circ-janela-titulo" onPointerDown={iniciar} onPointerMove={mover} onPointerUp={soltar} onPointerCancel={soltar}>
        <strong>Navegador de sistemas</strong>
        <span className="circ-esp" />
        <button type="button" className="ibtn" aria-expanded={!recolhida} aria-label={recolhida ? 'Expandir navegador de sistemas' : 'Recolher navegador de sistemas'} onClick={() => setRecolhida((v) => !v)}>
          {recolhida ? '▸' : '▾'}
        </button>
        <button type="button" className="ibtn" aria-label="Fechar navegador de sistemas" onClick={close}>×</button>
      </div>
      {recolhida ? null : (
        <div className="circ-janela-corpo">
          <SistemasView />
        </div>
      )}
    </div>
  );
}
