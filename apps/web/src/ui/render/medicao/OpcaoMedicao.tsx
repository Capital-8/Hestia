/** Opção, roteiro e resultado da medição, na aba de qualidade do painel Render (app de teste). */
import { useState, type ReactElement } from 'react';
import { entregarArquivo } from '../../../editor/entregarArquivo.ts';
import { useMedicao, type SituacaoRoteiro } from '../../../render/medicao/estado.ts';
import { useTextosMedicao, type TextosMedicao } from '../../../render/medicao/textos.ts';
import { ToggleField } from '../panel/fields.tsx';

const aviso = (t: TextosMedicao, s: SituacaoRoteiro): string | null =>
  ({ parado: null, pronto: null, rodando: t.rodando, interrompido: t.interrompido, 'sem-previa': t.semPrevia, 'sem-dados': t.semDados })[s];

export function OpcaoMedicao(): ReactElement {
  const t = useTextosMedicao();
  const ligado = useMedicao((s) => s.ligado);
  const situacao = useMedicao((s) => s.situacao);
  const resultado = useMedicao((s) => s.resultado);
  const [retorno, setRetorno] = useState<string | null>(null);
  const rodando = situacao === 'rodando';

  const copiar = (): void => {
    void navigator.clipboard.writeText(resultado ?? '').then(
      () => setRetorno(t.copiado),
      () => setRetorno(t.falhou),
    );
  };
  const salvar = (): void => {
    void entregarArquivo({ nome: 'medicao-atraso.txt', conteudo: resultado ?? '' }).then((e) => {
      if (e === 'falhou') setRetorno(t.falhou);
    });
  };

  return (
    <section className="rp-sec is-open" data-section="medicao" data-enabled="true">
      <div className="rp-sec-head">
        <span className="rp-sec-title">{t.secao}</span>
      </div>
      <div className="rp-sec-body">
        <ToggleField id="rp-medicao" label={t.opcao} hint={t.dica} scope="session" checked={ligado} onCommit={(v) => useMedicao.getState().definirLigado(v)} />
        <button
          type="button"
          className="rp-btn"
          onClick={() => {
            setRetorno(null);
            if (rodando) useMedicao.getState().pararRoteiro();
            else useMedicao.getState().iniciarRoteiro(t);
          }}
        >
          {rodando ? t.parar : t.iniciar}
        </button>
        <p role="status">{retorno ?? aviso(t, situacao)}</p>
        {resultado ? (
          <>
            <pre style={{ margin: 0, maxHeight: 320, overflow: 'auto', font: '10px var(--font-mono)', whiteSpace: 'pre-wrap', userSelect: 'text' }}>{resultado}</pre>
            <button type="button" className="rp-btn" onClick={copiar}>
              {t.copiar}
            </button>
            <button type="button" className="rp-btn" onClick={salvar}>
              {t.salvar}
            </button>
          </>
        ) : null}
      </div>
    </section>
  );
}
