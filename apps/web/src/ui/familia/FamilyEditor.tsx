import { useEffect, useRef, useState, type ReactElement } from 'react';
import { arrastarPlano, encontrarVao, apagarParteFachada, sincronizarCaixaria, preencherVao } from '@hestia/model';
import type { ModoInteracao3DFamilia } from '@hestia/render';
import { useProject } from '../../editor/controller.ts';
import { t as traduzir, useI18n, useT, type Dict } from '../../editor/i18n.ts';
import { Alternar, Botao, CampoTexto, Lista } from '../kit/index.ts';
import { camadaDoModo, camadasDaFamilia } from './camadas.ts';
import { usePartes } from './partesMovel.ts';
import { FamAjudaAtalhos } from './FamAjudaAtalhos.tsx';
import { Familia3D } from './Familia3D.tsx';
import { FamiliaAvisoDesfazer } from './FamiliaAvisoDesfazer.tsx';
import { FamiliaDialogos } from './FamiliaDialogos.tsx';
import { FamiliaDisciplina } from './FamiliaDisciplina.tsx';
import { FamiliaFaixa } from './FamiliaFaixa.tsx';
import { NavegadorFamilia, PropriedadesFamilia } from './FamiliaPaineis.tsx';
import { FAMILIAS_GALERIA } from './familiaNovo.ts';
import { aquecerBibliotecaEmLotes } from './preaquecerGaleria.ts';
import { FamiliaFrontal } from './FamiliaFrontal.tsx';
import { FamiliaVista } from './FamiliaVista.tsx';
import { confirmarFrente } from './frente3dClique.ts';
import { executarPeca } from './familiaPecaAviso.ts';
import { idsSelecionados, resolverSequenciaOcultar } from './familiaOcultar.ts';
import { proximoAlvoSelecao, subirNivelSelecao } from './selecaoClique.ts';
import { resolucaoCorrente, useFamilia, useResolucao, type DetalheFamilia, type VistaFamilia } from './familiaStore.ts';
import './familia.css';

/*
 * Editor de famílias (ADR 0049 §4.2): uma aba ao lado do projeto, no mesmo programa.
 */

const VISTAS: ReadonlyArray<[VistaFamilia, keyof Dict]> = [
  ['3d', 'fame_vista_3d'],
  ['frente', 'famv_aba'],
  ['lateral', 'fame_vista_lateral'],
  ['planta', 'fame_vista_planta'],
];
const DETALHES: ReadonlyArray<[DetalheFamilia, keyof Dict]> = [
  ['grosso', 'fame_detalhe_grosso'],
  ['medio', 'fame_detalhe_medio'],
  ['fino', 'fame_detalhe_fino'],
];

/** Renomeia o móvel em edição como um passo de desfazer; nome vazio ou igual ao atual não muda nada. */
export function aplicarNomeDaFamilia(nome: string): void {
  const limpo = nome.trim();
  if (limpo === '') return;
  const s = useFamilia.getState();
  if (limpo === s.familia().nome) return;
  s.executar(traduzir(useI18n.getState().lang, 'cr_undo_renomear_movel'), (f) => {
    f.nome = limpo;
    return null;
  });
}

function ativarModoPeloTeclado(modo: ModoInteracao3DFamilia): void {
  const s = useFamilia.getState();
  const camada = camadaDoModo(modo);
  const familia = s.familia();
  if (camada !== null && !camadasDaFamilia(familia.categoria, familia.criadorTipo).includes(camada)) return;
  if (camada !== null && s.camadaAtiva !== camada) s.selecionarCamada(camada);
  s.set({ modo3d: modo, ferramenta: null, vaosMarcados: [] });
}

