import { useState, type ReactNode, type ReactElement } from 'react';
import { useT, type Lang } from '../../editor/i18n.ts';
import type { ProjetoDaBiblioteca } from '../../editor/biblioteca/tipos.ts';
import { Icon } from '../Icon.tsx';
import { Aviso, Botao, Vazio } from '../kit/index.ts';
import { dataRelativa, filtrarProjetos, projetoMaisRecente, type OrdemHome, type VistaHome } from './modelo.ts';
import { BarraListaHome, CabecalhoHome, ListaProjetos, textoContagem } from './partes.tsx';

export interface EspiaoAcoes {
  onAbrir: (p: ProjetoDaBiblioteca, view3d?: boolean) => void;
  onMenu: (p: ProjetoDaBiblioteca, x: number, y: number, gatilho: HTMLElement | null) => void;
}

export interface AvisosHomeProps {
  temBiblioteca: boolean;
  precisaPermissao: boolean;
  erro: string | null;
  status: string | null;
  carregando: boolean;
  arquivoCarregando: boolean;
  temAvisoLixeira: boolean;
  temNaoSalvo: boolean;
  mostrarRecuperar: boolean;
  onLiberar: () => void;
  onDesfazerLixeira: () => void;
  onContinuar: () => void;
}

/** Avisos da tela de projetos: pasta indisponível, permissão, erro/status, carregamento, lixeira com desfazer e recuperação. */
export function AvisosHome({
  temBiblioteca,
  precisaPermissao,
  erro,
  status,
  carregando,
  arquivoCarregando,
  temAvisoLixeira,
  temNaoSalvo,
  mostrarRecuperar,
  onLiberar,
  onDesfazerLixeira,
  onContinuar,
}: AvisosHomeProps): ReactElement {
  const { t } = useT();
  return (
    <div className="home-avisos">
      {!temBiblioteca ? <Aviso nivel="aviso">{t('bib_unsupported')}</Aviso> : null}
      {precisaPermissao ? (
        <Aviso nivel="aviso">
          <span>{t('bib_permission')}</span>
          <Botao variante="small" onClick={onLiberar}>
            {t('bib_allow')}
          </Botao>
        </Aviso>
      ) : null}
      {erro ? <Aviso nivel="erro">{erro}</Aviso> : null}
      {status ? <Aviso nivel="info">{status}</Aviso> : null}
      {carregando ? <p className="home-note">{t('bib_loading')}</p> : null}
      {arquivoCarregando ? <p className="home-note">{t('home_opening_file')}</p> : null}
      {temAvisoLixeira ? (
        <Aviso nivel="info">
          <span>{t('home_trash_done')}</span>
          <Botao variante="small" onClick={onDesfazerLixeira}>
            {t('home_trash_undo')}
          </Botao>
        </Aviso>
      ) : null}
      {mostrarRecuperar && temNaoSalvo ? (
        <button type="button" className="home-recover" onClick={onContinuar}>
          <b>{t('bib_recover_autosave')}</b>
          <span>{t('bib_recover_hint')}</span>
        </button>
      ) : null}
    </div>
  );
}

export interface TelaInicioProps extends EspiaoAcoes {
  lang: Lang;
  projetos: readonly ProjetoDaBiblioteca[];
  busca: string;
  vista: VistaHome;
  ordem: OrdemHome;
  menuAbertoPasta: string | null;
  onBusca: (v: string) => void;
  onVista: (v: VistaHome) => void;
  onOrdem: (o: OrdemHome) => void;
  onAbrirArquivo: () => void;
  onNovoProjeto: () => void;
  avisos?: ReactNode;
}

