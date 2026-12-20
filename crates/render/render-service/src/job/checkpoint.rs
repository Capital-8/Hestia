//! Checkpoint em disco dos jobs de captura (`still` em blocos e `video`).
//!
//! Cada job ganha uma pasta temporária própria sob `temp_dir`: os blocos já traçados e os
//! quadros de vídeo já gravados são registrados ali para que uma perda de GPU no meio do trabalho
//! retome do último ponto concluído, sem repetir o que já saiu. A pasta é limpa no terminal do
//! job; arquivos `.part` nunca são marcados como concluídos.
//!
//! Módulo puro de GPU: a serialização é little-endian e não usa bibliotecas externas.

use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use render_raster::pathtrace_tile::BlocoCaptura;

/// Magic do arquivo de bloco concluído (`HTCK`).
pub const BLOCO_MAGIC: [u8; 4] = *b"HTCK";
/// Versão do formato de bloco.
pub const BLOCO_VERSION: u8 = 1;
/// Cabeçalho do bloco: magic (4) + versão (1) + reserva (3) + amostras (4) + largura (4) + altura (4).
pub const BLOCO_HEADER_BYTES: usize = 20;
/// Nome do arquivo de assinatura da pasta.
pub const ASSINATURA_ARQUIVO: &str = "assinatura.txt";
/// Nome do arquivo de quadros concluídos do vídeo.
pub const VIDEO_QUADROS_ARQUIVO: &str = "video_quadros.txt";

/// Bloco concluído lido do disco: regiões válidas `width × height` contíguas.
#[derive(Debug, Clone, PartialEq)]
pub struct BlocoCheckpoint {
    pub width: u32,
    pub height: u32,
    pub samples: u32,
    /// RGBA f32 (`4 × width × height`).
    pub accum: Vec<f32>,
    /// RGB f32 (`3 × width × height`).
    pub albedo: Vec<f32>,
    /// RGB f32 (`3 × width × height`).
    pub normal: Vec<f32>,
}

/// Pasta temporária de checkpoint de um job.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct JobCheckpoint {
    dir: PathBuf,
}

fn fnv1a(texto: &str) -> u64 {
    let mut h = 0xcbf2_9ce4_8422_2325_u64;
    for byte in texto.as_bytes() {
        h ^= u64::from(*byte);
        h = h.wrapping_mul(0x0000_0100_0000_01b3);
    }
    h
}

/// Caminho da pasta temporária de um job (sem criar).
#[must_use]
pub fn pasta_do_job(job_id: &str, categoria: &str) -> PathBuf {
    let cat: String = categoria
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-'))
        .take(24)
        .collect();
    let resumo = fnv1a(job_id);
    std::env::temp_dir().join(format!(
        "hestia-render-{cat}-{}-{resumo:016x}",
        std::process::id()
    ))
}

impl JobCheckpoint {
    /// Cria (ou reabre) a pasta temporária do job.
    pub fn novo(job_id: &str, categoria: &str) -> Self {
        let dir = pasta_do_job(job_id, categoria);
        let _ = fs::create_dir_all(&dir);
        Self { dir }
    }

    /// Pasta explícita (testes e retomada controlada).
    pub fn em_dir(dir: PathBuf) -> Self {
        let _ = fs::create_dir_all(&dir);
        Self { dir }
    }

    #[must_use]
    pub fn dir(&self) -> &Path {
        &self.dir
    }

    /// Remove a pasta inteira do job (idempotente).
    pub fn limpar(&self) {
        let _ = fs::remove_dir_all(&self.dir);
    }

    /// Remove a pasta de um job pelo id (usado depois de esgotar as retentativas).
    pub fn limpar_job(job_id: &str, categoria: &str) {
        let _ = fs::remove_dir_all(pasta_do_job(job_id, categoria));
    }

    /// Apaga `.part`/`.tmp` deixados por uma execução interrompida na pasta de saída.
    pub fn limpar_parciais(dir: &Path) {
        let Ok(entries) = fs::read_dir(dir) else { return };
        for entry in entries.flatten() {
            let nome = entry.file_name();
            let nome = nome.to_string_lossy();
            if nome.ends_with(".part") || nome.ends_with(".tmp") {
                let _ = fs::remove_file(entry.path());
            }
        }
    }

    /// Lê a assinatura atual da pasta e a troca se for de outro trabalho/cena.
    pub fn sincronizar_assinatura(&self, assinatura: &str) -> bool {
        let path = self.dir.join(ASSINATURA_ARQUIVO);
        let atual = fs::read_to_string(&path).unwrap_or_default();
        if atual == assinatura {
            return true;
        }
        // Assinatura diferente: checkpoints antigos desta pasta não valem mais.
        if let Ok(entries) = fs::read_dir(&self.dir) {
            for entry in entries.flatten() {
                let nome = entry.file_name();
                let nome = nome.to_string_lossy();
                if nome.ends_with(".bin") || nome == VIDEO_QUADROS_ARQUIVO {
                    let _ = fs::remove_file(entry.path());
                }
            }
        }
        let _ = fs::write(&path, assinatura.as_bytes());
        false
    }