/** Agenda o pré-aquecimento da galeria fora do caminho crítico da edição. */
function agendarOcioso(tarefa: () => void): void {
  const janela = window as Window & { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number };
  if (typeof janela.requestIdleCallback === 'function') janela.requestIdleCallback(tarefa, { timeout: 1000 });
  else window.setTimeout(tarefa, 300);
}
/** Atalhos de teclado no editor (S/P/G/D/H/V/F/?/Tab/Esc/Del/Ctrl+Z/Y); ignora campos editáveis. */
function useAtalhos(aoAlternarAjuda: () => void): void {
  const visBuf = useRef('');
  const visTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => {
    if (visTimer.current !== undefined) window.clearTimeout(visTimer.current);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const s = useFamilia.getState();
      if (!s.aberta) return;
      const alvo = e.target as HTMLElement | null;
      const digitando = alvo !== null && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA' || alvo.tagName === 'SELECT' || alvo.isContentEditable);
      if (digitando) return;
      const tecla = e.key.toLowerCase();

      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        if (tecla === 'z' && !e.shiftKey) { e.preventDefault(); s.desfazer(); }
        else if (tecla === 'y' || (tecla === 'z' && e.shiftKey)) { e.preventDefault(); s.refazer(); }
        return;
      }

      if (e.altKey || s.dialogo !== null) return;

      // HH oculta a seleção e HR reexibe tudo, como no projeto. H sozinho continua sendo a ferramenta Prateleira: a
      // sequência só espera quando há peça selecionada (ou quando o R pode completar HR); sem seleção, H age na hora.
      const pendente = visBuf.current;
      const temSelecao = idsSelecionados(s).length > 0;
      // HR é H seguido de R, como no projeto; sem ocultas e sem seleção, H sozinho nem entra na sequência.
      if (pendente !== '' || (tecla === 'h' && (temSelecao || s.pecasOcultas.length > 0))) {
        const seq = resolverSequenciaOcultar(pendente, tecla);
        if (seq?.tipo === 'acao') {
          e.preventDefault();
          visBuf.current = '';
          if (visTimer.current !== undefined) { window.clearTimeout(visTimer.current); visTimer.current = undefined; }
          if (seq.acao === 'ocultar') s.ocultarPecas();
          else s.mostrarTodasPecas();
          return;
        }
        if (seq?.tipo === 'pendente') {
          e.preventDefault();
          visBuf.current = seq.buffer;
          if (visTimer.current !== undefined) window.clearTimeout(visTimer.current);
          visTimer.current = window.setTimeout(() => {
            const pendenteAgora = visBuf.current;
            visBuf.current = '';
            visTimer.current = undefined;
            // H sozinho (sem o segundo H) volta a ser a ferramenta Prateleira.
            if (pendenteAgora === 'H') ativarModoPeloTeclado('prateleira');
          }, 400);
          return;
        }
      }
      if (pendente !== '') {
        visBuf.current = '';
        if (visTimer.current !== undefined) { window.clearTimeout(visTimer.current); visTimer.current = undefined; }
      }

      if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
        e.preventDefault();
        aoAlternarAjuda();
        return;
      }
      const noFoco = alvo === null || alvo === document.body || alvo.tagName === 'CANVAS';
      if (e.key === 'Tab' && !e.shiftKey && s.modo3d === 'selecionar' && noFoco) {
        e.preventDefault();
        // Com peças sobrepostas sob o último clique, Tab pega a que está escondida atrás; sem sobreposição, troca o alvo.
        if (s.candidatosClique.length > 1) {
          s.ciclarPecaSobClique();
          return;
        }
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
      if (e.key === 'Escape' && s.parteMovelSel !== null && s.modo3d === 'selecionar') {
        e.preventDefault();
        s.selecionarParteMovel(null);
        return;
      }
      if (e.key === 'Escape') {
        if (s.modo3d === 'frente' && s.vaosMarcados.length > 0) { e.preventDefault(); s.limparMarcados(); return; }
        if (s.modo3d !== 'selecionar') { e.preventDefault(); s.set({ modo3d: 'selecionar', vaosMarcados: [] }); }
        if (s.aninhadosSel.length > 0) s.selecionarAninhado(null);
      } else if (e.key === 'Enter' && s.modo3d === 'frente') {
        e.preventDefault();
        confirmarFrente(resolucaoCorrente().env);
      } else if (tecla === 'f' && !e.ctrlKey && !e.metaKey && (s.vista === '3d' || s.vista === 'frente') && noFoco) {
        e.preventDefault();
        s.set({ vista: s.vista === '3d' ? 'frente' : '3d' });
      } else if (tecla === 's') { e.preventDefault(); ativarModoPeloTeclado('selecionar'); }
      else if (tecla === 'p') { e.preventDefault(); ativarModoPeloTeclado('fachada_porta'); }
      else if (tecla === 'g') { e.preventDefault(); ativarModoPeloTeclado('fachada_gaveta'); }
      else if (tecla === 'd') { e.preventDefault(); ativarModoPeloTeclado('fachada_dividir'); }
      else if (tecla === 'h') { e.preventDefault(); ativarModoPeloTeclado('prateleira'); }
      else if (tecla === 'v') { e.preventDefault(); ativarModoPeloTeclado('divisoria'); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [aoAlternarAjuda]);
}

