import { useEffect, useRef, useState, type ReactElement } from 'react';
import { editor, useProject } from '../editor/controller.ts';
import { exportIfc, exportPdf, nextTheme } from '../editor/fileActions.ts';
import { useI18n, useT, type Lang } from '../editor/i18n.ts';
import { importIfcFile, resumoImportacao, type ResumoImportacao } from '../editor/ifcImport.ts';
import { reabrirConferenciaIfc, useConferenciaIfc } from '../editor/ifcConferencia.ts';
import { useUi } from '../editor/state.ts';
import { renderHabilitado } from '../editor/recursos.ts';
import { abrirBlenderRender } from './dialogs/blenderRenderAberto.ts';
import { openPublish } from './dialogs/PublishDialog.tsx';
import { PluginExportCards, PluginImportPreview, PluginImportSection, useHasPluginImporters } from './PluginIoMenu.tsx';
import { carregarBiblioteca, useBiblioteca } from '../editor/biblioteca/aoVivo.ts';
import { OpcoesIA } from './agent/OpcoesIA.tsx';
import { Alternar, Botao, Lista } from './kit/index.ts';
import { abrirLocalizacao } from './dialogs/localizacaoAberta.ts';
import { crsDaLocalizacao } from '@hestia/model';
import { useIfcExportPrefs } from '../editor/ifcExportPrefs.ts';

type Section = 'export' | 'info' | 'options' | 'abrir' | 'import';

/** Idiomas no seletor do menu Arquivo, com o nome nativo de cada um. */
const LANG_OPTIONS: ReadonlyArray<readonly [Lang, string]> = [
  ['pt', 'Português'],
  ['en', 'English'],
  ['es', 'Español'],
  ['de', 'Deutsch'],
  ['fr', 'Français'],
  ['it', 'Italiano'],
  ['pl', 'Polski'],
];

/** Entrada dos componentes opcionais (OIDN, ffmpeg): só serve ao Render, então some com ele desligado na versão. */
export function LinhaComponentesOpcionais({ go }: { go: (fn: () => void) => void }): ReactElement | null {
  const { t } = useT();
  if (!renderHabilitado()) return null;
  return (
    <div className="fm-row">
      <span>{t('shc_file_optional_components')}</span>
      <button className="btn" onClick={() => go(() => useUi.setState({ dialog: 'optionalComponents', dialogArg: null }))}>
        {t('shc_file_optional_components_open')}
      </button>
    </div>
  );
}

/** Entrada "Renderizar com Blender" no menu Arquivo › Exportar, visível apenas quando o Render está ligado. */
export function CardRenderBlender({ go }: { go: (fn: () => void) => void }): ReactElement | null {
  const { t } = useT();
  if (!renderHabilitado()) return null;
  return (
    <button className="fm-card" onClick={() => go(() => abrirBlenderRender())}>
      <b>{t('render.blender.menuLabel')}</b>
      <span>{t('render.blender.menuHint')}</span>
    </button>
  );
}

/**
 * Menu Arquivo (aba azul da faixa e botão "R" da barra de título): Novo, Abrir, Importar IFC, Salvar, Exportar,
 * Informações e Opções. Abre por cima da área de trabalho, do lado esquerdo; Esc, clique fora ou Fechar voltam ao desenho.
 */
