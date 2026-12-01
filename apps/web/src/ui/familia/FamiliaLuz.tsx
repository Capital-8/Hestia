import { LUZ_LIMITES, type FonteDeLuz, type FormaFonteDeLuz, type ModoCorFonteDeLuz, type TipoFonteDeLuz } from '@hestia/model';
import { useEffect, useState, type ReactElement } from 'react';
import { fmtNum, useT, type Dict } from '../../editor/i18n.ts';
import { Check, Group, NumField, Row, TextField } from '../fields.tsx';
import {
  aplicarFormulas,
  definirAlcance,
  definirCone,
  definirCampo,
  definirDirecao,
  definirPosicao,
  definirRgb,
  errosDasFormulas,
  escreverLuz,
  formulasDaLuz,
  ligarFormula,
  luzDaFamilia,
  luzPadrao,
  mudarForma,
  mudarModoCor,
  mudarTipo,
  type CampoLuz,
  type FonteDeLuzComFormulas,
  type MotivoLuz,
} from './familiaLuz.ts';
import { Lista } from '../kit/index.ts';
import { Janela } from './FamiliaJanela.tsx';
import { useFamilia, useResolucao } from './familiaStore.ts';
import './familiaLuz.css';

/*
 * Diálogo **Fonte de luz** do editor de famílias (ficha L5, `LUMINARIA §4`): define/edita o bloco `luz` com os mesmos
 * limites de `fonteDeLuz.ts`. Cada campo é um passo de desfazer; desfazer/refazer do editor cobre a fonte inteira.
 * Fórmulas de parâmetros (`luz.formulas`) são avaliadas aqui e no "Carregar no projeto"; o contrato de cena não as vê.
 */

const ROTULO_TIPO: Readonly<Record<TipoFonteDeLuz, keyof Dict>> = {
  pontual: 'fam_luz_tp_pontual',
  spot: 'fam_luz_tp_spot',
  hemisferica: 'fam_luz_tp_hemisferica',
  area: 'fam_luz_tp_area',
};
const ROTULO_FORMA: Readonly<Record<FormaFonteDeLuz, keyof Dict>> = {
  retangulo: 'fam_luz_fm_retangulo',
  linha: 'fam_luz_fm_linha',
  disco: 'fam_luz_fm_disco',
  esfera: 'fam_luz_fm_esfera',
};
const TIPOS: readonly TipoFonteDeLuz[] = ['pontual', 'spot', 'hemisferica', 'area'];
const FORMAS_AREA: readonly FormaFonteDeLuz[] = ['retangulo', 'linha', 'disco', 'esfera'];

/** Cor do selo do modo RGB: a cor guardada no modelo (dado do usuário, por isso não cabe em classe). */
function estiloCorSelo(rgb: string | undefined): { background: string } {
  return { background: rgb ?? 'black' };
}

/** Entrada de fórmula com rascunho local (grava no blur, não a cada tecla). */
function CampoFormula({ valor, aoGravar, rotulo, dica, invalido }: { valor: string; aoGravar: (texto: string) => void; rotulo: string; dica: string; invalido?: boolean }): ReactElement {
  const { t } = useT();
  const [texto, setTexto] = useState(valor);
  useEffect(() => setTexto(valor), [valor]);
  return (
    <div className="fam-luz-formula-linha">
      <input
        className={`fam-f fam-luz-formula${invalido ? ' bad' : ''}`}
        value={texto}
        aria-label={rotulo}
        title={dica}
        placeholder="= F * 2"
        onChange={(e) => setTexto(e.target.value)}
        onBlur={() => { if (texto !== valor) aoGravar(texto); }}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); e.stopPropagation(); }}
      />
      {valor !== '' && (
        <button
          type="button"
          className="fam-luz-formula-x"
          title={t('fam_luz_formula_remover')}
          aria-label={t('fam_luz_formula_remover')}
          onClick={() => { setTexto(''); aoGravar(''); }}
        >
          ✕
        </button>
      )}
    </div>
  );
}

