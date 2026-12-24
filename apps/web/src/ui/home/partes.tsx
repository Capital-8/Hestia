import { useEffect, useMemo, useRef, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactElement } from 'react';
import { useT, type Dict, type Lang } from '../../editor/i18n.ts';
import type { ProjetoDaBiblioteca } from '../../editor/biblioteca/tipos.ts';
import { Icon } from '../Icon.tsx';
import { Botao, Lista, Segmentado, vars } from '../kit/index.ts';
import {
  categoriaPlural,
  dataRelativa,
  posicaoMenu,
  proximoItemMenu,
  type CategoriaPlural,
  type OrdemHome,
  type SecaoHome,
  type VistaHome,
} from './modelo.ts';

export const LARGURA_MENU_HOME = 206;
export const ALTURA_MENU_HOME = 262;

type TFunc = (key: keyof Dict, args?: Record<string, string | number>) => string;

/** Texto de contagem com o plural do idioma ativo (`1 projeto`, `2 projetos`, `2 projekty`…). */
export function textoContagem(t: TFunc, base: 'home_count' | 'home_floors' | 'home_sheets', n: number, lang: Lang): string {
  if (base === 'home_count' && n === 0) return t('home_count_none');
  const cat: CategoriaPlural = categoriaPlural(n, lang);
  return t(`${base}_${cat}` as keyof Dict, { n });
}

/** Rótulo "data · pavimentos · pranchas" sem inventar dado ausente. */
export function metaDoProjeto(p: ProjetoDaBiblioteca, lang: Lang, t: TFunc): string {
  const partes: string[] = [];
  const data = dataRelativa(p.modificadoEm, lang);
  if (data) partes.push(data);
  if (p.pavimentos !== undefined) partes.push(textoContagem(t, 'home_floors', p.pavimentos, lang));
  if (p.pranchas !== undefined) partes.push(textoContagem(t, 'home_sheets', p.pranchas, lang));
  return partes.join(' · ');
}

export interface CabecalhoHomeProps {
  titulo: string;
  mostrarBusca: boolean;
  busca: string;
  onBusca: (v: string) => void;
  onAbrirArquivo: () => void;
  onNovoProjeto: () => void;
}

/** Cabeçalho comum das telas: título, busca (quando faz sentido) e as duas ações globais. */
export function CabecalhoHome({ titulo, mostrarBusca, busca, onBusca, onAbrirArquivo, onNovoProjeto }: CabecalhoHomeProps): ReactElement {
  const { t } = useT();
  return (
    <header className="home-head">
      <h1>{titulo}</h1>
      {mostrarBusca ? (
        <input
          className="input home-search"
          type="search"
          value={busca}
          placeholder={t('home_search_placeholder')}
          aria-label={t('home_search_placeholder')}
          onChange={(e) => onBusca(e.target.value)}
        />
      ) : null}
      <Botao onClick={onAbrirArquivo}>{t('bib_open_file')}</Botao>
      <Botao variante="primary" onClick={onNovoProjeto}>
        {t('bib_new_project')}
      </Botao>
    </header>
  );
}

export interface BarraListaHomeProps {
  titulo: string;
  ordem: OrdemHome;
  onOrdem: (o: OrdemHome) => void;
  vista: VistaHome;
  onVista: (v: VistaHome) => void;
}

/** Barra da lista: título, ordenação (data/nome) e alternância cartões/lista. A escolha é gravada por quem chama. */
export function BarraListaHome({ titulo, ordem, onOrdem, vista, onVista }: BarraListaHomeProps): ReactElement {
  const { t } = useT();
  const opcoes = useMemo(
    () => [
      { valor: 'data-desc', rotulo: t('home_sort_date_desc') },
      { valor: 'data-asc', rotulo: t('home_sort_date_asc') },
      { valor: 'nome-asc', rotulo: t('home_sort_name_asc') },
      { valor: 'nome-desc', rotulo: t('home_sort_name_desc') },
    ],
    [t],
  );
  return (
    <div className="home-sec">
      <h2>{titulo}</h2>
      <div className="home-sort">
        <Lista value={ordem} opcoes={opcoes} onChange={(v) => onOrdem(v as OrdemHome)} ariaLabel={t('home_sort_label')} />
      </div>
      <Segmentado
        ariaLabel={t('home_view_label')}
        value={vista}
        onChange={onVista}
        opcoes={[
          { valor: 'grade', icone: 'viewGrid', titulo: t('home_view_grid'), rotulo: '' },
          { valor: 'lista', icone: 'viewList', titulo: t('home_view_list'), rotulo: '' },
        ]}
      />
    </div>
  );
}

