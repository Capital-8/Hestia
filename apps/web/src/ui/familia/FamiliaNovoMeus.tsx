import { useRef, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Aviso, Botao } from '../kit/index.ts';

/** Mensagem da faixa: sucesso (status) ou erro (alert). */
export interface AvisoMeusModelos {
  texto: string;
  erro: boolean;
}

export interface FaixaMeusModelosProps {
  aviso: AvisoMeusModelos | null;
  aoExportar: () => void;
  aoImportar: (arquivo: File) => void;
}

/**
 * Faixa de "Meus modelos" na tela inicial do criador: baixa a lista inteira num arquivo JSON (o mesmo formato de Abrir e
 * salvar) e importa um arquivo, mesclando por id. O botão Importar abre o seletor de arquivo escondido; a validação e a
 * mensagem ficam com a tela.
 */
export function FaixaMeusModelos({ aviso, aoExportar, aoImportar }: FaixaMeusModelosProps): ReactElement {
  const { t } = useT();
  const arquivoRef = useRef<HTMLInputElement | null>(null);
  return (
    <div className="fam-criador-faixa" role="group" aria-label={t('cr_modelo_meus')}>
      <Botao icone="save" onClick={aoExportar} title={t('fam_meus_exportar_dica')}>{t('fam_meus_exportar')}</Botao>
      <Botao icone="open" onClick={() => arquivoRef.current?.click()} title={t('fam_meus_importar_dica')}>{t('fam_meus_importar')}</Botao>
      <input
        ref={arquivoRef}
        type="file"
        accept=".json,application/json"
        hidden
        aria-label={t('fam_meus_importar')}
        onChange={(e) => {
          const arquivo = e.target.files?.[0];
          e.target.value = '';
          if (arquivo !== undefined) aoImportar(arquivo);
        }}
      />
      {aviso !== null && <Aviso nivel={aviso.erro ? 'erro' : 'info'}>{aviso.texto}</Aviso>}
    </div>
  );
}
