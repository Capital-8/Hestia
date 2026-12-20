import { useEffect, useMemo, type ReactElement } from 'react';
import type { AvisoPreventivo } from '@hestia/engine';
import type { ValidationIssue } from '@hestia/model';
import { editor, useProjectVersion } from '../../editor/controller.ts';
import { useProjetoDerivado } from '../../editor/projetoDerivado.ts';
import { goToIssue } from '../../editor/goToIssue.ts';
import { useT } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { Aviso, Botao, Dica, Janela, Rodape, Vazio } from '../kit/index.ts';
import { COBERTURAS_PREVENTIVO } from './coberturasPreventivo.ts';
import { definirPreviasPreventivo, definirRotasPreventivo, fecharPainelPreventivo, usePreventivoUi, type CoberturaPreventivo, type EscopoPreventivo } from './preventivoStore.ts';
import { aplicarSugestaoDePlacas, cancelarSugestaoDePlacas } from './preventivoAcoes.ts';
import { previasDasRotas } from './rotasNaPlanta.ts';
import { textoDoAvisoPreventivo } from './preventivoTextos.ts';
import { VERIFICADORES_PREVENTIVO } from './verificadoresPreventivo.ts';
import { QuantitativoPreventivo } from './QuantitativoPreventivo.tsx';
import './preventivo.css';

/*
 * Painel de CONFERÊNCIA do preventivo (fichas M94 a M98) e o recalculo da cobertura pintada na planta. Um só componente montado na
 * raiz do app: janela do kit só quando há escopo aberto; o efeito da cobertura roda sempre (sem custo quando desligada) e o das
 * rotas também (sem custo quando não há rota). O programa confere e mostra; nunca escolhe onde ficam os equipamentos.
 */

/** Atraso (ms) do recalculo da cobertura depois de mudar a cena. A primeira pintura, ao ligar, sai na hora. */
const ATRASO_COBERTURA_MS = 500;
/** Atraso (ms) do recalculo das rotas depois de mudar a cena. */
const ATRASO_ROTAS_MS = 500;

/** Cobertura pintada: só existe montada (e assina o projeto) quando há cobertura ligada. */
function CoberturaPreventivoAtiva({ cobertura }: { cobertura: CoberturaPreventivo }): null {
  const levelId = useUi((s) => s.levelId);
  const versao = useProjectVersion();
  useEffect(() => {
    const calculo = { cobertura, nivelId: levelId, versao };
    const feito = usePreventivoUi.getState().previasCalculo;
    if (feito && feito.cobertura === cobertura && feito.nivelId === levelId && feito.versao === versao) return undefined;
    const calcular = (): void => {
      const r = COBERTURAS_PREVENTIVO[cobertura](editor.project, levelId);
      definirPreviasPreventivo(r.previas, levelId, r.passoAumentado, calculo);
    };
    const imediato = !feito || feito.cobertura !== cobertura || feito.nivelId !== levelId;
    if (imediato) { calcular(); return undefined; }
    const id = setTimeout(calcular, ATRASO_COBERTURA_MS);
    return () => clearTimeout(id);
  }, [cobertura, levelId, versao]);
  return null;
}

/** Desenho das rotas de fuga do nível ativo (M98): recalcula depois de mudar a cena, sem botão de ligar. */
function useRotasDeFuga(): void {
  const levelId = useUi((s) => s.levelId);
  // Seletor estreito: sem rotas no projeto a versão não muda; qualquer edição de elementos com rotas ainda atualiza.
  const projetoComRotas = useProjetoDerivado((p) => {
    const rotas = p.rotasFuga;
    return rotas !== undefined && Object.keys(rotas).length > 0 ? p : null;
  });
  useEffect(() => {
    if (projetoComRotas === null) {
      if (usePreventivoUi.getState().rotas.length > 0) definirRotasPreventivo([], levelId);
      return undefined;
    }
    const id = setTimeout(() => {
      const temRotas = Object.values(editor.project.rotasFuga ?? {}).some((r) => r.nivelId === levelId);
      if (!temRotas && usePreventivoUi.getState().rotas.length === 0) return;
      definirRotasPreventivo(temRotas ? previasDasRotas(editor.project, levelId) : [], levelId);
    }, ATRASO_ROTAS_MS);
    return () => clearTimeout(id);
  }, [levelId, projetoComRotas]);
}

const comoAviso = (a: AvisoPreventivo, texto: string): ValidationIssue => ({ severity: 'warning', code: `preventivo-${a.codigo}`, message: texto, elementId: a.elementId });

