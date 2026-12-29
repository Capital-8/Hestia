import { useRef, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';
import { parseQuantityText, type Contorno } from '@hestia/tools';
import { formatQuantity, isComponent, unitsOf, type Component } from '@hestia/model';
import type { AlvoComponente3D } from '@hestia/render';
import { editor } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { aplicarValorDeParametro } from '../componentPropAcoes.ts';
import { calcularNovaMedidaGizmoMm, compensarPosicaoAoAlterarMedida, limitesParametroComponente } from '../viewport/gizmoComponenteOps.ts';
import type { Lang } from '../../editor/i18n.ts';
import { COMPRIMENTO, seta } from './seta.ts';
import type { Projetor, Pt } from './projecao.ts';
import { Valor } from './Valor.tsx';

type Param = 'L' | 'P' | 'A';

/** Valor digitado (nas unidades do projeto) convertido para mm e preso aos limites da família. */
function digitar(id: string, param: Param, texto: string): void {
  const m = parseQuantityText(texto, unitsOf(editor.project), 'length');
  if (m === null || m <= 0) return;
  const v = m * 1000;
  const { min, max } = limitesParametroComponente(editor.project, id, param);
  const res = aplicarValorDeParametro(editor.store, [id], param, Math.min(max ?? Infinity, Math.max(min ?? 0, v)));
  if (!res.ok) useUi.setState({ status: res.erro });
}

interface Arrasto {
  alvo: AlvoComponente3D;
  param: Param;
  inicio: Pt;
  tela: Pt;
  sessao: object;
}

/** Medidas da peça: setas abertas para arrastar (planta e 3D) e etiquetas digitáveis nas unidades do projeto. */
export function Tamanho({ projetor, alvo, contorno, host, lang, aoGesto }: {
  projetor: Projetor;
  alvo: AlvoComponente3D;
  contorno: Contorno;
  host: HTMLElement;
  lang: Lang;
  aoGesto: (ativo: boolean) => void;
}): ReactElement | null {
  const { t } = useT();
  const arrasto = useRef<Arrasto | null>(null);
  if (contorno.ring.length !== 4) return null;
  const [a, b, c, d] = contorno.ring as [Pt, Pt, Pt, Pt];
  const meio = (p: Pt, q: Pt): Pt => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
  const centro = meio(a, c);
  const zMeio = projetor.em3d ? (contorno.z0 + contorno.z1) / 2 : contorno.z0;
  // Direção na tela, para fora da peça, do ponto da face.
  const direcao = (p: Pt, z: number, fora: Pt, dz: number): Pt | null => {
    const de = projetor.tela(p, z);
    const ate = projetor.tela(fora, z + dz);
    if (!de || !ate) return null;
    const n = Math.hypot(ate.x - de.x, ate.y - de.y);
    return n < 1e-3 ? null : { x: (ate.x - de.x) / n, y: (ate.y - de.y) / n };
  };
  const paraFora = (p: Pt): Pt => {
    const n = Math.hypot(p.x - centro.x, p.y - centro.y) || 1;
    return { x: p.x + ((p.x - centro.x) / n) * 0.3, y: p.y + ((p.y - centro.y) / n) * 0.3 };
  };
  const face = (param: Param, p: Pt, z: number, mm: number | undefined, editavel: boolean) => {
    const vertical = param === 'A' && projetor.em3d;
    const em = projetor.tela(p, z);
    const u = direcao(p, z, vertical ? p : paraFora(p), vertical ? 0.3 : 0);
    // Na planta a altura só tem a etiqueta.
    return em && u && editavel && mm !== undefined ? { param, em, u, mm, puxavel: param !== 'A' || projetor.em3d } : null;
  };
  const faces = [
    face('L', meio(b, c), zMeio, alvo.Lmm, alvo.editavelL),
    face('P', meio(a, b), zMeio, alvo.Pmm, alvo.editavelP),
    face('A', projetor.em3d ? centro : meio(d, c), projetor.em3d ? contorno.z1 : contorno.z0, alvo.Amm, alvo.editavelA),
  ].filter((f) => f !== null);
  const naTela = (e: ReactPointerEvent): Pt => {
    const r = host.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const mover = (e: ReactPointerEvent): void => {
    const g = arrasto.current;
    const comp = g ? editor.project.elements[g.alvo.id] : undefined;
    if (!g || !isComponent(comp)) return;
    e.stopPropagation(); // o arrasto não acende o realce do que está por baixo
    const agora = naTela(e);
    let de = { x: 0, y: 0, z: 0 };
    let ate = { x: 0, y: 0, z: 0 };
    if (g.param === 'A') {
      // Altura: o arrasto na tela medido ao longo da vertical da peça.
      const v0 = projetor.tela(centro, contorno.z1);
      const v1 = projetor.tela(centro, contorno.z1 + 1);
      if (!v0 || !v1) return;
      const v = { x: v1.x - v0.x, y: v1.y - v0.y };
      ate.z = ((agora.x - g.tela.x) * v.x + (agora.y - g.tela.y) * v.y) / (v.x * v.x + v.y * v.y || 1);
    } else {
      const p = projetor.chao(agora, zMeio);
      if (!p) return;
      de = { ...g.inicio, z: 0 };
      ate = { ...p, z: 0 };
    }
    const alca = `dim_${g.param}` as const;
    const antes = g.alvo[`${g.param}mm`] ?? 0;
    const lim = limitesParametroComponente(editor.project, g.alvo.id, g.param);
    const mm = calcularNovaMedidaGizmoMm(g.alvo, alca, de, ate, antes, lim.min, lim.max, e.shiftKey ? 1 : 10);
    const pos: Partial<Component> = compensarPosicaoAoAlterarMedida(g.alvo, alca, antes, mm);
    editor.store.transaction('Redimensionar componente', () => {
      editor.store.exec({ type: 'updateComponent', id: comp.id, patch: { ...pos, values: { ...(comp.values ?? {}), [g.param]: mm } } });
    }, g.sessao);
    useUi.setState((s) => ({ previewTick: s.previewTick + 1 }));
  };
  const soltar = (e: ReactPointerEvent): void => {
    e.stopPropagation();
    arrasto.current = null;
    aoGesto(false);
  };
  return (
    <>
      <svg className="sel-svg">
        {faces.map((f) => {
          if (!f.puxavel) return null;
          const s = seta(f.em, f.u);
          return (
            <g key={f.param}>
              <path className="sel-seta" d={s.d} />
              <path
                data-alca={f.param}
                className="sel-pega sel-toque"
                d={`M${f.em.x} ${f.em.y}L${s.ponta.x} ${s.ponta.y}`}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  const inicio = f.param === 'A' ? centro : projetor.chao(naTela(e), zMeio);
                  if (!inicio || e.button !== 0) return;
                  arrasto.current = { alvo, param: f.param, inicio, tela: naTela(e), sessao: {} };
                  e.currentTarget.setPointerCapture(e.pointerId);
                  useUi.setState({ hover: null });
                  aoGesto(true);
                }}
                onPointerMove={mover}
                onPointerUp={soltar}
                onPointerCancel={soltar}
              />
            </g>
          );
        })}
      </svg>
      {faces.map((f) => {
        const alem = f.puxavel ? COMPRIMENTO + 8 : 16;
        const nome = t(f.param === 'L' ? 'ui_sel_largura' : f.param === 'P' ? 'ui_sel_profundidade' : 'ui_sel_altura');
        const valor = formatQuantity(unitsOf(editor.project), 'length', f.mm / 1000, { lang });
        return (
          <Valor
            key={f.param}
            em={{ x: f.em.x + f.u.x * alem, y: f.em.y + f.u.y * alem }}
            fuga={f.u}
            texto={`${nome} ${valor}`}
            inicial={valor.replace(/[^\d.,-]/g, '')}
            titulo={nome}
            aplicar={(txt) => digitar(alvo.id, f.param, txt)}
          />
        );
      })}
    </>
  );
}
