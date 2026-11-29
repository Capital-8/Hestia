import { useEffect, type ReactElement } from 'react';
import { encontrarVao, apagarParteFachada, sincronizarCaixaria, preencherVao } from '@hestia/model';
import { useProject } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { Familia3D } from './Familia3D.tsx';
import { FamiliaAvisoDesfazer } from './FamiliaAvisoDesfazer.tsx';
import { FamiliaDialogos } from './FamiliaDialogos.tsx';
import { FamiliaFaixa } from './FamiliaFaixa.tsx';
import { NavegadorFamilia, PropriedadesFamilia } from './FamiliaPaineis.tsx';
import { FamiliaFrontal } from './FamiliaFrontal.tsx';
import { FamiliaVista } from './FamiliaVista.tsx';
import { confirmarFrente } from './frente3dClique.ts';
import { executarPeca } from './familiaPecaAviso.ts';
import { proximoAlvoSelecao, subirNivelSelecao } from './selecaoClique.ts';
import { resolucaoCorrente, useFamilia, useResolucao, type DetalheFamilia, type VistaFamilia } from './familiaStore.ts';
import './familia.css';

/**
 * Editor de famílias (ADR 0049 §4.2): uma aba ao lado do projeto, no mesmo programa. O projeto continua montado por
 * baixo (nada fecha, nada é salvo, a vista e a seleção ficam como estavam); "Projeto" volta a ele e o botão Componente
 * da faixa traz a aba de volta com a família como foi deixada.
 */

const VISTAS: Array<[VistaFamilia, string]> = [['3d', 'Vista 3D'], ['frente', 'Frontal'], ['lateral', 'Lateral'], ['planta', 'Planta']];
const DETALHES: DetalheFamilia[] = ['grosso', 'medio', 'fino'];

