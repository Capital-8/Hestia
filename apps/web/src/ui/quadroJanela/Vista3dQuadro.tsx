import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { resolverComponente, type CorpoResolvido } from '@hestia/engine';
import { VisualizadorFamilia } from '@hestia/render';
import type { Component, Project } from '@hestia/model';
import { useT } from '../../editor/i18n.ts';
import { texturas3d } from '../../editor/texturas3d.ts';
import { Botao, Dica } from '../kit/index.ts';
import { useMateriaisFamilia } from '../familia/familiaMateriais3d.ts';

/*
 * 3D do quadro ao lado do desenho: o mesmo componente do projeto, com a porta aberta, refeito a cada mudança. O valor
 * adiado deixa o desenho responder primeiro num quadro grande.
 */

const ehDaPorta = (id: string): boolean => /porta|visor|dobradica|fecho|vazio/i.test(id);

export default function Vista3dQuadro({ projeto, componente, amplo, onAmplo }: { projeto: Project; componente: Component; amplo: boolean; onAmplo: () => void }): ReactElement {
  const { t } = useT();
  const materiais = useMateriaisFamilia();
  const caixaRef = useRef<HTMLDivElement>(null);
  const visualizadorRef = useRef<VisualizadorFamilia | null>(null);
  const ultimaVista = useRef<'frente' | 'iso'>('frente');
  const enquadrar = (nome: 'frente' | 'iso'): void => {
    ultimaVista.current = nome;
    visualizadorRef.current?.vistaAjustada(nome);
  };
  const [indisponivel, setIndisponivel] = useState(false);
  const adiado = useDeferredValue(componente);
  const resolvido = useMemo(
    () => resolverComponente(projeto, { ...adiado, values: { ...adiado.values, mostrarInterior: true } }),
    [projeto, adiado],
  );

  useEffect(() => {
    const caixa = caixaRef.current;
    if (!caixa) return undefined;
    const canvas = document.createElement('canvas');
    canvas.className = 'qmj-3d-canvas';
    canvas.setAttribute('aria-label', 'Quadro em 3D');
    let v: VisualizadorFamilia;
    try {
      v = new VisualizadorFamilia(canvas, { materiais: {}, materiaisVisuais: {}, texturas: texturas3d, fitas: {} });
    } catch {
      setIndisponivel(true);
      return undefined;
    }
    caixa.append(canvas);
    v.redimensionar(caixa.clientWidth || 1, caixa.clientHeight || 1);
    visualizadorRef.current = v;
    const observador = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
      v.redimensionar(caixa.clientWidth || 1, caixa.clientHeight || 1);
      v.vistaAjustada(ultimaVista.current);
    });
    observador?.observe(caixa);
    const parar = texturas3d.aoMudar(() => v.atualizarAparencia());
    return () => {
      parar();
      observador?.disconnect();
      visualizadorRef.current = null;
      v.destruir();
      canvas.remove();
    };
  }, []);

  const enquadrado = useRef(false);
  useEffect(() => {
    const v = visualizadorRef.current;
    if (!v) return;
    const familia = projeto.componentFamilies?.[adiado.familyId];
    v.definirMateriais(materiais.cores);
    v.definirMateriaisVisuais(materiais.porId, texturas3d, materiais.projeto);
    // Sem a porta, o interior enche a vista.
    v.definirPecas(resolvido.pecas.filter((x) => !ehDaPorta(x.id)));
    v.definirCorpos(((resolvido.corpos ?? []) as CorpoResolvido[]).filter((x) => !ehDaPorta(x.id)));
    v.definirSubstituirPecasPorCorpos(familia?.corposSubstituemPecas3d === true);
    if (!enquadrado.current) {
      v.vistaAjustada('frente');
      enquadrado.current = true;
    }
  }, [resolvido, materiais, projeto, adiado.familyId]);

  return (
    <div className="qmj-3d" data-vista-3d="quadro">
      <div className="qmj-3d-barra">
        <Botao variante="small" onClick={() => enquadrar('frente')}>{t('qmj_vista_frente')}</Botao>
        <Botao variante="small" onClick={() => enquadrar('iso')}>{t('qmj_vista_iso')}</Botao>
        <Botao variante="small" aria-pressed={amplo} onClick={onAmplo}>{t(amplo ? 'qmj_3d_reduzir' : 'qmj_3d_ampliar')}</Botao>
      </div>
      {indisponivel && <Dica>{t('qmj_3d_indisponivel')}</Dica>}
      <div className="qmj-3d-caixa" ref={caixaRef} />
    </div>
  );
}