/** "Ir para" de um aviso: o elemento, quando há, senão o início da rota de fuga (a rota não é elemento do modelo). */
function irParaAviso(a: AvisoPreventivo, texto: string): void {
  fecharPainelPreventivo();
  if (a.elementId !== undefined) { goToIssue(comoAviso(a, texto)); return; }
  const r = a.rotaId !== undefined ? editor.project.rotasFuga?.[a.rotaId] : undefined;
  const v = editor.viewport();
  if (!r || !v) return;
  if (r.nivelId !== useUi.getState().levelId) editor.selectLevel(r.nivelId);
  const xs = r.pontos.map((q) => q[0] / 1000);
  const ys = r.pontos.map((q) => q[1] / 1000);
  editor.setViewport({ ...v, cx: (Math.min(...xs) + Math.max(...xs)) / 2, cy: (Math.min(...ys) + Math.max(...ys)) / 2 });
}

/** Barra da sugestão de placas: a prévia em cinza fica na planta até o usuário aplicar (Enter) ou cancelar (Esc). */
function BarraSugestao(): ReactElement | null {
  const { t } = useT();
  const sug = usePreventivoUi((s) => s.sugestao);
  useEffect(() => {
    if (!sug) return undefined;
    const tecla = (e: KeyboardEvent): void => {
      const alvo = e.target as HTMLElement | null;
      if (alvo && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA' || alvo.isContentEditable)) return;
      if (e.key === 'Enter') { e.preventDefault(); aplicarSugestaoDePlacas(); }
      else if (e.key === 'Escape') { e.preventDefault(); cancelarSugestaoDePlacas(); }
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [sug]);
  if (!sug) return null;
  return (
    <div className="prv-barra" role="status">
      <span>{sug.placas.length === 0 ? t('m98_sugestao_vazia') : t('m98_sugestao', { n: sug.placas.length })}</span>
      <Botao variante="primary" disabled={sug.placas.length === 0} onClick={aplicarSugestaoDePlacas}>{t('m98_aplicar')}</Botao>
      <Botao onClick={cancelarSugestaoDePlacas}>{t('m98_cancelar')}</Botao>
    </div>
  );
}

function Conferencia({ escopo }: { escopo: EscopoPreventivo }): ReactElement {
  const { t, lang } = useT();
  const versao = useProjectVersion();
  const levelId = useUi((s) => s.levelId);
  const passoAumentado = usePreventivoUi((s) => s.passoAumentado);
  const itens = useMemo(() => {
    const p = editor.project;
    return VERIFICADORES_PREVENTIVO[escopo](p, levelId).map((a) => ({ a, texto: textoDoAvisoPreventivo(a, t, lang, p) }));
  // `versao` entra de propósito: o projeto muda por mutação interna do store.
  }, [escopo, levelId, t, lang, versao]);
  const nivel = editor.project.levels.find((l) => l.id === levelId)?.name ?? levelId;
  return (
    <Janela id={`preventivo-${escopo}`} titulo={t(`m94_titulo_${escopo}`)} sub={nivel} tamanho="P" onFechar={fecharPainelPreventivo} rodape={<Rodape onFechar={fecharPainelPreventivo} />}>
      <Dica>{t('m94_aviso_responsavel')}</Dica>
      {escopo === 'hidrantes' ? <Dica>{t('m95_fora_escopo')}</Dica> : null}
      {passoAumentado ? <Aviso nivel="aviso">{t('m94_grade_grossa')}</Aviso> : null}
      {itens.length === 0 ? <Vazio>{t('m94_nenhum_aviso')}</Vazio> : (
        <>
          <p className="prv-resumo">{t('m94_resumo', { n: itens.length })}</p>
          <ul className="prv-lista">
            {itens.map(({ a, texto }, i) => (
              <li key={`${a.codigo}-${a.elementId ?? ''}-${i}`} className="prv-item" data-codigo={a.codigo}>
                <span className="prv-msg">{texto}</span>
                {a.elementId !== undefined || a.rotaId !== undefined ? <Botao variante="small" onClick={() => irParaAviso(a, texto)} aria-label={t('m94_ir_aria', { msg: texto })}>{t('m94_ir')}</Botao> : null}
              </li>
            ))}
          </ul>
        </>
      )}
    </Janela>
  );
}

export function PainelPreventivo(): ReactElement | null {
  useRotasDeFuga();
  const escopo = usePreventivoUi((s) => s.painel);
  const cobertura = usePreventivoUi((s) => s.cobertura);
  return <>{cobertura === null ? null : <CoberturaPreventivoAtiva cobertura={cobertura} />}{escopo === null ? null : <Conferencia escopo={escopo} />}<QuantitativoPreventivo /><BarraSugestao /></>;
}