    fn caminho_bloco(&self, tile: BlocoCaptura) -> PathBuf {
        self.dir.join(format!("bloco_{}_{}_{}_{}.bin", tile.x, tile.y, tile.width, tile.height))
    }

    /// Salva o bloco concluído (escrita atômica `.tmp` → `rename`).
    #[allow(clippy::too_many_arguments)]
    pub fn salvar_bloco(
        &self,
        tile: BlocoCaptura,
        samples: u32,
        accum: &[[f32; 4]],
        stride: u32,
        albedo: &[f32],
        normal: &[f32],
    ) -> std::io::Result<()> {
        let w = tile.width as usize;
        let h = tile.height as usize;
        if w == 0 || h == 0 || stride < tile.width {
            return Ok(());
        }
        let mut bytes = Vec::with_capacity(BLOCO_HEADER_BYTES + w * h * 40);
        bytes.extend_from_slice(&BLOCO_MAGIC);
        bytes.push(BLOCO_VERSION);
        bytes.extend_from_slice(&[0, 0, 0]);
        bytes.extend_from_slice(&samples.to_le_bytes());
        bytes.extend_from_slice(&tile.width.to_le_bytes());
        bytes.extend_from_slice(&tile.height.to_le_bytes());
        for ly in 0..h {
            for lx in 0..w {
                let px = ly * stride as usize + lx;
                let acc = accum.get(px).copied().unwrap_or([0.0; 4]);
                for v in acc {
                    bytes.extend_from_slice(&v.to_le_bytes());
                }
            }
        }
        for ly in 0..h {
            for lx in 0..w {
                let s3 = (ly * stride as usize + lx) * 3;
                for c in 0..3 {
                    let v = albedo.get(s3 + c).copied().unwrap_or(0.0);
                    bytes.extend_from_slice(&v.to_le_bytes());
                }
            }
        }
        for ly in 0..h {
            for lx in 0..w {
                let s3 = (ly * stride as usize + lx) * 3;
                for c in 0..3 {
                    let v = normal.get(s3 + c).copied().unwrap_or(0.0);
                    bytes.extend_from_slice(&v.to_le_bytes());
                }
            }
        }
        let path = self.caminho_bloco(tile);
        let tmp = path.with_extension("tmp");
        {
            let mut file = File::create(&tmp)?;
            file.write_all(&bytes)?;
            file.sync_all()?;
        }
        fs::rename(tmp, path)?;
        Ok(())
    }

    /// Carrega um bloco concluído, ou `None` quando ausente/corrompido/dimensões diferentes.
    #[must_use]
    pub fn carregar_bloco(&self, tile: BlocoCaptura) -> Option<BlocoCheckpoint> {
        let path = self.caminho_bloco(tile);
        let mut bytes = Vec::new();
        File::open(path).ok()?.read_to_end(&mut bytes).ok()?;
        if bytes.len() < BLOCO_HEADER_BYTES || bytes[0..4] != BLOCO_MAGIC || bytes[4] != BLOCO_VERSION {
            return None;
        }
        let read_u32 = |offset: usize| -> Option<u32> {
            let slice = bytes.get(offset..offset + 4)?;
            Some(u32::from_le_bytes(slice.try_into().ok()?))
        };
        let samples = read_u32(8)?;
        let width = read_u32(12)?;
        let height = read_u32(16)?;
        if width != tile.width || height != tile.height || width == 0 || height == 0 {
            return None;
        }
        let pixels = (width as usize).checked_mul(height as usize)?;
        let expected = BLOCO_HEADER_BYTES + pixels.checked_mul(40)?;
        if bytes.len() != expected {
            return None;
        }
        let mut offset = BLOCO_HEADER_BYTES;
        let mut next = || -> f32 {
            let value = f32::from_le_bytes(bytes[offset..offset + 4].try_into().unwrap_or([0; 4]));
            offset += 4;
            value
        };
        let mut accum = Vec::with_capacity(pixels * 4);
        for _ in 0..pixels * 4 {
            accum.push(next());
        }
        let mut albedo = Vec::with_capacity(pixels * 3);
        for _ in 0..pixels * 3 {
            albedo.push(next());
        }
        let mut normal = Vec::with_capacity(pixels * 3);
        for _ in 0..pixels * 3 {
            normal.push(next());
        }
        Some(BlocoCheckpoint {
            width,
            height,
            samples,
            accum,
            albedo,
            normal,
        })
    }

    /// Registra um índice de quadro de vídeo já gravado no arquivo final (nunca em `.part`).
    pub fn marcar_quadro(&self, frame_index: u32) -> std::io::Result<()> {
        let path = self.dir.join(VIDEO_QUADROS_ARQUIVO);
        let mut file = OpenOptions::new().create(true).append(true).open(path)?;
        writeln!(file, "{frame_index}")?;
        file.sync_data()
    }

