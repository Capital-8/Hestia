import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';

const RAIZ = path.resolve(import.meta.dirname, '../../../..');
const VERIFICAR = path.join(RAIZ, 'tools/catalogo-suplementos/scripts/verificar.mjs');
const LER_ISSUE = path.join(RAIZ, 'tools/catalogo-suplementos/scripts/ler-issue.mjs');
const temporarias: string[] = [];
afterEach(() => { for (const d of temporarias.splice(0)) rmSync(d, { recursive: true, force: true }); });
function temp(): string {
  const d = mkdtempSync(path.join(tmpdir(), 'hestia-catalogo-'));
  temporarias.push(d);
  return d;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();
function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (const b of data) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** ZIP de teste que aceita caminhos crus (para provar zip slip) e deflate (para provar limite de razão). */
function rawZip(entries: Array<{ path: string; data: string | Uint8Array; deflate?: boolean }>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.path, 'utf8');
    const raw = typeof e.data === 'string' ? Buffer.from(e.data, 'utf8') : Buffer.from(e.data);
    const body = e.deflate ? deflateRawSync(raw) : raw;
    const method = e.deflate ? 8 : 0;
    const crc = crc32(raw);
    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    name.copy(local, 30);
    locals.push(local, body);
    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    name.copy(central, 46);
    centrals.push(central);
    offset += local.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');
function fichaHashDe(meta: Record<string, unknown>, image: Buffer, permissions: unknown[]): string {
  const imageSha256 = createHash('sha256').update(image).digest('hex');
  return createHash('sha256').update(JSON.stringify({
    description: { pt: meta.descriptionPt, en: meta.descriptionEn },
    author: meta.author,
    imageSha256,
    permissions: [...permissions],
  }), 'utf8').digest('hex');
}
const MANIFEST = {
  manifestVersion: 2,
  id: 'dev.exemplo.catalogo',
  name: 'Exemplo do catálogo',
  version: '1.0.0',
  hestiaApi: '1.0',
  runtime: 'script',
  entry: 'main.js',
  capabilities: ['model.read', 'model.write'],
  author: 'Fulana',
  license: 'MIT',
  description: 'Confere paredes',
};
const META = {
  name: MANIFEST.name, id: MANIFEST.id, version: MANIFEST.version, author: MANIFEST.author, license: 'MIT',
  descriptionPt: 'Confere paredes', descriptionEn: 'Checks walls',
};

function fixture(over: { manifest?: Record<string, unknown>; meta?: Record<string, unknown>; extra?: Array<{ path: string; data: string | Uint8Array; deflate?: boolean }>; zip?: Buffer; code?: string; image?: Buffer } = {}): {
  dir: string; zip: Buffer; image: Buffer; metaPath: string; repo: string; out: string; fichaHash: string;
} {
  const dir = temp();
  const manifest = over.manifest ?? MANIFEST;
  const code = over.code ?? 'export async function oi() { return 1; }';
  const entries = [
    ...(manifest.entry ? [{ path: 'manifest.json', data: JSON.stringify(manifest) }, { path: String(manifest.entry), data: code }] : []),
    ...(over.extra ?? []),
  ];
  const zip = over.zip ?? rawZip(entries);
  const image = over.image ? Buffer.from(over.image) : Buffer.from(PNG);
  const meta = over.meta ?? META;
  const metaPath = path.join(dir, 'meta.json');
  writeFileSync(path.join(dir, 'pacote.zip'), zip);
  writeFileSync(path.join(dir, 'imagem.png'), image);
  writeFileSync(metaPath, JSON.stringify(meta));
  const repo = path.join(dir, 'repo');
  mkdirSync(repo, { recursive: true });
  writeFileSync(path.join(repo, 'catalogo.json'), JSON.stringify({ formatVersion: 1, entries: [], blocked: [] }));
  writeFileSync(path.join(repo, 'reviewed.json'), JSON.stringify({ formatVersion: 1, hashes: {} }));
  writeFileSync(path.join(repo, 'bloqueados.json'), JSON.stringify({ formatVersion: 1, blocked: [] }));
  const caps = Array.isArray(manifest.capabilities) ? (manifest.capabilities as unknown[]) : [];
  return { dir, zip, image, metaPath, repo, out: path.join(dir, 'saida'), fichaHash: fichaHashDe(meta as Record<string, unknown>, image, caps) };
}

function rodarVerificar(f: ReturnType<typeof fixture>, extra: string[] = [], env: Record<string, string> = {}): ReturnType<typeof spawnSync> {
  const envFinal: Record<string, string | undefined> = { ...process.env, ...env };
  if (extra.includes('--publicar') && env.FICHA_HASH_APROVADA === undefined && env.APROVACAO_FICHA_HASH === undefined && !extra.includes('--ficha-hash')) {
    envFinal.FICHA_HASH_APROVADA = f.fichaHash;
  }
  return spawnSync(process.execPath, [VERIFICAR, '--zip', path.join(f.dir, 'pacote.zip'), '--image', path.join(f.dir, 'imagem.png'), '--meta', f.metaPath, '--repo', f.repo, '--out', f.out, ...extra], {
    encoding: 'utf8', timeout: 30000, env: envFinal as NodeJS.ProcessEnv,
  });
}
function sha16(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex').slice(0, 16);
}
function rodarLer(body: string): { dir: string; r: ReturnType<typeof spawnSync> } {
  const dir = temp();
  const r = spawnSync(process.execPath, [LER_ISSUE, '--out-dir', dir], {
    encoding: 'utf8', timeout: 30000, env: { ...process.env, ISSUE_BODY: body },
  });
  return { dir, r };
}
function issueBody(over: { zip?: string; image?: string; declared?: boolean } = {}): string {
  const box = over.declared === false ? '- [ ]' : '- [X]';
  return [
    '### Nome', '', MANIFEST.name, '', '### ID', '', MANIFEST.id, '', '### Versão', '', MANIFEST.version, '',
    '### Descrição (PT)', '', META.descriptionPt, '', '### Descrição (EN)', '', META.descriptionEn, '',
    '### Autor', '', META.author, '', '### Licença livre / Free license', '', 'MIT', '',
    '### Declaração', '', `${box} Declaro que o material é meu.`, `${box} Autorizo a distribuição.`, '',
    '### Anexo do pacote (.zip)', '', `[arquivo.zip](${over.zip ?? 'https://github.com/user-attachments/assets/abc-123'})`, '',
    '### Imagem', '', `![capa](${over.image ?? 'https://github.com/user-attachments/assets/def-456'})`, '',
  ].join('\n');
}

describe('verificador do catálogo (Node, sem rede)', () => {
  it('aceita pacote bom, gera ficha e catalogo.json com permissões, usos sensíveis e SHA-256', () => {
    const f = fixture();
    const r = rodarVerificar(f);
    expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(0);
    const sha = createHash('sha256').update(f.zip).digest('hex');
    const ficha = JSON.parse(readFileSync(path.join(f.out, 'ficha.json'), 'utf8')) as Record<string, unknown> & {
      package: { sha256: string; size: number; url: string }; permissions: string[]; sensitiveUses: string[]; badge: string;
    };
    expect(ficha.package).toMatchObject({ sha256: sha, size: f.zip.length });
    expect(ficha.package.url).toBe(`https://raw.githubusercontent.com/engdennylsonsantos-cloud/Hestia-suplementos/main/pacotes/${MANIFEST.id}/1.0.0.hestiapkg`);
    expect(ficha.permissions).toEqual(['model.read', 'model.write']);
    expect(ficha.sensitiveUses.join(' ')).toContain('model.write');
    expect(ficha.badge).toBe('community');
    const catalogo = JSON.parse(readFileSync(path.join(f.out, 'catalogo.json'), 'utf8')) as { formatVersion: number; entries: Array<Record<string, unknown>> };
    expect(catalogo.formatVersion).toBe(1);
    expect(catalogo.entries).toHaveLength(1);
    expect(catalogo.entries[0]).toMatchObject({
      id: MANIFEST.id, name: MANIFEST.name, version: '1.0.0', author: 'Fulana', license: 'MIT', badge: 'community',
      description: { pt: 'Confere paredes', en: 'Checks walls' },
      permissions: ['model.read', 'model.write'],
      package: { sha256: sha, size: f.zip.length, url: ficha.package.url },
    });
    expect(readFileSync(path.join(f.out, 'resultado.md'), 'utf8')).toContain('SHA-256');
  });

  it('marca Revisado apenas com o hash em reviewed.json, inclui bloqueados e publica os arquivos', () => {
    const f = fixture();
    const sha = createHash('sha256').update(f.zip).digest('hex');
    writeFileSync(path.join(f.repo, 'reviewed.json'), JSON.stringify({ formatVersion: 1, hashes: { [`${MANIFEST.id}@1.0.0`]: sha } }));
    writeFileSync(path.join(f.repo, 'bloqueados.json'), JSON.stringify({ formatVersion: 1, blocked: [{ id: 'dev.exemplo.mau', versions: ['1.0.0'], reason: 'falha' }] }));
    const r = rodarVerificar(f, ['--publicar'], { ISSUE_AUTHOR: 'alice', COMMENT_BODY: `/aprovar ${sha16(f.zip)}` });
    expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(0);
    const catalogo = JSON.parse(readFileSync(path.join(f.repo, 'catalogo.json'), 'utf8')) as { entries: Array<{ badge: string }>; blocked: unknown[] };
    expect(catalogo.entries[0]!.badge).toBe('reviewed');
    expect(catalogo.blocked).toEqual([{ id: 'dev.exemplo.mau', versions: ['1.0.0'], reason: 'falha' }]);
    expect(readFileSync(path.join(f.repo, 'pacotes', MANIFEST.id, '1.0.0.hestiapkg'))).toEqual(f.zip);
    expect(readFileSync(path.join(f.repo, 'imagens', `${MANIFEST.id}.png`))).toEqual(f.image);
    expect(existsSync(path.join(f.repo, 'fichas', `${MANIFEST.id}.json`))).toBe(true);
    expect(readFileSync(path.join(f.repo, 'fichas', `${MANIFEST.id}.md`), 'utf8')).toContain('Usos sensíveis');
  });

  it('recusa .wasm, binário disfarçado, zip slip, compressão abusiva, manifesto inválido e licença não livre', () => {
    const wasm = fixture({ extra: [{ path: 'calc.wasm', data: Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]) }] });
    const rWasm = rodarVerificar(wasm);
    expect(rWasm.status).toBe(1);
    expect(String(rWasm.stderr)).toContain('wasm_nao_permitido');
    expect(existsSync(path.join(wasm.out, 'catalogo.json'))).toBe(false);

    const bin = fixture({ extra: [{ path: 'dados.js', data: Buffer.from([0x7f, 0x45, 0x4c, 0x46, 1, 2, 3, 4]) }] });
    expect(rodarVerificar(bin).status).toBe(1);
    expect(String(rodarVerificar(bin).stderr)).toContain('file_type');

    const slip = fixture({ extra: [{ path: '../fora.txt', data: 'x' }] });
    expect(String(rodarVerificar(slip).stderr)).toContain('bad_path');

    const bomb = fixture({ extra: [{ path: 'grande.txt', data: new Uint8Array(2 * 1024 * 1024), deflate: true }] });
    const rBomb = rodarVerificar(bomb);
    expect(rBomb.status).toBe(1);
    expect(String(rBomb.stderr)).toContain('ratio');

    const badManifest = fixture({ manifest: { ...MANIFEST, capabilities: ['model.write'] } });
    expect(String(rodarVerificar(badManifest).stderr)).toContain('missing_dependency');

    const badLicense = fixture({ meta: { ...META, license: 'Proprietary' } });
    expect(String(rodarVerificar(badLicense).stderr)).toContain('license');

    const bigImage = fixture();
    writeFileSync(path.join(bigImage.dir, 'imagem.png'), Buffer.concat([PNG, Buffer.alloc(500 * 1024)]));
    expect(String(rodarVerificar(bigImage).stderr)).toContain('image_size');
  });
});