export function FileMenu(): ReactElement | null {
  const open = useUi((s) => s.fileMenu);
  const alvoIA = useUi((s) => s.fileMenuIA);
  const theme = useUi((s) => s.theme);
  const gpu = useUi((s) => s.gpu);
  const { t, lang } = useT();
  const setLang = useI18n((s) => s.setLang);
  const project = useProject();
  const incluirArmadura = useIfcExportPrefs((s) => s.incluirArmadura);
  const [section, setSection] = useState<Section>('export');
  const ifcRef = useRef<HTMLInputElement>(null);
  const hasPluginImporters = useHasPluginImporters();
  const [resumo, setResumo] = useState<(ResumoImportacao & { nome: string }) | null>(null);
  const [erroIfc, setErroIfc] = useState<string | null>(null);
  const temConferencia = useConferenciaIfc((s) => s.grupos.length > 0);
  const secao: Section = alvoIA ? 'options' : section;
  const abrirSecao = (s: Section): void => {
    if (alvoIA) useUi.setState({ fileMenuIA: false });
    setSection(s);
  };
  const close = (): void => useUi.setState({ fileMenu: false, fileMenuIA: false });
  // Recentes = os projetos da pasta, do mais novo para o mais antigo; os 5 primeiros cabem na faixa.
  const biblioteca = useBiblioteca();
  const recentes = (biblioteca?.projetos ?? []).slice(0, 5);
  const abrirRecente = async (pasta: string): Promise<void> => {
    close();
    const r = await editor.abrirDaBiblioteca(pasta);
    if (r.ok) useUi.setState({ tela: 'editor', fileMenu: false });
  };

  useEffect(() => {
    if (open) void carregarBiblioteca();
  }, [open]);

  useEffect(() => {
    if (!open) {
      if (alvoIA) useUi.setState({ fileMenuIA: false });
      return;
    }
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        useUi.setState({ fileMenu: false, fileMenuIA: false });
      }
    };
    document.addEventListener('keydown', key, true);
    return () => document.removeEventListener('keydown', key, true);
  }, [open, alvoIA]);

  useEffect(() => {
    if (open && alvoIA) document.getElementById('opcoes-ia')?.scrollIntoView?.({ block: 'start' });
  }, [open, alvoIA]);

  if (!open) return null;

  const go = (fn: () => void): void => {
    close();
    fn();
  };
  const item = (label: string, onClick: () => void, o: { on?: boolean; arrow?: boolean; title?: string } = {}): ReactElement => (
    <button className={`fm-item${o.on ? ' on' : ''}`} onClick={onClick} title={o.title}>
      {label}
      {o.arrow ? <span>▸</span> : null}
    </button>
  );
  const card = (label: string, hint: string, fn: () => Promise<void>): ReactElement => (
    <button className="fm-card" onClick={() => go(() => void fn())}>
      <b>{label}</b>
      <span>{hint}</span>
    </button>
  );
  const themeName = theme === 'system' ? t('tip_theme_system') : theme === 'light' ? t('tip_theme_light') : t('tip_theme_dark');
  const engine = gpu === 'pending' ? t('tip_starting') : gpu === 'cpu' ? 'CPU' : gpu === 'webgpu' ? 'GPU · WebGPU' : 'GPU · WebGL2';
  // Importar IFC: o arquivo vira um projeto aberto e o menu continua aberto para mostrar o resumo da leitura.
  const importarIfc = async (f: File | undefined): Promise<void> => {
    if (!f) return;
    setResumo(null);
    setErroIfc(null);
    const inicio = performance.now();
    // units-ok: tamanho de arquivo em MB só para o texto da barra de status, não é medida do modelo.
    const mb = f.size / 1048576;
    useUi.setState({
      status: { key: 'shc_ifc_importing_size', args: { size: mb < 1 ? `${Math.max(1, Math.round(f.size / 1024))} KB` : `${Math.round(mb)} MB` } },
      ifcImport: { fase: 'read', fracao: 0, feito: 0, total: f.size },
    });
    try {
      const { name, report } = await importIfcFile(f, {
        onProgress: (p) => useUi.setState({ ifcImport: p }),
      });
      const r = resumoImportacao(report, lang);
      // units-ok: tempo decorrido em segundos só para a mensagem de status, não é medida do modelo.
      const segundos = ((performance.now() - inicio) / 1000).toFixed(1);
      console.info(`IFC importado em ${segundos}s: ${name}`, report);
      useUi.setState({ ifcImport: null, status: { key: 'shc_ifc_imported', args: { s: segundos, name, summary: r.texto } } });
      setResumo({ nome: name, ...r });
    } catch (e) {
      const msg = e instanceof Error ? e.message : t('shc_file_err_unknown');
      console.info('Falha ao importar o IFC', e);
      setErroIfc(msg);
      useUi.setState({ ifcImport: null, status: { key: 'shc_file_import_failed', args: { msg } } });
    }
  };

  return (
    <div className="fm-back" onPointerDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="fm" role="dialog" aria-label={t('shc_file_menu')}>
        <input ref={ifcRef} id="file-ifc" type="file" accept=".ifc" hidden onChange={(e) => { void importarIfc(e.target.files?.[0]); e.target.value = ''; }} />
        <nav className="fm-list">
          {item(t('btn_new'), () => go(() => useUi.setState({ dialog: 'start' })))}
          {item(t('btn_open'), () => abrirSecao('abrir'), { on: secao === 'abrir', arrow: true })}
          {item(t('shc_file_import_ifc'), () => ifcRef.current?.click(), { title: t('shc_file_import_ifc_tip') })}
          {temConferencia && item(t('ifec_menu_abrir'), () => go(() => { reabrirConferenciaIfc(); }), { title: t('ifec_menu_abrir_dica') })}
          {item(t('shc_file_import_cad'), () => go(() => useUi.setState({ dialog: 'importCad' })), { title: t('shc_file_import_cad_tip') })}
          {hasPluginImporters && item(t('supio_menu_import'), () => abrirSecao('import'), { on: secao === 'import', arrow: true })}
          {item(t('btn_save'), () => go(() => void editor.save()), { title: 'Ctrl+S' })}
          {item(t('bib_save_as'), () => go(() => void editor.salvarComo()))}
          {item(t('bib_back_home'), () => go(() => useUi.setState({ tela: 'home' })))}
          <hr />
          {item(t('shc_file_export'), () => abrirSecao('export'), { on: secao === 'export', arrow: true })}
          {item(t('shc_file_project_info'), () => abrirSecao('info'), { on: secao === 'info', arrow: true })}
          <hr />
          {item(t('shc_file_options'), () => abrirSecao('options'), { on: secao === 'options', arrow: true })}
          {item(t('shc_file_close_menu'), close)}
        </nav>
        <div className="fm-pane">
          <PluginImportPreview />
          {resumo && (
            <div className="fm-hint" role="status">
              <p><b>{resumo.nome}</b> — {resumo.texto}</p>
              {resumo.ignorados.length > 0 && <p>{t('shc_file_skipped')}: {resumo.ignorados.join(' · ')}</p>}
              {resumo.avisos.slice(0, 3).map((a, i) => <p key={i}>{a}</p>)}
              {resumo.avisos.length > 3 && <p>{t('shc_file_more_warnings', { n: resumo.avisos.length - 3 })}</p>}
            </div>
          )}
          {erroIfc && <p className="fm-hint" role="status">{t('shc_file_import_failed', { msg: erroIfc })}</p>}
          {secao === 'abrir' && (
            <>
              <h3>{t('bib_open_title')}</h3>
              {recentes.length === 0 ? (
                <p className="fm-hint">{biblioteca ? t('bib_recent_empty') : t('bib_unsupported')}</p>
              ) : (
                <div className="fm-abrir">
                  {recentes.map((p) => (
                    <button key={p.pasta} className="fm-abrir-card" title={p.nome} onClick={() => go(() => void abrirRecente(p.pasta))}>
                      <span className="fm-abrir-thumb">
                        {p.miniatura ? <img src={p.miniatura} alt="" /> : <span className="fm-recent-none" />}
                      </span>
                      <span className="fm-abrir-nome">{p.nome}</span>
                    </button>
                  ))}
                </div>
              )}
              <div className="fm-cards fm-cards-open">
                {card(t('bib_choose_file'), t('bib_open_sub'), async () => {
                  close();
                  document.getElementById('file-open')?.click();
                })}
              </div>
            </>
          )}
          {secao === 'import' && <PluginImportSection />}
          {secao === 'export' && (
            <>
              <h3>{t('shc_file_export')}</h3>
              <div className="fm-cards">
                {card('DXF', t('shc_file_export_hint_dxf'), async () => useUi.setState({ dialog: 'dxfLayers' }))}
                {card('PDF', t('shc_file_export_hint_pdf'), exportPdf)}
                {card(t('shc_file_publish'), t('shc_file_publish_hint'), async () => openPublish())}
                {card('IFC', t('shc_file_export_hint_ifc'), exportIfc)}
                <CardRenderBlender go={go} />
                <PluginExportCards onRun={close} />
              </div>
              <div className="fm-option">
                <Alternar checked={incluirArmadura} onChange={(v) => useIfcExportPrefs.setState({ incluirArmadura: v })}>
                  {t('shc_file_ifc_reinforcement')}
                </Alternar>
              </div>
              {!crsDaLocalizacao(project.localizacao) && (
                <div className="fm-option fm-option-aviso">
                  <span className="fm-hint">{t('shc_file_ifc_no_location')}</span>
                  <Botao onClick={() => go(abrirLocalizacao)}>{t('ui_loc_na_editar_localizacao')}</Botao>
                </div>
              )}
            </>
          )}
          {secao === 'info' && (
            <>
              <h3>{t('shc_file_project_info')}</h3>
              <label className="fm-field">
                {t('shc_file_project_name')}
                <input
                  id="project-name"
                  className="input"
                  value={project.name}
                  onKeyDown={(e) => e.stopPropagation()}
                  onChange={(e) => editor.store.exec({ type: 'setProjectName', name: e.target.value }, t('shc_undo_rename_project'))}
                />
              </label>
              <p className="fm-hint">{t('shc_file_summary_levels', { n: project.levels.length })} · {t('shc_file_summary_elements', { n: Object.keys(project.elements).length })}</p>
            </>
          )}
          {secao === 'options' && (
            <>
              <h3>{t('shc_file_options')}</h3>
              <div className="fm-row">
                <span>{t('shc_file_language')}</span>
                <Lista
                  ariaLabel={t('shc_file_language')}
                  value={lang}
                  onChange={(v) => setLang(v as Lang)}
                  opcoes={LANG_OPTIONS.map(([code, nome]) => ({ valor: code, rotulo: nome }))}
                />
              </div>
              <div className="fm-row">
                <span>{t('tip_theme')}</span>
                <button className="btn" title={`${t('tip_theme')}: ${themeName}`} onClick={() => useUi.setState({ theme: nextTheme(theme) })}>{themeName}</button>
              </div>
              <div className="fm-row">
                <span>{t('shc_file_graphics_engine')}</span>
                <span className="badge">{engine}</span>
              </div>
              <div className="fm-row">
                <span>{t('shc_file_experiments')}</span>
                <button className="btn" onClick={() => go(() => useUi.setState({ dialog: 'experimentos', dialogArg: null }))}>
                  {t('shc_file_geometry_kernel')}
                </button>
              </div>
              <LinhaComponentesOpcionais go={go} />
              <div className="fm-ia" id="opcoes-ia">
                <OpcoesIA />
              </div>
              <div className="fm-row">
                <span>{t('shc_file_about')}</span>
                <button className="btn" onClick={() => go(() => useUi.setState({ dialog: 'about', dialogArg: null }))}>
                  {t('shc_file_about_open')}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