/** Moldura da miniatura: imagem validada quando existe, ícone neutro quando o projeto ainda não tem. */
export function ThumbProjeto({ p, mime = false }: { p: ProjetoDaBiblioteca; mime?: boolean }): ReactElement {
  const { t } = useT();
  if (p.miniatura) {
    return mime ? (
      <span className="home-mini">
        <img src={p.miniatura} alt="" loading="lazy" />
      </span>
    ) : (
      <span className="home-thumb">
        <img src={p.miniatura} alt="" loading="lazy" />
      </span>
    );
  }
  return mime ? (
    <span className="home-mini home-thumb-vazio" aria-label={t('bib_card_missing')}>
      <Icon name="image" size={18} />
    </span>
  ) : (
    <span className="home-thumb home-thumb-vazio">
      <Icon name="image" size={30} />
    </span>
  );
}

export type AcaoMenuProjeto = 'abrir' | 'fixar' | 'renomear' | 'duplicar' | 'mostrar' | 'lixeira';

export interface MenuProjetoProps {
  projeto: ProjetoDaBiblioteca;
  x: number;
  y: number;
  gatilho: HTMLElement | null;
  podeMostrarNaPasta: boolean;
  onFechar: () => void;
  onAcao: (acao: AcaoMenuProjeto) => void;
}

/** Menu de ações do projeto: abre por botão ou botão direito, navega com setas/Home/End e fecha com Esc/Tab. */
export function MenuProjeto({ projeto, x, y, gatilho, podeMostrarNaPasta, onFechar, onAcao }: MenuProjetoProps): ReactElement {
  const { t } = useT();
  const ref = useRef<HTMLDivElement>(null);
  const fecharRef = useRef(onFechar);
  fecharRef.current = onFechar;
  const pos = useMemo(() => {
    if (typeof window === 'undefined') return { x, y };
    return posicaoMenu(x, y, LARGURA_MENU_HOME, ALTURA_MENU_HOME, window.innerWidth, window.innerHeight);
  }, [x, y]);

  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    const fora = (e: PointerEvent): void => {
      const alvo = e.target;
      if (ref.current && alvo instanceof Node && !ref.current.contains(alvo)) fecharRef.current();
    };
    document.addEventListener('pointerdown', fora, true);
    return () => document.removeEventListener('pointerdown', fora, true);
  }, []);

  useEffect(() => {
    const g = gatilho;
    return () => {
      if (g && document.contains(g)) g.focus();
    };
  }, [gatilho]);

  const aoTeclar = (e: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onFechar();
      return;
    }
    if (e.key === 'Tab') {
      onFechar();
      return;
    }
    const itens = ref.current ? [...ref.current.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')] : [];
    const atual = itens.indexOf(document.activeElement as HTMLButtonElement);
    const prox = proximoItemMenu(atual, itens.length, e.key);
    if (prox !== null) {
      e.preventDefault();
      itens[prox]?.focus();
    }
  };

  const item = (acao: AcaoMenuProjeto, rotulo: string, perigo = false): ReactElement => (
    <button
      key={acao}
      type="button"
      role="menuitem"
      tabIndex={-1}
      className={`home-menu-item${perigo ? ' home-menu-perigo' : ''}`}
      onClick={() => onAcao(acao)}
    >
      {rotulo}
    </button>
  );

  return (
    <div
      ref={ref}
      className="home-menu"
      role="menu"
      aria-label={t('home_menu_actions')}
      style={vars({ '--menu-x': `${pos.x}px`, '--menu-y': `${pos.y}px` })}
      onKeyDown={aoTeclar}
    >
      {item('abrir', t('home_menu_open'))}
      {item('fixar', projeto.fixado === true ? t('home_menu_unpin') : t('home_menu_pin'))}
      {item('renomear', t('home_menu_rename'))}
      {item('duplicar', t('home_menu_duplicate'))}
      {podeMostrarNaPasta ? item('mostrar', t('home_menu_show_folder')) : null}
      <hr />
      {item('lixeira', t('home_menu_move_trash'), true)}
    </div>
  );
}

