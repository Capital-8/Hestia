import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';
import { chegadaDoQuadro, numeracaoDosCircuitos, type Component, type Project } from '@hestia/model';
import { useT } from '../../editor/i18n.ts';
import { Botao } from '../kit/index.ts';
import { corDoFio } from './cores.ts';
import { Barras, Chegada, ModuloDesenho, Rotulos, Saidas, Trilhos } from './EsquemaPecas.tsx';
import { CamadaBornes, CamadaFios, CamadaPentes } from './EsquemaFios.tsx';
import { LARGURA_POSICAO, type Esquema } from './esquemaTipos.ts';
import { chaveDaChegada } from './UsoDoQuadro.tsx';

/*
 * Vista grande da montagem: desenho com zoom (roda), arrasto do fundo e "enquadrar"; peças arrastáveis para outra
 * vaga; fios que se pegam num borne e se soltam no outro, com o caminho inteiro em destaque.
 */

export const TIPO_ARRASTO_PECA = 'application/x-hestia-peca';
export const TIPO_ARRASTO_CIRCUITO = 'application/x-hestia-circuito';

export type SelecaoQuadro = { tipo: 'modulo' | 'fio'; id: string } | null;

export interface EsquemaVistaProps {
  esquema: Esquema;
  projeto: Project;
  componente: Component;
  selecao: SelecaoQuadro;
  fioNaMao: string | null;
  /** Com um fio na mão: quais bornes aceitam ('ok'), aceitam com aviso ou não combinam. */
  compatibilidade: ReadonlyMap<string, 'ok' | 'aviso' | 'nao'> | null;
  destaque: ReadonlySet<string>;
  alertas: ReadonlySet<string>;
  onBorne: (pontoId: string, gesto: 'apertar' | 'soltar') => void;
  onSelecionar: (s: SelecaoQuadro) => void;
  onMoverPeca: (moduloId: string, trilho: number, slot: number) => void;
  onSoltarNovo: (dados: { catalogoId?: string; circuitoId?: string }, trilho: number, slot: number) => void;
  /** Mostra ou recolhe os fios das saídas num quadro cheio. */
  onTodosOsFios: () => void;
}

/** Abaixo disto o desenho inteiro vira um borrão. */
const ESCALA_DE_CABER_TUDO = 0.3;
/** Faixa de baixo onde ficam a legenda e os botões de zoom (px). */
const FAIXA_DOS_BOTOES = 64;

interface Visao { k: number; x: number; y: number }
type Gesto =
  | { tipo: 'fundo'; px: number; py: number; ini: Visao }
  | { tipo: 'peca'; id: string; px: number; py: number; andou: boolean; alvo: { trilho: number; slot: number } | null };

/** Abaixo disso os nomes dos bornes não se leem. */
const ESCALA_LEGIVEL = 0.95;

const limitar = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));

