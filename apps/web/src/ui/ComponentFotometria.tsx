import { useRef, useState, type ReactElement } from 'react';
import { PERFIS_DE_LUZ, type Component, type Familia, type PerfilDeLuz } from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { fmtNum, useT, type Dict } from '../editor/i18n.ts';
import { Check, Group, NumField, Row } from './fields.tsx';
import { comumDe, type Comum } from './componentPropAcoes.ts';
import {
  CAMPO_ACESA,
  CAMPO_DIMMER,
  CHAVE_COR_DIFUSOR,
  CHAVE_IES_NOME,
  CHAVE_IES_TEXTO,
  CHAVE_LAMPADA_VISIVEL,
  CHAVE_PERFIL,
  CHAVE_SOMBRA,
  aplicarCorDifusor,
  aplicarLampadaVisivel,
  aplicarLuzDaInstancia,
  aplicarPerfilDeLuz,
  aplicarValorDeFotometria,
  camposDaFotometria,
  dimmerEmPorcento,
  importarArquivoIes,
  limparArquivoIes,
  luzDaInstanciaDe,
  luzesDosComponentes,
  porcentoParaDimmer,
  type CampoNumericoFotometria,
  type MotivoRecusaFotometria,
} from './componentFotometria.ts';
import { tm } from './moveisTextos.ts';

/*
 * Seção **Fotometria** das propriedades de uma luminária (ficha L4, `LUMINARIA §4`): fluxo (lm), temperatura de cor (K)
 * ou cor, ângulos do feixe (só spot), medidas da fonte (mm), projeta sombra e o arquivo IES (desabilitado, "em breve").
 *
 * Os valores são os EFETIVOS (família + `luz.*` da instância); editar grava em `Component.values` e o "↺" volta ao valor
 * da família. Com vários componentes da mesma família, valor diferente aparece como "Vários" e a edição vale para todos,
 * numa única transação. A seção só existe quando a família tem o bloco `luz`.
 */

const MOTIVO_PARA_CHAVE: Record<MotivoRecusaFotometria, keyof Dict> = {
  fora: 'mov_fora_faixa',
  invalido: 'mov_valor_invalido',
  cone: 'mov_luz_cone_ordem',
};

interface PropsFotometria {
  familia: Familia;
  components: readonly Component[];
}

/** Passos de um mesmo arrasto do deslizador de intensidade entram no MESMO desfazer (um Ctrl+Z). */
const SESSAO_DIMMER = { chave: 'luz-instancia-dimmer' } as const;

