//! Minimal Mach-O editing, just enough to retarget iOS binaries at Mac Catalyst.
//! Done by hand because `vtool` and `lipo` only exist with the developer tools installed.

const FAT_MAGIC: u32 = 0xcafe_babe; // big endian
const MH_MAGIC_64: u32 = 0xfeed_facf;
const CPU_TYPE_ARM64: u32 = 0x0100_000c;
const HEADER_SIZE: usize = 32;

const LC_LOAD_DYLIB: u32 = 0xc;
const LC_SEGMENT_64: u32 = 0x19;
const LC_VERSION_MIN_IPHONEOS: u32 = 0x25;
const LC_ENCRYPTION_INFO: u32 = 0x21;
const LC_ENCRYPTION_INFO_64: u32 = 0x2c;
const LC_BUILD_VERSION: u32 = 0x32;

const PLATFORM_MACCATALYST: u32 = 6;
const BUILD_VERSION_SIZE: usize = 24;
const MIN_OS: u32 = 14 << 16; // Catalyst 14.0 = macOS 11
const SDK: u32 = 17 << 16;

fn le(data: &[u8], offset: usize) -> Result<u32, String> {
    data.get(offset..offset + 4)
        .map(|b| u32::from_le_bytes(b.try_into().unwrap()))
        .ok_or_else(|| "Malformed Mach-O binary.".to_string())
}

fn be(data: &[u8], offset: usize) -> Result<u32, String> {
    le(data, offset).map(u32::swap_bytes)
}

fn put(data: &mut [u8], offset: usize, value: u32) {
    data[offset..offset + 4].copy_from_slice(&value.to_le_bytes());
}

/// Whether the first bytes of a file look like a (fat or thin 64-bit) Mach-O.
pub fn is_macho(magic: [u8; 4]) -> bool {
    u32::from_be_bytes(magic) == FAT_MAGIC || u32::from_le_bytes(magic) == MH_MAGIC_64
}

/// Returns the arm64 slice of a fat binary, or the binary itself when it is thin.
fn thin_arm64(data: Vec<u8>) -> Result<Vec<u8>, String> {
    if be(&data, 0)? == FAT_MAGIC {
        for i in 0..be(&data, 4)? as usize {
            let arch = 8 + i * 20;
            // Subtype 0 is plain arm64, anything else (arm64e) cannot be loaded
            if be(&data, arch)? == CPU_TYPE_ARM64 && be(&data, arch + 4)? & 0x00ff_ffff == 0 {
                let offset = be(&data, arch + 8)? as usize;
                let size = be(&data, arch + 12)? as usize;
                return data
                    .get(offset..offset + size)
                    .map(<[u8]>::to_vec)
                    .ok_or_else(|| "Malformed fat binary.".into());
            }
        }
        return Err("The binary has no arm64 slice.".into());
    }

    if le(&data, 0)? != MH_MAGIC_64 || le(&data, 4)? != CPU_TYPE_ARM64 {
        return Err("The binary is not arm64.".into());
    }
    Ok(data)
}

/// Thins an iOS binary to arm64 and marks it as built for Mac Catalyst.
/// The code signature becomes invalid, the caller has to sign the result again.
pub fn to_catalyst(data: Vec<u8>) -> Result<Vec<u8>, String> {
    let mut data = thin_arm64(data)?;

    let count = le(&data, 16)?;
    let commands_end = HEADER_SIZE + le(&data, 20)? as usize;
    let mut first_section = data.len();
    let mut version_command = None;

    let mut offset = HEADER_SIZE;
    for _ in 0..count {
        let command = le(&data, offset)?;
        let size = le(&data, offset + 4)? as usize;
        if size < 8 || offset + size > commands_end || commands_end > data.len() {
            return Err("Malformed Mach-O load commands.".into());
        }

        match command {
            LC_ENCRYPTION_INFO | LC_ENCRYPTION_INFO_64 => {
                if le(&data, offset + 16)? != 0 {
                    return Err("This IPA is still encrypted by the App Store. Only decrypted IPAs can be installed.".into());
                }
            }
            LC_BUILD_VERSION if size >= BUILD_VERSION_SIZE => {
                version_command = Some((offset, size));
            }
            LC_VERSION_MIN_IPHONEOS => version_command = Some((offset, size)),
            LC_SEGMENT_64 => {
                for i in 0..le(&data, offset + 64)? as usize {
                    // File offset of the section, 0 for zero-filled ones
                    let start = le(&data, offset + 72 + i * 80 + 48)? as usize;
                    if start != 0 {
                        first_section = first_section.min(start);
                    }
                }
            }
            _ => {}
        }
        offset += size;
    }

    // Reuse a modern version command in place, otherwise append one after
    // dropping the legacy command, which cannot express a platform.
    let target = match version_command {
        Some((offset, size)) if le(&data, offset)? == LC_BUILD_VERSION => {
            put(&mut data, offset + 8, PLATFORM_MACCATALYST);
            put(&mut data, offset + 12, MIN_OS);
            put(&mut data, offset + 16, SDK);
            let _ = size;
            return Ok(data);
        }
        Some((offset, size)) => {
            data.copy_within(offset + size..commands_end, offset);
            data[commands_end - size..commands_end].fill(0);
            put(&mut data, 16, count - 1);
            commands_end - size
        }
        None => commands_end,
    };

    if target + BUILD_VERSION_SIZE > first_section {
        return Err("The binary has no room for a new load command.".into());
    }
    let fields = [
        LC_BUILD_VERSION,
        BUILD_VERSION_SIZE as u32,
        PLATFORM_MACCATALYST,
        MIN_OS,
        SDK,
        0, // no build tools listed
    ];
    for (i, value) in fields.into_iter().enumerate() {
        put(&mut data, target + i * 4, value);
    }
    let count = le(&data, 16)?;
    put(&mut data, 16, count + 1);
    put(&mut data, 20, (target + BUILD_VERSION_SIZE - HEADER_SIZE) as u32);

    Ok(data)
}

