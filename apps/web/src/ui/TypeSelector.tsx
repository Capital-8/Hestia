import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import { useT } from '../editor/i18n.ts';
import { OPENING_SHAPE_KINDS } from '@hestia/model';
import { SHAPE_LABEL } from './openingShapeLabels.ts';
import { SHAPE_ALL, filterTypeChoices, groupTypeChoices, shapesPresent } from './typeSelectorModel.ts';
import { cartaoDoTipo, criarControleAtraso, type ControleAtraso } from './cartaoTipos.ts';
import { informacoesDoTipo, type LinhaInfo } from './informacoesTipo.ts';
import { TypeDrawing, TypeThumb, type PreviewSubject } from './TypePreview.tsx';
import { useUnits } from './useUnits.ts';

/** Um tipo na lista do seletor: os campos de busca, a família do agrupamento e o que a prévia desenha. */
export interface TypeOption {
  id: string;
  name: string;
  code: string;
  family: string;
  /** Aberturas: forma do vão (atributo filtrável em "Forma do vão" e termo de busca). Ausente nas outras categorias. */
  shape?: string;
  shapeLabel?: string;
  /** Outros nomes aceitos na busca (ver `TypeChoice.busca`). */
  busca?: string;
  subject: PreviewSubject;
}

/** Pedido de cartão: o tipo e o retângulo do item no momento da parada do ponteiro. */
interface CartaoPedido {
  option: TypeOption;
  rect: DOMRect;
}

const CARTAO_LARGURA = 440;
const CARTAO_ALTURA_ESTIMADA = 520;
/** Altura máxima da lista: mais alta que a de antes (430), sem passar da janela em telas pequenas. */
const LISTA_MAX = 560;

/** Posiciona o cartão ao lado do item, virando para a esquerda/cima quando não couber na janela. */
function posicaoDoCartao(rect: DOMRect): { left: number; top: number } {
  const margem = 8;
  if (typeof window === 'undefined') return { left: margem, top: margem };
  const largura = Math.min(CARTAO_LARGURA, window.innerWidth - 2 * margem);
  const altura = Math.min(CARTAO_ALTURA_ESTIMADA, window.innerHeight - 2 * margem);
  let left = rect.right + margem;
  if (left + largura > window.innerWidth - margem) left = Math.max(margem, rect.left - largura - margem);
  let top = rect.top;
  if (top + altura > window.innerHeight - margem) top = Math.max(margem, window.innerHeight - altura - margem);
  return { left, top };
}

/**
 * Cartão do tipo: imagem grande, as vistas da família uma a uma (elevação, planta e corte, geradas pelo mesmo caminho
 * do diálogo Editar tipo), os parâmetros principais e a descrição. Só monta quando o atraso do ponteiro vence; o cache
 * de `cartaoDoTipo` faz a segunda abertura ser imediata.
 */
