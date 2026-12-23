import { useCallback, useEffect, useLayoutEffect, useRef, useState, type DragEvent, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';
import { chegadaDoQuadro, type Component, type Project } from '@hestia/model';
import { useT } from '../../editor/i18n.ts';
import { Botao } from '../kit/index.ts';
import { corDoFio, temFaixaAmarela } from './cores.ts';
import { Barras, Chegada, ModuloDesenho, Rotulos, Saidas, Trilhos } from './EsquemaPecas.tsx';
import { LARGURA_POSICAO, type Esquema, type TerminalEsquema } from './esquemaTipos.ts';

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
}

interface Visao { k: number; x: number; y: number }
type Gesto =
  | { tipo: 'fundo'; px: number; py: number; ini: Visao }
  | { tipo: 'peca'; id: string; px: number; py: number; andou: boolean; alvo: { trilho: number; slot: number } | null };

const limitar = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));

export function EsquemaVista({
  esquema, projeto, componente, selecao, fioNaMao, compatibilidade, destaque, alertas,
  onBorne, onSelecionar, onMoverPeca, onSoltarNovo,
}: EsquemaVistaProps): ReactElement {
  const { t } = useT();
  const caixaRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [visao, setVisao] = useState<Visao>({ k: 1, x: 0, y: 0 });
  const [manual, setManual] = useState(false);
  const [tamanho, setTamanho] = useState({ w: 0, h: 0 });
  const [gesto, setGesto] = useState<Gesto | null>(null);
  const [ponteiro, setPonteiro] = useState<{ x: number; y: number } | null>(null);
  const [sobreFio, setSobreFio] = useState<string | null>(null);
  const modulos = new Map((componente.modulos ?? []).map((m) => [m.id, m]));

  const enquadrar = useCallback((): void => {
    const { w, h } = tamanho;
    if (w <= 0 || h <= 0) return;
    const k = Math.min(w / esquema.largura, h / esquema.altura, 1.6);
    setVisao({ k, x: (w - esquema.largura * k) / 2, y: (h - esquema.altura * k) / 2 });
    setManual(false);
  }, [tamanho, esquema.largura, esquema.altura]);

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
    if (fioNaMao) setPonteiro(noDesenho(e.clientX, e.clientY));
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
  const origem = fioNaMao ? esquema.terminais.get(fioNaMao) : undefined;
  const alvoPeca = gesto?.tipo === 'peca' && gesto.andou ? gesto.alvo : null;
  const trilhoAlvo = alvoPeca ? esquema.trilhos.find((q) => q.numero === alvoPeca.trilho) : undefined;
  const polosArrastados = gesto?.tipo === 'peca' ? esquema.modulos.find((m) => m.id === gesto.id)?.polos ?? 1 : 1;

  const rotuloDoBorne = (b: TerminalEsquema): string => {
    if (b.categoria === 'circuito') return b.papel === 'neutro' ? 'N' : b.rotulo.replace(/^.*-T/, 'L');
    if (b.categoria === 'barramento') return b.id.slice(b.id.lastIndexOf('_t') + 2);
    if (b.categoria === 'barramento_entrada') return '▸';
    if (b.categoria === 'terra_carcaca') return '⏚';
    return b.rotulo;
  };

  return (
    <div className="qmj-vista" ref={caixaRef}>
      <svg
        ref={svgRef}
        className={`qmj-svg${fioNaMao ? ' com-fio' : ''}${acesos.size > 0 ? ' com-destaque' : ''}`}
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
          <Chegada esquema={esquema} chegada={chegadaDoQuadro(projeto, componente)} />
          <Saidas esquema={esquema} projeto={projeto} />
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
              />
            ) : null;
          })}
          {trilhoAlvo && alvoPeca && (
            <rect className="qmj-alvo" x={trilhoAlvo.x + alvoPeca.slot * LARGURA_POSICAO} y={trilhoAlvo.y} width={Math.max(1, polosArrastados) * LARGURA_POSICAO} height={trilhoAlvo.h} rx="4" />
          )}
          <g className="qmj-fios">
            {esquema.fios.map((f) => (
              <g
                key={f.id}
                className={`qmj-fio${acesos.has(f.id) ? ' aceso' : ''}${fioSelecionado === f.id ? ' sel' : ''}`}
                data-ligacao-id={f.id}
                data-de={f.de}
                data-para={f.para}
                onPointerEnter={() => setSobreFio(f.id)}
                onPointerLeave={() => setSobreFio((v) => (v === f.id ? null : v))}
                onPointerDown={(e) => { e.stopPropagation(); onSelecionar({ tipo: 'fio', id: f.id }); }}
              >
                <path className="qmj-fio-halo" d={f.d} />
                <path className="qmj-fio-cor" d={f.d} stroke={corDoFio(componente, f.funcao)} />
                {temFaixaAmarela(componente, f.funcao) && <path className="qmj-fio-faixa" d={f.d} />}
                <path className="qmj-fio-toque" d={f.d} />
                <title>{`${esquema.terminais.get(f.de)?.nome ?? f.de} → ${esquema.terminais.get(f.para)?.nome ?? f.para} · ${f.secaoMm2} mm²`}</title>
              </g>
            ))}
          </g>
          <Rotulos esquema={esquema} />
          {origem && ponteiro && <path className="qmj-fio-solto" d={`M ${origem.x} ${origem.y} L ${ponteiro.x} ${ponteiro.y}`} stroke={corDoFio(componente, origem.funcao)} />}
          <g className="qmj-bornes">
            {[...esquema.terminais.values()].map((b) => {
              const estado = fioNaMao === b.id ? 'origem' : compatibilidade?.get(b.id);
              const dy = b.categoria === 'circuito' ? 17 : b.categoria === 'entrada_geral' || b.categoria === 'terra_carcaca' ? (b.face === 'baixo' ? -11 : 19)
                : b.categoria.startsWith('barramento') ? (b.face === 'cima' ? 19 : -11) : b.face === 'cima' ? 17 : -10;
              return (
                <g
                  key={b.id}
                  className={`qmj-borne qmj-papel-${b.papel}${estado ? ` estado-${estado}` : ''}`}
                  data-ponto-id={b.id}
                  role="button"
                  tabIndex={0}
                  aria-label={b.nome}
                  onPointerDown={(e) => { if (e.button !== 0) return; e.stopPropagation(); setPonteiro(noDesenho(e.clientX, e.clientY)); onBorne(b.id, 'apertar'); }}
                  onPointerUp={(e) => { if (e.button !== 0) return; e.stopPropagation(); onBorne(b.id, 'soltar'); }}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onBorne(b.id, 'apertar'); } }}
                >
                  <title>{b.nome}</title>
                  <circle className="qmj-borne-area" cx={b.x} cy={b.y} r="10" />
                  <circle className="qmj-borne-ponto" cx={b.x} cy={b.y} r="5" stroke={corDoFio(componente, b.funcao)} />
                  <text className="qmj-borne-nome" x={b.x} y={b.y + dy}>{rotuloDoBorne(b)}</text>
                </g>
              );
            })}
          </g>
        </g>
      </svg>
      <div className="qmj-zoom">
        <Botao variante="small" aria-label={t('qmj_mais_zoom')} title={t('qmj_mais_zoom')} onClick={() => zoomEm(1.25, tamanho.w / 2, tamanho.h / 2)}>+</Botao>
        <Botao variante="small" aria-label={t('qmj_menos_zoom')} title={t('qmj_menos_zoom')} onClick={() => zoomEm(0.8, tamanho.w / 2, tamanho.h / 2)}>−</Botao>
        <Botao variante="small" onClick={enquadrar}>{t('qmj_enquadrar')}</Botao>
      </div>
    </div>
  );
}
