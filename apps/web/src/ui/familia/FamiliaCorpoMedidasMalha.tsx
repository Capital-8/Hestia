import { editarCorpo, type Corpo } from '@hestia/model';
import type { ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { CampoCorpo } from './FamiliaCorpoCampo.tsx';
import { comCampo, executarCorpo, lerCampo } from './familiaCorpo.ts';

/** Largura, profundidade e altura (fórmulas) da malha editável: esticar o corpo estica a malha inteira. */
export function FamiliaCorpoMedidasMalha({ corpo }: { corpo: Corpo }): ReactElement {
  const { t } = useT();
  const forma = corpo.forma;
  const campo = (nome: 'largura' | 'profundidade' | 'altura', rotulo: string): ReactElement => (
    <CampoCorpo
      key={`${nome}:${lerCampo(forma, nome)}`}
      id={`fcf-${corpo.id}-${nome}`}
      rotulo={rotulo}
      valor={lerCampo(forma, nome)}
      gravar={(texto) => executarCorpo('Editar medida', (f) => editarCorpo(f, corpo.id, { forma: comCampo(forma, nome, texto) }))}
    />
  );
  return (
    <>
      {campo('largura', t('fam_corpo_malha_largura'))}
      {campo('profundidade', t('fam_corpo_malha_profundidade'))}
      {campo('altura', t('fam_corpo_malha_altura'))}
    </>
  );
}
