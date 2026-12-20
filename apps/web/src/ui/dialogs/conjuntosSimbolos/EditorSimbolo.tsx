import { excluirPrimitivos, moverPrimitivos, type ConjuntoSimbolos, type DesenhoSimbolo } from '@hestia/model';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactElement } from 'react';
import { useT } from '../../../editor/i18n.ts';
import { Alternar, Botao, Dica } from '../../kit/index.ts';
import { EditorSimboloAcoes } from './EditorSimboloAcoes.tsx';
import { EditorSimboloAncoras } from './EditorSimboloAncoras.tsx';
import { EditorSimboloArquivo } from './EditorSimboloArquivo.tsx';
import { EditorSimboloBiblioteca } from './EditorSimboloBiblioteca.tsx';
import { EditorSimboloCampos } from './EditorSimboloCampos.tsx';
import { EditorSimboloPrevia } from './EditorSimboloPrevia.tsx';
import { EditorSimboloTela } from './EditorSimboloTela.tsx';
import { EditorSimboloVariantes } from './EditorSimboloVariantes.tsx';
import { FERRAMENTAS_BARRA, ROTULO_PRIMITIVO, SNAP_INICIAL, type FerramentaAtiva, type SnapAtivo } from './editorSimboloApoio.ts';
import { historicoAplicar, historicoDesfazer, historicoInicial, historicoRefazer, type HistoricoSimbolo } from './editorSimboloHistorico.ts';
import './editorSimbolos.css';

/*
 * Editor completo de símbolos 2D: tela com primitivas e âncoras, seleção e transformações, ordem de camada, estilo
 * (espessura em mm de papel e cor da paleta), desfazer/refazer, prévia nas escalas e fundos, variantes/regras, arquivo
 * e biblioteca do usuário. O histórico é local à edição (até 80 passos) e cada passo chama o dono uma vez.
 */

export interface EditorSimboloProps {
  desenho: DesenhoSimbolo;
  familiaId: string;
  conjunto?: ConjuntoSimbolos;
  chaveAtual?: string;
  familias?: readonly { id: string; nome: string }[];
  tipos?: readonly string[];
  desabilitado?: boolean;
  aoMudarDesenho: (novo: DesenhoSimbolo) => void;
  aoMudarConjunto?: (novo: ConjuntoSimbolos) => void;
  aoSelecionarChave?: (chave: string) => void;
}

const LIMITE_HISTORICO = 80;