/// Makes a thin binary load the library at `path` on launch.
/// Like `to_catalyst` this invalidates the code signature.
pub fn add_dylib(mut data: Vec<u8>, path: &str) -> Result<Vec<u8>, String> {
    let count = le(&data, 16)?;
    let commands_size = le(&data, 20)? as usize;
    let end = HEADER_SIZE + commands_size;
    // The path is null-terminated and padded to 8 bytes
    let size = (24 + path.len() + 1).next_multiple_of(8);

    // The space up to the first section is zeroed padding
    let is_free = data
        .get(end..end + size)
        .is_some_and(|space| space.iter().all(|byte| *byte == 0));
    if !is_free {
        return Err("The binary has no room for a new load command.".into());
    }
    let fields = [
        LC_LOAD_DYLIB,
        size as u32,
        24, // offset of the path
        2,  // timestamp, what the linker writes
        0,  // current version
        0,  // compatibility version, any is fine
    ];
    for (i, value) in fields.into_iter().enumerate() {
        put(&mut data, end + i * 4, value);
    }
    data[end + 24..end + 24 + path.len()].copy_from_slice(path.as_bytes());
    put(&mut data, 16, count + 1);
    put(&mut data, 20, (commands_size + size) as u32);
    Ok(data)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn words(words: &[u32]) -> Vec<u8> {
        words.iter().flat_map(|w| w.to_le_bytes()).collect()
    }

    /// A thin arm64 binary holding `commands`, padded with room to grow.
    fn binary(commands: &[&[u32]]) -> Vec<u8> {
        let body = words(&commands.concat());
        let mut data = words(&[
            MH_MAGIC_64,
            CPU_TYPE_ARM64,
            0,
            2,
            commands.len() as u32,
            body.len() as u32,
            0,
            0,
        ]);
        data.extend(body);
        data.extend([0; 64]);
        data
    }

    const UUID: &[u32] = &[0x1b, 24, 1, 2, 3, 4];
    const CATALYST: &[u32] = &[LC_BUILD_VERSION, 24, PLATFORM_MACCATALYST, MIN_OS, SDK, 0];

    #[test]
    fn rewrites_build_version_in_place() {
        let input = binary(&[&[LC_BUILD_VERSION, 24, 2, 15 << 16, 18 << 16, 0], UUID]);
        assert_eq!(to_catalyst(input).unwrap(), binary(&[CATALYST, UUID]));
    }

    #[test]
    fn replaces_legacy_version_command() {
        let input = binary(&[&[LC_VERSION_MIN_IPHONEOS, 16, 9 << 16, 12 << 16], UUID]);
        let output = to_catalyst(input).unwrap();
        let expected = binary(&[UUID, CATALYST]);
        let used = HEADER_SIZE + 48;
        assert_eq!(output[..used], expected[..used]);
    }

    #[test]
    fn picks_arm64_from_fat() {
        let thin = binary(&[CATALYST]);
        let mut fat: Vec<u8> = [
            FAT_MAGIC, 2, 12, 9, 64, 4, 0, CPU_TYPE_ARM64, 0, 68, thin.len() as u32, 0,
        ]
        .iter()
        .flat_map(|w| w.to_be_bytes())
        .collect();
        fat.resize(68, 0);
        fat.extend(&thin);
        assert_eq!(to_catalyst(fat).unwrap(), thin);
    }

    #[test]
    fn adds_dylib() {
        let output = add_dylib(binary(&[UUID]), "@a/b.dylib").unwrap();
        let name = [0x622f_6140, 0x6c79_642e, 0x6269, 0];
        let command = [&[LC_LOAD_DYLIB, 40, 24, 2, 0, 0][..], &name].concat();
        let expected = binary(&[UUID, &command]);
        let used = HEADER_SIZE + 64;
        assert_eq!(output[..used], expected[..used]);

        assert!(add_dylib(binary(&[UUID]), &"a".repeat(64)).is_err());
    }

    #[test]
    fn rejects_encrypted_and_malformed() {
        let encrypted = binary(&[&[LC_ENCRYPTION_INFO_64, 24, 0, 4096, 1, 0]]);
        assert!(to_catalyst(encrypted).unwrap_err().contains("encrypted"));
        assert!(to_catalyst(vec![0; 8]).is_err());
        assert!(to_catalyst(binary(&[&[LC_BUILD_VERSION, 0, 2, 0, 0, 0]])).is_err());
    }
}