function CardContinuar({ p, lang, onAbrir }: { p: ProjetoDaBiblioteca; lang: Lang; onAbrir: (p: ProjetoDaBiblioteca, view3d?: boolean) => void }): ReactElement {
  const { t } = useT();
  const data = dataRelativa(p.modificadoEm, lang);
  const conteudo = [
    p.pavimentos !== undefined ? textoContagem(t, 'home_floors', p.pavimentos, lang) : null,
    p.pranchas !== undefined ? textoContagem(t, 'home_sheets', p.pranchas, lang) : null,
  ].filter((x): x is string => x !== null);
  return (
    <section className="home-continue" aria-label={t('home_continue_kicker')}>
      {p.miniatura ? (
        <img className="home-continue-img" src={p.miniatura} alt="" />
      ) : (
        <span className="home-continue-img home-continue-vazio">
          <Icon name="home" size={48} />
        </span>
      )}
      <div className="home-continue-info">
        <small>{t('home_continue_kicker')}</small>
        <strong>{p.nome}</strong>
        {p.cliente ? <span className="home-continue-cliente">{p.cliente}</span> : null}
        <dl>
          {data ? (
            <>
              <dt>{t('home_saved')}</dt>
              <dd>{data}</dd>
            </>
          ) : null}
          {p.ultimaVista ? (
            <>
              <dt>{t('home_last_view')}</dt>
              <dd>{p.ultimaVista}</dd>
            </>
          ) : null}
          {conteudo.length > 0 ? (
            <>
              <dt>{t('home_content')}</dt>
              <dd>{conteudo.join(', ')}</dd>
            </>
          ) : null}
        </dl>
        <div className="home-continue-ac">
          <Botao variante="primary" onClick={() => onAbrir(p)}>
            {t('home_open_project')}
          </Botao>
          <Botao onClick={() => onAbrir(p, true)}>{t('home_open_in_3d')}</Botao>
        </div>
      </div>
    </section>
  );
}

/** Início: continuar de onde parou + recentes (fixados primeiro), com busca e escolha de cartões/lista. */
export function TelaInicio({
  lang,
  projetos,
  busca,
  vista,
  ordem,
  menuAbertoPasta,
  onBusca,
  onVista,
  onOrdem,
  onAbrir,
  onMenu,
  onAbrirArquivo,
  onNovoProjeto,
  avisos,
}: TelaInicioProps): ReactElement {
  const { t } = useT();
  const destaque = projetoMaisRecente(projetos);
  const recentes = filtrarProjetos(projetos.filter((p) => p.pasta !== destaque?.pasta), busca);
  const termo = busca.trim();
  return (
    <>
      <CabecalhoHome
        titulo={t('home_title_home')}
        mostrarBusca
        busca={busca}
        onBusca={onBusca}
        onAbrirArquivo={onAbrirArquivo}
        onNovoProjeto={onNovoProjeto}
      />
      {avisos}
      {destaque ? <CardContinuar p={destaque} lang={lang} onAbrir={onAbrir} /> : null}
      <BarraListaHome titulo={t('home_recent')} ordem={ordem} onOrdem={onOrdem} vista={vista} onVista={onVista} />
      {projetos.length === 0 ? (
        <Vazio acao={<Botao onClick={onNovoProjeto}>{t('bib_new_project')}</Botao>}>
          {t('bib_empty')} {t('bib_empty_hint')}
        </Vazio>
      ) : recentes.length === 0 && termo ? (
        <Vazio>{t('home_search_none')}</Vazio>
      ) : (
        <ListaProjetos
          projetos={recentes}
          lang={lang}
          vista={vista}
          menuAbertoPasta={menuAbertoPasta}
          onAbrir={onAbrir}
          onMenu={onMenu}
        />
      )}
    </>
  );
}

export interface TelaProjetosProps extends EspiaoAcoes {
  lang: Lang;
  /** Já filtrados/ordenados pela tela (a escolha de busca/ordem fica nela). */
  projetos: readonly ProjetoDaBiblioteca[];
  total: number;
  busca: string;
  vista: VistaHome;
  ordem: OrdemHome;
  menuAbertoPasta: string | null;
  onBusca: (v: string) => void;
  onVista: (v: VistaHome) => void;
  onOrdem: (o: OrdemHome) => void;
  onAbrirArquivo: () => void;
  onNovoProjeto: () => void;
  avisos?: ReactNode;
}