export function EditorSimbolo({
  desenho, familiaId, conjunto, chaveAtual, familias = [], tipos, desabilitado, aoMudarDesenho, aoMudarConjunto, aoSelecionarChave,
}: EditorSimboloProps): ReactElement {
  const { t } = useT();
  const [historico, setHistorico] = useState<HistoricoSimbolo>(() => historicoInicial(desenho, LIMITE_HISTORICO));
  const [ferramenta, setFerramenta] = useState<FerramentaAtiva>('selecionar');
  const [snap, setSnap] = useState<SnapAtivo>(SNAP_INICIAL);
  const [selecionados, setSelecionados] = useState<number[]>([]);
  const [direcaoAncora] = useState(0);
  const emitido = useRef(desenho);
  const histRef = useRef(historico);
  histRef.current = historico;

  useEffect(() => {
    if (desenho === emitido.current) return;
    const h = histRef.current;
    const atual = h.lista[h.indice];
    if (atual && JSON.stringify(atual) === JSON.stringify(desenho)) {
      emitido.current = desenho;
      return;
    }
    emitido.current = desenho;
    setHistorico(historicoInicial(desenho, LIMITE_HISTORICO));
    setSelecionados([]);
  }, [desenho]);

  const atual = historico.lista[historico.indice] ?? desenho;
  const selecionadosValidos = useMemo(
    () => selecionados.filter((i) => i >= 0 && i < atual.primitivos.length),
    [selecionados, atual.primitivos.length],
  );

  const aplicar = (novo: DesenhoSimbolo): void => {
    const proximo = historicoAplicar(historico, novo, LIMITE_HISTORICO);
    if (proximo === historico) return;
    setHistorico(proximo);
    emitido.current = novo;
    aoMudarDesenho(novo);
  };

  const desfazer = (): void => {
    const passo = historicoDesfazer(historico);
    if (!passo) return;
    setHistorico(passo.estado);
    emitido.current = passo.alvo;
    aoMudarDesenho(passo.alvo);
  };

  const refazer = (): void => {
    const passo = historicoRefazer(historico);
    if (!passo) return;
    setHistorico(passo.estado);
    emitido.current = passo.alvo;
    aoMudarDesenho(passo.alvo);
  };

  const aoTeclar = (e: ReactKeyboardEvent<HTMLDivElement>): void => {
    const alvo = e.target as HTMLElement | null;
    if (alvo && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA' || alvo.tagName === 'SELECT' || alvo.isContentEditable)) return;
    const ctrl = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (ctrl && k === 'z') {
      e.preventDefault();
      if (e.shiftKey) refazer(); else desfazer();
      return;
    }
    if (ctrl && k === 'y') {
      e.preventDefault();
      refazer();
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (selecionadosValidos.length > 0) {
        e.preventDefault();
        aplicar(excluirPrimitivos(atual, selecionadosValidos));
        setSelecionados([]);
      }
      return;
    }
    if (e.key === 'Escape') {
      setFerramenta('selecionar');
      setSelecionados([]);
      return;
    }
    if (e.key.startsWith('Arrow') && selecionadosValidos.length > 0) {
      e.preventDefault();
      const passo = snap.passoMm * (e.shiftKey ? 10 : 1);
      const dx = e.key === 'ArrowLeft' ? -passo : e.key === 'ArrowRight' ? passo : 0;
      const dy = e.key === 'ArrowDown' ? -passo : e.key === 'ArrowUp' ? passo : 0;
      aplicar(moverPrimitivos(atual, selecionadosValidos, dx, dy));
    }
  };

  const definirSnap = (campo: 'grade' | 'ortogonal' | 'ponto', valor: boolean): void => setSnap((s) => ({ ...s, [campo]: valor }));
  const temSelecao = selecionadosValidos.length > 0;

  return (
    <div className="ed-painel" tabIndex={0} onKeyDown={aoTeclar} aria-label={t('es_titulo')}>
      <div className="ed-cabecalho">
        <strong>{t('es_titulo')}</strong>
        <Dica>{t('es_sub')}</Dica>
      </div>
      <div className="ed-ferramentas" role="toolbar" aria-label={t('es_ferramentas')}>
        {FERRAMENTAS_BARRA.map((f) => (
          <Botao key={f.id} variante="small" ligado={ferramenta === f.id} disabled={desabilitado}
            onClick={() => setFerramenta(f.id)} title={t(f.chave)}>{t(f.chave)}</Botao>
        ))}
      </div>
      <div className="ed-linha">
        <span className="ed-rotulo">{t('es_snap')}</span>
        <Alternar checked={snap.grade} disabled={desabilitado} onChange={(v) => definirSnap('grade', v)}>{t('es_snap_grade')}</Alternar>
        <Alternar checked={snap.ortogonal} disabled={desabilitado} onChange={(v) => definirSnap('ortogonal', v)}>{t('es_snap_ortogonal')}</Alternar>
        <Alternar checked={snap.ponto} disabled={desabilitado} onChange={(v) => definirSnap('ponto', v)}>{t('es_snap_ponto')}</Alternar>
        <Botao variante="small" disabled={desabilitado || historico.indice <= 0} onClick={desfazer}>{t('es_desfazer')}</Botao>
        <Botao variante="small" disabled={desabilitado || historico.indice >= historico.lista.length - 1} onClick={refazer}>{t('es_refazer')}</Botao>
        <Botao variante="small" disabled={desabilitado || !temSelecao} onClick={() => setSelecionados([])}>{t('es_limpar_selecao')}</Botao>
      </div>
      <Dica>{t('es_tela_ajuda')}</Dica>
      <div className="ed-layout">
        <div className="ed-coluna-desenho">
          <EditorSimboloTela
            desenho={atual}
            selecionados={selecionadosValidos}
            ferramenta={ferramenta}
            snap={snap}
            direcaoAncora={direcaoAncora}
            desabilitado={desabilitado}
            aoSelecionar={setSelecionados}
            aoAplicar={aplicar}
          />
          <div className="ed-primitivas" aria-label={t('es_primitivos', { n: atual.primitivos.length })}>
            <div className="ed-subtitulo">{t('es_primitivos', { n: atual.primitivos.length })}</div>
            <div className="ed-botoes">
              {atual.primitivos.map((p, i) => (
                <Botao key={i} variante="small" ligado={selecionadosValidos.includes(i)} disabled={desabilitado}
                  onClick={() => setSelecionados([i])}>{t('es_primitivo_n', { n: i + 1, tipo: t(ROTULO_PRIMITIVO[p.tipo]) })}</Botao>
              ))}
            </div>
          </div>
        </div>
        <div className="ed-coluna-controles">
          {selecionadosValidos.length > 0 ? (
            <EditorSimboloCampos desenho={atual} indice={selecionadosValidos[0]!} desabilitado={desabilitado} aoAplicar={aplicar} />
          ) : <p className="ed-dica">{t('es_sem_selecao')}</p>}
          <EditorSimboloAcoes desenho={atual} indices={selecionadosValidos} desabilitado={desabilitado} aoAplicar={aplicar} aoSelecionar={setSelecionados} />
          <EditorSimboloAncoras desenho={atual} desabilitado={desabilitado} aoAplicar={aplicar} />
          <EditorSimboloArquivo desenho={atual} desabilitado={desabilitado} aoAplicar={aplicar} />
        </div>
      </div>
      <EditorSimboloPrevia desenho={atual} />
      {conjunto && aoMudarConjunto && chaveAtual && (
        <>
          {aoSelecionarChave && (
            <EditorSimboloVariantes
              conjunto={conjunto}
              familiaId={familiaId}
              chaveAtual={chaveAtual}
              desabilitado={desabilitado}
              aoMudarConjunto={aoMudarConjunto}
              aoSelecionarChave={aoSelecionarChave}
            />
          )}
          <EditorSimboloBiblioteca
            conjunto={conjunto}
            chaveAtual={chaveAtual}
            desenho={atual}
            familias={familias}
            tipos={tipos}
            desabilitado={desabilitado}
            aoMudarConjunto={aoMudarConjunto}
          />
        </>
      )}
    </div>
  );
}

export type { FerramentaAtiva, SnapAtivo };