function abrirMenuPeloBotao(
  e: ReactMouseEvent<HTMLButtonElement>,
  p: ProjetoDaBiblioteca,
  onMenu: (p: ProjetoDaBiblioteca, x: number, y: number, gatilho: HTMLElement) => void,
): void {
  e.stopPropagation();
  const r = e.currentTarget.getBoundingClientRect();
  onMenu(p, r.right - LARGURA_MENU_HOME, r.bottom + 4, e.currentTarget);
}

function menuPeloCliqueDireito(
  e: ReactMouseEvent<HTMLElement>,
  p: ProjetoDaBiblioteca,
  onMenu: (p: ProjetoDaBiblioteca, x: number, y: number, gatilho: HTMLElement | null) => void,
): void {
  e.preventDefault();
  const gatilho = e.currentTarget.querySelector<HTMLButtonElement>('.home-card-menu, .home-row-menu');
  onMenu(p, e.clientX, e.clientY, gatilho);
}

export interface ListaProjetosProps {
  projetos: readonly ProjetoDaBiblioteca[];
  lang: Lang;
  vista: VistaHome;
  menuAbertoPasta: string | null;
  onAbrir: (p: ProjetoDaBiblioteca) => void;
  onMenu: (p: ProjetoDaBiblioteca, x: number, y: number, gatilho: HTMLElement | null) => void;
}