/** Projetos: todos os projetos em cartões ou tabela, com busca por nome/cliente e ordenação lembrada. */
export function TelaProjetos({
  lang,
  projetos,
  total,
  busca,
  vista,
  ordem,
  menuAbertoPasta,
  onBusca,
  onVista,
  onOrdem,
  onAbrir,
  onMenu,
  onAbrirArquivo,
  onNovoProjeto,
  avisos,
}: TelaProjetosProps): ReactElement {
  const { t } = useT();
  const termo = busca.trim();
  return (
    <>
      <CabecalhoHome
        titulo={t('bib_home_title')}
        mostrarBusca
        busca={busca}
        onBusca={onBusca}
        onAbrirArquivo={onAbrirArquivo}
        onNovoProjeto={onNovoProjeto}
      />
      {avisos}
      <BarraListaHome
        titulo={textoContagem(t, 'home_count', total, lang)}
        ordem={ordem}
        onOrdem={onOrdem}
        vista={vista}
        onVista={onVista}
      />
      {total === 0 ? (
        <Vazio acao={<Botao onClick={onNovoProjeto}>{t('bib_new_project')}</Botao>}>
          {t('bib_empty')} {t('bib_empty_hint')}
        </Vazio>
      ) : projetos.length === 0 && termo ? (
        <Vazio>{t('home_search_none')}</Vazio>
      ) : (
        <ListaProjetos
          projetos={projetos}
          lang={lang}
          vista={vista}
          menuAbertoPasta={menuAbertoPasta}
          onAbrir={(p) => onAbrir(p)}
          onMenu={onMenu}
        />
      )}
    </>
  );
}

export interface TelaAprenderProps {
  onAbrirArquivo: () => void;
  onNovoProjeto: () => void;
  avisos?: ReactNode;
}

/** Aprender: guia curto dentro do programa, só com o que existe de verdade e sem links externos. */
export function TelaAprender({ onAbrirArquivo, onNovoProjeto, avisos }: TelaAprenderProps): ReactElement {
  const { t } = useT();
  const topicos: ReadonlyArray<readonly [string, string, string]> = [
    ['wall', t('home_learn_walls_title'), t('home_learn_walls_body')],
    ['door', t('home_learn_openings_title'), t('home_learn_openings_body')],
    ['plan', t('home_learn_views_title'), t('home_learn_views_body')],
    ['sheet', t('home_learn_sheets_title'), t('home_learn_sheets_body')],
  ];
  return (
    <>
      <CabecalhoHome
        titulo={t('home_nav_learn')}
        mostrarBusca={false}
        busca=""
        onBusca={() => undefined}
        onAbrirArquivo={onAbrirArquivo}
        onNovoProjeto={onNovoProjeto}
      />
      {avisos}
      <p className="home-lead">{t('home_learn_lead')}</p>
      <div className="home-guide">
        {topicos.map(([icone, titulo, corpo]) => (
          <section key={titulo} className="home-guide-card">
            <span className="home-guide-icone" aria-hidden="true">
              <Icon name={icone} size={26} />
            </span>
            <div>
              <h2>{titulo}</h2>
              <p>{corpo}</p>
            </div>
          </section>
        ))}
      </div>
    </>
  );
}

/** Imagem que o programa já traz da casa-exemplo (cópia otimizada do render do próprio modelo). */
export const CASA_EXEMPLO_IMAGEM = '/casa-exemplo.jpg';

/**
 * Área da imagem da casa-exemplo: enquanto carrega ou se falhar fica o estado neutro com ícone, nunca um quadro vazio.
 * Quando a imagem carrega, ela cobre o estado neutro.
 */
function ArteCasaExemplo({ src }: { src: string | null }): ReactElement {
  const { t } = useT();
  const [estado, setEstado] = useState<'carregando' | 'ok' | 'erro'>(src ? 'carregando' : 'erro');
  const neutro = estado !== 'ok';
  return (
    <div className={`home-example-art${neutro ? ' home-example-art-neutro' : ''}`} data-estado={estado}>
      {neutro ? (
        <span className="home-example-art-icone" role="img" aria-label={t('home_example_title')}>
          <Icon name="home" size={72} />
        </span>
      ) : null}
      {src && estado !== 'erro' ? (
        <img className="home-example-img" src={src} alt="" onLoad={() => setEstado('ok')} onError={() => setEstado('erro')} />
      ) : null}
    </div>
  );
}

