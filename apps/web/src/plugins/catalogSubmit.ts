/**
 * "Enviar meu plugin": valida o pacote escolhido com o mesmo validador do instalador e monta o formulário do catálogo
 * com os campos já preenchidos. Nunca executa código do pacote e nunca publica nada sozinho: a pessoa envia pelo
 * formulário do repositório, arrastando a cópia `.zip` (o formulário não aceita a extensão do pacote).
 */
import { openPackage, PkgError, ZipReadError } from '@hestia/io';
import { validateManifestAny, type PluginManifestV2 } from '@hestia/plugin-api';
import { CATALOG_MAX_DESCRIPTION_CHARS, CATALOG_SUBMIT_FORM_URL } from './catalog.ts';
import { validateManifestForInstall } from './supSink.ts';

export interface SubmitInfo {
  id: string;
  name: string;
  version: string;
  author: string;
  license?: string;
  descriptionPt: string;
  descriptionEn: string;
}

export interface PreparedSubmission {
  info: SubmitInfo;
  /** Nome do arquivo para arrastar no formulário (sempre `.zip`). */
  zipName: string;
  /** URL do formulário com os campos preenchidos. */
  formUrl: string;
  bytes: Uint8Array;
}

export type SubmissionResult =
  | { ok: true; submission: PreparedSubmission }
  | { ok: false; code: string; message: string };

function cleanText(v: string | undefined, max: number): string {
  if (typeof v !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

/**
 * Descrição única do manifesto escrita como "português / inglês": separa os dois idiomas para o formulário. Só separa
 * quando há exatamente uma barra entre espaços e dois textos de tamanho parecido; senão repete o texto nos dois campos,
 * que a pessoa ainda pode editar.
 */
export function splitBilingual(texto: string): [pt: string, en: string] {
  const partes = texto.split(' / ').map((s) => s.trim());
  const [a = '', b = ''] = partes;
  const parecidos = Math.min(a.length, b.length) >= 15 && Math.max(a.length, b.length) <= 2 * Math.min(a.length, b.length);
  return partes.length === 2 && parecidos ? [a, b] : [texto, texto];
}

function infoFromManifest(m: PluginManifestV2): SubmitInfo {
  const [ptJunto, enJunto] = splitBilingual(m.description ?? '');
  const pt = m.i18n?.pt?.description ?? ptJunto;
  const en = m.i18n?.en?.description ?? enJunto;
  return {
    id: m.id,
    name: cleanText(m.name, 80),
    version: m.version,
    author: cleanText(m.author, 120),
    ...(m.license ? { license: cleanText(m.license, 40) } : {}),
    descriptionPt: cleanText(pt, CATALOG_MAX_DESCRIPTION_CHARS),
    descriptionEn: cleanText(en, CATALOG_MAX_DESCRIPTION_CHARS),
  };
}

/** Troca a extensão do pacote por `.zip` (o formulário do catálogo não aceita `.hestiapkg`). */
export function zipCopyName(fileName: string): string {
  const base = (fileName || '').replace(/^.*[\\/]/, '').trim();
  const stem = base.replace(/\.(hestiapkg|zip)$/i, '').trim();
  return `${stem || 'suplemento'}.zip`;
}

/** URL do formulário de envio com os campos preenchidos (sempre limitada ao repositório do catálogo). */
export function buildIssueFormUrl(info: SubmitInfo): string {
  const url = new URL(CATALOG_SUBMIT_FORM_URL);
  url.searchParams.set('template', 'enviar.yml');
  url.searchParams.set('title', `[Suplemento] ${info.name} ${info.version}`.slice(0, 120));
  url.searchParams.set('nome', info.name);
  url.searchParams.set('id', info.id);
  url.searchParams.set('versao', info.version);
  url.searchParams.set('descricao_pt', info.descriptionPt);
  url.searchParams.set('descricao_en', info.descriptionEn);
  url.searchParams.set('autor', info.author);
  if (info.license) url.searchParams.set('licenca', info.license);
  return url.toString();
}

/** Valida o pacote escolhido (mesmo leitor e mesmo validador de manifesto) e monta o envio. */
export async function prepareSubmission(bytes: Uint8Array, fileName: string): Promise<SubmissionResult> {
  try {
    const pkg = await openPackage(bytes);
    const reason = validateManifestForInstall(pkg.manifest.raw);
    if (reason !== null) return { ok: false, code: 'manifest_invalid', message: reason };
    const valid = validateManifestAny(pkg.manifest.raw);
    if (!valid.ok) return { ok: false, code: 'manifest_invalid', message: 'manifesto inválido' };
    const info = infoFromManifest(valid.manifest);
    return {
      ok: true,
      submission: { info, zipName: zipCopyName(fileName), formUrl: buildIssueFormUrl(info), bytes },
    };
  } catch (e) {
    if (e instanceof PkgError || e instanceof ZipReadError) return { ok: false, code: e.code, message: e.message };
    return { ok: false, code: 'unexpected', message: e instanceof Error ? e.message : String(e) };
  }
}

type Invoke = (comando: string, args?: Record<string, unknown>) => Promise<unknown>;

/** `invoke` do Tauri (mesma detecção de `supSources.ts`/`portaTauri.ts`); `null` no navegador. */
function tauriInvoke(): Invoke | null {
  const w = globalThis as { __TAURI__?: { core?: { invoke?: Invoke } }; __TAURI_INTERNALS__?: { invoke?: Invoke } };
  const f = w.__TAURI__?.core?.invoke ?? w.__TAURI_INTERNALS__?.invoke;
  return typeof f === 'function' ? f : null;
}

/**
 * Abre no navegador padrão somente endereços cujo `origem + caminho` está na lista de destinos permitidos:
 * no desktop pelo comando nativo; na web por uma única âncora com `noopener noreferrer` (o `window.open` com
 * `noopener` devolve `null` mesmo abrindo a aba, o que levava a abrir duas abas com o clique de reserva).
 */
export async function abrirEnderecoExterno(formUrl: string, destinosPermitidos: readonly string[]): Promise<boolean> {
  try {
    const u = new URL(formUrl);
    if (!destinosPermitidos.includes(`${u.origin}${u.pathname}`)) return false;
    const invoke = tauriInvoke();
    if (invoke) {
      try {
        await invoke('abrir_url_externa', { url: formUrl });
        return true;
      } catch {
        return false;
      }
    }
    if (typeof document !== 'undefined') {
      const a = document.createElement('a');
      a.href = formUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      a.remove();
      return true;
    }
    if (typeof window === 'undefined') return false;
    window.open(formUrl, '_blank', 'noopener,noreferrer');
    return true;
  } catch {
    return false;
  }
}

/** Abre o formulário do catálogo (e somente ele) no navegador padrão. */
export async function openExternalForm(formUrl: string): Promise<boolean> {
  return abrirEnderecoExterno(formUrl, [CATALOG_SUBMIT_FORM_URL]);
}