/** Cartões ou tabela, conforme a escolha lembrada. */
export function ListaProjetos({ projetos, lang, vista, menuAbertoPasta, onAbrir, onMenu }: ListaProjetosProps): ReactElement {
  const { t } = useT();
  if (vista === 'lista') {
    return (
      <table className="home-table">
        <thead>
          <tr>
            <th aria-label={t('bib_card_missing')} />
            <th>{t('home_new_name')}</th>
            <th>{t('home_new_client')}</th>
            <th>{t('home_saved')}</th>
            <th className="home-num">{t('home_new_floors')}</th>
            <th className="home-num">{t('home_learn_sheets_title')}</th>
            <th aria-label={t('home_menu_actions')} />
          </tr>
        </thead>
        <tbody>
          {projetos.map((p) => {
            const data = dataRelativa(p.modificadoEm, lang);
            const aberto = menuAbertoPasta === p.pasta;
            return (
              <tr key={p.pasta} className={aberto ? 'home-row-aberta' : undefined} onContextMenu={(e) => menuPeloCliqueDireito(e, p, onMenu)}>
                <td>
                  <ThumbProjeto p={p} mime />
                </td>
                <td>
                  <div className="home-row-name">
                    <button type="button" className="home-row-open" onClick={() => onAbrir(p)} title={t('bib_card_open')}>
                      <b>{p.nome}</b>
                    </button>
                    {p.fixado === true ? (
                      <span className="home-row-pin" role="img" aria-label={t('home_pinned')}>
                        <Icon name="starFilled" size={12} />
                      </span>
                    ) : null}
                  </div>
                </td>
                <td>{p.cliente ?? ''}</td>
                <td>{data ?? ''}</td>
                <td className="home-num">{p.pavimentos ?? ''}</td>
                <td className="home-num">{p.pranchas ?? ''}</td>
                <td className="home-num">
                  <button
                    type="button"
                    className="home-card-menu home-row-menu"
                    aria-label={`${t('home_menu_actions')}: ${p.nome}`}
                    aria-haspopup="menu"
                    aria-expanded={aberto}
                    onClick={(e) => abrirMenuPeloBotao(e, p, onMenu)}
                  >
                    ⋯
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    );
  }
  return (
    <ul className="home-grid">
      {projetos.map((p) => {
        const meta = metaDoProjeto(p, lang, t);
        const aberto = menuAbertoPasta === p.pasta;
        return (
          <li key={p.pasta}>
            <article className="home-card" onContextMenu={(e) => menuPeloCliqueDireito(e, p, onMenu)}>
              <button type="button" className="home-card-open" onClick={() => onAbrir(p)} title={t('bib_card_open')}>
                <ThumbProjeto p={p} />
                <span className="home-card-tx">
                  <b>{p.nome}</b>
                  {p.cliente ? <span className="home-card-cliente">{p.cliente}</span> : null}
                  {meta ? <span className="home-card-meta">{meta}</span> : null}
                </span>
              </button>
              {p.fixado === true ? (
                <span className="home-pin" role="img" aria-label={t('home_pinned')} title={t('home_pinned')}>
                  <Icon name="starFilled" size={14} />
                </span>
              ) : null}
              <button
                type="button"
                className="home-card-menu"
                aria-label={`${t('home_menu_actions')}: ${p.nome}`}
                aria-haspopup="menu"
                aria-expanded={aberto}
                onClick={(e) => abrirMenuPeloBotao(e, p, onMenu)}
              >
                ⋯
              </button>
            </article>
          </li>
        );
      })}
    </ul>
  );
}

export interface NavHomeProps {
  secao: SecaoHome;
  collabAtivo: boolean;
  raiz: string | null;
  temBiblioteca: boolean;
  onNavegar: (s: SecaoHome) => void;
  onCompartilhar: () => void;
  onTrocarPasta: () => void;
  onEsquecerPasta: () => void;
}

/** Menu lateral: Início, Projetos, Compartilhados (se ligado) e Aprender; pasta no rodapé. */
export function NavHome({
  secao,
  collabAtivo,
  raiz,
  temBiblioteca,
  onNavegar,
  onCompartilhar,
  onTrocarPasta,
  onEsquecerPasta,
}: NavHomeProps): ReactElement {
  const { t } = useT();
  const item = (id: SecaoHome, rotulo: string, icone: string): ReactElement => (
    <button type="button" className={`home-nav-item${secao === id ? ' on' : ''}`} aria-current={secao === id ? 'page' : undefined} onClick={() => onNavegar(id)}>
      <Icon name={icone} size={16} />
      <span>{rotulo}</span>
    </button>
  );
  return (
    <nav className="home-nav" aria-label={t('home_nav_label')}>
      <div className="home-brand" aria-label="Hestia">
        <i aria-hidden="true">H</i>
        <span>Hestia</span>
      </div>
      <div className="home-nav-list">
        {item('inicio', t('home_nav_home'), 'home')}
        {item('projetos', t('bib_home_title'), 'folder')}
        {collabAtivo ? (
          <button type="button" className="home-nav-item" aria-haspopup="dialog" onClick={onCompartilhar}>
            <Icon name="people" size={16} />
            <span>{t('home_nav_shared')}</span>
          </button>
        ) : null}
        {item('aprender', t('home_nav_learn'), 'book')}
      </div>
      <div className="home-foot">
        <span className="home-foot-label">{t('bib_folder')}</span>
        <b className="home-foot-path" title={raiz ?? undefined}>
          {raiz ?? t('bib_folder_none')}
        </b>
        {temBiblioteca && raiz ? (
          <div className="home-foot-acoes">
            <Botao variante="small" onClick={onTrocarPasta}>
              {t('home_change_folder_short')}
            </Botao>
            <Botao variante="small" onClick={onEsquecerPasta}>
              {t('home_forget_folder_short')}
            </Botao>
          </div>
        ) : null}
      </div>
    </nav>
  );
}
