use flate2::{write::ZlibEncoder, Compression};
use serde::Serialize;
use std::{
    io::Write,
    net::{Ipv4Addr, SocketAddr, TcpStream},
    time::Duration,
};

const MAX_SCRIPT_BYTES: usize = 64 * 1024 * 1024;
const CONNECT_TIMEOUT: Duration = Duration::from_secs(1);
const WRITE_TIMEOUT: Duration = Duration::from_secs(2);
const MACSPLOIT_SETTLE_TIME: Duration = Duration::from_millis(75);
const OPIUMWARE_SCRIPT_PREFIX: &str = "OpiumwareScript ";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ExecutorKind {
    MacSploit,
    Opiumware,
}

impl ExecutorKind {
    fn parse(client: &str) -> Result<Self, String> {
        match client {
            "MacSploit" => Ok(Self::MacSploit),
            "Opiumware" => Ok(Self::Opiumware),
            _ => Err(format!("Unsupported executor client: {client}")),
        }
    }

    fn validate_port(self, port: u16) -> Result<(), String> {
        let valid = match self {
            Self::MacSploit => (5553..=5562).contains(&port),
            Self::Opiumware => (8390..=8420).contains(&port),
        };

        if valid {
            Ok(())
        } else {
            Err(format!("Port {port} is not valid for this client."))
        }
    }

    fn name(self) -> &'static str {
        match self {
            Self::MacSploit => "MacSploit",
            Self::Opiumware => "Opiumware",
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExecutionResult {
    pub client: String,
    pub port: u16,
    pub bytes: usize,
}

/// Sends a script directly to a locally running executor's TCP API.
#[tauri::command]
pub async fn executor_execute(
    client: String,
    port: u16,
    script: String,
) -> Result<ExecutionResult, String> {
    tauri::async_runtime::spawn_blocking(move || execute(&client, port, &script))
        .await
        .map_err(|err| format!("Execution task failed: {err}"))?
}

fn validate_script_size(script: &str) -> Result<(), String> {
    if script.len() > MAX_SCRIPT_BYTES {
        return Err("Script is too large (maximum 64 MiB).".into());
    }

    Ok(())
}

fn execute(client: &str, port: u16, script: &str) -> Result<ExecutionResult, String> {
    let executor = ExecutorKind::parse(client)?;
    executor.validate_port(port)?;

    if script.is_empty() {
        return Err("Cannot execute an empty script.".into());
    }
    validate_script_size(script)?;

    let payload = match executor {
        ExecutorKind::MacSploit => macsploit_frame(script.as_bytes())?,
        ExecutorKind::Opiumware => opiumware_payload(script)?,
    };

    let mut stream = connect(port)?;
    stream
        .set_nodelay(true)
        .map_err(|err| format!("Failed to configure port {port}: {err}"))?;
    stream
        .set_write_timeout(Some(WRITE_TIMEOUT))
        .map_err(|err| format!("Failed to configure port {port}: {err}"))?;

    // MacSploit's listener may need a moment after accepting a connection.
    if executor == ExecutorKind::MacSploit {
        std::thread::sleep(MACSPLOIT_SETTLE_TIME);
    }

    stream
        .write_all(&payload)
        .and_then(|_| stream.flush())
        .map_err(|err| format!("Failed to send script to port {port}: {err}"))?;

    Ok(ExecutionResult {
        client: executor.name().into(),
        port,
        bytes: script.len(),
    })
}

fn connect(port: u16) -> Result<TcpStream, String> {
    let address = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
    TcpStream::connect_timeout(&address, CONNECT_TIMEOUT)
        .map_err(|err| format!("Could not connect to 127.0.0.1:{port}: {err}"))
}

/// MacSploit frame: 16-byte header, payload, and a trailing NUL.
/// The little-endian u32 at offset 8 is the payload length including the NUL.
fn macsploit_frame(script: &[u8]) -> Result<Vec<u8>, String> {
    let payload_length = u32::try_from(script.len() + 1)
        .map_err(|_| "Script is too large for MacSploit.".to_string())?;
    let mut frame = vec![0_u8; 16 + script.len() + 1];

    frame[8..12].copy_from_slice(&payload_length.to_le_bytes());
    frame[16..16 + script.len()].copy_from_slice(script);

    Ok(frame)
}

/// Opiumware expects a zlib-compressed `OpiumwareScript <script>` payload.
fn opiumware_payload(script: &str) -> Result<Vec<u8>, String> {
    let mut encoder = ZlibEncoder::new(Vec::new(), Compression::default());
    encoder
        .write_all(OPIUMWARE_SCRIPT_PREFIX.as_bytes())
        .and_then(|_| encoder.write_all(script.as_bytes()))
        .map_err(|err| format!("Failed to compress Opiumware script: {err}"))?;
    encoder
        .finish()
        .map_err(|err| format!("Failed to finalize Opiumware script: {err}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::read::ZlibDecoder;
    use std::io::Read;

    #[test]
    fn macsploit_frame_matches_ipc_layout() {
        let script = b"print('hi')";
        let frame = macsploit_frame(script).unwrap();

        assert_eq!(frame.len(), 16 + script.len() + 1);
        assert_eq!(frame[0], 0);
        assert_eq!(
            u32::from_le_bytes(frame[8..12].try_into().unwrap()) as usize,
            script.len() + 1
        );
        assert_eq!(&frame[16..16 + script.len()], script);
        assert_eq!(frame[frame.len() - 1], 0);
    }

    #[test]
    fn supports_scripts_larger_than_one_mib() {
        let script = "a".repeat(2 * 1024 * 1024);

        assert!(validate_script_size(&script).is_ok());

        let frame = macsploit_frame(script.as_bytes()).unwrap();
        assert_eq!(
            u32::from_le_bytes(frame[8..12].try_into().unwrap()) as usize,
            script.len() + 1
        );
        assert_eq!(&frame[16..16 + script.len()], script.as_bytes());

        let compressed = opiumware_payload(&script).unwrap();
        let mut decoded = Vec::new();
        ZlibDecoder::new(compressed.as_slice())
            .read_to_end(&mut decoded)
            .unwrap();
        assert_eq!(decoded.len(), OPIUMWARE_SCRIPT_PREFIX.len() + script.len());
        assert!(decoded.ends_with(script.as_bytes()));
    }

    #[test]
    fn opiumware_payload_has_prefix_after_decompression() {
        let compressed = opiumware_payload("print('hello')").unwrap();
        let mut decoded = String::new();
        ZlibDecoder::new(compressed.as_slice())
            .read_to_string(&mut decoded)
            .unwrap();

        assert_eq!(decoded, "OpiumwareScript print('hello')");
    }

    #[test]
    fn rejects_ports_outside_client_ranges() {
        assert!(ExecutorKind::MacSploit.validate_port(5553).is_ok());
        assert!(ExecutorKind::MacSploit.validate_port(8392).is_err());
        assert!(ExecutorKind::Opiumware.validate_port(8392).is_ok());
        assert!(ExecutorKind::Opiumware.validate_port(5553).is_err());
    }
}