describe('leitura segura da issue do formulário', () => {
  it('aceita os anexos reais do GitHub (arquivo novo, arquivo antigo e img src sem aspas) e recusa outros caminhos ou hosts', () => {
    const arquivoNovo = 'https://github.com/user-attachments/files/123456789/pacote-exemplo.zip';
    const arquivoAntigo = 'https://github.com/dono/repo/files/987654321/pacote.zip';
    const imagem = 'https://github.com/user-attachments/assets/123e4567-e89b-12d3-a456-426614174000';
    const bodyImg = issueBody({ zip: arquivoNovo }).replace(
      '![capa](https://github.com/user-attachments/assets/def-456)',
      `<img width="200" alt="capa" src="${imagem}">`,
    );
    const rImg = rodarLer(bodyImg);
    expect(rImg.r.status, `${rImg.r.stdout}\n${rImg.r.stderr}`).toBe(0);
    expect(JSON.parse(readFileSync(path.join(rImg.dir, 'meta.json'), 'utf8'))).toEqual(META);

    const rAntigo = rodarLer(issueBody({ zip: arquivoAntigo, image: imagem }));
    expect(rAntigo.r.status, `${rAntigo.r.stdout}\n${rAntigo.r.stderr}`).toBe(0);

    const rejeitados = [
      issueBody({ zip: 'https://github.com/user-attachments/files/123456789/pacote.exe' }),
      issueBody({ zip: 'https://github.com/user-attachments/files/abc/pacote.zip' }),
      issueBody({ zip: 'https://raw.githubusercontent.com/user/repo/main/pacote.zip' }),
      issueBody({ image: 'https://evil.example/user-attachments/assets/123e4567-e89b-12d3-a456-426614174000' }),
      issueBody({ image: 'https://github.com/user-attachments/assets/abc-123/extra' }),
    ];
    for (const body of rejeitados) {
      const r = rodarLer(body);
      expect(r.r.status).toBe(1);
    }
  });

  it('lê os campos e aceita apenas endereços de anexo do próprio GitHub', () => {
    const ok = rodarLer(issueBody());
    expect(ok.r.status, `${ok.r.stdout}\n${ok.r.stderr}`).toBe(0);
    expect(JSON.parse(readFileSync(path.join(ok.dir, 'meta.json'), 'utf8'))).toEqual(META);

    const badUrl = rodarLer(issueBody({ zip: 'https://evil.example/arquivo.zip' }));
    expect(badUrl.r.status).toBe(1);
    expect(readFileSync(path.join(badUrl.dir, 'resultado.md'), 'utf8')).toContain('GitHub');

    const unchecked = rodarLer(issueBody({ declared: false }));
    expect(unchecked.r.status).toBe(1);
    expect(readFileSync(path.join(unchecked.dir, 'resultado.md'), 'utf8')).toContain('Declaração');
  });
});


