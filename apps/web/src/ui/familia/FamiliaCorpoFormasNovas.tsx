import { editarCorpo, type FormaCorpo, type PadraoGrelha } from '@hestia/model';
import type { ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Lista } from '../kit/index.ts';
import { CampoCorpo } from './FamiliaCorpoCampo.tsx';
import { ROTULO_PERFIL, comCampo, executarCorpo, lerCampo, type ChaveI18n } from './familiaCorpo.ts';

/*
 * Forma por seções e grelha: as medidas básicas são editáveis; o desenho (perfis, contorno, percurso) fica só para leitura.
 */

const PADROES: readonly PadraoGrelha[] = ['rasgos', 'aletas', 'furos', 'furosAlongados'];
const ROTULO_PADRAO: Readonly<Record<PadraoGrelha, ChaveI18n>> = {
  rasgos: 'fam_corpo_grelha_rasgos',
  aletas: 'fam_corpo_grelha_aletas',
  furos: 'fam_corpo_grelha_furos',
  furosAlongados: 'fam_corpo_grelha_furos_alongados',
};

export function SecoesEditor({ corpoId, forma }: { corpoId: string; forma: Extract<FormaCorpo, { tipo: 'secoes' }> }): ReactElement {
  const { t } = useT();
  const gravar = (nova: FormaCorpo): string | null => executarCorpo('Editar medida', (f) => editarCorpo(f, corpoId, { forma: nova }));
  const ponta = (nome: 'arredondarInicio' | 'arredondarFim', rotulo: string): ReactElement => (
    <CampoCorpo key={`${nome}:${lerCampo(forma, nome)}`} id={`fcf-${corpoId}-${nome}`} rotulo={rotulo} valor={lerCampo(forma, nome)} opcional gravar={(texto) => gravar(comCampo(forma, nome, texto))} />
  );
  return (
    <div className="fam-grp">
      <div className="fam-gh">{t('fam_corpo_medidas')}</div>
      {forma.secoes.map((s, k) => (
        <CampoCorpo
          key={`${k}:${s.posicao}`}
          id={`fcf-${corpoId}-secao-${k}`}
          rotulo={`${t('fam_corpo_secao')} ${k + 1} (${t(ROTULO_PERFIL[s.perfil.tipo])})`}
          valor={s.posicao}
          gravar={(texto) => gravar({ ...forma, secoes: forma.secoes.map((x, i) => (i === k ? { ...x, posicao: texto } : x)) })}
        />
      ))}
      {ponta('arredondarInicio', t('fam_corpo_arredondar_inicio'))}
      {ponta('arredondarFim', t('fam_corpo_arredondar_fim'))}
      <div className="fam-hint">{t('fam_corpo_desenho_leitura')}</div>
    </div>
  );
}

export function GrelhaEditor({ corpoId, forma }: { corpoId: string; forma: Extract<FormaCorpo, { tipo: 'grelha' }> }): ReactElement {
  const { t } = useT();
  const gravar = (nova: FormaCorpo): string | null => executarCorpo('Editar medida', (f) => editarCorpo(f, corpoId, { forma: nova }));
  const campo = (nome: string, rotulo: ChaveI18n, opcional = false): ReactElement => (
    <CampoCorpo
      key={`${nome}:${lerCampo(forma, nome)}`}
      id={`fcf-${corpoId}-${nome}`}
      rotulo={t(rotulo)}
      valor={lerCampo(forma, nome)}
      opcional={opcional}
      gravar={(texto) => gravar(opcional && texto.trim() === '' ? (Object.fromEntries(Object.entries(forma).filter(([c]) => c !== nome)) as typeof forma) : comCampo(forma, nome, texto))}
    />
  );
  return (
    <div className="fam-grp">
      <div className="fam-gh">{t('fam_corpo_medidas')}</div>
      <div className="fam-row"><label htmlFor={`fcf-${corpoId}-padrao`}>{t('fam_corpo_grelha_padrao')}</label>
        <Lista id={`fcf-${corpoId}-padrao`} value={forma.padrao} opcoes={PADROES.map((p) => ({ valor: p, rotulo: t(ROTULO_PADRAO[p]) }))} onChange={(v) => gravar({ ...forma, padrao: v as PadraoGrelha })} />
      </div>
      {campo('espessura', 'fam_corpo_grelha_espessura')}
      {campo('margem', 'fam_corpo_grelha_margem')}
      {campo('passo', 'fam_corpo_grelha_passo')}
      {campo('abertura', 'fam_corpo_grelha_abertura')}
      {campo('angulo', 'fam_corpo_angulo', true)}
      {forma.padrao === 'aletas' && campo('inclinacao', 'fam_corpo_grelha_inclinacao', true)}
      {(forma.padrao === 'aletas' || forma.padrao === 'rasgos') && campo('travessas', 'fam_corpo_grelha_travessas', true)}
      <div className="fam-hint">{t('fam_corpo_desenho_leitura')}</div>
    </div>
  );
}