export function ComponentFotometria({ familia, components }: PropsFotometria): ReactElement | null {
  const { t, lang } = useT();
  const [mensagens, setMensagens] = useState<Record<string, string>>({});
  const [iesErro, setIesErro] = useState<string | null>(null);
  const iesInputRef = useRef<HTMLInputElement>(null);
  const luzBase = familia.luz;
  if (!luzBase) return null;
  if (components.length === 0) return null;

  const luzes = luzesDosComponentes(familia, components);
  const campos = camposDaFotometria(luzBase);
  const numero = (v: number): string => fmtNum(v, 0, lang);

  /** Texto da faixa aceita do campo, no idioma ativo (ex.: "1 a 1.000.000 lm", "menor que 45 °"). */
  const textoDoLimite = (campo: CampoNumericoFotometria): string => {
    const { limite, unidade } = campo;
    switch (limite.tipo) {
      case 'faixa':
        return t('mov_luz_faixa_ab', { a: numero(limite.a), b: numero(limite.b), u: unidade });
      case 'menor':
        return t('mov_luz_menor_que', { v: numero(limite.v), u: unidade });
      case 'maior':
        return t('mov_luz_maior_que', { v: numero(limite.v), u: unidade });
    }
  };

  const gravar = (chave: CampoNumericoFotometria['chave'] | typeof CHAVE_SOMBRA, valor: number | boolean | null, campo?: CampoNumericoFotometria): void => {
    const r = aplicarValorDeFotometria(editor.store, components.map((c) => c.id), chave, valor);
    setMensagens((atuais) => {
      const proximas = { ...atuais };
      if (r.ok) delete proximas[chave];
      else proximas[chave] = campo ? t(MOTIVO_PARA_CHAVE[r.motivo], { faixa: textoDoLimite(campo) }) : t(MOTIVO_PARA_CHAVE[r.motivo]);
      return proximas;
    });
  };

  const temSobreposicao = (chave: string): boolean => components.some((c) => c.values?.[chave] !== undefined);

  const luzDaInstancia = components.map(luzDaInstanciaDe);
  const acesa = comumDe(luzDaInstancia, (l) => l.acesa);
  const dimmer = comumDe(luzDaInstancia, (l) => l.dimmer);
  const porcento = dimmerEmPorcento(dimmer.valor);

  const gravarLuz = (campo: typeof CAMPO_ACESA | typeof CAMPO_DIMMER, valor: number | boolean, session?: object): void => {
    aplicarLuzDaInstancia(editor.store, components.map((c) => c.id), campo, valor, 'mov_undo_fotometria', session);
  };

  const campoNumerico = (campo: CampoNumericoFotometria): ReactElement => {
    const efetivo: Comum<number> = comumDe(luzes, (l) => valorDoCampo(l, campo));
    const id = `p-luz-${campo.chave.replace('.', '-')}`;
    const erro = mensagens[campo.chave];
    const faixa = textoDoLimite(campo);
    return (
      <div key={campo.chave}>
        <Row label={t(campo.rotulo)} htmlFor={id}>
          <NumField
            id={id}
            value={efetivo.misto ? null : efetivo.valor}
            mixed={efetivo.misto}
            decimals={0}
            suffix={campo.unidade}
            min={campo.min}
            max={campo.max}
            strictRange
            title={faixa}
            onValid={() => setMensagens((atuais) => semChave(atuais, campo.chave))}
            onCommit={(v) => gravar(campo.chave, v, campo)}
          />
          <span className="hint" title={faixa}> {faixa}</span>
        </Row>
        {erro && <div className="hint" role="alert" style={{ color: 'var(--danger, #b42318)' }}>{erro}</div>}
        {temSobreposicao(campo.chave) && (
          <div className="prow">
            <span />
            <button
              type="button"
              className="chiplink"
              title={tm('mov_luz_voltar_familia')}
              aria-label={tm('mov_luz_voltar_familia')}
              onClick={() => gravar(campo.chave, null)}
            >
              ↺
            </button>
          </div>
        )}
      </div>
    );
  };

  const sombra = comumDe(luzes, (l) => l.projetaSombra);
  const perfilComum = comumDe(luzes, (l) => (l.iesTexto ? 'ies' : (l.perfil ?? '')));
  const iesNomeComum = comumDe(
    components,
    (c) => (typeof c.values?.[CHAVE_IES_NOME] === 'string' ? c.values[CHAVE_IES_NOME] : ''),
  );
  const temIesCustom = components.some((c) => typeof c.values?.[CHAVE_IES_TEXTO] === 'string');
  const lampadaVisivelComum = comumDe(luzes, (l) => Boolean(l.lampadaVisivel));
  const corDifusorComum = comumDe(luzes, (l) => l.corDifusor ?? (l.cor.modo === 'rgb' && l.cor.rgb ? l.cor.rgb : '#fff4e0'));
  const ids = components.map((c) => c.id);

  const labelPerfil: Record<PerfilDeLuz, string> = {
    downlight_aberto: t('mov_luz_perfil_downlight_aberto'),
    spot_fechado: t('mov_luz_perfil_spot_fechado'),
    wall_washer: t('mov_luz_perfil_wall_washer'),
    difuso: t('mov_luz_perfil_difuso'),
  };

  return (
    <Group title={tm('mov_grp_fotometria')} stateKey="fotometria">
      <Row label={t('mov_luz_acesa')} htmlFor="p-luz-acesa">
        <Check id="p-luz-acesa" checked={acesa.valor} mixed={acesa.misto} onChange={(v) => gravarLuz(CAMPO_ACESA, v)} />
      </Row>
      <Row label={t('mov_luz_intensidade')} htmlFor="p-luz-intensidade">
        <input
          id="p-luz-intensidade"
          type="range"
          min={0}
          max={100}
          step={1}
          value={porcento}
          aria-label={t('mov_luz_intensidade')}
          title={t('mov_luz_intensidade_dica')}
          style={{ flex: 1, minWidth: 0 }}
          onChange={(e) => gravarLuz(CAMPO_DIMMER, porcentoParaDimmer(Number(e.target.value)), SESSAO_DIMMER)}
        />
        <output htmlFor="p-luz-intensidade" style={{ minWidth: 34, textAlign: 'right', fontSize: 11 }}>
          {dimmer.misto ? t('mov_variados') : `${porcento}%`}
        </output>
      </Row>
      {campos.map(campoNumerico)}
      {luzBase.cor.modo === 'rgb' && (
        <Row label={t('mov_luz_cor')} readOnly>
          <span className="val">{luzBase.cor.rgb ?? ''}</span>
        </Row>
      )}
      <Row label={t('mov_luz_sombra')} htmlFor="p-luz-sombra">
        <Check
          id="p-luz-sombra"
          checked={sombra.valor}
          mixed={sombra.misto}
          onChange={(v) => gravar(CHAVE_SOMBRA, v)}
        />
        {temSobreposicao(CHAVE_SOMBRA) && (
          <button
            type="button"
            className="chiplink"
            title={tm('mov_luz_voltar_familia')}
            aria-label={tm('mov_luz_voltar_familia')}
            onClick={() => gravar(CHAVE_SOMBRA, null)}
          >
            ↺
          </button>
        )}
      </Row>
      {mensagens[CHAVE_SOMBRA] && (
        <div className="hint" role="alert" style={{ color: 'var(--danger, #b42318)' }}>{mensagens[CHAVE_SOMBRA]}</div>
      )}
      <Row label={t('mov_luz_perfil')} htmlFor="p-luz-perfil">
        <select
          id="p-luz-perfil"
          className="input wide"
          value={perfilComum.misto ? '' : perfilComum.valor}
          onChange={(e) => {
            setIesErro(null);
            const v = e.target.value;
            if (v === '') aplicarPerfilDeLuz(editor.store, ids, null);
            else if (v !== 'ies') aplicarPerfilDeLuz(editor.store, ids, v as PerfilDeLuz);
          }}
        >
          <option value="">{perfilComum.misto ? t('mov_variados') : t('mov_luz_perfil_padrao')}</option>
          {PERFIS_DE_LUZ.map((perfil) => (
            <option key={perfil} value={perfil}>
              {labelPerfil[perfil]}
            </option>
          ))}
          {temIesCustom && (
            <option value="ies" disabled>
              {t('mov_luz_perfil_ies')}
            </option>
          )}
        </select>
        {temSobreposicao(CHAVE_PERFIL) && (
          <button
            type="button"
            className="chiplink"
            title={tm('mov_luz_voltar_familia')}
            aria-label={tm('mov_luz_voltar_familia')}
            onClick={() => aplicarPerfilDeLuz(editor.store, ids, null)}
          >
            ↺
          </button>
        )}
      </Row>
      <Row label={t('mov_luz_ies')} htmlFor="p-luz-ies">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%', minWidth: 0 }}>
          <input
            ref={iesInputRef}
            id="p-luz-ies"
            type="file"
            accept=".ies"
            style={{ display: 'none' }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              void file.text().then((texto) => {
                const res = importarArquivoIes(editor.store, ids, file.name, texto);
                setIesErro(res.ok ? null : (res.erro || t('mov_luz_ies_invalido')));
              });
            }}
          />
          <button type="button" className="chiplink" onClick={() => iesInputRef.current?.click()}>
            {t('mov_luz_ies_importar')}
          </button>
          {temIesCustom && (
            <>
              <span className="hint" style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {iesNomeComum.misto ? t('mov_variados') : iesNomeComum.valor || 'IES'}
              </span>
              <button
                type="button"
                className="chiplink"
                title={t('mov_luz_ies_remover')}
                aria-label={t('mov_luz_ies_remover')}
                onClick={() => {
                  setIesErro(null);
                  limparArquivoIes(editor.store, ids);
                }}
              >
                ×
              </button>
            </>
          )}
        </div>
      </Row>
      {iesErro && (
        <div className="hint" role="alert" style={{ color: 'var(--danger, #b42318)' }}>
          {iesErro}
        </div>
      )}
      <Row label={t('mov_luz_lampada_visivel')} htmlFor="p-luz-lampada-visivel">
        <Check
          id="p-luz-lampada-visivel"
          checked={lampadaVisivelComum.valor}
          mixed={lampadaVisivelComum.misto}
          onChange={(v) => aplicarLampadaVisivel(editor.store, ids, v)}
        />
        {temSobreposicao(CHAVE_LAMPADA_VISIVEL) && (
          <button
            type="button"
            className="chiplink"
            title={tm('mov_luz_voltar_familia')}
            aria-label={tm('mov_luz_voltar_familia')}
            onClick={() => aplicarLampadaVisivel(editor.store, ids, null)}
          >
            ↺
          </button>
        )}
      </Row>
      <Row label={t('mov_luz_cor_difusor')} htmlFor="p-luz-cor-difusor">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <input
            id="p-luz-cor-difusor"
            type="color"
            value={corDifusorComum.valor}
            onChange={(e) => aplicarCorDifusor(editor.store, ids, e.target.value)}
          />
          <span className="hint">{corDifusorComum.misto ? t('mov_variados') : corDifusorComum.valor}</span>
          {temSobreposicao(CHAVE_COR_DIFUSOR) && (
            <button
              type="button"
              className="chiplink"
              title={tm('mov_luz_voltar_familia')}
              aria-label={tm('mov_luz_voltar_familia')}
              onClick={() => aplicarCorDifusor(editor.store, ids, null)}
            >
              ↺
            </button>
          )}
        </div>
      </Row>
    </Group>
  );
}

/** Valor efetivo do campo na fonte já resolvida. */
function valorDoCampo(luz: { fluxoLm: number; cor: { kelvin?: number }; conesGraus?: { interno: number; externo: number }; tamanhoMm?: { largura: number; altura?: number; raio?: number } }, campo: CampoNumericoFotometria): number {
  switch (campo.chave) {
    case 'luz.fluxoLm':
      return luz.fluxoLm;
    case 'luz.kelvin':
      return luz.cor.kelvin ?? 0;
    case 'luz.coneInterno':
      return luz.conesGraus?.interno ?? 0;
    case 'luz.coneExterno':
      return luz.conesGraus?.externo ?? 0;
    case 'luz.largura':
      return luz.tamanhoMm?.largura ?? 0;
    case 'luz.altura':
      return luz.tamanhoMm?.altura ?? 0;
    case 'luz.raio':
      return luz.tamanhoMm?.raio ?? 0;
  }
}

/** Remove um aviso do campo sem tocar nos outros. */
function semChave(atuais: Record<string, string>, chave: string): Record<string, string> {
  if (atuais[chave] === undefined) return atuais;
  const proximas = { ...atuais };
  delete proximas[chave];
  return proximas;
}
