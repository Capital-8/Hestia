import { useRef, useState, type ReactElement } from 'react';
import {
  exportOpeningTypes,
  importOpeningTypes,
  openingFavorites,
  type ImportOpeningTypesResult,
  type Id,
  type OpeningType,
} from '@hestia/model';
import { editor, useProject } from '../../../editor/controller.ts';
import { saveText } from '../../../editor/saveText.ts';
import { useUi } from '../../../editor/state.ts';
import { resolveText, useT, type Dict, type Lang, type TextLike } from '../../../editor/i18n.ts';
import { Botao } from '../../kit/index.ts';
import { comRascunho, copiaDoRascunho } from './duplicaTipo.ts';

/** Nome do arquivo de tipos de esquadria gerado pela biblioteca (muda com o idioma). */
const arquivoTipos = (lang: Lang): string => (lang === 'en' ? 'opening-types.hestia-types.json' : 'tipos-esquadrias.hestia-tipos.json');

type Traduzir = (key: keyof Dict, args?: Record<string, string | number>) => string;

/** Frase do resultado da importação, para a barra de status e para o diálogo. */
function resumoDaImportacao(r: ImportOpeningTypesResult, tr: Traduzir): string {
  if (r.imported.length === 0 && r.skipped.length === 0) return tr('dlo_msg_import_empty');
  const pulados = r.skipped.length > 0
    ? tr(r.skipped.length === 1 ? 'dlo_msg_import_skipped_one' : 'dlo_msg_import_skipped_many', { n: r.skipped.length })
    : '';
  return tr(r.imported.length === 1 ? 'dlo_msg_import_done_one' : 'dlo_msg_import_done_many', { n: r.imported.length, skipped: pulados });
}

/**
 * Ações da biblioteca sobre o tipo em edição: duplicar, exportar (o tipo, ou os favoritos) e importar um arquivo.
 * Cada ação grava (ou gera o arquivo) e mostra o resultado na barra de status e logo abaixo dos botões.
 */
export function OpeningTypeLibraryActions({ type, onDuplicated }: { type: OpeningType; onDuplicated?: (copia: OpeningType, antigoId: Id) => void }): ReactElement {
  const p = useProject();
  const { t, lang } = useT();
  const entrada = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<TextLike | null>(null);
  const [resultado, setResultado] = useState<ImportOpeningTypesResult | null>(null);
  const favoritos = openingFavorites(p).filter((id) => p.openingTypes[id]);
  const falha = (e: unknown): string => (e instanceof Error ? e.message : t('dlo_err_unknown'));

  const diz = (texto: TextLike): void => {
    setMsg(texto);
    useUi.setState({ status: texto });
  };

  /** Cópia com nome e código novos (a mesma do "Duplicar" do cabeçalho); a cópia passa a ser o tipo em edição. */
  const duplica = (): void => {
    try {
      const copia = copiaDoRascunho(editor.project, type, lang);
      editor.store.exec({ type: 'upsertOpeningType', openingType: copia }, t('dlo_cmd_duplicate_type'));
      useUi.setState({ dialogArg: copia.id });
      setResultado(null);
      diz({ key: 'dlo_msg_duplicated', args: { name: copia.name } });
      onDuplicated?.(copia, type.id);
    } catch (e) {
      diz(falha(e));
    }
  };

  const exporta = async (ids: string[]): Promise<void> => {
    try {
      const arquivo = exportOpeningTypes(comRascunho(editor.project, type), ids);
      diz(await saveText(arquivoTipos(lang), JSON.stringify(arquivo, null, 2) + '\n'));
    } catch (e) {
      diz(falha(e));
    }
  };

  /** Lê o arquivo escolhido e grava os tipos numa só transação (um Desfazer desfaz a importação inteira). */
  const importa = async (arq: File | undefined): Promise<void> => {
    if (!arq) return;
    let dado: unknown;
    try {
      dado = JSON.parse(await arq.text());
    } catch {
      setResultado(null);
      diz(t('dlo_err_json'));
      return;
    }
    try {
      const r = importOpeningTypes(editor.project, dado);
      if (r.commands.length > 0) editor.store.exec({ type: 'batch', commands: r.commands }, t('dlo_cmd_import'));
      setResultado(r);
      diz(resumoDaImportacao(r, t));
    } catch (e) {
      setResultado(null);
      diz(falha(e));
    }
  };

  return (
    <div className="op-lib-actions">
      <div className="op-lib-title">{t('col_type')}</div>
      <div className="op-lib-acoes">
        <Botao variante="small" onClick={duplica}>{t('dlo_btn_duplicate_short')}</Botao>
        <Botao variante="small" onClick={() => void exporta([type.id])}>{t('dlo_btn_export')}</Botao>
        {favoritos.length > 0 ? (
          <Botao variante="small" onClick={() => void exporta(favoritos)}>
            {t('dlo_btn_export_favorites', { n: favoritos.length })}
          </Botao>
        ) : null}
        <Botao variante="small" onClick={() => entrada.current?.click()}>{t('dlo_btn_import')}</Botao>
        <input
          ref={entrada}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            void importa(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </div>
      {msg ? <p role="status" className="op-lib-msg">{resolveText(msg, lang)}</p> : null}
      {resultado && resultado.skipped.length > 0 ? (
        <ul aria-label={t('dlo_aria_skipped')} className="op-lib-pulados">
          {resultado.skipped.map((s, i) => (
            <li key={`${i}-${s.name}`}>
              <b>{s.name}</b>: {s.reason}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
