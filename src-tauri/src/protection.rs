use crate::storage::{Result, StorageError};
use aes_gcm::{
    Aes256Gcm, KeyInit, Nonce,
    aead::{AeadInPlace, Tag},
};
use argon2::{Algorithm, Argon2, Params, Version};
use zeroize::Zeroizing;

pub(crate) type Secret = Zeroizing<String>;
pub(crate) type DataKey = Zeroizing<[u8; 32]>;
pub(crate) const MAGIC: &[u8; 8] = b"TADABAK2";
const SALT_LEN: usize = 16;
const NONCE_LEN: usize = 12;
pub(crate) const OVERHEAD: usize = MAGIC.len() + SALT_LEN + NONCE_LEN + 16;
const HEADER: usize = OVERHEAD - 16;
const AUTH: StorageError =
    StorageError::Message("The backup password is incorrect or the archive was damaged.");
const RANDOM: StorageError =
    StorageError::Message("Secure randomness is unavailable. Try again before saving.");

pub(crate) fn new_password(password: &str) -> Result<()> {
    if password.chars().count() < 12 || password.len() > 1024 {
        return Err(StorageError::Message(
            "Enter a backup password with at least 12 characters and at most 1,024 UTF-8 bytes.",
        ));
    }
    Ok(())
}

fn key(password: &str, salt: &[u8]) -> Result<DataKey> {
    if password.is_empty() || password.len() > 1024 {
        return Err(AUTH);
    }
    let mut key = Zeroizing::new([0; 32]);
    let params = Params::new(64 * 1024, 3, 1, Some(32)).map_err(|_| AUTH)?;
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
        .hash_password_into(password.as_bytes(), salt, key.as_mut())
        .map_err(|_| AUTH)?;
    Ok(key)
}

pub(crate) fn seal(plaintext: Zeroizing<Vec<u8>>, password: &str) -> Result<Vec<u8>> {
    new_password(password)?;
    let mut header = [0u8; HEADER];
    header[..MAGIC.len()].copy_from_slice(MAGIC);
    getrandom::fill(&mut header[MAGIC.len()..]).map_err(|_| RANDOM)?;
    let key = key(password, &header[MAGIC.len()..MAGIC.len() + SALT_LEN])?;
    let cipher = Aes256Gcm::new_from_slice(key.as_ref()).map_err(|_| AUTH)?;
    let mut bytes = plaintext;
    let tag = cipher
        .encrypt_in_place_detached(
            Nonce::from_slice(&header[HEADER - NONCE_LEN..]),
            &header,
            &mut bytes,
        )
        .map_err(|_| AUTH)?;
    let mut archive = Vec::with_capacity(bytes.len() + OVERHEAD);
    archive.extend(header);
    archive.extend_from_slice(&bytes);
    archive.extend_from_slice(&tag);
    Ok(archive)
}

pub(crate) fn open(archive: &[u8], password: &str) -> Result<Zeroizing<Vec<u8>>> {
    let header = archive
        .get(..HEADER)
        .filter(|header| header.starts_with(MAGIC))
        .ok_or(AUTH)?;
    let end = archive
        .len()
        .checked_sub(16)
        .filter(|end| *end > HEADER)
        .ok_or(AUTH)?;
    let key = key(password, &header[MAGIC.len()..MAGIC.len() + SALT_LEN])?;
    let cipher = Aes256Gcm::new_from_slice(key.as_ref()).map_err(|_| AUTH)?;
    let mut plaintext = Zeroizing::new(archive[HEADER..end].to_vec());
    cipher
        .decrypt_in_place_detached(
            Nonce::from_slice(&header[HEADER - NONCE_LEN..]),
            header,
            &mut plaintext,
            Tag::<Aes256Gcm>::from_slice(&archive[end..]),
        )
        .map_err(|_| AUTH)?;
    Ok(plaintext)
}

#[cfg(any(test, all(feature = "desktop", windows)))]
pub(crate) fn random_key() -> Result<DataKey> {
    let mut key = Zeroizing::new([0; 32]);
    getrandom::fill(key.as_mut()).map_err(|_| RANDOM)?;
    Ok(key)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encrypted_backups_authenticate_content_and_header() {
        let password = "a unique test-only password";
        let fixture = b"synthetic private note";
        let one = seal(Zeroizing::new(fixture.to_vec()), password).unwrap();
        let two = seal(Zeroizing::new(fixture.to_vec()), password).unwrap();
        assert_ne!(one, two);
        assert!(!one.windows(fixture.len()).any(|part| part == fixture));
        assert_eq!(open(&one, password).unwrap().as_slice(), fixture);
        assert!(open(&one, "a different test password").is_err());
        for index in [8, HEADER - 1, HEADER, one.len() - 1] {
            let mut changed = one.clone();
            changed[index] ^= 1;
            assert!(open(&changed, password).is_err());
        }
        assert!(open(&one[..HEADER], password).is_err());
        assert!(seal(Zeroizing::new(fixture.to_vec()), "short").is_err());
    }
}
