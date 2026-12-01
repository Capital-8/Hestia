import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { derivarContornosParedesDaMassa, servicoMassa, SEGMENTO_MINIMO_PADRAO, TOLERANCIA_PAREDE_PADRAO } from '@hestia/engine';
import { comandoDerivarParedes, type CadeiaDerivadaParedes, type Id } from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { Check } from '../fields.tsx';
import { CampoNumero, Dica, LinhaCampo, Lista, Rodape } from '../kit/index.ts';
import { Dialog } from './Dialog.tsx';
import { massaUnicaSelecionada, niveisDaMassa } from './massPisosForm.ts';
import { motivoNaoGerarParedes, notaDaFaceInclinada, tiposDeParede } from './massParedesForm.ts';

/**
 * Diálogo "Paredes da massa" (ficha D2, plano de massa A.6 e A.7): para a massa selecionada, uma cadeia de paredes por nível marcado, pelo
 * contorno simplificado da massa. A prévia vem do motor (kernel); sem kernel o diálogo diz isso e Gerar fica desligado. Gerar é UMA
 * transação (um Ctrl+Z desfaz tudo) e rodar de novo substitui as paredes geradas antes pela mesma massa nos níveis marcados.
 */
export function MassParedesDialog(): ReactElement {
  const p = useProject();
  const { t, lang } = useT();
  const selecao = useUi((s) => s.selection);
  const massa = massaUnicaSelecionada(p, selecao);
  const close = (): void => useUi.setState({ dialog: null, dialogArg: null });
  // O kernel pode ficar pronto depois de abrir o diálogo: a prévia é refeita quando isso acontece (como nos pisos).
  const [, refazer] = useState(0);
  useEffect(() => servicoMassa().aoMudarPronto(() => refazer((n) => n + 1)), []);

  const [niveis, setNiveis] = useState<Id[]>(() => (massa ? niveisDaMassa(p, massa) : []));
  const [typeId, setTypeId] = useState<Id>(() => tiposDeParede(p)[0]?.id ?? '');
  const [tolerancia, setTolerancia] = useState<number>(TOLERANCIA_PAREDE_PADRAO);
  const [segmentoMinimo, setSegmentoMinimo] = useState<number>(SEGMENTO_MINIMO_PADRAO);
  const [erro, setErro] = useState('');

  const niveisDoProjeto = useMemo(() => [...p.levels].sort((a, b) => a.elevation - b.elevation), [p.levels]);
  const tipos = tiposDeParede(p);
  const motivo = motivoNaoGerarParedes({ niveis, typeId, tolerancia, segmentoMinimo }, massa !== null);
  // Sem memo: o serviço guarda as fatias por projeto, e a prévia precisa refazer-se quando o kernel fica pronto (`refazer`).
  const opcoes = { tolerancia, segmentoMinimo };
  const previa = massa && motivo === null ? derivarContornosParedesDaMassa(p, massa.id, niveis, opcoes, servicoMassa()) : null;
  const paredes = previa ? previa.porNivel.reduce((s, n) => s + n.cadeias.reduce((q, c) => q + c.length, 0), 0) : 0;
  const nota = massa ? notaDaFaceInclinada(servicoMassa().avisos(p), massa.id) : null;
  const nomeDoNivel = (id: Id): string => p.levels.find((l) => l.id === id)?.name ?? id;

  const alternarNivel = (id: Id): void => {
    setErro('');
    setNiveis((atual) => (atual.includes(id) ? atual.filter((x) => x !== id) : niveisDoProjeto.map((l) => l.id).filter((x) => x === id || atual.includes(x))));
  };

  const gerar = (): void => {
    if (!massa || !previa || motivo !== null) return;
    const cadeias: CadeiaDerivadaParedes[] = previa.porNivel.flatMap((n) =>
      n.cadeias.map((pontos) => ({ nivelId: n.nivelId, pontos, topoNivelId: n.topoNivelId, altura: n.altura })),
    );
    if (cadeias.length === 0) {
      setErro(t('ui_mw_none'));
      return;
    }
    try {
      editor.store.exec(comandoDerivarParedes(p, { massaId: massa.id, typeId, niveis, cadeias }, lang), 'ui_mw_undo', lang);
      close();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    }
  };

  const aviso = erro || (motivo ? t(motivo) : previa === null ? t('ui_mw_no_kernel') : '');
  const pode = motivo === null && previa !== null && paredes > 0;

  return (
    <Dialog
      title={t('ui_mw_title')}
      sub={t('ui_mw_sub')}
      size="mid"
      onClose={close}
      footer={
        <Rodape
          esquerda={<span aria-live="polite" className="dlg-muted">{aviso}</span>}
          onCancelar={close}
          onOk={gerar}
          okDesabilitado={!pode}
          rotuloOk={t('ui_mw_btn_gerar')}
        />
      }
    >
      <div className="dlg-col">
        <Dica>{t('ui_mw_levels_hint')}</Dica>
        <div role="group" aria-label={t('ui_mw_levels')} className="dlg-col-4">
          {niveisDoProjeto.map((l) => (
            <Check key={l.id} id={`mw-nivel-${l.id}`} checked={niveis.includes(l.id)} onChange={() => alternarNivel(l.id)}>
              {l.name}
            </Check>
          ))}
        </div>

        <LinhaCampo rotulo={t('ui_mw_tipo')} id="mw-tipo-id">
          {(id) => (
            <Lista
              id={id}
              value={typeId}
              onChange={(v) => {
                setTypeId(v);
                setErro('');
              }}
              opcoes={tipos.map((x) => ({ valor: x.id, rotulo: x.name }))}
            />
          )}
        </LinhaCampo>

        <LinhaCampo rotulo={t('ui_mw_tol')} id="mw-tol">
          {(id) => (
            <CampoNumero
              id={id}
              value={tolerancia}
              quantity="length"
              width={72}
              onCommit={(v) => {
                setErro('');
                setTolerancia(v);
              }}
            />
          )}
        </LinhaCampo>
        <LinhaCampo rotulo={t('ui_mw_min')} id="mw-min">
          {(id) => (
            <CampoNumero
              id={id}
              value={segmentoMinimo}
              quantity="length"
              width={72}
              onCommit={(v) => {
                setErro('');
                setSegmentoMinimo(v);
              }}
            />
          )}
        </LinhaCampo>

        {previa ? (
          <Dica>
            {t('ui_mw_preview', { n: paredes, m: previa.porNivel.length })}
            {previa.semFatia.length > 0 ? ` · ${t('ui_mw_skipped', { niveis: previa.semFatia.map(nomeDoNivel).join(', ') })}` : ''}
            {previa.semAltura.length > 0 ? ` · ${t('ui_mw_zero', { niveis: previa.semAltura.map(nomeDoNivel).join(', ') })}` : ''}
          </Dica>
        ) : null}
        {nota ? <Dica>{t(nota)}</Dica> : null}
      </div>
    </Dialog>
  );
}
