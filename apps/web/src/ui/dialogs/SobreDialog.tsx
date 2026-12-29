import { useEffect, useState, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { notasDaVersao } from '../../editor/atualizacao/auto.ts';
import { carregarPreferencias, salvarAvisarAoAbrir } from '../../editor/atualizacao/preferencias.ts';
import { emTauri, instalarAtualizacao, verificarAtualizacao, type AtualizacaoDisponivel } from '../../editor/atualizacao/ponte.ts';
import { versaoDoApp } from '../../editor/atualizacao/versao.ts';
import { useUi } from '../../editor/state.ts';
import { infoRender, type InfoRender } from '../../debug/perf/gpuInfo.ts';
import { alternarPerf } from '../../debug/perf/index.ts';
import { abrirLinkSobre, URL_LICENCA, urlCodigoFonte } from '../home/ajuda.ts';
import { Alternar, Aviso, Botao, Dica, LinhaCampo, Rodape, Secao } from '../kit/index.ts';
import { Contribuidores } from './Contribuidores.tsx';
import { Dialog } from './Dialog.tsx';
import './kitMigrados.css';

const fechar = (): void => useUi.setState({ dialog: null, dialogArg: null });
const LICENCA_PROGRAMA = 'AGPL-3.0-or-later';

function mensagem(erro: unknown): string {
  return erro instanceof Error ? erro.message : String(erro);
}

/** Aviso de falha ao abrir um link oficial, com o endereço à vista para copiar. */
export function MensagemFalhaLink({ url }: { url: string }): ReactElement {
  const { t } = useT();
  return (
    <Aviso nivel="erro">
      {t('dlm_about_link_failed')} <code className="sobre-url">{url}</code>
    </Aviso>
  );
}

/**
 * Diálogo "Sobre o Hestia": nome, versão em execução (injetada do package.json), notas
 * desta versão e, só no desktop, verificação manual de atualizações. No navegador os
 * controles de atualização ficam escondidos; restam versão e notas.
 *
 * Bloco de renderização (WP-A0): backend de GPU, renderer WebGL e versão do WebKit — o
 * caminho para diagnosticar o 3D no desktop sem barra de endereço — com botão que liga o
 * overlay de desempenho (o mesmo do atalho Ctrl+Shift+P; medição persiste em localStorage).
 */
export function SobreDialog(): ReactElement {
  const { t, lang } = useT();
  const desktop = emTauri();
  const gpuEstado = useUi((s) => s.gpu);
  const versao = versaoDoApp();
  const [avisar, setAvisar] = useState(() => carregarPreferencias().avisarAoAbrir);
  const [verificando, setVerificando] = useState(false);
  const [instalando, setInstalando] = useState(false);
  const [resultado, setResultado] = useState<AtualizacaoDisponivel | null | undefined>(undefined);
  const [erro, setErro] = useState('');
  const [falhaAbertura, setFalhaAbertura] = useState<string | null>(null);
  // WP-A0: diagnóstico de renderização lido uma vez na abertura (backend, WebGL, WebKit) + estado do overlay.
  const [info, setInfo] = useState<InfoRender | null>(null);
  const [perfLigado, setPerfLigado] = useState<boolean | null>(null);
  useEffect(() => { setInfo(infoRender()); }, []);
  const notas = notasDaVersao(versao, lang);

  const verificar = async (): Promise<void> => {
    setVerificando(true);
    setErro('');
    try {
      setResultado(await verificarAtualizacao());
    } catch (e) {
      setErro(t('dlm_about_check_failed', { msg: mensagem(e) }));
    } finally {
      setVerificando(false);
    }
  };

  const atualizar = async (): Promise<void> => {
    setInstalando(true);
    setErro('');
    try {
      await instalarAtualizacao();
    } catch (e) {
      setErro(t('dlm_about_update_failed', { msg: mensagem(e) }));
      setInstalando(false);
    }
  };

  const alternarAviso = (ligado: boolean): void => {
    setAvisar(ligado);
    salvarAvisarAoAbrir(ligado);
  };

  const abrirLink = async (url: string): Promise<void> => {
    setFalhaAbertura(null);
    const r = await abrirLinkSobre(url, versao);
    if (!r.ok) setFalhaAbertura(r.url);
  };

  return (
    <Dialog
      title={t('dlm_about_title')}
      sub="Hestia"
      size="mid"
      onClose={fechar}
      footer={<Rodape onFechar={fechar} />}
    >
      <Dica><b>Hestia</b> · {t('dlm_about_version', { v: versao })}</Dica>
      <div className="sobre-licenca">
        <p>{t('dlm_about_license', { license: LICENCA_PROGRAMA })}</p>
        <p className="km-soft">{t('dlm_about_license_free')}</p>
        <div className="sobre-licenca-links">
          <Botao variante="small" onClick={() => void abrirLink(urlCodigoFonte(versao))}>{t('dlm_about_source')}</Botao>
          <Botao variante="small" onClick={() => void abrirLink(URL_LICENCA)}>{t('dlm_about_view_license')}</Botao>
        </div>
        {falhaAbertura ? <MensagemFalhaLink url={falhaAbertura} /> : null}
      </div>
      <Secao titulo={t('dlm_about_notes')}>
        <p className="km-pre">{notas || t('dlm_about_no_notes')}</p>
      </Secao>
      <Contribuidores abrir={(url) => void abrirLink(url)} />
      {/* WP-A0: estado da renderização (serve no navegador e no desktop, onde não há barra de endereço). */}
      <Secao titulo={t('dlm_about_gpu_title')}>
        <div>{t('dlm_about_gpu_backend')}: {info?.backend ?? (gpuEstado !== 'pending' ? gpuEstado : null) ?? t('dlm_about_gpu_none')}</div>
        <div>{t('dlm_about_gpu_renderer')}: {info?.renderer ?? t('dlm_about_gpu_none')}</div>
        <div>{t('dlm_about_gpu_webkit')}: {info?.webkit ?? t('dlm_about_gpu_none')}</div>
        <div className="sobre-gpu-row">
          <Botao onClick={() => setPerfLigado(alternarPerf())}>{t('dlm_about_diag_btn')}</Botao>
          <span>{t('dlm_about_diag_hint')}</span>
        </div>
        {perfLigado !== null ? <p role="status">{perfLigado ? t('dlm_about_diag_on') : t('dlm_about_diag_off')}</p> : null}
      </Secao>
      {desktop ? (
        <>
          <LinhaCampo rotulo={t('dlm_about_auto')} id="about-avisar">
            <Alternar id="about-avisar" checked={avisar} onChange={alternarAviso} />
          </LinhaCampo>
          <div className="sobre-update-row">
            <Botao onClick={() => void verificar()} disabled={verificando || instalando}>
              {verificando ? t('dlm_about_checking') : t('dlm_about_check')}
            </Botao>
          </div>
          {resultado === null ? <p role="status">{t('dlm_about_up_to_date')}</p> : null}
          {resultado ? (
            <div role="status">
              <p>{t('dlm_about_available', { v: resultado.versao })}</p>
              {resultado.notas ? <p className="km-pre">{resultado.notas}</p> : null}
              <Botao variante="primary" onClick={() => void atualizar()} disabled={instalando}>
                {instalando ? t('dlm_about_updating') : t('dlm_about_update_now')}
              </Botao>
            </div>
          ) : null}
          {erro ? <Aviso nivel="erro">{erro}</Aviso> : null}
        </>
      ) : null}
    </Dialog>
  );
}