export function FamilyEditor(): ReactElement | null {
  const [ajudaAberta, setAjudaAberta] = useState(false);
  const aberta = useFamilia((s) => s.aberta);
  const dialogo = useFamilia((s) => s.dialogo);
  const escolhendoTipo = useFamilia((s) => s.escolhendoTipo);
  const familia = useFamilia((s) => s.historico.atual);
  const vista = useFamilia((s) => s.vista);
  const frontalLado = useFamilia((s) => s.frontalLado);
  const explodir = useFamilia((s) => s.explodir);
  const opacidade = useFamilia((s) => s.opacidade);
  const corte = useFamilia((s) => s.corte);
  const portas = useFamilia((s) => s.portas);
  const detalhe = useFamilia((s) => s.detalhe);
  const mostrarPlanos = useFamilia((s) => s.mostrarPlanos);
  const ocultas = useFamilia((s) => s.pecasOcultas);
  const sel = useFamilia((s) => s.sel);
  const tipoId = useFamilia((s) => s.tipoId);
  const res = useResolucao();
  const projeto = useProject();
  const { categorias } = usePartes();
  useAtalhos(() => setAjudaAberta((a) => !a));
  /** Categoria sem caixaria (cadeira, sofá, cama): se a camada ativa é Caixa/Interior/Fachada, cai na primeira visível. */
  useEffect(() => {
    const s = useFamilia.getState();
    const visiveis = camadasDaFamilia(familia.categoria, familia.criadorTipo, categorias);
    if (!visiveis.includes(s.camadaAtiva)) s.selecionarCamada(visiveis[0]!);
  }, [familia.id, familia.categoria, familia.criadorTipo, categorias]);
  const { t } = useT();
  useEffect(() => {
    if (!aberta || dialogo === 'novo') return undefined;
    let cancelar: (() => void) | null = null;
    const timer = window.setTimeout(() => {
      cancelar = aquecerBibliotecaEmLotes(FAMILIAS_GALERIA, agendarOcioso);
    }, 1200);
    return () => {
      window.clearTimeout(timer);
      cancelar?.();
    };
  }, [aberta, dialogo]);
  if (!aberta) return null;
  /** Ao abrir o criador vem sempre a escolha do tipo: nenhum móvel (nem o último) fica carregado atrás dela. */
  if (escolhendoTipo) {
    return (
      <div className="fam-root fam-root-escolha" role="region" aria-label={t('famc_nav_titulo')} data-testid="fam-escolha-tipo">
        <div className="fam-doctabs">
          <button onClick={() => useFamilia.getState().ocultar()} title={t('fame_voltar_projeto_dica')}>{projeto.name}</button>
        </div>
        <FamiliaDialogos />
      </div>
    );
  }
  const set = useFamilia.getState().set;
  const tipo = familia.tipos.find((x) => x.id === tipoId);
  const nomeTipo = familia.categoria === 'marcenaria' ? familia.nome : (tipo?.nome ?? '—');
  const dividida = frontalLado && (vista === '3d' || vista === 'frente');
  const vista3d = <Familia3D key={familia.id} familia={familia} env={res.env} pecas={res.pecas} corpos={res.corpos ?? []} ligacoes={res.ligacoes ?? []} sel={sel} onSel={(id) => useFamilia.getState().selecionarPeca(id)} explodir={explodir} opacidade={opacidade} corte={corte} portas={portas} detalhe={detalhe} />;
  const frontal = <FamiliaFrontal key={familia.id} familia={familia} env={res.env} pecas={res.pecas} portas={portas} ocultas={ocultas} />;
  const vista2d = vista === 'frente' ? frontal : vista === '3d' ? null : (
    <FamiliaVista pecas={res.pecas} corpos={res.corpos ?? []} simbolos={res.simbolos ?? []} familia={familia} env={res.env} mostrarPlanos={mostrarPlanos} onArrastarPlano={(id, mmPos) => { const vals: Record<string, number> = {}; for (const pl of familia.planos) if (typeof res.env[pl.id] === 'number') vals[pl.id] = res.env[pl.id] as number; executarPeca('Arrastar plano de referência', (f) => arrastarPlano(f, id, mmPos, vals)); }} vista={vista} sel={sel} onSel={(id) => useFamilia.getState().selecionarPeca(id)} explodir={0} portas={portas} detalhe={detalhe} luz={familia.luz} ocultas={ocultas} />
  );
  const detChave = DETALHES.find(([d]) => d === detalhe)?.[1] ?? 'fame_detalhe_fino';
  return (
    <div className="fam-root" role="region" aria-label={t('famc_nav_titulo')}>
      <div className="fam-doctabs">
        <button onClick={() => useFamilia.getState().ocultar()} title={t('fame_voltar_projeto_dica')}>{projeto.name}</button>
        <button className="fam-novo-btn" title={t('famc_novo_dica')} onClick={() => set({ dialogo: 'novo' })}>+ {t('famc_novo')}</button>
        <Botao variante="small" title={t('fam_exp_menu_dica')} onClick={() => set({ dialogo: 'exportar' })}>{t('fam_exp_menu')}</Botao>
        <label className="fam-nome" title={t('cr_nome_movel')}>
          <CampoTexto id="fam-nome" value={familia.nome} onCommit={aplicarNomeDaFamilia} ariaLabel={t('cr_nome_movel')} />
        </label>
        <span className="fam-selo-exp" title={t('fam_exp_dica')}>{t('fam_exp_selo')}</span>
        <span className="fam-aviso">{t('fam_exp_aviso')}</span>
      </div>
      <FamiliaFaixa />
      <div className="fam-body">
        <aside className="fam-dock"><div className="fam-ph">{t('famc_nav_titulo')}</div><div className="fam-pb"><NavegadorFamilia /></div></aside>
        <div className="fam-work">
          <div className="fam-vtabs">
            {VISTAS.map(([v, chave]) => (
              <button
                key={v}
                className={vista === v ? 'on' : ''}
                title={v === 'frente' ? t('famv_aba_dica') : v === '3d' ? t('famv_aba_3d_dica') : undefined}
                onClick={() => {
                  if (vista !== v && v === 'planta') set({ vista: v, detalhe: 'grosso' });
                  else if (vista !== v && v === '3d') set({ vista: v, detalhe: 'fino' });
                  else set({ vista: v });
                }}
              >
                {t(chave)}
              </button>
            ))}
            <div className="fam-vopts">
              {(vista === '3d' || vista === 'frente') && (
                <span title={t('famv_lado_dica')}><Alternar checked={frontalLado} onChange={(v) => set({ frontalLado: v })}>{t('famv_lado')}</Alternar></span>
              )}
              <Alternar checked={portas} onChange={(v) => set({ portas: v })}>{t('fame_mostrar_portas')}</Alternar>
              <label>{t('fame_detalhe')} <span className="fam-detalhe-select"><Lista value={detalhe} opcoes={DETALHES.map(([d, ch]) => ({ valor: d, rotulo: t(ch) }))} onChange={(v) => set({ detalhe: v as DetalheFamilia })} /></span></label>
              <Botao title={t('fame_ajuda_btn')} onClick={() => setAjudaAberta((a) => !a)}>?</Botao>
            </div>
          </div>
          <div className={`fam-canvas${dividida ? ' fam-canvas-lado' : ''}`}>
            {/* O 3D fica montado ao trocar de aba: voltar para ele não recria renderer, malhas e câmera (ganho de ~1 s). */}
            <div className={`fam-metade fam-slot-3d${!dividida && vista !== '3d' ? ' fam-oculto' : ''}`}>{vista3d}</div>
            {dividida
              ? <div className="fam-metade">{frontal}</div>
              : vista2d !== null ? <div className="fam-slot">{vista2d}</div> : null}
          </div>
          <div className="fam-vcb"><span>{t('fame_detalhe')}: {t(detChave)}</span><span className="fam-vcb-fim">{t('fame_tipo_lbl', { nome: nomeTipo })}</span></div>
        </div>
        <aside className="fam-dock right"><div className="fam-ph">{t('famc_prop_titulo')}</div><div className="fam-pb"><FamiliaDisciplina /><PropriedadesFamilia /></div></aside>
      </div>
      <div className="fam-status">
        <span><span className="fam-dot" />{t('fame_pecas_lbl', { n: res.pecas.length })}</span>
      </div>
      {dialogo === null && <FamiliaAvisoDesfazer flutuante />}
      {ajudaAberta && <FamAjudaAtalhos aoFechar={() => setAjudaAberta(false)} />}
      <FamiliaDialogos />
    </div>
  );
}
