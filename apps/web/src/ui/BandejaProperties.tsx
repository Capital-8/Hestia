import { useState, type ReactElement } from 'react';
import { TIPOS_TUBULACAO } from '@hestia/engine';
import { FAMILIA_BANDEJA, opcoesBandeja } from '@hestia/tools';
import { editor } from '../editor/controller.ts';
import { useT } from '../editor/i18n.ts';
import { Group, NumField, Row } from './fields.tsx';
import { Lista } from './kit/index.ts';

/** Larguras (mm) oferecidas. Valor típico de mercado, CONFERIR: o tipo não restringe a largura. */
const LARGURAS = [50, 100, 150, 200, 300, 400, 500, 600];

/** Painel de colocação da Bandeja: tipo, largura e cota, como nas demais ferramentas de traçado. */
export function BandejaProperties(): ReactElement {
  const { t } = useT();
  const [, redesenhar] = useState(0);
  const refazer = (): void => {
    redesenhar((n) => n + 1);
    editor.activeTool.refreshPreviewAtPointer?.();
  };
  const tipos = TIPOS_TUBULACAO.filter((tp) => String(tp.dominio) === 'eletrocalha');
  const atual = opcoesBandeja.familiaId ?? FAMILIA_BANDEJA;
  const larguras = LARGURAS.includes(opcoesBandeja.dn) ? LARGURAS : [...LARGURAS, opcoesBandeja.dn].sort((a, b) => a - b);
  return (
    <Group title={t('tubo_bandeja_grupo')}>
      <Row label={t('tubo_familia')} htmlFor="place-bandeja-familia">
        <Lista
          id="place-bandeja-familia"
          ariaLabel={t('tubo_familia')}
          value={atual}
          opcoes={tipos.map((tp) => ({ valor: tp.regras.tubo, rotulo: tp.rotulo }))}
          onChange={(v) => { opcoesBandeja.familiaId = v; refazer(); }}
        />
      </Row>
      <Row label={t('tubo_duto_largura')} htmlFor="place-bandeja-largura">
        <Lista
          id="place-bandeja-largura"
          ariaLabel={t('tubo_duto_largura')}
          value={String(opcoesBandeja.dn)}
          opcoes={larguras.map((l) => ({ valor: String(l), rotulo: String(l) }))}
          onChange={(v) => { opcoesBandeja.dn = Number(v); refazer(); }}
        />
      </Row>
      <Row label={t('tubo_altura')} htmlFor="place-bandeja-z">
        <NumField id="place-bandeja-z" quantity="length" value={opcoesBandeja.z} onCommit={(v) => { opcoesBandeja.z = v; refazer(); }} />
      </Row>
    </Group>
  );
}
