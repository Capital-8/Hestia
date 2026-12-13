import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { ACABAMENTOS_MOVEIS, MATERIAIS_PACOTE_MOVEIS, listarMateriaisNaCena, normalizarMaterial, type Material } from '@hestia/model';
import { SeletorMateriais } from './materiais/SeletorMateriais.tsx';
import { useProject } from '../editor/controller.ts';
import { combinarMateriaisComPacote } from '../editor/garantirMateriaisPacote.ts';
import { useT } from '../editor/i18n.ts';
import { nomeDoAcabamento, tm } from './moveisTextos.ts';
import './acabamentoSelect.css';

interface Props {
  id: string;
  /** Rótulo acessível (o mesmo texto da linha). */
  rotulo: string;
  /** Acabamento atual: `''` é o padrão do móvel. */
  valor: string;
  /** Os móveis selecionados têm valores diferentes. */
  misto: boolean;
  onEscolher: (acabamentoId: string) => void;
}

interface Item {
  id: string;
  nome: string;
  cor: string | null;
}

/**
 * Seletor de acabamento em lista própria (portal): botão + `role=listbox`. Fica aberto até a pessoa escolher, apertar Esc ou
 * clicar fora, mesmo que o painel re-renderize ou o foco saia do botão (a lista nativa fechava a cada re-render).
 * Teclado: setas, Home/End, Enter/Espaço escolhem, Esc fecha sem alterar, Tab fecha.
 */
export function AcabamentoSelect({ id, rotulo, valor, misto, onEscolher }: Props): ReactElement {
  const { lang } = useT();
  const materiais = useProject().materials;
  // Lista derivada do pacote PBR + catálogo de acabamentos no idioma ativo.
  const itens = useMemo<Item[]>(() => {
    const mapa = combinarMateriaisComPacote(materiais, lang);
    const pbr: Item[] = [];
    for (const matId of MATERIAIS_PACOTE_MOVEIS) {
      const m = mapa[matId];
      if (m) pbr.push({ id: m.id, nome: m.name, cor: m.color });
    }
    return [
      { id: '', nome: tm('mov_padrao_movel'), cor: null },
      ...pbr,
      ...ACABAMENTOS_MOVEIS.map((a) => ({ id: a.id, nome: nomeDoAcabamento(a.id, a.nome), cor: a.cor })),
    ];
  }, [lang, materiais]);
  const [aberto, setAberto] = useState(false);
    const [pos, setPos] = useState<CSSProperties>({});
  const botao = useRef<HTMLButtonElement>(null);
  const lista = useRef<HTMLDivElement>(null);
  const atual = misto ? null : itens.find((i) => i.id === valor) ?? null;

  const abrir = (): void => {
    const r = botao.current?.getBoundingClientRect();
    if (!r) return;
    const abaixo = window.innerHeight - r.bottom - 8;
    const sobe = abaixo < 180 && r.top > abaixo;
    const altura = Math.max(120, Math.min(320, sobe ? r.top - 8 : abaixo));
    setPos({ left: r.left, width: Math.max(r.width, 200), maxHeight: altura, ...(sobe ? { bottom: window.innerHeight - r.top + 2 } : { top: r.bottom + 2 }) });
    setAberto(true);
  };
  const fechar = useCallback((devolveFoco: boolean): void => {
    setAberto(false);
    if (devolveFoco) botao.current?.focus();
  }, []);
  const escolher = (i: number): void => {
    const item = itens[i];
    if (item === undefined) return;
    fechar(true);
    if (misto || item.id !== valor) onEscolher(item.id);
  };

  // Fecha ao clicar fora, ao rolar fora da lista ou ao redimensionar; a perda de foco NÃO fecha.
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: PointerEvent): void => {
      const alvo = e.target as Node | null;
      if (lista.current?.contains(alvo) || botao.current?.contains(alvo)) return;
      fechar(false);
    };
    const rolou = (e: Event): void => { if (!lista.current?.contains(e.target as Node | null)) fechar(false); };
    const fim = (): void => fechar(false);
    window.addEventListener('pointerdown', fora, true);
    window.addEventListener('scroll', rolou, true);
    window.addEventListener('resize', fim);
    return () => {
      window.removeEventListener('pointerdown', fora, true);
      window.removeEventListener('scroll', rolou, true);
      window.removeEventListener('resize', fim);
    };
  }, [aberto, fechar]);

  // Esc fecha sem alterar (a escolha em si é do seletor único de materiais).
  useEffect(() => {
    if (!aberto) return;
    const tecla = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fechar(true); }
    };
    window.addEventListener('keydown', tecla, true);
    return () => window.removeEventListener('keydown', tecla, true);
  }, [aberto, fechar]);

  const projeto = useProject();
  const usados = useMemo(() => new Set(listarMateriaisNaCena(projeto).map((u) => u.materialId)), [projeto]);
  const materiaisSeletor = useMemo<Material[]>(
    () =>
      itens
        .filter((i) => i.id !== '')
        .map((i) => materiais[i.id] ?? normalizarMaterial({ id: i.id, name: i.nome, color: i.cor ?? '#c8ccd0', hatch: 'none', gloss: 0.3, opacity: 1, cost: 0, unit: 'm2' })),
    [itens, materiais],
  );

  const idLista = `${id}-lista`;
  return (
    <>
      <button
        ref={botao}
        id={id}
        type="button"
        className="select acab-sel-btn"
        aria-label={rotulo}
        aria-haspopup="listbox"
        aria-expanded={aberto}
        aria-controls={aberto ? idLista : undefined}
        onClick={() => (aberto ? fechar(false) : abrir())}
        onKeyDown={(e) => {
          if (!aberto && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); abrir(); }
        }}
      >
        <span className="acab-sel-amostra" style={atual?.cor ? { background: atual.cor } : undefined} aria-hidden="true" />
        <span className="acab-sel-nome">{misto ? tm('mov_variados') : atual?.nome ?? valor}</span>
        <span className="acab-sel-seta" aria-hidden="true">▾</span>
      </button>
      {aberto && createPortal(
        <div ref={lista} id={idLista} className="acab-sel-lista" role="group" aria-label={rotulo} style={pos} onPointerDown={(e) => e.stopPropagation()}>
          <button type="button" className="btn small acab-sel-padrao" onClick={() => escolher(0)}>{tm('mov_padrao_movel')}</button>
          <SeletorMateriais
            materiais={materiaisSeletor}
            usados={usados}
            atual={misto ? undefined : valor}
            compacto
            altura={260}
            onEscolher={(m) => { fechar(true); if (misto || m.id !== valor) onEscolher(m.id); }}
          />
        </div>,
        document.body,
      )}
    </>
  );
}
