use crate::database_protection::{self, KeySource, Status};
use crate::storage::StorageError;
use rusqlite::Connection;
use std::{
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};

#[derive(Clone)]
pub struct Database {
    folder: PathBuf,
    connection: Arc<Mutex<Option<Connection>>>,
    key: KeySource,
}

impl Database {
    #[cfg(any(test, all(feature = "desktop", not(windows))))]
    pub fn new(folder: PathBuf) -> Self {
        Self::protected(folder, KeySource::Legacy)
    }

    pub(crate) fn protected(folder: PathBuf, key: KeySource) -> Self {
        Self {
            folder,
            connection: Arc::new(Mutex::new(None)),
            key,
        }
    }

    pub fn folder(&self) -> &Path {
        &self.folder
    }

    #[cfg(feature = "sync-server")]
    pub(crate) fn protection_key(&self) -> Result<crate::protection::DataKey, String> {
        self.key
            .key(&self.folder.join("ta-da.sqlite3"), false)
            .map_err(StorageError::for_ui)
    }

    pub(crate) fn protection_status(&self) -> Result<Status, String> {
        self.run(|_| database_protection::status(&self.folder.join("ta-da.sqlite3"), &self.key))
    }

    pub(crate) fn upgrade(&self, password: &str) -> Result<Option<String>, String> {
        crate::protection::new_password(password).map_err(StorageError::for_ui)?;
        let mut connection = self
            .connection
            .lock()
            .map_err(|_| "Local storage is unavailable.")?;
        database_protection::upgrade(
            &mut connection,
            &self.folder.join("ta-da.sqlite3"),
            &self.key,
            false,
            |db| crate::backup::save_recovery(db, &self.folder, None, password),
        )
        .map_err(StorageError::for_ui)
    }

    pub fn run<T>(
        &self,
        operation: impl FnOnce(&Connection) -> Result<T, StorageError>,
    ) -> Result<T, String> {
        self.run_mut(|connection| operation(connection))
    }

    pub(crate) fn run_mut<T>(
        &self,
        operation: impl FnOnce(&mut Connection) -> Result<T, StorageError>,
    ) -> Result<T, String> {
        let mut connection = self
            .connection
            .lock()
            .map_err(|_| "Local storage is unavailable.")?;
        let connection = match connection.as_mut() {
            Some(open) => open,
            None => {
                std::fs::create_dir_all(&self.folder)
                    .map_err(|_| "Could not create TA-DA’s data directory.")?;
                let path = self.folder.join("ta-da.sqlite3");
                let new_workspace = !path.exists();
                let open = database_protection::connect(&path, &self.key, false)
                    .map_err(StorageError::for_ui)?;
                if new_workspace {
                    crate::personalization::initialize_new_workspace(&open)
                        .map_err(StorageError::for_ui)?;
                }
                connection.insert(open)
            }
        };
        operation(connection).map_err(StorageError::for_ui)
    }
}

#[cfg(test)]
mod tests {
    use super::Database;

    #[test]
    fn fresh_workspace_gets_first_launch_preference_in_existing_settings_json() {
        let folder = tempfile::tempdir().unwrap();
        let database = Database::new(folder.path().to_path_buf());
        let preferences = database
            .run(crate::storage::preferences)
            .expect("fresh database should initialize");
        let saved = serde_json::to_value(preferences).unwrap();
        let studio = &saved["studio"];
        assert_eq!(studio["welcomeComplete"], false);
        assert_eq!(studio["mascotVisible"], true);
    }

    #[test]
    fn existing_workspace_with_legacy_preferences_is_not_forced_into_welcome() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("ta-da.sqlite3");
        drop(crate::storage::open(&path).expect("create existing schema"));
        let database = Database::new(folder.path().to_path_buf());
        let preferences = database
            .run(crate::storage::preferences)
            .expect("existing database should still open");
        let saved = serde_json::to_value(preferences).unwrap();
        assert!(saved.get("studio").is_none());
    }
}