function CartaoTipoFlutuante({ pedido }: { pedido: CartaoPedido }): ReactElement {
  const { t, lang } = useT();
  const units = useUnits();
  const cartao = useMemo(() => cartaoDoTipo(pedido.option.subject, lang, units), [pedido.option.subject, lang, units]);
  const posicao = posicaoDoCartao(pedido.rect);
  return (
    <div className="rv-card" role="tooltip" aria-label={t('thb_card_aria')} data-tipo={pedido.option.id} style={posicao}>
      <div className="rv-card-head">
        <b>{pedido.option.family}</b>
        <span>{pedido.option.name}</span>
      </div>
      {cartao.vistas.length > 0 ? (
        <>
          <div className="rv-card-main" dangerouslySetInnerHTML={{ __html: cartao.vistas[0]!.svg }} />
          {cartao.vistas.length > 1 && (
            <div className="rv-card-views">
              {cartao.vistas.slice(1).map((vista) => (
                <figure key={vista.id} className="rv-card-view">
                  <div dangerouslySetInnerHTML={{ __html: vista.svg }} />
                  <figcaption>{vista.titulo}</figcaption>
                </figure>
              ))}
            </div>
          )}
        </>
      ) : (
        <div className="rv-card-main"><TypeDrawing subject={pedido.option.subject} /></div>
      )}
      {cartao.linhas.length > 0 && (
        <dl className="rv-card-params">
          {cartao.linhas.map((linha) => (
            <div key={linha.rotulo} style={{ display: 'contents' }}>
              <dt>{linha.rotulo}</dt>
              <dd>{linha.valor}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="rv-card-desc">{cartao.descricao.trim() || t('thb_card_no_desc')}</div>
    </div>
  );
}

interface TypeSelectorProps {
  /** Id do botão do seletor (o mesmo que o `<select>` antigo tinha: testes e atalhos dependem dele). */
  triggerId: string;
  /** Nome acessível do seletor, como "Tipo de parede". */
  label: string;
  /** Rótulo da categoria no filtro, como "Paredes (3)" ou "Colocar Porta". */
  categoryLabel: string;
  options: TypeOption[];
  /** Tipo da seleção; null quando os elementos têm tipos variados. */
  selectedId: string | null;
  /** Favoritos (aberturas): sobem para o grupo "★ Favoritos" no topo da lista. */
  favoriteIds?: readonly string[];
  /** Seletor inteiro desativado (ex.: sem seleção compatível). */
  disabled?: boolean;
  /** Botão "Editar tipo" desativado (ex.: tipos variados). */
  editDisabled?: boolean;
  onSelect: (id: string) => void;
  onEdit: () => void;
}

/**
 * Seletor de tipo da paleta de propriedades (o Type Selector do Revit): botão de dois níveis
 * (família em negrito e tipo embaixo) com miniatura, lista com busca e agrupada por família, e a linha de filtro com
 * a categoria e o "Editar tipo". A lista fecha com Esc, com clique fora ou ao escolher um tipo.
 */
export function TypeSelector({ triggerId, label, categoryLabel, options, selectedId, favoriteIds, disabled, editDisabled, onSelect, onEdit }: TypeSelectorProps): ReactElement {
  const { t, lang } = useT();
  const units = useUnits();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [shape, setShape] = useState(SHAPE_ALL);
  const [menuMax, setMenuMax] = useState(LISTA_MAX);
  const [cartao, setCartao] = useState<CartaoPedido | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const controleRef = useRef<ControleAtraso<CartaoPedido> | null>(null);
  if (controleRef.current === null) controleRef.current = criarControleAtraso((pedido) => setCartao(pedido));
  const selected = selectedId === null ? null : options.find((o) => o.id === selectedId) ?? null;
  // Filtro "Forma do vão" (só aberturas, e só quando a lista tem mais de uma forma).
  const shapes = shapesPresent(options, OPENING_SHAPE_KINDS);
  const groups = groupTypeChoices(filterTypeChoices(options, query, shapes.length ? shape : SHAPE_ALL), favoriteIds);
  // Informações da lista: só campos do tipo (nenhuma imagem); calculadas ao abrir, não no botão fechado.
  const infos = useMemo(() => {
    const mapa = new Map<string, LinhaInfo[]>();
    if (open) for (const option of options) mapa.set(option.id, informacoesDoTipo(option.subject, lang, units));
    return mapa;
  }, [open, options, lang, units]);

  /** Fecha o cartão e desarma o atraso pendente (saída do mouse, Esc, fechar a lista). */
  const esconderCartao = (): void => {
    controleRef.current?.cancelar();
    setCartao(null);
  };

  /** Arma o cartão para depois da parada; qualquer outro item cancela o anterior. */
  const agendarCartao = (option: TypeOption, el: HTMLElement): void => {
    setCartao(null);
    controleRef.current?.agendar({ option, rect: el.getBoundingClientRect() });
  };

  // Clique fora do seletor fecha a lista (o clique dentro, no botão ou na lista, não conta).
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent): void => {
      if (!wrapRef.current?.contains(e.target as Node)) {
        esconderCartao();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  // Esc fecha o cartão mesmo com o foco fora do menu; ao desmontar, o atraso também é cancelado.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      controleRef.current?.cancelar();
      setCartao((atual) => {
        if (atual === null) return null;
        e.preventDefault();
        return null;
      });
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      controleRef.current?.cancelar();
    };
  }, []);

  const close = (focusTrigger: boolean): void => {
    esconderCartao();
    setOpen(false);
    setQuery('');
    setShape(SHAPE_ALL);
    if (focusTrigger) triggerRef.current?.focus();
  };
  const pick = (id: string): void => {
    close(true);
    if (id !== selectedId) onSelect(id);
  };
  // Teclas do menu não chegam aos atalhos globais do editor (o mesmo cuidado do campo de busca da barra de opções).
  const onMenuKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      close(true);
    }
  };

  return (
    <div className="rv-type">
      <div className="rv-stick">
        <div className="rv-tsel-wrap" ref={wrapRef}>
          <button
            id={triggerId}
            ref={triggerRef}
            type="button"
            className="rv-tsel"
            aria-label={label}
            aria-haspopup="listbox"
            aria-expanded={open}
            disabled={disabled}
            onMouseEnter={(e) => {
              if (selected !== null && !disabled) agendarCartao(selected, e.currentTarget);
            }}
            onMouseLeave={esconderCartao}
            onClick={() => {
              // A lista é cortada pela paleta: limita a altura ao espaço que sobra abaixo do botão.
              const room = (wrapRef.current?.closest('aside') ?? document.body).getBoundingClientRect().bottom - (triggerRef.current?.getBoundingClientRect().bottom ?? 0);
              setMenuMax(Math.max(160, Math.min(LISTA_MAX, room - 10)));
              setOpen((o) => !o);
              setQuery('');
            }}
          >
            {selected ? <TypeThumb subject={selected.subject} size="sm" /> : null}
            <span className="two">
              <b>{selected ? selected.family : selectedId === null && options.length ? t('prc_opt_varied') : '—'}</b>
              <span>{selected ? selected.name : ''}</span>
            </span>
            <span className="chev" aria-hidden="true">▼</span>
          </button>
          {open && (
            <div className="rv-menu" style={{ maxHeight: menuMax }} onKeyDown={onMenuKey}>
              <input
                className="search"
                type="text"
                aria-label={t('prc_aria_search_types')}
                placeholder={t('prc_ph_search_types')}
                value={query}
                autoFocus
                onChange={(e) => setQuery(e.target.value)}
              />
              {shapes.length > 0 ? (
                <label className="shapefilt">
                  <span>{t('oc_shape')}</span>
                  <select aria-label={t('oc_shape')} value={shape} onChange={(e) => setShape(e.target.value)}>
                    <option value={SHAPE_ALL}>{t('dsh_filter_all')}</option>
                    {shapes.map((k) => <option key={k} value={k}>{t(SHAPE_LABEL[k as keyof typeof SHAPE_LABEL])}</option>)}
                  </select>
                </label>
              ) : null}
              <div className="list" role="listbox" aria-label={label}>
                {groups.map((g) => (
                  <div key={g.family} role="presentation">
                    <div className="fam" role="presentation">{g.family}</div>
                    {g.items.map((t) => {
                      const linhas = infos.get(t.id) ?? [];
                      return (
                        <button
                          key={t.id}
                          type="button"
                          role="option"
                          aria-selected={t.id === selectedId}
                          className={`opt${t.id === selectedId ? ' on' : ''}`}
                          onMouseEnter={(e) => agendarCartao(t, e.currentTarget)}
                          onMouseLeave={esconderCartao}
                          onClick={() => pick(t.id)}
                        >
                          <TypeThumb subject={t.subject} />
                          <span className="txt">
                            <span className="n">{t.name}</span>
                            {linhas.length > 0 && (
                              <span className="info">
                                {linhas.map((linha) => <span key={linha.rotulo}>{linha.rotulo}: {linha.valor}</span>)}
                              </span>
                            )}
                          </span>
                          <span className="c">{t.code}</span>
                        </button>
                      );
                    })}
                  </div>
                ))}
                {groups.length === 0 && <div className="empty">{t('prc_msg_no_types_found')}</div>}
              </div>
            </div>
          )}
        </div>
        <div className="rv-filter">
          <span className="filt">{categoryLabel}</span>
          <button id={`${triggerId}-edit`} type="button" className="edit" disabled={editDisabled} onClick={onEdit}>✎ {t('edit_type_btn')}</button>
        </div>
      </div>
      {cartao !== null && <CartaoTipoFlutuante pedido={cartao} />}
    </div>
  );
}
