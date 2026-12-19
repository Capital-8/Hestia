import type { Familia } from '@hestia/model';
import { useRef, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Aviso, Botao } from '../kit/index.ts';
import { camadasDaFamilia } from './camadas.ts';
import { copiaParaTipo, type TipoCriadorId } from './criadorMoveis.ts';
import { aberturaNoEditor, registrarIdAberto } from './familiaNovo.ts';
import { useFamilia } from './familiaStore.ts';

/** Mensagem da faixa: sucesso (status) ou erro (alert). */
export interface AvisoMeusModelos {
  texto: string;
  erro: boolean;
}

/**
 * Família a abrir ao clicar num cartão: um modelo guardado em "Meus modelos" reabre como é (mesmo id e nome, sem
 * criar "(nova)"); um modelo da biblioteca abre como cópia editável do tipo escolhido.
 */
export function familiaParaAbrir(familia: Familia, deMeus: boolean, tipo: TipoCriadorId | null): Familia {
  if (!deMeus) return copiaParaTipo(familia, tipo);
  const copia = structuredClone(familia);
  if (tipo !== null) copia.criadorTipo = tipo;
  return copia;
}

/** Abre a família no editor — galeria, "Meus modelos", recentes ou "Editar componente" do projeto — preservando o id. */
export function abrirFamiliaNoEditor(familia: Familia, tipo: TipoCriadorId | null): void {
  const alvo = structuredClone(familia);
  if (tipo !== null) alvo.criadorTipo = tipo;
  registrarIdAberto(alvo.id);
  const estado = useFamilia.getState();
  estado.novaFamilia(alvo);
  const abertura = aberturaNoEditor(alvo);
  const camadas = camadasDaFamilia(alvo.categoria, alvo.criadorTipo);
  estado.set({
    aberta: true,
    dialogo: null,
    vista: '3d',
    modo3d: 'selecionar',
    vaosMarcados: [],
    vaoSel: abertura.vaoSel,
    camadaAtiva: camadas[0]!,
    alvoSelecao: 'peca',
  });
  estado.selecionarPeca(abertura.peca);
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
