import { Fragment, useState, type ReactElement } from 'react';
import { PEN_KEYS, penTableOf, type PenKey, type Sheet } from '@hestia/model';
import { useProject } from '../../../../editor/controller.ts';
import { useT } from '../../../../editor/i18n.ts';
import { useUi } from '../../../../editor/state.ts';
import { baixarPorAncora } from '../../../../editor/entregarArquivo.ts';
import { texto, type ChaveConferir } from '../../../../editor/conferirPenas/i18n.ts';
import { conferirPrancha, pranchaProvisoria, temAfinada, type Conferencia, type LinhaConferida } from '../../../../editor/conferirPenas/motor.ts';
import { lista, mm, nomeDaLinha, relatorioEmTexto, resultadoDaLinha } from '../../../../editor/conferirPenas/relatorio.ts';
import { Botao, Dica, Lista } from '../../../kit/index.ts';
import { PenasPreviaView } from '../PenasPreviaView.tsx';
import { folhaDeTesteSvg } from '../penasPrevia.ts';
import './conferir.css';

/** Manda o SVG da régua para a impressora em tamanho real (um quadro escondido com só ele). */
function imprimir(svg: string): void {
  const quadro = document.createElement('iframe');
  quadro.style.cssText = 'position:fixed;width:0;height:0;border:0';
  document.body.appendChild(quadro);
  quadro.contentDocument?.write(`<!doctype html><style>@page{margin:8mm}body{margin:0}</style>${svg}`);
  quadro.contentDocument?.close();
  quadro.contentWindow?.print();
  setTimeout(() => quadro.remove(), 2000);
}

/** Destaque do valor lido que não é o esperado (PDF e DXF). */
export const fora = (lidos: readonly number[], esperado: number): string => (lidos.some((v) => Math.abs(v - esperado) >= 0.002) ? 'fora' : '');

/** A primeira folha com planta, corte ou 3D (a capa e a lista de desenhos não têm linhas a conferir). */
export function folhaInicial(sheets: readonly Sheet[]): string {
  const comDesenho = sheets.find((s) => s.viewports.some((v) => v.view.kind === 'plan' || v.view.kind === 'section'));
  return (comDesenho ?? sheets[0])?.id ?? '';
}

