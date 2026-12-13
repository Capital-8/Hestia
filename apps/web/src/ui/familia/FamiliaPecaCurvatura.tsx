import { compilar, type Peca } from '@hestia/model';
import { useState, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { CampoTexto, LinhaCampo } from '../kit/index.ts';
import { executarPeca } from './familiaPecaAviso.ts';

/*
 * Inclinação e contorno curvo da CHAPA (0.2.9): o ângulo inclina a peça em torno da primeira medida do plano; o raio
 * arredonda os quatro cantos do retângulo; num polígono, uma lista de raios por vértice transforma cantos em arcos.
 * Tudo em fórmulas (grava pelo modelo, desfaz junto) e com a recusa no campo.
 */

export function FamiliaPecaCurvatura({ peca }: { peca: Peca }): ReactElement {
  const { t } = useT();
  const [erro, setErro] = useState<string | null>(null);
  const contorno = peca.contorno;
  const poligonal = contorno?.tipo === 'poligono';
  const raioCanto = contorno?.tipo === 'retangulo' ? contorno.raioCanto ?? '' : '';
  const raios = contorno?.tipo === 'poligono' ? (contorno.raios ?? []).join('; ') : '';

  const editar = (rotulo: string, receita: (alvo: Peca) => string | null): void => {
    setErro(executarPeca(rotulo, (f) => {
      const alvo = f.pecas.find((x) => x.id === peca.id);
      if (alvo === undefined) return `peça “${peca.id}” não existe`;
      return receita(alvo);
    }));
  };

  const gravarInclinacao = (texto: string): void => {
    editar('Editar inclinação da chapa', (alvo) => {
      if (texto.trim() === '') delete alvo.inclinacao;
      else alvo.inclinacao = texto.trim();
      return null;
    });
  };

  const gravarRaioCanto = (texto: string): void => {
    if (poligonal) return;
    editar('Arredondar cantos da chapa', (alvo) => {
      if (texto.trim() === '') {
        if (alvo.contorno?.tipo === 'retangulo') delete alvo.contorno;
        return null;
      }
      alvo.contorno = { tipo: 'retangulo', raioCanto: texto.trim() };
      return null;
    });
  };

  const gravarRaios = (texto: string): void => {
    if (!poligonal || contorno?.tipo !== 'poligono') return;
    const partes = texto.split(';').map((p) => p.trim());
    while (partes.length > 0 && partes[partes.length - 1] === '') partes.pop();
    for (const parte of partes) {
      if (parte === '') {
        setErro(t('famf_peca_raios_vertices_dica'));
        return;
      }
      const compilado = compilar(parte);
      if ('erro' in compilado) {
        setErro(compilado.erro.message);
        return;
      }
    }
    editar('Arredondar vértices do contorno', (alvo) => {
      if (alvo.contorno?.tipo !== 'poligono') return 'a peça perdeu o contorno poligonal';
      const novo = { ...alvo.contorno };
      if (partes.length === 0) delete novo.raios;
      else novo.raios = partes;
      alvo.contorno = novo;
      return null;
    });
  };

  return (
    <div className="fam-grp">
      <div className="fam-gh">{t('famf_peca_curvatura')}</div>
      <LinhaCampo rotulo={t('famf_peca_inclinacao')} dica={t('famf_peca_inclinacao_dica')}>
        {(id, descritoPor) => (
          <CampoTexto id={id} value={peca.inclinacao ?? ''} onCommit={gravarInclinacao} describedBy={descritoPor} ariaLabel={t('famf_peca_inclinacao')} />
        )}
      </LinhaCampo>
      {!poligonal && (
        <LinhaCampo rotulo={t('famf_peca_canto_raio')} dica={t('famf_peca_canto_raio_dica')}>
          {(id, descritoPor) => (
            <CampoTexto id={id} value={raioCanto} onCommit={gravarRaioCanto} describedBy={descritoPor} ariaLabel={t('famf_peca_canto_raio')} />
          )}
        </LinhaCampo>
      )}
      {poligonal && (
        <LinhaCampo rotulo={t('famf_peca_raios_vertices')} dica={t('famf_peca_raios_vertices_dica')} erro={erro ?? undefined}>
          {(id, descritoPor) => (
            <CampoTexto id={id} value={raios} onCommit={gravarRaios} describedBy={descritoPor} ariaLabel={t('famf_peca_raios_vertices')} invalid={erro !== null} />
          )}
        </LinhaCampo>
      )}
      {erro !== null && !poligonal && <div className="fam-msg erro" role="alert">{erro}</div>}
    </div>
  );
}