export function EsquemaVista({
  esquema, projeto, componente, selecao, fioNaMao, compatibilidade, destaque, alertas,
  onBorne, onSelecionar, onMoverPeca, onSoltarNovo, onTodosOsFios,
}: EsquemaVistaProps): ReactElement {
  const numeros = useMemo(() => numeracaoDosCircuitos(projeto, componente), [projeto, componente]);
  const { t } = useT();
  const caixaRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [visao, setVisao] = useState<Visao>({ k: 1, x: 0, y: 0 });
  const [manual, setManual] = useState(false);
  const [tamanho, setTamanho] = useState({ w: 0, h: 0 });
  const [gesto, setGesto] = useState<Gesto | null>(null);
  // O fio na mão segue o mouse direto no SVG, sem redesenhar a janela a cada movimento.
  const ponteiroRef = useRef<{ x: number; y: number } | null>(null);
  const soltoRef = useRef<SVGPathElement>(null);
  const pontaRef = useRef<SVGCircleElement>(null);
  const borneRef = useRef(onBorne);
  borneRef.current = onBorne;
  const selecionarRef = useRef(onSelecionar);
  selecionarRef.current = onSelecionar;
  const [sobreFio, setSobreFio] = useState<string | null>(null);
  const modulos = new Map((componente.modulos ?? []).map((m) => [m.id, m]));

  // Abre pela largura, em escala que se lê; o que não couber na altura se alcança rolando.
  const enquadrar = useCallback((): void => {
    const { w, h } = tamanho;
    if (w <= 0 || h <= 0) return;
    const livre = Math.max(h / 2, h - FAIXA_DOS_BOTOES);
    const inteiro = Math.min(w / esquema.largura, livre / esquema.altura, 1.6);
    // Cabe tudo quando a escala ainda se lê; num desenho grande demais, abre pela largura e rola.
    const k = inteiro >= ESCALA_DE_CABER_TUDO ? inteiro : Math.max(inteiro, Math.min(w / esquema.largura, ESCALA_LEGIVEL));
    setVisao({ k, x: (w - esquema.largura * k) / 2, y: Math.max(8, (livre - esquema.altura * k) / 2) });
    setManual(false);
  }, [tamanho, esquema.largura, esquema.altura]);
  const verTudo = (): void => {
    const { w, h } = tamanho;
    const k = Math.min(w / esquema.largura, h / esquema.altura, 1.6);
    setVisao({ k, x: (w - esquema.largura * k) / 2, y: (h - esquema.altura * k) / 2 });
    setManual(true);
  };
  // Recolher ou abrir os fios muda o tamanho do desenho: volta a enquadrar.
  useEffect(() => { setManual(false); }, [esquema.recolhido]);
  const tamanhoRef = useRef({ h: 0, altura: 0 });
  tamanhoRef.current = { h: tamanho.h, altura: esquema.altura * visao.k };

  useLayoutEffect(() => {
    const el = caixaRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const medir = (): void => setTamanho({ w: el.clientWidth, h: el.clientHeight });
    medir();
    const o = new ResizeObserver(medir);
    o.observe(el);
    return () => o.disconnect();
  }, []);
  useLayoutEffect(() => { if (!manual) enquadrar(); }, [manual, enquadrar]);

  const zoomEm = useCallback((fator: number, cx: number, cy: number): void => {
    setVisao((v) => {
      const k = limitar(v.k * fator, 0.15, 4);
      return { k, x: cx - ((cx - v.x) / v.k) * k, y: cy - ((cy - v.y) / v.k) * k };
    });
    setManual(true);
  }, []);
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return undefined;
    const roda = (e: WheelEvent): void => {
      e.preventDefault();
      const { h, altura } = tamanhoRef.current;
      // Quando o desenho passa da altura, a roda rola; com Ctrl (ou pinça) ela aproxima.
      if (!e.ctrlKey && !e.metaKey && altura > h) {
        const [dx, dy] = e.shiftKey ? [e.deltaY || e.deltaX, 0] : [e.deltaX, e.deltaY];
        setVisao((v) => ({ ...v, x: v.x - dx, y: limitar(v.y - dy, h - altura - 40, 40) }));
        setManual(true);
        return;
      }
      const r = el.getBoundingClientRect();
      zoomEm(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener('wheel', roda, { passive: false });
    return () => el.removeEventListener('wheel', roda);
  }, [zoomEm]);

  const noDesenho = (clientX: number, clientY: number): { x: number; y: number } => {
    const r = svgRef.current?.getBoundingClientRect();
    return { x: (clientX - (r?.left ?? 0) - visao.x) / visao.k, y: (clientY - (r?.top ?? 0) - visao.y) / visao.k };
  };
  const origem = fioNaMao ? esquema.terminais.get(fioNaMao) : undefined;
  const seguirMouse = (p: { x: number; y: number }): void => {
    ponteiroRef.current = p;
    if (!origem) return;
    soltoRef.current?.setAttribute('d', `M ${origem.x} ${origem.y} L ${p.x} ${p.y}`);
    pontaRef.current?.setAttribute('cx', String(p.x));
    pontaRef.current?.setAttribute('cy', String(p.y));
  };
  const apertarBorne = useRef((id: string, gesto: 'apertar' | 'soltar', clientX?: number, clientY?: number): void => {
    if (clientX !== undefined && clientY !== undefined) ponteiroRef.current = noDesenhoRef.current(clientX, clientY);
    borneRef.current(id, gesto);
  }).current;
  const escolherFio = useRef((id: string): void => selecionarRef.current({ tipo: 'fio', id })).current;
  const noDesenhoRef = useRef(noDesenho);
  noDesenhoRef.current = noDesenho;
  const vagaEm = (p: { x: number; y: number }, polos: number): { trilho: number; slot: number } | null => {
    const tr = esquema.trilhos.find((q) => p.y >= q.y - 20 && p.y <= q.y + q.h + 20);
    if (!tr) return null;
    const slot = Math.round((p.x - tr.x) / LARGURA_POSICAO - polos / 2);
    return { trilho: tr.numero, slot: limitar(slot, 0, Math.max(0, tr.comprimento - polos)) };
  };

  const apertarFundo = (e: ReactPointerEvent<SVGSVGElement>): void => {
    if (e.button !== 0 && e.button !== 1) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setGesto({ tipo: 'fundo', px: e.clientX, py: e.clientY, ini: visao });
  };
  const apertarPeca = useCallback((e: ReactPointerEvent<SVGGElement>, id: string): void => {
    if (e.button !== 0) return;
    e.stopPropagation();
    svgRef.current?.setPointerCapture?.(e.pointerId);
    setGesto({ tipo: 'peca', id, px: e.clientX, py: e.clientY, andou: false, alvo: null });
  }, []);
  const mover = (e: ReactPointerEvent<SVGSVGElement>): void => {
    if (fioNaMao) seguirMouse(noDesenho(e.clientX, e.clientY));
    if (!gesto) return;
    const dx = e.clientX - gesto.px;
    const dy = e.clientY - gesto.py;
    if (gesto.tipo === 'fundo') {
      if (Math.hypot(dx, dy) > 3) {
        setVisao({ ...gesto.ini, x: gesto.ini.x + dx, y: gesto.ini.y + dy });
        setManual(true);
      }
      return;
    }
    if (!gesto.andou && Math.hypot(dx, dy) < 6) return;
    const item = esquema.modulos.find((m) => m.id === gesto.id);
    setGesto({ ...gesto, andou: true, alvo: item && !item.foraDoTrilho ? vagaEm(noDesenho(e.clientX, e.clientY), Math.max(1, item.polos)) : null });
  };
  const soltar = (e: ReactPointerEvent<SVGSVGElement>): void => {
    if (!gesto) return;
    if (gesto.tipo === 'peca') {
      if (!gesto.andou) onSelecionar({ tipo: 'modulo', id: gesto.id });
      else if (gesto.alvo) onMoverPeca(gesto.id, gesto.alvo.trilho, gesto.alvo.slot);
    } else if (Math.hypot(e.clientX - gesto.px, e.clientY - gesto.py) <= 3) onSelecionar(null);
    setGesto(null);
  };

  const sobre = (e: DragEvent<SVGSVGElement>): void => {
    const tipos = e.dataTransfer?.types;
    if (tipos && (tipos.includes(TIPO_ARRASTO_PECA) || tipos.includes(TIPO_ARRASTO_CIRCUITO))) e.preventDefault();
  };
  const largar = (e: DragEvent<SVGSVGElement>): void => {
    e.preventDefault();
    const catalogoId = e.dataTransfer?.getData(TIPO_ARRASTO_PECA);
    const circuitoId = e.dataTransfer?.getData(TIPO_ARRASTO_CIRCUITO);
    const vaga = vagaEm(noDesenho(e.clientX, e.clientY), 1);
    if (!vaga || (!catalogoId && !circuitoId)) return;
    onSoltarNovo(catalogoId ? { catalogoId } : { circuitoId: circuitoId! }, vaga.trilho, vaga.slot);
  };

  const acesos = new Set(destaque);
  if (sobreFio) acesos.add(sobreFio);
  const fioSelecionado = selecao?.tipo === 'fio' ? selecao.id : null;
  if (fioSelecionado) acesos.add(fioSelecionado);
  const alvoPeca = gesto?.tipo === 'peca' && gesto.andou ? gesto.alvo : null;
  const trilhoAlvo = alvoPeca ? esquema.trilhos.find((q) => q.numero === alvoPeca.trilho) : undefined;
  const polosArrastados = gesto?.tipo === 'peca' ? esquema.modulos.find((m) => m.id === gesto.id)?.polos ?? 1 : 1;

  return (
    <div className="qmj-vista" ref={caixaRef}>
      <svg
        ref={svgRef}
        className={`qmj-svg${fioNaMao ? ' com-fio' : ''}`}
        data-vista-montagem="quadro"
        role="img"
        aria-label={t('qx_vista_frontal')}
        onPointerDown={apertarFundo}
        onPointerMove={mover}
        onPointerUp={soltar}
        onPointerCancel={() => setGesto(null)}
        onDragOver={sobre}
        onDrop={largar}
      >
        <g transform={`translate(${visao.x} ${visao.y}) scale(${visao.k})`}>
          <rect className="qmj-fundo" x="0" y="0" width={esquema.largura} height={esquema.altura} rx="14" />
          <Trilhos esquema={esquema} />
          <Barras barras={esquema.barras} />
          <Chegada esquema={esquema} chegada={chegadaDoQuadro(projeto, componente)} titulo={chaveDaChegada(projeto, componente.id)} />
          <Saidas esquema={esquema} projeto={projeto} numeros={numeros} />
          {esquema.modulos.map((item) => {
            const m = modulos.get(item.id);
            return m ? (
              <ModuloDesenho
                key={item.id}
                item={item}
                modulo={m}
                projeto={projeto}
                selecionado={selecao?.tipo === 'modulo' && selecao.id === item.id}
                alerta={alertas.has(item.id)}
                onPointerDown={apertarPeca}
                numero={m.circuitoId && !m.tipo.startsWith('DR') ? numeros.get(m.circuitoId) : undefined}
              />
            ) : null;
          })}
          {trilhoAlvo && alvoPeca && (
            <rect className="qmj-alvo" x={trilhoAlvo.x + alvoPeca.slot * LARGURA_POSICAO} y={trilhoAlvo.y} width={Math.max(1, polosArrastados) * LARGURA_POSICAO} height={trilhoAlvo.h} rx="4" />
          )}
          <CamadaPentes esquema={esquema} componente={componente} apagados={acesos.size > 0} onEscolher={escolherFio} />
          <CamadaFios esquema={esquema} componente={componente} acesos={acesos} selecionado={fioSelecionado} onSobre={setSobreFio} onEscolher={escolherFio} />
          <Rotulos esquema={esquema} />
          {origem && (
            <g className="qmj-fio-na-mao">
              <path ref={soltoRef} className="qmj-fio-solto" d={ponteiroRef.current ? `M ${origem.x} ${origem.y} L ${ponteiroRef.current.x} ${ponteiroRef.current.y}` : ''} stroke={corDoFio(componente, origem.funcao)} />
              <circle ref={pontaRef} cx={ponteiroRef.current?.x ?? origem.x} cy={ponteiroRef.current?.y ?? origem.y} r="5" fill={corDoFio(componente, origem.funcao)} />
            </g>
          )}
          <CamadaBornes esquema={esquema} componente={componente} fioNaMao={fioNaMao} compatibilidade={compatibilidade} onBorne={apertarBorne} onEscolher={escolherFio} onSobre={setSobreFio} />
        </g>
      </svg>
      {esquema.recolhido && <div className="qmj-legenda">{t('qmj_legenda_saidas')}</div>}
      <div className="qmj-zoom">
        <Botao variante="small" aria-label={t('qmj_mais_zoom')} title={t('qmj_mais_zoom')} onClick={() => zoomEm(1.25, tamanho.w / 2, tamanho.h / 2)}>+</Botao>
        <Botao variante="small" aria-label={t('qmj_menos_zoom')} title={t('qmj_menos_zoom')} onClick={() => zoomEm(0.8, tamanho.w / 2, tamanho.h / 2)}>−</Botao>
        <Botao variante="small" onClick={enquadrar}>{t('qmj_enquadrar')}</Botao>
        <Botao variante="small" onClick={verTudo}>{t('qmj_ver_tudo')}</Botao>
        {esquema.podeRecolher && (
          <Botao variante="small" aria-pressed={!esquema.recolhido} onClick={onTodosOsFios}>{t(esquema.recolhido ? 'qmj_todos_os_fios' : 'qmj_recolher_fios')}</Botao>
        )}
      </div>
    </div>
  );
}
