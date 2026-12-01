import { useState, type ReactElement } from 'react';
import type { TexturaItem } from '@hestia/io';
import { useT, type Lang } from '../../../editor/i18n.ts';
import { urlDoMapa } from '../../../editor/texturasOnline.ts';
import { Botao, Dica, Secao } from '../../kit/index.ts';
import { rotuloCategoria } from './texturasLogic.ts';

interface Props {
  item: TexturaItem;
  base: string;
  lang: Lang;
  /** Tamanho dos mapas já formatado (ex.: "12,3"). */
  mb: string;
  podeAplicar: boolean;
  semMaterial: boolean;
  /** O material selecionado já usa esta textura. */
  atual: boolean;
  onCriar: () => void;
  onAplicar: () => void;
}

type ChaveMapa = 'cor' | 'normal' | 'rugosidade';
const MAPAS_PREVIA: ReadonlyArray<{ chave: ChaveMapa; rotulo: 'dlt_tex_map_color' | 'dlt_tex_map_normal' | 'dlt_tex_map_roughness' }> = [
  { chave: 'cor', rotulo: 'dlt_tex_map_color' },
  { chave: 'normal', rotulo: 'dlt_tex_map_normal' },
  { chave: 'rugosidade', rotulo: 'dlt_tex_map_roughness' },
];

/** Pré-visualização da textura em tamanho original (cor, normal ou rugosidade; cada mapa só baixa quando escolhido) e as duas ações. */
export function TexturasPrevia({ item, base, lang, mb, podeAplicar, semMaterial, atual, onCriar, onAplicar }: Props): ReactElement {
  const { t } = useT();
  const [mapa, setMapa] = useState<ChaveMapa>('cor');
  const disponiveis = MAPAS_PREVIA.filter((m) => item.mapas[m.chave] !== undefined);
  // Textura trocada para uma sem o mapa escolhido: volta à cor.
  const chave: ChaveMapa = item.mapas[mapa] !== undefined ? mapa : 'cor';
  const src = urlDoMapa(base, item.mapas[chave] ?? item.mapas.cor);
  return (
    <>
      {disponiveis.length > 1 ? (
        <div className="tex-mapas" role="group" aria-label={t('dlt_tex_map_label')}>
          {disponiveis.map((m) => (
            <Botao key={m.chave} variante="small" ligado={chave === m.chave} aria-pressed={chave === m.chave} onClick={() => setMapa(m.chave)}>
              {t(m.rotulo)}
            </Botao>
          ))}
        </div>
      ) : null}
      {/* `key` recria o estado de carregamento quando a textura ou o mapa muda. O mapa vem inteiro, em tamanho original. */}
      <PreviaImagem key={src} src={src} alt={item.nome} />
      <a className="kit-dica" href={src} target="_blank" rel="noopener noreferrer">{t('dlt_tex_open_original')}</a>
      <Secao titulo={item.nome}>
        <Dica>
          {rotuloCategoria(item.categoria, lang)} · {t('dlt_tex_size', { mb })}
        </Dica>
        <Dica>{t('dlt_tex_future_note')}</Dica>
        <div className="tex-acoes" role="group" aria-label={t('dlt_tex_actions_label')}>
          <Botao variante="primary" onClick={onCriar}>{t('dlt_tex_create')}</Botao>
          <Botao disabled={!podeAplicar} aria-describedby={semMaterial ? 'tex-sem-material' : undefined} onClick={onAplicar}>
            {t('dlt_tex_apply')}
          </Botao>
          {semMaterial ? <Dica><span id="tex-sem-material">{t('dlt_tex_apply_none')}</span></Dica> : null}
        </div>
        {atual ? <p className="tex-atual">✓ {t('dlt_tex_current')}</p> : null}
      </Secao>
    </>
  );
}

function PreviaImagem({ src, alt }: { src: string; alt: string }): ReactElement {
  const { t } = useT();
  const [fase, setFase] = useState<'carregando' | 'ok' | 'erro'>('carregando');
  return (
    <div className="tex-previa-img">
      {fase !== 'ok' ? <Dica>{fase === 'erro' ? t('dlt_tex_preview_error') : t('dlt_tex_preview_loading')}</Dica> : null}
      <img
        src={src}
        alt={alt}
        className={fase === 'ok' ? 'tex-previa-on' : 'tex-previa-off'}
        onLoad={() => setFase('ok')}
        onError={() => setFase('erro')}
      />
    </div>
  );
}