export interface TelaPrimeiroUsoProps {
  temBiblioteca: boolean;
  raiz: string | null;
  onEscolherPasta: () => void;
  onNovoProjeto: () => void;
  onAbrirArquivo: () => void;
  onAprender: () => void;
  onAbrirCasaExemplo: () => void;
  casaCarregando: boolean;
  erroCasaExemplo: string | null;
  /** Imagem opcional da casa-exemplo; sem ela (ou se falhar) a área fica no estado neutro com ícone. */
  casaExemploImagem?: string | null;
  avisos?: ReactNode;
}

/** Primeiro uso: passos para começar e a casa-exemplo que abre sempre como cópia independente. */
export function TelaPrimeiroUso({
  temBiblioteca,
  raiz,
  onEscolherPasta,
  onNovoProjeto,
  onAbrirArquivo,
  onAprender,
  onAbrirCasaExemplo,
  casaCarregando,
  erroCasaExemplo,
  casaExemploImagem = CASA_EXEMPLO_IMAGEM,
  avisos,
}: TelaPrimeiroUsoProps): ReactElement {
  const { t } = useT();
  const passos: ReadonlyArray<{ icone: string; titulo: string; desc: string; acao: string; onClick: () => void; disabled?: boolean }> = [
    {
      icone: 'folder',
      titulo: t('home_welcome_step_folder_title'),
      desc: t('home_welcome_step_folder_desc'),
      acao: raiz ? t('home_change_folder_short') : t('home_welcome_choose'),
      onClick: onEscolherPasta,
      disabled: !temBiblioteca,
    },
    {
      icone: 'plus',
      titulo: t('home_welcome_step_create_title'),
      desc: t('home_welcome_step_create_desc'),
      acao: t('home_welcome_create'),
      onClick: onNovoProjeto,
    },
    {
      icone: 'home',
      titulo: t('home_welcome_step_open_title'),
      desc: t('home_welcome_step_open_desc'),
      acao: t('home_welcome_open'),
      onClick: onAbrirArquivo,
    },
    {
      icone: 'book',
      titulo: t('home_welcome_step_learn_title'),
      desc: t('home_welcome_step_learn_desc'),
      acao: t('home_welcome_guide'),
      onClick: onAprender,
    },
  ];
  return (
    <>
      <CabecalhoHome
        titulo={t('home_title_welcome')}
        mostrarBusca={false}
        busca=""
        onBusca={() => undefined}
        onAbrirArquivo={onAbrirArquivo}
        onNovoProjeto={onNovoProjeto}
      />
      {avisos}
      <p className="home-lead">{t('home_welcome_lead')}</p>
      <div className="home-welcome">
        <ol className="home-steps">
          {passos.map((p) => (
            <li key={p.titulo} className="home-step">
              <span className="home-step-icone" aria-hidden="true">
                <Icon name={p.icone} size={22} />
              </span>
              <div className="home-step-tx">
                <b>{p.titulo}</b>
                <p>{p.desc}</p>
              </div>
              <Botao onClick={p.onClick} disabled={p.disabled}>
                {p.acao}
              </Botao>
            </li>
          ))}
        </ol>
        <section className="home-example" aria-label={t('home_example_title')}>
          <ArteCasaExemplo src={casaExemploImagem} />
          <div className="home-example-tx">
            <b>{t('home_example_title')}</b>
            <p>{t('home_example_desc')}</p>
            {erroCasaExemplo ? <Aviso nivel="erro">{erroCasaExemplo}</Aviso> : null}
            <Botao variante="primary" onClick={onAbrirCasaExemplo} disabled={casaCarregando}>
              {casaCarregando ? t('home_example_loading') : t('home_example_open')}
            </Botao>
          </div>
        </section>
      </div>
    </>
  );
}