export function DialogoLuz(): ReactElement {
  const { t, lang } = useT();
  const familia = useFamilia((s) => s.historico.atual);
  const executar = useFamilia((s) => s.executar);
  const env = useResolucao().env;
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [tipoNovo, setTipoNovo] = useState<TipoFonteDeLuz>('spot');
  const luz = luzDaFamilia(familia);
  const efetiva = luz === undefined ? undefined : aplicarFormulas(luz, env);
  const formulas = luz === undefined ? {} : formulasDaLuz(luz);
  const erros = luz === undefined ? {} : errosDasFormulas(luz, env);
  const numero = (v: number): string => fmtNum(v, 0, lang);

  const textoDoMotivo = (motivo: MotivoLuz): string => {
    switch (motivo) {
      case 'fluxo_fora':
        return t('fam_luz_erro_fluxo', { max: numero(LUZ_LIMITES.fluxoLmMax) });
      case 'kelvin_fora':
        return t('fam_luz_erro_kelvin', { min: numero(LUZ_LIMITES.kelvinMin), max: numero(LUZ_LIMITES.kelvinMax) });
      case 'cone_fora':
        return t('fam_luz_erro_cone', { max: numero(LUZ_LIMITES.conesGrausMax) });
      case 'medida_fora':
        return t('fam_luz_erro_medida');
      case 'alcance_fora':
        return t('fam_luz_erro_alcance');
      case 'rgb_invalido':
        return t('fam_luz_erro_rgb');
      case 'direcao_nula':
        return t('fam_luz_erro_direcao');
      case 'campo_invalido':
        return t('fam_luz_erro_campo');
      case 'formula_invalida':
      case 'formula_fora':
        return t('fam_luz_erro_formula');
    }
  };

  /** Motivo da faixa do campo (o aviso do `NumField` não sabe qual campo recusou). */
  const motivoDoCampo = (campo: CampoLuz): MotivoLuz => {
    if (campo === 'fluxoLm') return 'fluxo_fora';
    if (campo === 'kelvin') return 'kelvin_fora';
    if (campo === 'coneInterno' || campo === 'coneExterno') return 'cone_fora';
    return 'medida_fora';
  };

  const gravarLuz = (proxima: FonteDeLuzComFormulas | null): void => {
    const erro = executar('Editar fonte de luz', (f) => {
      if (proxima === null) {
        delete f.luz;
        return null;
      }
      return escreverLuz(f, proxima);
    });
    setMensagem(erro === null ? null : t('fam_luz_erro_contrato', { motivo: erro }));
  };

  const aplicar = (resultado: { ok: true; luz: FonteDeLuzComFormulas } | { ok: false; motivo: MotivoLuz }): void => {
    if (!resultado.ok) {
      setMensagem(textoDoMotivo(resultado.motivo));
      return;
    }
    gravarLuz(resultado.luz);
  };

  if (luz === undefined) {
    return (
      <Janela titulo={t('fam_luz_titulo')}>
        <p className="fam-hint">{t('fam_luz_sem')}</p>
        <div className="fam-luz-acoes">
          <Lista ariaLabel={t('fam_luz_tipo')} value={tipoNovo} opcoes={TIPOS.map((tipo) => ({ valor: tipo, rotulo: t(ROTULO_TIPO[tipo]) }))} onChange={(v) => setTipoNovo(v as TipoFonteDeLuz)} />
          <button type="button" className="fam-bt pri" onClick={() => gravarLuz(luzPadrao(tipoNovo))}>{t('fam_luz_criar')}</button>
        </div>
        <p className="fam-hint">{t('fam_luz_aviso')}</p>
        {mensagem !== null && <div className="fam-msg erro" role="alert">{mensagem}</div>}
      </Janela>
    );
  }

  /** Campo numérico + fórmula opcional (só nos campos que o contrato deixa ligar a parâmetro). */
  const campoNumerico = (
    campo: CampoLuz,
    rotulo: string,
    valor: number | null,
    unidade: string,
    min: number,
    max: number | undefined,
    decimais = 0,
    aoGravar?: (v: number) => void,
  ): ReactElement => {
    const formula = formulas[campo] ?? '';
    const erroFormula = erros[campo];
    return (
      <div key={campo} className="fam-luz-campo">
        <Row label={rotulo}>
          <NumField
            value={valor}
            decimals={decimais}
            suffix={unidade}
            min={min}
            max={max}
            onCommit={(v) => (aoGravar ? aoGravar(v) : aplicar(definirCampo(luz, campo, v)))}
            onInvalid={(_texto, motivo) => setMensagem(motivo === 'fora' ? textoDoMotivo(motivoDoCampo(campo)) : t('fam_luz_erro_campo'))}
            onValid={() => setMensagem(null)}
          />
        </Row>
        <Row label={t('fam_luz_formula')}>
          <CampoFormula
            valor={formula}
            rotulo={`${t('fam_luz_formula')} · ${rotulo}`}
            dica={t('fam_luz_formula_dica')}
            invalido={erroFormula !== undefined}
            aoGravar={(texto) => aplicar(ligarFormula(luz, campo, texto, env))}
          />
        </Row>
        {erroFormula !== undefined && <div className="fam-hint fam-luz-aviso">{textoDoMotivo(erroFormula)}</div>}
        {formula !== '' && efetiva !== undefined && (
          <div className="fam-hint">{t('fam_luz_formula_valor', { valor: numero(valorEfetivo(efetiva, campo) ?? 0) })}</div>
        )}
      </div>
    );
  };

  const posicao = luz.posicaoLocalMm ?? { x: 0, y: 0, z: 0 };
  const direcao = luz.direcaoLocal ?? { x: 0, y: 0, z: -1 };
  const formaSelecionada = luz.forma;

  return (
    <Janela
      titulo={t('fam_luz_titulo')}
      rodape={<button type="button" className="fam-bt" onClick={() => gravarLuz(null)}>{t('fam_luz_remover')}</button>}
    >
      {mensagem !== null && <div className="fam-msg erro" role="alert">{mensagem}</div>}
      <div className="fam-luz-scroll">
        <Group title={t('fam_luz_grupo')} stateKey="fam-luz-geral">
          <Row label={t('fam_luz_tipo')}>
            <Lista ariaLabel={t('fam_luz_tipo')} value={luz.tipo} opcoes={TIPOS.map((tipo) => ({ valor: tipo, rotulo: t(ROTULO_TIPO[tipo]) }))} onChange={(v) => gravarLuz(mudarTipo(luz, v as TipoFonteDeLuz))} />
          </Row>
          {(luz.tipo === 'area' || luz.tipo === 'pontual') && (
            <Row label={t('fam_luz_forma')}>
              <Lista
                ariaLabel={t('fam_luz_forma')}
                value={formaSelecionada ?? ''}
                opcoes={[
                  ...(luz.tipo === 'pontual' ? [{ valor: '', rotulo: '—' }] : []),
                  ...(luz.tipo === 'pontual' ? (['esfera'] as const) : FORMAS_AREA).map((forma) => ({ valor: forma, rotulo: t(ROTULO_FORMA[forma]) })),
                ]}
                onChange={(v) => {
                  const forma = v === '' ? undefined : (v as FormaFonteDeLuz);
                  aplicar(mudarForma(luz, forma));
                }}
              />
            </Row>
          )}
          <Row label={t('fam_luz_cor')}>
            <Lista
              ariaLabel={t('fam_luz_cor')}
              value={luz.cor.modo}
              opcoes={[{ valor: 'kelvin', rotulo: t('fam_luz_cor_kelvin') }, { valor: 'rgb', rotulo: t('fam_luz_cor_rgb') }]}
              onChange={(v) => gravarLuz(mudarModoCor(luz, v as ModoCorFonteDeLuz))}
            />
          </Row>
          {luz.cor.modo === 'kelvin' ? (
            campoNumerico('kelvin', t('fam_luz_kelvin'), luz.cor.kelvin ?? 3000, 'K', LUZ_LIMITES.kelvinMin, LUZ_LIMITES.kelvinMax)
          ) : (
            <Row label={t('fam_luz_rgb')}>
              <span className="fam-luz-cor" style={estiloCorSelo(luz.cor.rgb)} />
              <TextField
                value={luz.cor.rgb ?? ''}
                placeholder="#rrggbb"
                onCommit={(texto) => aplicar(definirRgb(luz, texto))}
              />
            </Row>
          )}
          {campoNumerico('fluxoLm', t('fam_luz_fluxo'), luz.fluxoLm, 'lm', 1, LUZ_LIMITES.fluxoLmMax)}
          <Row label={t('fam_luz_alcance')}>
            <NumField
              value={luz.alcanceM ?? null}
              decimals={2}
              suffix="m"
              min={0.01}
              onCommit={(v) => aplicar(definirAlcance(luz, v))}
              onClear={() => aplicar(definirAlcance(luz, null))}
            />
          </Row>
          <Row label={t('fam_luz_sombra')}>
            <Check checked={luz.projetaSombra} onChange={(v) => gravarLuz({ ...luz, projetaSombra: v })} />
          </Row>
        </Group>

        {luz.tipo === 'spot' && (
          <Group title={t('fam_luz_tp_spot')} stateKey="fam-luz-spot">
            {campoNumerico(
              'coneInterno',
              t('fam_luz_cone_interno'),
              luz.conesGraus?.interno ?? 25,
              '°',
              1,
              LUZ_LIMITES.conesGrausMax,
              1,
              (v) => aplicar(definirCone(luz, 'coneInterno', v)),
            )}
            {campoNumerico(
              'coneExterno',
              t('fam_luz_cone_externo'),
              luz.conesGraus?.externo ?? 45,
              '°',
              1,
              LUZ_LIMITES.conesGrausMax,
              1,
              (v) => aplicar(definirCone(luz, 'coneExterno', v)),
            )}
          </Group>
        )}

        {luz.tipo === 'area' && luz.tamanhoMm !== undefined && (
          <Group title={t('fam_luz_forma')} stateKey="fam-luz-area">
            {campoNumerico('largura', t('fam_luz_largura'), luz.tamanhoMm.largura, 'mm', 1, undefined, 0)}
            {luz.forma !== 'linha' && luz.forma !== 'esfera' && (
              campoNumerico('altura', t('fam_luz_altura'), luz.tamanhoMm.altura ?? luz.tamanhoMm.largura, 'mm', 1, undefined, 0)
            )}
            {luz.forma === 'esfera' && campoNumerico('raio', t('fam_luz_raio'), luz.tamanhoMm.raio ?? 40, 'mm', 1, undefined, 0)}
          </Group>
        )}

        {luz.tipo === 'pontual' && luz.forma === 'esfera' && luz.tamanhoMm !== undefined && (
          <Group title={t('fam_luz_forma')} stateKey="fam-luz-esfera">
            {campoNumerico('raio', t('fam_luz_raio'), luz.tamanhoMm.raio ?? 40, 'mm', 1, undefined, 0)}
          </Group>
        )}

        <Group title={t('fam_luz_posicao')} stateKey="fam-luz-pose">
          {(['x', 'y', 'z'] as const).map((eixo) => (
            <Row key={`pos-${eixo}`} label={`${t('fam_luz_posicao')} ${eixo.toUpperCase()}`}>
              <NumField value={posicao[eixo]} decimals={0} suffix="mm" onCommit={(v) => aplicar(definirPosicao(luz, eixo, v))} />
            </Row>
          ))}
          {(['x', 'y', 'z'] as const).map((eixo) => (
            <Row key={`dir-${eixo}`} label={`${t('fam_luz_direcao')} ${eixo.toUpperCase()}`}>
              <NumField
                value={direcao[eixo]}
                decimals={3}
                onCommit={(v) => aplicar(definirDirecao(luz, { ...direcao, [eixo]: v }))}
              />
            </Row>
          ))}
        </Group>
      </div>
      <div className="fam-hint">{t('fam_luz_aviso')}</div>
      {Object.keys(formulas).length > 0 && (
        <div className="fam-luz-acoes">
          <button type="button" className="fam-bt" onClick={() => gravarLuz(aplicarFormulas(luz, env))}>{t('fam_luz_aplicar_formulas')}</button>
        </div>
      )}
    </Janela>
  );
}

/** Valor efetivo do campo na fonte já resolvida (para o "valor pela fórmula"). */
function valorEfetivo(luz: FonteDeLuz, campo: CampoLuz): number | null {
  switch (campo) {
    case 'fluxoLm': return luz.fluxoLm;
    case 'kelvin': return luz.cor.kelvin ?? null;
    case 'coneInterno': return luz.conesGraus?.interno ?? null;
    case 'coneExterno': return luz.conesGraus?.externo ?? null;
    case 'largura': return luz.tamanhoMm?.largura ?? null;
    case 'altura': return luz.tamanhoMm?.altura ?? null;
    case 'raio': return luz.tamanhoMm?.raio ?? null;
  }
}