describe('aprovação por comentário presa ao hash do pacote', () => {
  it('termina o comentário da verificação com a linha exata /aprovar <16>', () => {
    const f = fixture();
    const r = rodarVerificar(f, [], { ISSUE_AUTHOR: 'alice' });
    expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(0);
    const md = readFileSync(path.join(f.out, 'resultado.md'), 'utf8');
    expect(md.trimEnd().split('\n').at(-1)).toBe(`/aprovar ${sha16(f.zip)}`);
  });

  it('recusa publicação sem aprovação ou com hash divergente e aceita comentário pelo ambiente', () => {
    const f = fixture();
    const errado = sha16(f.zip) === '0000000000000000' ? '1111111111111111' : '0000000000000000';
    const sem = rodarVerificar(f, ['--publicar'], { ISSUE_AUTHOR: 'alice' });
    expect(sem.status).toBe(1);
    expect(existsSync(path.join(f.repo, 'fichas', `${MANIFEST.id}.json`))).toBe(false);

    const divergente = rodarVerificar(f, ['--publicar'], { ISSUE_AUTHOR: 'alice', COMMENT_BODY: `/aprovar ${errado}` });
    expect(divergente.status).toBe(1);
    expect(String(divergente.stderr)).toContain('aprovacao_hash');
    expect(existsSync(path.join(f.repo, 'pacotes'))).toBe(false);

    const invalido = rodarVerificar(f, ['--publicar'], { ISSUE_AUTHOR: 'alice', COMMENT_BODY: `/aprovar ${sha16(f.zip)} extra` });
    expect(invalido.status).toBe(1);

    const ok = rodarVerificar(f, ['--publicar'], { ISSUE_AUTHOR: 'alice', COMMENT_BODY: `/aprovar ${sha16(f.zip)}` });
    expect(ok.status, `${ok.stdout}\n${ok.stderr}`).toBe(0);
    expect(existsSync(path.join(f.repo, 'fichas', `${MANIFEST.id}.json`))).toBe(true);
  });

  it('guarda o login do GitHub do evento na ficha, nunca o autor do formulário', () => {
    const f = fixture();
    const r = rodarVerificar(f, ['--publicar', '--aprovar', `/aprovar ${sha16(f.zip)}`], { ISSUE_AUTHOR: 'alice-dev' });
    expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(0);
    const ficha = JSON.parse(readFileSync(path.join(f.repo, 'fichas', `${MANIFEST.id}.json`), 'utf8')) as { githubLogin?: string; author?: string };
    expect(ficha.githubLogin).toBe('alice-dev');
    expect(ficha.author).toBe('Fulana');
    expect(readFileSync(path.join(f.repo, 'fichas', `${MANIFEST.id}.md`), 'utf8')).toContain('@alice-dev');
  });
});

