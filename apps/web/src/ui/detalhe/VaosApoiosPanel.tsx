import type { ReactElement } from 'react';
import { editor, useProject } from '../../editor/controller.ts';
import { dadosVaosApoios, editarEstriboDoVao, editarNegativaDoApoio, editarPositivaDoVao, reconciliarNegativasDaViga } from '../../editor/vaosApoios.ts';
import { fmtNum, useT } from '../../editor/i18n.ts';
import { Botao, CampoNumero, Lista } from '../kit/index.ts';

const BITOLAS_MM = [6.3, 8, 10, 12.5, 16, 20, 25];
const opcoesBitola = (atual: number, lang: Parameters<typeof fmtNum>[2]): { valor: string; rotulo: string }[] => (BITOLAS_MM.includes(atual) ? BITOLAS_MM : [...BITOLAS_MM, atual]).map((b) => ({ valor: String(b), rotulo: fmtNum(b, 1, lang) }));

/**
 * Painel "Vãos e apoios" da viga: um apoio por linha (pilar ou viga de apoio) com a negativa lançada sobre ele (barras,
 * bitola, camada, comprimento para cada lado) e, por vão, o espaçamento do estribo e o reforço positivo. Só lança e
 * edita o que o usuário decide; o app não dimensiona nada. Cada edição é um passo de desfazer.
 */
export function VaosApoiosPanel({ beamId, onMudou }: { beamId: string; onMudou: () => void }): ReactElement | null {
  const { t, lang } = useT();
  const project = useProject();
  const d = dadosVaosApoios(project, beamId);
  if (!d) return null;
  const rotuloNeg = t('det031_undo_negativa');
  const rotuloVao = t('det031_undo_vao');
  const neg = (apoio: Parameters<typeof editarNegativaDoApoio>[2], patch: Parameters<typeof editarNegativaDoApoio>[3]): void => {
    editarNegativaDoApoio(editor.store, beamId, apoio, patch, rotuloNeg);
    onMudou();
  };
  return (
    <section className="vaos-painel" aria-label={t('det031_vaos_titulo')}>
      <h3 className="vaos-titulo">{t('det031_vaos_titulo')}</h3>
      <div className="vaos-lista" role="table" aria-label={t('det031_vaos_apoios')}>
        <div className="vaos-linha vaos-cab" role="row">
          <span>{t('det031_vaos_apoios')}</span>
          <span>{t('det031_vaos_qtd')}</span>
          <span>{t('det031_vaos_bitola')}</span>
          <span>{t('det031_vaos_camada')}</span>
          <span>{t('det031_vaos_esq')}</span>
          <span>{t('det031_vaos_dir')}</span>
          <span />
        </div>
        {d.apoios.length === 0 ? <p className="vaos-vazio">{t('det031_vaos_sem_apoios')}</p> : null}
        {d.apoios.map(({ apoio, negativa, situacao }) => (
          <div key={apoio.id} className="vaos-linha" role="row" data-apoio={apoio.id} data-situacao={situacao ?? 'sem'}>
            <span className="vaos-nome">
              {apoio.nome} · {t(apoio.tipo === 'pilar' ? 'det031_vaos_apoio_pilar' : 'det031_vaos_apoio_viga')} · {fmtNum(apoio.s, 2, lang)} m
              {situacao === 'apoio-movido' ? <em> ({t('det031_vaos_movido')})</em> : null}
            </span>
            {negativa ? (
              <>
                <CampoNumero value={negativa.quantidade} decimals={0} min={1} onCommit={(v) => neg(apoio, { quantidade: v })} />
                <Lista value={String(negativa.bitolaMm)} opcoes={opcoesBitola(negativa.bitolaMm, lang)} ariaLabel={t('det031_vaos_bitola')} onChange={(v) => neg(apoio, { bitolaMm: Number(v) })} />
                <CampoNumero value={negativa.camada ?? 0} decimals={0} min={0} onCommit={(v) => neg(apoio, { camada: Math.round(v) })} />
                {/* units-ok: comprimento de barra em cm, a mesma unidade fixa das cotas de ferragem na prancha */}
                <CampoNumero value={negativa.esquerdaM} unit="cm" scale={100} decimals={0} min={0} onCommit={(v) => neg(apoio, { esquerdaM: v })} />
                {/* units-ok: comprimento de barra em cm, a mesma unidade fixa das cotas de ferragem na prancha */}
                <CampoNumero value={negativa.direitaM} unit="cm" scale={100} decimals={0} min={0} onCommit={(v) => neg(apoio, { direitaM: v })} />
                <Botao variante="secondary" onClick={() => neg(apoio, null)}>{t('det031_vaos_remover')}</Botao>
              </>
            ) : (
              <Botao variante="secondary" onClick={() => neg(apoio, 'sugerida')}>{t('det031_vaos_lancar')}</Botao>
            )}
          </div>
        ))}
        {d.orfas.map((n) => (
          <div key={`${n.apoioId ?? ''}@${n.s}`} className="vaos-linha vaos-orfa" role="row">
            <span className="vaos-nome">{t('det031_vaos_orfa')} · {fmtNum(n.s, 2, lang)} m</span>
          </div>
        ))}
        {d.orfas.length > 0 || d.apoios.some((a) => a.situacao === 'apoio-movido') ? (
          <Botao variante="secondary" onClick={() => { reconciliarNegativasDaViga(editor.store, beamId, rotuloNeg); onMudou(); }}>{t('det031_vaos_reconciliar')}</Botao>
        ) : null}
      </div>
      <h3 className="vaos-titulo">{t('det031_vaos_vaos')}</h3>
      <div className="vaos-lista">
        {d.vaos.map(({ vao, estriboCm, positiva }) => (
          <div key={vao.indice} className="vaos-linha vaos-vao" role="row" data-vao={vao.nome}>
            <span className="vaos-nome">{vao.nome} · {fmtNum(vao.ate - vao.de, 2, lang)} m</span>
            <span className="vaos-rotulo">{t('det031_vaos_estribo')}</span>
            {estriboCm !== null ? (
              <CampoNumero value={estriboCm} decimals={0} min={1} onCommit={(v) => { editarEstriboDoVao(editor.store, beamId, vao, v, rotuloVao); onMudou(); }} />
            ) : <span />}
            <span className="vaos-rotulo">{t('det031_vaos_positiva')}</span>
            <CampoNumero value={positiva?.quantidade ?? 0} decimals={0} min={0} onCommit={(v) => { editarPositivaDoVao(editor.store, beamId, vao, v, positiva?.bitolaMm ?? 12.5, rotuloVao); onMudou(); }} />
            <Lista value={String(positiva?.bitolaMm ?? 12.5)} opcoes={opcoesBitola(positiva?.bitolaMm ?? 12.5, lang)} ariaLabel={t('det031_vaos_bitola')} onChange={(v) => { editarPositivaDoVao(editor.store, beamId, vao, positiva?.quantidade ?? 2, Number(v), rotuloVao); onMudou(); }} />
          </div>
        ))}
      </div>
    </section>
  );
}