/** Aba "Conferir na folha": exporta, lê os arquivos de volta e mostra o que ficou gravado. */
export function ConferirPenas(): ReactElement {
  const { lang } = useT();
  const p = useProject();
  const tr = (k: ChaveConferir, v?: Record<string, string | number>): string => texto(lang, k, v);
  const [escolhida, setEscolhida] = useState('');
  const [resultado, setResultado] = useState<Conferencia | null>(null);
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState(false);
  // Projeto novo ainda não tem a lista de pranchas.
  const folhas = p.sheets ?? [];
  const sheetId = folhas.some((s) => s.id === escolhida) ? escolhida : folhaInicial(folhas);
  const table = penTableOf(p);

  const conferir = async (): Promise<void> => {
    setOcupado(true);
    setResultado(null);
    setAviso('');
    try {
      let projeto = p;
      let id = sheetId;
      if (!id) {
        const { levelId } = useUi.getState();
        ({ projeto, sheetId: id } = pranchaProvisoria(p, levelId));
      }
      setResultado(await conferirPrancha(projeto, id, lang, (n, total) => setAviso(tr('checking', { n: n + 1, total }))));
      setAviso('');
    } catch (e) {
      console.error('[conferir penas]', e);
      setAviso(tr('failed'));
    } finally {
      setOcupado(false);
    }
  };
  const regua = (): void => {
    if (!table) return;
    const nomes = Object.fromEntries(PEN_KEYS.map((k) => [k, k.startsWith('all.') ? k : nomeDaLinha(k, lang)])) as Record<PenKey, string>;
    imprimir(folhaDeTesteSvg(table, resultado?.escalas[0] ?? 100, nomes, tr('rulerTitle'), (n) => mm(n, lang)));
  };
  const conferidas = resultado?.linhas.filter((l) => l.situacao !== 'ausente') ?? [];
  const presentes = resultado?.linhas.filter((l) => l.situacao !== 'ausente' || temAfinada(l)) ?? [];
  const ausentes = resultado?.linhas.filter((l) => l.situacao === 'ausente' && !temAfinada(l)) ?? [];
  const afinadas = presentes.filter(temAfinada).length;

  const tabela = (linhas: LinhaConferida[]): ReactElement => (
    <table className="pen-conf-tabela">
      <thead>
        <tr>
          <th>{tr('line')}</th>
          <th className="def">{tr('defined')}</th>
          {resultado!.escalas.map((e) => <th key={`p${e}`}>PDF, 1:{e}</th>)}
          {resultado!.escalas.map((e) => <th key={`d${e}`}>DXF, 1:{e}</th>)}
          <th>{tr('result')}</th>
        </tr>
      </thead>
      <tbody>
        {linhas.map((l) => (
          <Fragment key={l.key}>
            {(l.situacao !== 'ausente' || !temAfinada(l)) && (
              <tr data-pen={l.key} data-situacao={l.situacao}>
                <td className="nome">{nomeDaLinha(l.key, lang)}</td>
                <td className="def">{mm(l.definido, lang)}</td>
                {l.celulas.map((c) => <td key={`p${c.escala}`} className={fora(c.pdf, c.esperado)}>{lista(c.pdf, lang)}</td>)}
                {l.celulas.map((c) => <td key={`d${c.escala}`} className={fora(c.dxf, c.esperado)}>{lista(c.dxf, lang)}</td>)}
                <td className={`res ${l.situacao}`}>{resultadoDaLinha(l, lang)}</td>
              </tr>
            )}
            {temAfinada(l) && (
              <tr data-pen={l.key} data-situacao="afinada">
                <td className="nome">{nomeDaLinha(l.key, lang)}</td>
                <td className="def">{mm(l.definido, lang)}</td>
                {l.celulas.map((c) => <td key={`p${c.escala}`}>{lista(c.afinadas.pdf, lang)}</td>)}
                {l.celulas.map((c) => <td key={`d${c.escala}`}>{lista(c.afinadas.dxf, lang)}</td>)}
                <td className="res afinada">{tr('fitted')}</td>
              </tr>
            )}
          </Fragment>
        ))}
      </tbody>
    </table>
  );

  return (
    <div className="pen-conf">
      <div className="pen-conf-barra">
        {folhas.length > 0 ? (
          <>
            <span>{tr('sheet')}</span>
            <Lista
              ariaLabel={tr('sheet')} ajustar value={sheetId}
              opcoes={folhas.map((s) => ({ valor: s.id, rotulo: `${s.number} ${s.name}` }))}
              onChange={(v) => { setEscolhida(v); setResultado(null); }}
            />
          </>
        ) : (
          <span>{tr('noSheet')}</span>
        )}
        <Botao variante="primary" disabled={!table || ocupado} onClick={() => void conferir()}>{tr(folhas.length ? 'check' : 'checkPlan')}</Botao>
        <Botao disabled={!table} onClick={regua}>{tr('ruler')}</Botao>
        <Botao disabled={!resultado} onClick={() => resultado && baixarPorAncora({ nome: 'penas.txt', conteudo: relatorioEmTexto(resultado, lang) })}>{tr('save')}</Botao>
      </div>
      <h3>{tr('heading')}</h3>
      <Dica>{tr(table ? 'intro' : 'noTable')}</Dica>
      {aviso && <div className="pen-conf-aviso" role="status">{aviso}</div>}
      {resultado && presentes.length === 0 && <div className="pen-conf-resumo">{tr('empty')}</div>}
      {resultado && presentes.length > 0 && (
        <>
          <div className="pen-conf-resumo" role="status">
            {tr('summary', { n: conferidas.length, d: conferidas.filter((l) => l.situacao === 'diferente').length })}
            {presentes.some((l) => l.situacao === 'arredondado') && ` ${tr('summaryRounded', { n: presentes.filter((l) => l.situacao === 'arredondado').length })}`}
            {afinadas > 0 && ` ${tr('summaryFitted', { n: afinadas })}`}
          </div>
          {resultado.semNome > 0 && <div className="pen-conf-aviso">{tr('unnamed', { n: resultado.semNome })}</div>}
          {tabela(presentes)}
          {ausentes.length > 0 && (
            <details>
              <summary>{tr('absentRows', { n: ausentes.length })}</summary>
              {tabela(ausentes)}
            </details>
          )}
        </>
      )}
      {table && (
        <details className="pen-conf-previa">
          <summary>{tr('preview')}</summary>
          <PenasPreviaView table={table} escalaInicial={resultado?.escalas[0] ?? 100} />
        </details>
      )}
    </div>
  );
}
