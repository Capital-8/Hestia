/**
 * Painel de informações do visualizador (W35c): nome, tipo, resolução, data, tamanho, pasta e o que
 * vier do `.json` ao lado da captura (amostras, renderizador, qualidade, exposição, câmera).
 *
 * O JSON é dado, não texto de interface: só os rótulos conhecidos são traduzidos; chaves
 * desconhecidas aparecem como estão. As chaves são ordenadas por code point para o painel ser
 * determinístico entre execuções (regra 10).
 */

import type { ReactElement } from 'react';
import { useT, type Dict } from '../../../../editor/i18n.ts';
import { formatarData, formatarResolucao, formatarTamanho, type MedidaCaptura } from '../capturas.ts';
import type { InfoVisualizador, ItemVisualizador } from './nucleo.ts';

/** Rótulos traduzidos das chaves conhecidas do `.json` (o resto sai com o nome cru). */
const ROTULOS_JSON: Readonly<Record<string, string>> = {
  samples: 'rv_viewer_info_samples',
  amostras: 'rv_viewer_info_samples',
  engine: 'rv_viewer_info_engine',
  renderer: 'rv_viewer_info_engine',
  renderizador: 'rv_viewer_info_engine',
  quality: 'rv_viewer_info_quality',
  qualidade: 'rv_viewer_info_quality',
  exposure: 'rv_viewer_info_exposure',
  exposicao: 'rv_viewer_info_exposure',
  exposure_ev: 'rv_viewer_info_exposure',
  camera: 'rv_viewer_info_camera',
  camara: 'rv_viewer_info_camera',
};

/** Valor de JSON legível numa linha (objetos viram JSON compacto; listas, itens separados). */
export function valorDeInfo(valor: unknown): string {
  if (valor === null || valor === undefined) return '—';
  if (typeof valor === 'string') return valor;
  if (typeof valor === 'number' || typeof valor === 'boolean') return String(valor);
  if (Array.isArray(valor)) return valor.map(valorDeInfo).join(', ');
  try {
    return JSON.stringify(valor);
  } catch {
    return String(valor);
  }
}

function rotuloJson(chave: string): string {
  return ROTULOS_JSON[chave.toLowerCase()] ?? chave;
}

export interface PainelInformacoesProps {
  item: ItemVisualizador;
  medida: MedidaCaptura | null;
  info: InfoVisualizador | null;
  pasta: string | null;
}

export function PainelInformacoes({ item, medida, info, pasta }: PainelInformacoesProps): ReactElement {
  const { t, lang } = useT();
  const linhas = info
    ? Object.entries(info).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    : [];
  return (
    <aside className="rvv-info" aria-label={t('rv_viewer_info_aria')}>
      <h3 className="rvv-info-titulo">{t('rv_viewer_info')}</h3>
      <dl className="rvv-info-lista">
        <div>
          <dt>{t('rv_viewer_info_name')}</dt>
          <dd>{item.nome}</dd>
        </div>
        <div>
          <dt>{t('rv_viewer_info_type')}</dt>
          <dd>{item.tipo === 'video' ? t('rv_viewer_media_video') : t('rv_viewer_media_image')}</dd>
        </div>
        <div>
          <dt>{t('rv_viewer_info_resolution')}</dt>
          <dd>{formatarResolucao(medida)}</dd>
        </div>
        <div>
          <dt>{t('rv_viewer_info_date')}</dt>
          <dd>{formatarData(item.modificadoEpochMs ?? 0, lang)}</dd>
        </div>
        <div>
          <dt>{t('rv_viewer_info_size')}</dt>
          <dd>{formatarTamanho(item.tamanhoBytes ?? -1, lang)}</dd>
        </div>
        {pasta ? (
          <div>
            <dt>{t('rv_viewer_info_folder')}</dt>
            <dd>{pasta}</dd>
          </div>
        ) : null}
      </dl>
      {linhas.length > 0 ? (
        <section className="rvv-info-json" aria-label={t('rv_viewer_info_json')}>
          <h4>{t('rv_viewer_info_json')}</h4>
          <dl className="rvv-info-lista">
            {linhas.map(([chave, valor]) => {
              const rotulo = rotuloJson(chave);
              return (
                <div key={chave}>
                  <dt>{rotulo.startsWith('rv_viewer_') ? t(rotulo as keyof Dict) : rotulo}</dt>
                  <dd>{valorDeInfo(valor)}</dd>
                </div>
              );
            })}
          </dl>
        </section>
      ) : null}
    </aside>
  );
}
