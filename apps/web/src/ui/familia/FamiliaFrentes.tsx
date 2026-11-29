import {
  ativarFrentesPorArea,
  celulasSemFrenteReais,
  definirFrente,
  gavetasSemCaixaEmFrentes,
  gradeDaCaixaria,
  type AberturaFolha,
  type Caixaria,
  type FrenteModulo,
} from '@hestia/model';
import { useMemo, useState, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { LinhaSelect } from './FamiliaCaixariaBase.tsx';
import { AvisoGavetaFrentes } from './FamiliaCaixariaFacil.tsx';
import { SecaoLinhas, SecaoMesclar } from './FamiliaFrentesGrade.tsx';
import { executarNaCaixaria, gravarFolgaFrentes } from './frentesEscrita.ts';
import {
  frentePorta, frenteDoTipo, opcoesDoTipo, ROTULO_TIPO_FRENTE, QUANTIDADE_GAVETAS_PADRAO, rotuloDaArea, textoCelulasSemFrente,
  unidadesDaTela, valorDaFolha, valorDeFolhas, type MedidasGrade, type TipoFrenteTela, type UnidadeTela,
} from './frentesTela.ts';

/*
 * Seção "Frentes" das propriedades da caixaria: a grade de áreas, o tipo de frente de cada área (porta, gavetas ou nenhuma),
 * as linhas extras e a mesclagem de células. Cada alteração é uma gravação com passo de desfazer; a recusa aparece abaixo.
 */

const TIPOS_TELA: Array<[TipoFrenteTela, string]> = [['porta', 'Porta'], ['gavetas', 'Gavetas'], ['nenhuma', 'Nenhuma']];
const FOLHAS_CORRER: Array<[string, string]> = [['2', '2'], ['3', '3'], ['4', '4']];
const LADOS_ABRE: Array<[AberturaFolha, string]> = [['esquerda', 'Esquerda'], ['direita', 'Direita']];
const QUANTIDADES: Array<[string, string]> = Array.from({ length: 12 }, (_, i) => [String(i + 1), String(i + 1)]);

/** Campos de porta: folhas (1, 2 ou Correr), lado de abertura (1 folha) ou número de folhas (correr). */
function CamposPorta({ area, frente, gravar }: {
  area: FrenteModulo['area']; frente: FrenteModulo; gravar: (rotulo: string, nova: FrenteModulo) => void;
}): ReactElement {
  const correr = frente.correr === true;
  const folhas = frente.folhas ?? 1;
  const opcoesFolhas: Array<[string, string]> = opcoesDoTipo('porta').map((o): [string, string] => [o, o]);
  return (
    <>
      <LinhaSelect id="fr-folhas" rotulo="Folhas" valor={correr ? 'Correr' : String(folhas)} opcoes={opcoesFolhas}
        onChange={(opcao) => {
          const v = valorDeFolhas(opcao);
          gravar('Alterar folhas da porta', frentePorta(area, v.folhas, v.correr, frente.abre));
        }} />
      {correr && (
        <LinhaSelect id="fr-correr-folhas" rotulo="Número de folhas" valor={String(folhas)} opcoes={FOLHAS_CORRER}
          onChange={(n) => gravar('Alterar número de folhas', frentePorta(area, Number(n), true, undefined))} />
      )}
      {!correr && folhas === 1 && (
        <LinhaSelect id="fr-abre" rotulo="Abre" valor={frente.abre === 'direita' ? 'direita' : 'esquerda'} opcoes={LADOS_ABRE}
          onChange={(abre) => gravar('Alterar lado de abertura', frentePorta(area, 1, false, abre))} />
      )}
    </>
  );
}

/** Campos da área escolhida: tipo e, conforme o tipo, folhas ou quantidade de gavetas. Recusa abaixo do campo. */
function DetalheArea({ area, frente, numCol, numLin }: {
  area: FrenteModulo['area']; frente: FrenteModulo | undefined; numCol: number; numLin: number;
}): ReactElement {
  const [erro, setErro] = useState<string | null>(null);
  const gravar = (rotulo: string, nova: FrenteModulo): void => {
    setErro(executarNaCaixaria(rotulo, (cx: Caixaria) => definirFrente(cx, nova, numCol, numLin)));
  };
  const tipo: TipoFrenteTela = frente?.tipo ?? 'nenhuma';
  return (
    <>
      <LinhaSelect id="fr-tipo" rotulo="Tipo" valor={tipo} opcoes={TIPOS_TELA}
        onChange={(novo) => gravar('Alterar tipo da frente', frenteDoTipo(area, novo))} />
      {frente?.tipo === 'porta' && <CamposPorta area={area} frente={frente} gravar={gravar} />}
      {frente?.tipo === 'gavetas' && (
        <LinhaSelect id="fr-gavetas" rotulo="Quantidade" valor={String(frente.quantidade ?? QUANTIDADE_GAVETAS_PADRAO)} opcoes={QUANTIDADES}
          onChange={(q) => gravar('Alterar quantidade de gavetas', { ...frente, quantidade: Number(q) })} />
      )}
      {erro !== null && <div className="fam-msg erro" role="alert">{erro}</div>}
    </>
  );
}

/** Campo da folga entre frentes. Sem registro de frentes ele fica desabilitado; grava ao sair do campo ou com Enter. */
function CampoFolga({ cx }: { cx: Caixaria }): ReactElement {
  const ativo = cx.frentes !== undefined;
  const valor = valorDaFolha(cx.frentes?.folga);
  const [texto, setTexto] = useState(String(valor));
  const [erro, setErro] = useState<string | null>(null);
  const confirmar = (): void => {
    const n = texto.trim() === '' ? Number.NaN : Number(texto);
    if (n === valor) { setErro(null); return; } // sem mudança: não entra no desfazer
    setErro(gravarFolgaFrentes(n));
  };
  return (
    <>
      <div className="fam-row">
        <label htmlFor="fr-folga">Folga entre frentes (mm)</label>
        <input id="fr-folga" type="number" min={0} max={10} step={0.5} className="fam-f mono" value={texto}
          disabled={!ativo} key={valor}
          onChange={(e) => setTexto(e.target.value)}
          onBlur={confirmar}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      </div>
      {!ativo && <div className="fam-hint">Ative as frentes para definir a folga</div>}
      {erro !== null && <div className="fam-msg erro" role="alert">{erro}</div>}
    </>
  );
}

/** Registro de frentes já ativo: escolha da área, detalhe, linhas, mesclagem e aviso das células sem frente. */
function SecaoFrentesAtivas({ cx, grade, medidas }: {
  cx: Caixaria; grade: { xs: number[]; zs: number[] }; medidas: MedidasGrade;
}): ReactElement {
  const numCol = grade.xs.length - 1;
  const numLin = grade.zs.length - 1;
  const frentes = useMemo(() => cx.frentes?.frentes ?? [], [cx]);
  const [sel, setSel] = useState('');
  const unidades: UnidadeTela[] = useMemo(() => unidadesDaTela(numCol, numLin, frentes), [numCol, numLin, frentes]);
  const unidade = unidades.find((u) => u.area.id === sel);
  const aviso = textoCelulasSemFrente(celulasSemFrenteReais(frentes.map((f) => f.area), grade.xs, grade.zs, medidas.esp));
  const opcoesArea: Array<[string, string]> = [['', 'Escolha uma área'], ...unidades.map((u): [string, string] => [
    u.area.id,
    `${rotuloDaArea(u.area, numCol, numLin)}: ${u.frente ? ROTULO_TIPO_FRENTE[u.frente.tipo] : 'sem frente'}`,
  ])];
  return (
    <>
      <SecaoLinhas cx={cx} limiteX={grade.xs[numCol]! - grade.xs[0]!} limiteZ={grade.zs[numLin]! - grade.zs[0]!} medidas={medidas} />
      <div className="fam-cx-sub">Áreas da grade</div>
      <LinhaSelect id="fr-area" rotulo="Área" valor={sel} opcoes={opcoesArea} onChange={setSel} />
      {unidade !== undefined && (
        <DetalheArea key={unidade.area.id} area={unidade.area} frente={unidade.frente} numCol={numCol} numLin={numLin} />
      )}
      {aviso !== null && <div className="fam-msg aviso" role="status">{aviso}</div>}
      <SecaoMesclar unidades={unidades} numCol={numCol} numLin={numLin} onJuntou={setSel} />
    </>
  );
}

/** Seção "Frentes": sem registro, o botão ativa uma frente 'nenhuma' por vão (folha); com registro, a edição completa. */
export function SecaoFrentes({ cx, medidas }: { cx: Caixaria; medidas: MedidasGrade }): ReactElement {
  const { t } = useT();
  const grade = useMemo(
    () => gradeDaCaixaria(cx, medidas.L, medidas.A, medidas.P, medidas.esp),
    [cx, medidas],
  );
  const [erro, setErro] = useState<string | null>(null);
  /** Ativar frentes muda o jeito de Porta e Gavetas: pede confirmação antes (um clique a mais, nunca um clique a menos). */
  const [confirmando, setConfirmando] = useState(false);
  if (cx.frentes === undefined) {
    const numCol = grade.xs.length - 1;
    const numLin = grade.zs.length - 1;
    const ativar = (): void => {
      setConfirmando(false);
      setErro(executarNaCaixaria('Ativar frentes por área', (cxAtiva) => ativarFrentesPorArea(cxAtiva, medidas)));
    };
    return (
      <>
        <div className="fam-cx-sub">{t('famf_frentes_secao')}</div>
        <CampoFolga cx={cx} />
        <div className="fam-hint">Grade de {numCol} × {numLin} células. Ativar cria uma área por vão, sem frente: a peça não muda.</div>
        {!confirmando && (
          <div className="fam-cx-acoes-lin">
            <button type="button" className="fam-bt" onClick={() => setConfirmando(true)}>Ativar frentes por área</button>
          </div>
        )}
        {confirmando && (
          <div className="fam-msg aviso" role="alertdialog" aria-label={t('famf_frentes_secao')}>
            <div>{t('famf_frentes_aviso_ativar')}</div>
            <div className="fam-cx-acoes-lin">
              <button type="button" className="fam-bt" onClick={ativar}>{t('famf_frentes_ativar_ok')}</button>
              <button type="button" className="fam-bt" onClick={() => setConfirmando(false)}>{t('famf_cancelar')}</button>
            </div>
          </div>
        )}
        {erro !== null && <div className="fam-msg erro" role="alert">{erro}</div>}
      </>
    );
  }
  return (
    <>
      <CampoFolga cx={cx} />
      <AvisoGavetaFrentes quantidade={gavetasSemCaixaEmFrentes(cx)} />
      <SecaoFrentesAtivas cx={cx} grade={grade} medidas={medidas} />
    </>
  );
}