describe('dono do plugin e atualização de versão', () => {
  function publicarInicial(): ReturnType<typeof fixture> {
    const f = fixture();
    const r = rodarVerificar(f, ['--publicar'], { ISSUE_AUTHOR: 'alice', COMMENT_BODY: `/aprovar ${sha16(f.zip)}` });
    expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(0);
    return f;
  }
  function atualizar(version: string, repo: string): ReturnType<typeof fixture> {
    const f = fixture({ manifest: { ...MANIFEST, version }, meta: { ...META, version } });
    return { ...f, repo };
  }

  it('avisa em destaque outro login e só publica com trocar-autor', () => {
    const f1 = publicarInicial();
    const f2 = atualizar('1.0.1', f1.repo);
    const rv = rodarVerificar(f2, [], { ISSUE_AUTHOR: 'bob' });
    expect(rv.status, `${rv.stdout}\n${rv.stderr}`).toBe(0);
    const md = readFileSync(path.join(f2.out, 'resultado.md'), 'utf8');
    expect(md).toContain('ATENÇÃO');
    expect(md).toContain('@alice');
    expect(md).toContain('@bob');
    expect(md).toContain('trocar-autor');
    expect(md.trimEnd().split('\n').at(-1)).toBe(`/aprovar ${sha16(f2.zip)} trocar-autor`);

    const semTrocar = rodarVerificar(f2, ['--publicar'], { ISSUE_AUTHOR: 'bob', COMMENT_BODY: `/aprovar ${sha16(f2.zip)}` });
    expect(semTrocar.status).toBe(1);
    expect(String(semTrocar.stderr)).toContain('autor_diferente');
    const fichaAntes = JSON.parse(readFileSync(path.join(f1.repo, 'fichas', `${MANIFEST.id}.json`), 'utf8')) as { githubLogin: string; version: string };
    expect(fichaAntes).toMatchObject({ githubLogin: 'alice', version: '1.0.0' });

    const comTrocar = rodarVerificar(f2, ['--publicar'], { ISSUE_AUTHOR: 'bob', COMMENT_BODY: `/aprovar ${sha16(f2.zip)} trocar-autor` });
    expect(comTrocar.status, `${comTrocar.stdout}\n${comTrocar.stderr}`).toBe(0);
    const fichaDepois = JSON.parse(readFileSync(path.join(f1.repo, 'fichas', `${MANIFEST.id}.json`), 'utf8')) as { githubLogin: string; version: string };
    expect(fichaDepois).toMatchObject({ githubLogin: 'bob', version: '1.0.1' });
  });

  it('recusa versão igual ou menor que a publicada', () => {
    const f1 = publicarInicial();
    const igual = atualizar('1.0.0', f1.repo);
    const rIgual = rodarVerificar(igual, ['--publicar'], { ISSUE_AUTHOR: 'alice', COMMENT_BODY: `/aprovar ${sha16(igual.zip)}` });
    expect(rIgual.status).toBe(1);
    expect(String(rIgual.stderr)).toContain('versao_publicada');

    const menor = atualizar('0.9.0', f1.repo);
    const rMenor = rodarVerificar(menor, ['--publicar'], { ISSUE_AUTHOR: 'alice', COMMENT_BODY: `/aprovar ${sha16(menor.zip)}` });
    expect(rMenor.status).toBe(1);
    expect(String(rMenor.stderr)).toContain('versao_publicada');

    const maior = atualizar('1.0.1', f1.repo);
    const rMaior = rodarVerificar(maior, ['--publicar'], { ISSUE_AUTHOR: 'alice', COMMENT_BODY: `/aprovar ${sha16(maior.zip)}` });
    expect(rMaior.status, `${rMaior.stdout}\n${rMaior.stderr}`).toBe(0);
  });
});


