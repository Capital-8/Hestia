import { memo, useMemo, useState, type ReactElement } from 'react';
import {
  filtrarBibliotecaMateriais,
  type CategoriaFiltroBiblioteca,
  type FiltroUsoBiblioteca,
  type Id,
  type Material,
} from '@hestia/model';
import { useT, type Dict } from '../../editor/i18n.ts';
import { Icon } from '../Icon.tsx';
import { CampoTexto } from '../kit/index.ts';
import { vars } from '../kit/vars.ts';
import { useFavoritosMateriais } from './favoritosMateriais.ts';
import { MaterialThumb } from './MaterialThumb.tsx';

const CATEGORIAS: ReadonlyArray<{ id: CategoriaFiltroBiblioteca; chave: keyof Dict }> = [
  { id: 'todos', chave: 'matpro_cat_todas' },
  { id: 'madeira', chave: 'render.materials.cat.wood' },
  { id: 'pedra', chave: 'render.materials.cat.stone' },
  { id: 'ceramica', chave: 'render.materials.cat.ceramic' },
  { id: 'tecido', chave: 'render.materials.cat.fabric' },
  { id: 'metal', chave: 'render.materials.cat.metal' },
  { id: 'vidro', chave: 'render.materials.cat.glass' },
  { id: 'tinta', chave: 'render.materials.cat.paint' },
];

export interface SeletorMateriaisProps {
  materiais: readonly Material[];
  /** Ids de materiais em uso no projeto (alimenta "Em uso" e "Não usados"). */
  usados: ReadonlySet<Id>;
  atual?: string | undefined;
  onEscolher: (material: Material) => void;
  /** Grade com miniaturas menores (painéis estreitos). */
  compacto?: boolean;
  /** Altura máxima da grade em px (variável CSS `--sm-altura`). */
  altura?: number;
  /** Cartões arrastáveis para o palco (aba Materiais do Render). */
  arrastavel?: boolean;
}

/**
 * Seletor ÚNICO de materiais: o mesmo componente no gerenciador, nos componentes, no editor de móveis e no Render.
 * Busca, categorias, favoritos e uso no projeto (com contagem), com miniaturas renderizadas pelo motor.
 */
export const SeletorMateriais = memo(function SeletorMateriais({
  materiais,
  usados,
  atual,
  onEscolher,
  compacto = false,
  altura,
  arrastavel = false,
}: SeletorMateriaisProps): ReactElement {
  const { t } = useT();
  const [busca, setBusca] = useState('');
  const [categoria, setCategoria] = useState<CategoriaFiltroBiblioteca>('todos');
  const [uso, setUso] = useState<FiltroUsoBiblioteca>('todos');
  const [soFavoritos, setSoFavoritos] = useState(false);
  const favoritos = useFavoritosMateriais((s) => s.ids);
  const alternarFavorito = useFavoritosMateriais((s) => s.alternar);

  const { itens, contagens } = useMemo(
    () => filtrarBibliotecaMateriais(materiais, usados, favoritos, { busca, categoria, uso, somenteFavoritos: soFavoritos }),
    [materiais, usados, favoritos, busca, categoria, uso, soFavoritos],
  );
  const nFavoritos = useMemo(() => materiais.filter((m) => favoritos.has(m.id)).length, [materiais, favoritos]);

  const chipsUso: ReadonlyArray<{ id: FiltroUsoBiblioteca; rotulo: string }> = [
    { id: 'todos', rotulo: t('matpro_f_todos', { n: contagens.todos }) },
    { id: 'em-uso', rotulo: t('matpro_f_em_uso', { n: contagens.emUso }) },
    { id: 'nao-usados', rotulo: t('matpro_f_nao_usados', { n: contagens.naoUsados }) },
  ];

  return (
    <div className="sm-root" data-testid="seletor-materiais">
      <div className="sm-top">
        <div className="sm-busca">
          <CampoTexto value={busca} onCommit={setBusca} onChange={setBusca} placeholder={t('matpro_busca')} ariaLabel={t('matpro_busca')} />
        </div>
      </div>
      <div className="sm-chips" role="group" aria-label={t('matpro_f_todos', { n: contagens.todos })}>
        {chipsUso.map((c) => (
          <button
            key={c.id}
            type="button"
            className="sm-chip"
            data-active={uso === c.id ? 'true' : undefined}
            aria-pressed={uso === c.id}
            onClick={() => setUso(c.id)}
          >
            {c.rotulo}
          </button>
        ))}
        <button
          type="button"
          className="sm-chip"
          data-active={soFavoritos ? 'true' : undefined}
          aria-pressed={soFavoritos}
          onClick={() => setSoFavoritos((v) => !v)}
        >
          {t('matpro_f_favoritos', { n: nFavoritos })}
        </button>
      </div>
      <div className="sm-chips" role="group" aria-label={t('matpro_cat_todas')}>
        {CATEGORIAS.map((c) => (
          <button
            key={c.id}
            type="button"
            className="sm-chip"
            data-active={categoria === c.id ? 'true' : undefined}
            aria-pressed={categoria === c.id}
            onClick={() => setCategoria(c.id)}
          >
            {t(c.chave)}
          </button>
        ))}
      </div>
      {itens.length === 0 ? (
        <p className="sm-vazio">{t('matpro_vazio')}</p>
      ) : (
        <div className="sm-grade" data-compacto={compacto ? 'true' : undefined} style={vars({ '--sm-altura': altura ? `${altura}px` : undefined })}>
          {itens.map((m) => {
            const fav = favoritos.has(m.id);
            return (
              <div key={m.id} className="sm-card-wrap" role="presentation">
                <button
                  type="button"
                  className="sm-card"
                  aria-pressed={atual === m.id}
                  aria-label={m.name}
                  title={m.name}
                  onClick={() => onEscolher(m)}
                >
                  <MaterialThumb material={m} size={96} selected={atual === m.id} draggable={arrastavel} />
                  <span className="sm-card-nome">{m.name}</span>
                </button>
                <button
                  type="button"
                  className="sm-fav"
                  aria-pressed={fav}
                  aria-label={fav ? t('matpro_fav_remover') : t('matpro_fav_add')}
                  title={fav ? t('matpro_fav_remover') : t('matpro_fav_add')}
                  onClick={() => alternarFavorito(m.id)}
                >
                  <Icon name={fav ? 'starFilled' : 'star'} size={12} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
});
