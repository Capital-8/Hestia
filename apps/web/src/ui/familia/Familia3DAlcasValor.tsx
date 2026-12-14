import { definirValorParametro, resolverAlcas, type Familia, type Valor } from '@hestia/model';
import type { VisualizadorFamilia } from '@hestia/render';
import { useEffect, useMemo, useRef, useState, type ReactElement, type RefObject } from 'react';
import { useAvisoDesfazer } from './familiaAvisoDesfazer.ts';
import { useFamilia } from './familiaStore.ts';

/*
 * Valor ao lado de cada alça do gerador (0.2.9): um botão com o valor atual junto da seta no 3D; clicar abre um campo para
 * digitar o valor exato (Enter aplica na hora, Esc fecha). A posição acompanha a câmera.
 */

const UNIDADE: Readonly<Record<string, string>> = { angulo: '°', comprimento: ' mm' };

export function Familia3DAlcasValor({ visualizadorRef, familia, env }: {
  visualizadorRef: RefObject<VisualizadorFamilia | null>;
  familia: Familia;
  env: Readonly<Record<string, unknown>>;
}): ReactElement | null {
  const alcas = useMemo(() => resolverAlcas(familia, env as Record<string, Valor>), [familia, env]);
  const refs = useRef<Map<string, HTMLDivElement>>(new Map());
  const [editando, setEditando] = useState<string | null>(null);
  const [texto, setTexto] = useState('');
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let quadro = 0;
    let parado = false;
    const cache = new Map<string, string>();
    const laco = (): void => {
      quadro = 0;
      if (parado || (typeof document !== 'undefined' && document.hidden)) return;
      const v = visualizadorRef.current;
      for (const a of alcas) {
        const el = refs.current.get(a.id);
        if (el === undefined) continue;
        const pt = v?.projetarPonto(a.posicao) ?? null;
        const next = pt === null ? 'H' : `${Math.round(pt.x + 14)},${Math.round(pt.y - 30)}`;
        if (cache.get(a.id) !== next) {
          cache.set(a.id, next);
          if (pt === null) {
            el.style.visibility = 'hidden';
          } else {
            el.style.visibility = 'visible';
            el.style.transform = `translate(${Math.round(pt.x + 14)}px, ${Math.round(pt.y - 30)}px)`;
          }
        }
      }
      quadro = requestAnimationFrame(laco);
    };
    const onVis = (): void => {
      if (typeof document !== 'undefined' && document.hidden) {
        if (quadro) { cancelAnimationFrame(quadro); quadro = 0; }
      } else if (!parado && !quadro) {
        quadro = requestAnimationFrame(laco);
      }
    };
    if (typeof document === 'undefined' || !document.hidden) quadro = requestAnimationFrame(laco);
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVis);
    return () => {
      parado = true;
      if (quadro) cancelAnimationFrame(quadro);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVis);
    };
  }, [alcas, visualizadorRef]);

  if (alcas.length === 0) return null;

  const aplicar = (parametro: string, nome: string): void => {
    const n = Number(texto.replace(',', '.'));
    if (!Number.isFinite(n)) { setErro('?'); return; }
    const rotulo = `${nome}: ${n}`;
    const motivo = useFamilia.getState().executar(rotulo, (f) => definirValorParametro(f, parametro, n));
    setErro(motivo);
    if (motivo === null) {
      setEditando(null);
      useAvisoDesfazer.getState().mostrar(rotulo, () => useFamilia.getState().desfazer());
    }
  };

  return (
    <div className="fam3d-alcas-valor" aria-label="Valores das alças">
      {alcas.map((a) => {
        const p = familia.parametros.find((q) => q.id === a.parametro);
        const nome = p?.nome ?? a.parametro;
        const un = UNIDADE[p?.tipo ?? ''] ?? '';
        const valor = Math.round(a.valor * 100) / 100;
        return (
          <div key={a.id} className="fam3d-alca-valor" ref={(el) => { if (el === null) refs.current.delete(a.id); else refs.current.set(a.id, el); }}>
            {editando === a.id ? (
              <>
                <input
                  autoFocus
                  aria-label={nome}
                  value={texto}
                  inputMode="decimal"
                  onChange={(e) => setTexto(e.target.value)}
                  onBlur={() => setEditando(null)}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') aplicar(a.parametro, nome);
                    else if (e.key === 'Escape') setEditando(null);
                  }}
                />
                {erro !== null && <span role="alert">{erro}</span>}
              </>
            ) : (
              <button type="button" title={nome} aria-label={`${nome}: ${valor}${un}`} onClick={() => { setTexto(String(valor)); setErro(null); setEditando(a.id); }}>
                {nome}: {valor}{un}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