describe('ficha e riscos do catálogo', () => {
  it('guarda o hash de descrição + autor + imagem + permissões e recusa publicação se mudou depois da aprovação', () => {
    const f = fixture();
    const r = rodarVerificar(f, [], { ISSUE_AUTHOR: 'alice' });
    expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(0);
    const ficha = JSON.parse(readFileSync(path.join(f.out, 'ficha.json'), 'utf8')) as { contentHash: string };
    expect(ficha.contentHash).toBe(f.fichaHash);
    const md = readFileSync(path.join(f.out, 'resultado.md'), 'utf8');
    expect(md).toContain(`<!-- hestia-ficha-hash:${f.fichaHash} -->`);

    const semHash = rodarVerificar(fixture(), ['--publicar'], { ISSUE_AUTHOR: 'alice', COMMENT_BODY: `/aprovar ${sha16(f.zip)}`, FICHA_HASH_APROVADA: '' });
    expect(semHash.status).toBe(1);
    expect(String(semHash.stderr)).toContain('aprovacao_ficha_ausente');

    // Autor/descrição alterados depois da verificação: o hash da ficha aprovada deixa de conferir.
    const fAutor = fixture({ meta: { ...META, author: 'Outro Autor' } });
    const mudouAutor = rodarVerificar(fAutor, ['--publicar'], { ISSUE_AUTHOR: 'alice', COMMENT_BODY: `/aprovar ${sha16(fAutor.zip)}`, FICHA_HASH_APROVADA: f.fichaHash });
    expect(mudouAutor.status).toBe(1);
    expect(String(mudouAutor.stderr)).toContain('aprovacao_ficha_mudou');
    expect(existsSync(path.join(fAutor.repo, 'fichas', `${MANIFEST.id}.json`))).toBe(false);

    const fDesc = fixture({ meta: { ...META, descriptionPt: 'Descrição trocada' } });
    expect(fDesc.fichaHash).not.toBe(f.fichaHash);
    const mudouDesc = rodarVerificar(fDesc, ['--publicar'], { ISSUE_AUTHOR: 'alice', COMMENT_BODY: `/aprovar ${sha16(fDesc.zip)}`, FICHA_HASH_APROVADA: f.fichaHash });
    expect(mudouDesc.status).toBe(1);
    expect(String(mudouDesc.stderr)).toContain('aprovacao_ficha_mudou');

    // Imagem diferente muda o hash.
    const outraImagem = Buffer.concat([PNG, Buffer.from([0])]);
    const fImg = fixture({ image: outraImagem });
    expect(fImg.fichaHash).not.toBe(f.fichaHash);
    const mudouImg = rodarVerificar(fImg, ['--publicar'], { ISSUE_AUTHOR: 'alice', COMMENT_BODY: `/aprovar ${sha16(fImg.zip)}`, FICHA_HASH_APROVADA: f.fichaHash });
    expect(mudouImg.status).toBe(1);
    expect(String(mudouImg.stderr)).toContain('aprovacao_ficha_mudou');

    // Permissões diferentes mudam o hash.
    const fPerm = fixture({ manifest: { ...MANIFEST, capabilities: ['model.read', 'model.write', 'scene.read'] } });
    expect(fPerm.fichaHash).not.toBe(f.fichaHash);
    const mudouPerm = rodarVerificar(fPerm, ['--publicar'], { ISSUE_AUTHOR: 'alice', COMMENT_BODY: `/aprovar ${sha16(fPerm.zip)}`, FICHA_HASH_APROVADA: f.fichaHash });
    expect(mudouPerm.status).toBe(1);
    expect(String(mudouPerm.stderr)).toContain('aprovacao_ficha_mudou');
  });

  it('aceita 16 hex ou o SHA-256 completo no /aprovar e recusa 12 hex', () => {
    const f = fixture();
    const full = createHash('sha256').update(f.zip).digest('hex');
    const doze = rodarVerificar(f, ['--publicar'], { ISSUE_AUTHOR: 'alice', COMMENT_BODY: `/aprovar ${full.slice(0, 12)}` });
    expect(doze.status).toBe(1);
    expect(String(doze.stderr)).toContain('aprovacao_invalida');
    const completo = rodarVerificar(f, ['--publicar'], { ISSUE_AUTHOR: 'alice', COMMENT_BODY: `/aprovar ${full}` });
    expect(completo.status, `${completo.stdout}\n${completo.stderr}`).toBe(0);
  });

  it('reprova JS com palavras de risco evidentes sem executar o pacote e aceita código seguro', () => {
    const riscos = [
      'export function x(){ return eval("1"); }',
      'export function x(){ return new Function("return 1")(); }',
      'export function x(){ importScripts("x.js"); }',
      'export function x(){ return new XMLHttpRequest(); }',
      'export function x(){ return new WebSocket("ws://exemplo.invalid"); }',
      'export async function x(){ return fetch("https://exemplo.invalid/dados"); }',
      'export async function x(){ return import("https://exemplo.invalid/x.js"); }',
    ];
    for (const code of riscos) {
      const f = fixture({ code });
      const r = rodarVerificar(f);
      expect(r.status, code).toBe(1);
      expect(String(r.stderr), code).toContain('codigo_risco');
      expect(existsSync(path.join(f.repo, 'fichas', `${MANIFEST.id}.json`))).toBe(false);
    }
    const seguro = fixture({ code: 'export async function x(){ await fetch("/api"); throw new Error("nao executar"); }' });
    const r = rodarVerificar(seguro);
    expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(0);
    expect(readFileSync(path.join(seguro.out, 'ficha.json'), 'utf8')).toContain('"id": "dev.exemplo.catalogo"');
  });
});
