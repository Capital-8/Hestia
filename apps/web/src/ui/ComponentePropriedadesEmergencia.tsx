import { useMemo, useState, type ReactElement } from 'react';
import { resolverComponente } from '@hestia/engine';
import { ehFamiliaBlocoEmergencia, type Component, type Familia } from '@hestia/model';
import { editor, useProject } from '../editor/controller.ts';
import { useT } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { Group } from './fields.tsx';
import { Alternar, Aviso, CampoNumero, Dica, LinhaCampo } from './kit/index.ts';
import { aplicarValorDeParametro, comumDe, metrosParaMilimetros, milimetrosParaMetros } from './componentPropAcoes.ts';

/*
 * Painel da iluminação de emergência (bloco): nível de iluminação (NI, lx), potência (P, W) e altura (H, m) já
 * existentes na família, com a anotação editável e o liga/desliga na planta. Cada mudança é uma transação (um desfazer)
 * e os controles são os do kit.
 */

interface Props {
  familia: Familia;
  components: readonly Component[];
}

export function ComponentePropriedadesEmergencia({ familia, components }: Props): ReactElement | null {
  const p = useProject();
  const { t } = useT();
  const [erro, setErro] = useState<string | null>(null);
  const ids = useMemo(() => components.map((c) => c.id), [components]);
  const resolvidos = useMemo(() => components.map((c) => resolverComponente(p, c).env), [p, components]);
  if (components.length === 0 || !ehFamiliaBlocoEmergencia(familia)) return null;
  const base = resolvidos.length > 0 ? resolvidos : [{}];
  const comum = <T,>(obter: (e: Record<string, unknown>) => T) => comumDe(base, obter);
  const nivel = comum((e) => (typeof e.nivelIluminacao === 'number' ? e.nivelIluminacao : 5));
  const potencia = comum((e) => (typeof e.potencia === 'number' ? e.potencia : 6));
  const altura = comum((e) => (typeof e.hInst === 'number' ? e.hInst : 2200));
  const mostrar = comum((e) => e.mostrarAnotacao !== false);

  const gravar = (id: string, valor: string | number | boolean): void => {
    const r = aplicarValorDeParametro(editor.store, ids, id, valor);
    if (!r.ok) {
      setErro(r.erro);
      useUi.setState({ status: r.erro });
    } else {
      setErro(null);
    }
  };

  return (
    <Group title={t('prv_emerg_grp')} stateKey="emergencia-anotacao">
      <LinhaCampo rotulo={t('prv_emerg_nivel')}>
        {(idCampo) => (
          <CampoNumero
            id={idCampo}
            decimals={1}
            min={0}
            max={5000}
            value={nivel.misto ? null : nivel.valor}
            mixed={nivel.misto}
            onCommit={(v) => gravar('nivelIluminacao', v)}
          />
        )}
      </LinhaCampo>
      <LinhaCampo rotulo={t('prv_emerg_potencia')}>
        {(idCampo) => (
          <CampoNumero
            id={idCampo}
            decimals={1}
            min={0}
            max={3300}
            value={potencia.misto ? null : potencia.valor}
            mixed={potencia.misto}
            onCommit={(v) => gravar('potencia', v)}
          />
        )}
      </LinhaCampo>
      <LinhaCampo rotulo={t('prv_emerg_altura')}>
        {(idCampo) => (
          <CampoNumero
            id={idCampo}
            quantity="length"
            min={0}
            max={4}
            value={altura.misto ? null : milimetrosParaMetros(altura.valor)}
            mixed={altura.misto}
            onCommit={(v) => gravar('hInst', metrosParaMilimetros(v))}
          />
        )}
      </LinhaCampo>
      <LinhaCampo rotulo={t('prv_emerg_mostrar')}>
        {(idCampo) => (
          <Alternar
            id={idCampo}
            checked={mostrar.misto ? false : mostrar.valor}
            mixed={mostrar.misto}
            onChange={(v) => gravar('mostrarAnotacao', v)}
          />
        )}
      </LinhaCampo>
      <Dica>{t('prv_emerg_aviso')}</Dica>
      {erro && <Aviso nivel="erro">{erro}</Aviso>}
    </Group>
  );
}