    /// Conjunto ordenado e sem duplicatas dos quadros concluídos registrados.
    #[must_use]
    pub fn quadros_concluidos(&self) -> Vec<u32> {
        let Ok(text) = fs::read_to_string(self.dir.join(VIDEO_QUADROS_ARQUIVO)) else {
            return Vec::new();
        };
        let mut indices: Vec<u32> = text
            .lines()
            .filter_map(|line| line.trim().parse::<u32>().ok())
            .collect();
        indices.sort_unstable();
        indices.dedup();
        indices
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(nome: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("hestia-checkpoint-test-{nome}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn bloco_roundtrip_preserva_floats_exatos() {
        let cp = JobCheckpoint::em_dir(temp("bloco"));
        let tile = BlocoCaptura {
            id: 0,
            x: 64,
            y: 128,
            width: 2,
            height: 2,
        };
        let stride = 4_u32;
        let mut accum = vec![[0.0_f32; 4]; (stride * 2) as usize];
        let mut albedo = vec![0.0_f32; (stride * 2 * 3) as usize];
        let mut normal = vec![0.0_f32; (stride * 2 * 3) as usize];
        for ly in 0..2u32 {
            for lx in 0..2u32 {
                let idx = (ly * stride + lx) as usize;
                accum[idx] = [lx as f32 + 0.5, ly as f32 + 1.25, 2.0, 3.0];
                let s3 = idx * 3;
                albedo[s3] = 0.1 * lx as f32;
                albedo[s3 + 1] = 0.25;
                albedo[s3 + 2] = 0.75;
                normal[s3] = 0.0;
                normal[s3 + 1] = 0.0;
                normal[s3 + 2] = 1.0;
            }
        }
        cp.salvar_bloco(tile, 12, &accum, stride, &albedo, &normal).unwrap();
        let lido = cp.carregar_bloco(tile).expect("bloco salvo");
        assert_eq!(lido.samples, 12);
        assert_eq!((lido.width, lido.height), (2, 2));
        assert_eq!(&lido.accum[0..4], &[0.5, 1.25, 2.0, 3.0]);
        assert_eq!(&lido.accum[12..16], &[1.5, 2.25, 2.0, 3.0]);
        assert_eq!(&lido.albedo[0..6], &[0.0, 0.25, 0.75, 0.1, 0.25, 0.75]);
        assert_eq!(&lido.normal[0..3], &[0.0, 0.0, 1.0]);
        cp.limpar();
        assert!(!cp.dir().exists());
    }

    #[test]
    fn arquivo_corrompido_ou_assinatura_trocada_ignora_bloco() {
        let dir = temp("corrompe");
        let cp = JobCheckpoint::em_dir(dir.clone());
        let tile = BlocoCaptura {
            id: 1,
            x: 0,
            y: 0,
            width: 1,
            height: 1,
        };
        let accum = vec![[1.0_f32; 4]];
        let albedo = vec![0.5_f32; 3];
        let normal = vec![0.0_f32; 3];
        assert!(!cp.sincronizar_assinatura("cena-a"), "primeira assinatura da pasta é nova");
        cp.salvar_bloco(tile, 4, &accum, 1, &albedo, &normal).unwrap();
        assert!(cp.carregar_bloco(tile).is_some());

        // Grava lixo por cima do arquivo: leitura recusa em vez de entregar bloco meio lido.
        let caminho = cp.dir().join("bloco_0_0_1_1.bin");
        fs::write(&caminho, b"lixo").unwrap();
        assert!(cp.carregar_bloco(tile).is_none());

        // Salva de novo, troca a assinatura: o bloco antigo não vale para outra cena.
        cp.salvar_bloco(tile, 4, &accum, 1, &albedo, &normal).unwrap();
        assert!(!cp.sincronizar_assinatura("cena-b"));
        assert!(cp.carregar_bloco(tile).is_none());
        assert!(cp.sincronizar_assinatura("cena-b"));
        cp.limpar();
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn video_registra_quadros_concluidos_sem_duplicar_e_limpa_parciais() {
        let dir = temp("video");
        let cp = JobCheckpoint::em_dir(dir.clone());
        assert!(cp.quadros_concluidos().is_empty());
        cp.marcar_quadro(0).unwrap();
        cp.marcar_quadro(2).unwrap();
        cp.marcar_quadro(2).unwrap();
        cp.marcar_quadro(1).unwrap();
        assert_eq!(cp.quadros_concluidos(), vec![0, 1, 2]);

        let saida = dir.join("saida");
        fs::create_dir_all(&saida).unwrap();
        fs::write(saida.join("frame_00001.png"), b"final").unwrap();
        fs::write(saida.join("frame_00002.png.part"), b"parcial").unwrap();
        fs::write(saida.join("tmp.tmp"), b"tmp").unwrap();
        JobCheckpoint::limpar_parciais(&saida);
        assert!(saida.join("frame_00001.png").exists());
        assert!(!saida.join("frame_00002.png.part").exists());
        assert!(!saida.join("tmp.tmp").exists());
        cp.limpar();
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn pasta_do_job_separa_ids_e_e_limpa_por_job() {
        let a = pasta_do_job("job-a", "still");
        let b = pasta_do_job("job-b", "still");
        assert_ne!(a, b);
        let cp = JobCheckpoint::novo("job-a", "still");
        assert!(cp.dir().exists());
        JobCheckpoint::limpar_job("job-a", "still");
        assert!(!cp.dir().exists());
    }
}