/** Atalhos de teclado no editor (Ctrl+Z/Y e ferramentas 3D Esc/H/V); ignora quando o foco está em campo editável. */
function useAtalhos(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const s = useFamilia.getState();
      if (!s.aberta) return;
      const alvo = e.target as HTMLElement | null;
      const digitando = alvo !== null && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA' || alvo.tagName === 'SELECT' || alvo.isContentEditable);
      if (digitando) return;
      const tecla = e.key.toLowerCase();

      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        if (tecla === 'z' && !e.shiftKey) {
          e.preventDefault();
          s.desfazer();
        } else if (tecla === 'y' || (tecla === 'z' && e.shiftKey)) {
          e.preventDefault();
          s.refazer();
        }
        return;
      }

      if (e.altKey || s.dialogo !== null) return;
      const noFoco = alvo === null || alvo === document.body || alvo.tagName === 'CANVAS';
      if (e.key === 'Tab' && !e.shiftKey && s.modo3d === 'selecionar' && noFoco) {
        e.preventDefault();
        s.set({ alvoSelecao: proximoAlvoSelecao(s.alvoSelecao) });
        return;
      }
      if (s.modo3d === 'selecionar' && (e.key === 'Delete' || e.key === 'Backspace') && s.sel === null && noFoco) {
        if (s.parteSel !== null) {
          const id = s.parteSel;
          e.preventDefault();
          executarPeca('Apagar parte da frente', (f) => {
            if (f.caixaria === undefined) return 'família sem caixaria';
            const erro = apagarParteFachada(f.caixaria, id);
            if (erro === null) sincronizarCaixaria(f);
            return erro;
          });
          s.set({ parteSel: null });
          return;
        }
        if (s.vaoSel !== null) {
          const id = s.vaoSel;
          e.preventDefault();
          executarPeca('Esvaziar o espaço', (f) => preencherVao(f, id, { tipo: 'nenhum' }));
          return;
        }
      }
      if (e.key === 'Escape' && s.modo3d === 'selecionar') {
        const cx = s.familia().caixaria;
        const proximo = subirNivelSelecao(
          { sel: s.sel, parteSel: s.parteSel, vaoSel: s.vaoSel, vaoDoUltimoClique: s.vaoDoUltimoClique },
          (id) => (cx === undefined ? null : encontrarVao(cx.raiz, id)?.pai?.id ?? null),
        );
        if (proximo !== null) {
          e.preventDefault();
          s.set({ vaoSel: proximo.vaoSel, parteSel: proximo.parteSel });
          s.selecionarPeca(proximo.sel);
          return;
        }
      }
      if (e.key === 'Escape') {
        if (s.modo3d === 'frente' && s.vaosMarcados.length > 0) {
          e.preventDefault();
          s.limparMarcados();
          return;
        }
        if (s.modo3d !== 'selecionar') {
          e.preventDefault();
          s.set({ modo3d: 'selecionar', vaosMarcados: [] });
        }
        if (s.aninhadosSel.length > 0) s.selecionarAninhado(null);
      } else if (e.key === 'Enter' && s.modo3d === 'frente') {
        e.preventDefault();
        confirmarFrente(resolucaoCorrente().env);
      } else if (tecla === 'f' && !e.ctrlKey && !e.metaKey && (s.vista === '3d' || s.vista === 'frente') && noFoco) {
        e.preventDefault();
        s.set({ vista: s.vista === '3d' ? 'frente' : '3d' });
      } else if (tecla === 'p') {
        e.preventDefault();
        s.set({ modo3d: 'fachada_porta', ferramenta: null, vaosMarcados: [] });
      } else if (tecla === 'g') {
        e.preventDefault();
        s.set({ modo3d: 'fachada_gaveta', ferramenta: null, vaosMarcados: [] });
      } else if (tecla === 'd') {
        e.preventDefault();
        s.set({ modo3d: 'fachada_dividir', ferramenta: null, vaosMarcados: [] });
      } else if (tecla === 'h') {
        e.preventDefault();
        s.set({ modo3d: 'prateleira', ferramenta: null, vaosMarcados: [] });
      } else if (tecla === 'v') {
        e.preventDefault();
        s.set({ modo3d: 'divisoria', ferramenta: null, vaosMarcados: [] });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

export function FamilyEditor(): ReactElement | null {
  const aberta = useFamilia((s) => s.aberta);
  const dialogo = useFamilia((s) => s.dialogo);
  const familia = useFamilia((s) => s.historico.atual);
  const vista = useFamilia((s) => s.vista);
  const frontalLado = useFamilia((s) => s.frontalLado);
  const explodir = useFamilia((s) => s.explodir);
  const opacidade = useFamilia((s) => s.opacidade);
  const corte = useFamilia((s) => s.corte);
  const portas = useFamilia((s) => s.portas);
  const detalhe = useFamilia((s) => s.detalhe);
  const sel = useFamilia((s) => s.sel);
  const tipoId = useFamilia((s) => s.tipoId);
  const res = useResolucao();
  const projeto = useProject();
  useAtalhos();
  const { t } = useT();
  if (!aberta) return null;
  const set = useFamilia.getState().set;
  const tipo = familia.tipos.find((t) => t.id === tipoId);
  const dividida = frontalLado && (vista === '3d' || vista === 'frente');
  const vista3d = <Familia3D key={familia.id} familia={familia} env={res.env} pecas={res.pecas} sel={sel} onSel={(id) => useFamilia.getState().selecionarPeca(id)} explodir={explodir} opacidade={opacidade} corte={corte} portas={portas} detalhe={detalhe} />;
  const frontal = <FamiliaFrontal key={familia.id} familia={familia} env={res.env} pecas={res.pecas} portas={portas} />;
  return (
    <div className="fam-root" role="region" aria-label="Editor de família">
      <div className="fam-doctabs">
        <button onClick={() => useFamilia.getState().ocultar()} title="Voltar ao projeto (a família fica guardada)">{projeto.name}</button>
        <button className="fam-novo-btn" title={t('famc_novo_dica')} onClick={() => set({ dialogo: 'novo' })}>+ {t('famc_novo')}</button>
        <span className="fam-selo-exp" title={t('fam_exp_dica')}>{t('fam_exp_selo')}</span>
        <span className="fam-aviso">{t('fam_exp_aviso')}</span>
      </div>
      <FamiliaFaixa />
      <div className="fam-body">
        <aside className="fam-dock"><div className="fam-ph">{t('famc_nav_titulo')}</div><div className="fam-pb"><NavegadorFamilia /></div></aside>
        <div className="fam-work">
          <div className="fam-vtabs">
            {VISTAS.map(([v, nome]) => (
              <button key={v} className={vista === v ? 'on' : ''} title={v === 'frente' ? t('famv_aba_dica') : v === '3d' ? t('famv_aba_3d_dica') : undefined} onClick={() => set({ vista: v })}>{v === 'frente' ? t('famv_aba') : nome}</button>
            ))}
            <div className="fam-vopts">
              {(vista === '3d' || vista === 'frente') && (
                <label title={t('famv_lado_dica')}><input type="checkbox" checked={frontalLado} onChange={(e) => set({ frontalLado: e.target.checked })} /> {t('famv_lado')}</label>
              )}
              <label><input type="checkbox" checked={portas} onChange={(e) => set({ portas: e.target.checked })} /> Mostrar portas</label>
              <label>Detalhe <select className="fam-f" value={detalhe} onChange={(e) => set({ detalhe: e.target.value as DetalheFamilia })} style={{ width: 78 }}>{DETALHES.map((d) => <option key={d} value={d}>{d}</option>)}</select></label>
            </div>
          </div>
          <div className={`fam-canvas${dividida ? ' fam-canvas-lado' : ''}`}>
            {dividida
              ? <><div className="fam-metade">{vista3d}</div><div className="fam-metade">{frontal}</div></>
              : vista === '3d' ? vista3d
                : vista === 'frente' ? frontal
                  : <FamiliaVista pecas={res.pecas} vista={vista} sel={sel} onSel={(id) => useFamilia.getState().selecionarPeca(id)} explodir={0} portas={portas} detalhe={detalhe} luz={familia.luz} />}
          </div>
          <div className="fam-vcb"><span>Detalhe: {detalhe}</span><span style={{ marginLeft: 'auto' }}>Tipo: {tipo?.nome}</span></div>
        </div>
        <aside className="fam-dock right"><div className="fam-ph">{t('famc_prop_titulo')}</div><div className="fam-pb"><PropriedadesFamilia /></div></aside>
      </div>
      <div className="fam-status">
        <span><span className="fam-dot" />Peças: {res.pecas.length}</span>
      </div>
      {dialogo === null && <FamiliaAvisoDesfazer flutuante />}
      <FamiliaDialogos />
    </div>
  );
}
