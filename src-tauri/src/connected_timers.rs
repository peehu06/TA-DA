//! Bounded device-local runtime, bound to one server UUID. No local SQLite writes.
use crate::{database_protection, focus, meditation, sessions::Completed};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    io::Write,
    path::{Path, PathBuf},
};

#[derive(Default, Clone, Serialize, Deserialize)]
pub(crate) struct State {
    server_id: Option<String>,
    focus: focus::Timer,
    meditation: Option<meditation::Active>,
    focus_pending: Option<Completed>,
    meditation_pending: Option<Completed>,
    #[serde(default)]
    preferences: Option<Value>,
    #[serde(default)]
    sound: Option<Value>,
    #[serde(skip)]
    cache: HashMap<String, Value>,
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn damaged_recovery_is_preserved_without_blocking_application_startup() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("connected-timers.dpapi");
        std::fs::write(&path, b"synthetic corruption").unwrap();
        let timers = Timers::new(folder.path()).unwrap();
        assert!(timers.recovery_error.is_some());
        assert!(!timers.blocked().await);
        let client = crate::workspace::Client::new(crate::database::Database::new(
            folder.path().to_path_buf(),
        ))
        .unwrap();
        assert!(
            timers
                .update(
                    &client,
                    "focus".into(),
                    None,
                    [0, 1, 2, 3, 4, 5, 6, 7],
                    0,
                    uuid::Uuid::new_v4().to_string(),
                    client.request_generation()
                )
                .await
                .is_err()
        );
        assert_eq!(std::fs::read(path).unwrap(), b"synthetic corruption");
    }
    #[tokio::test]
    async fn disconnected_completion_is_bounded_protected_and_recovers_with_same_identity() {
        let folder = tempfile::tempdir().unwrap();
        let client = crate::workspace::Client::new(crate::database::Database::new(
            folder.path().to_path_buf(),
        ))
        .unwrap();
        let timers = Timers::new(folder.path()).unwrap();
        let server = uuid::Uuid::new_v4().to_string();
        let now = crate::storage::now().unwrap();
        let id = uuid::Uuid::new_v4().to_string();
        {
            let mut state = timers.state.lock().await;
            state.server_id = Some(server.clone());
            state.focus.timer_id = Some(id.clone());
            state.focus.focus_minutes = 1;
            state.focus.started_at = Some(now - 120000);
            state.focus.ends_at = Some(now - 60000);
        }
        let days = [0, 1, 2, 3, 4, 5, 6, 7];
        let pending = timers
            .update(
                &client,
                "focus".into(),
                None,
                days,
                0,
                server.clone(),
                client.request_generation(),
            )
            .await
            .unwrap();
        assert_eq!(pending["pendingCompletion"]["id"], id);
        assert!(pending["completion"].is_null());
        assert_eq!(pending["historyUnavailable"], true);
        assert!(timers.blocked().await);
        let bytes = std::fs::read(&timers.path).unwrap();
        assert!(!String::from_utf8_lossy(&bytes).contains(&id));
        let reopened = Timers::new(folder.path()).unwrap();
        let retry = reopened
            .update(
                &client,
                "focus".into(),
                Some(json!({"type":"retryPending"})),
                days,
                0,
                server.clone(),
                client.request_generation(),
            )
            .await
            .unwrap();
        assert_eq!(retry["pendingCompletion"]["id"], id);
        assert!(
            reopened
                .update(
                    &client,
                    "focus".into(),
                    None,
                    days,
                    0,
                    uuid::Uuid::new_v4().to_string(),
                    client.request_generation()
                )
                .await
                .is_err()
        );
        reopened
            .update(
                &client,
                "focus".into(),
                Some(json!({"type":"discardPending"})),
                days,
                0,
                server,
                client.request_generation(),
            )
            .await
            .unwrap();
        assert!(!reopened.blocked().await);
    }
    #[tokio::test]
    async fn meditation_private_actions_are_rejected_and_pause_survives_reopening() {
        let folder = tempfile::tempdir().unwrap();
        let client = crate::workspace::Client::new(crate::database::Database::new(
            folder.path().to_path_buf(),
        ))
        .unwrap();
        let timers = Timers::new(folder.path()).unwrap();
        let server = uuid::Uuid::new_v4().to_string();
        let days = [0, 1, 2, 3, 4, 5, 6, 7];
        assert!(
            timers
                .update(
                    &client,
                    "meditation".into(),
                    Some(json!({"type":"start","durationMinutes":1,"moodBefore":"low"})),
                    days,
                    0,
                    server.clone(),
                    client.request_generation()
                )
                .await
                .is_err()
        );
        let start = timers
            .update(
                &client,
                "meditation".into(),
                Some(json!({"type":"start","durationMinutes":1,"moodBefore":null})),
                days,
                0,
                server.clone(),
                client.request_generation(),
            )
            .await
            .unwrap();
        let id = start["active"]["id"].clone();
        timers
            .update(
                &client,
                "meditation".into(),
                Some(json!({"type":"pause","id":id})),
                days,
                0,
                server.clone(),
                client.request_generation(),
            )
            .await
            .unwrap();
        let reopened = Timers::new(folder.path()).unwrap();
        let restored = reopened
            .update(
                &client,
                "meditation".into(),
                None,
                days,
                0,
                server.clone(),
                client.request_generation(),
            )
            .await
            .unwrap();
        assert!(restored["active"]["pausedMs"].as_i64().unwrap() > 0);
        assert!(restored["active"]["endsAt"].is_null());
        reopened
            .update(
                &client,
                "meditation".into(),
                Some(json!({"type":"stop","id":id})),
                days,
                0,
                server,
                client.request_generation(),
            )
            .await
            .unwrap();
        assert!(!reopened.blocked().await);
    }
}
pub(crate) struct Timers {
    pub state: tokio::sync::Mutex<State>,
    path: PathBuf,
    recovery_error: Option<String>,
}
impl State {
    pub(crate) fn occupied(&self) -> bool {
        self.focus.timer_id.is_some()
            || self.meditation.is_some()
            || self.focus_pending.is_some()
            || self.meditation_pending.is_some()
    }
    fn pending(&mut self, kind: &str) -> &mut Option<Completed> {
        if kind == "focus" {
            &mut self.focus_pending
        } else {
            &mut self.meditation_pending
        }
    }
}
impl Timers {
    pub(crate) fn new(folder: &Path) -> Result<Self, String> {
        let path = folder.join("connected-timers.dpapi");
        let loaded = (|| -> Result<State, String> {
            Ok(if path.exists() {
                if std::fs::metadata(&path)
                    .map_err(|_| "Could not inspect local timer recovery.")?
                    .len()
                    > 65536
                {
                    return Err(
                        "Local timer recovery needs attention; no data was overwritten.".into(),
                    );
                }
                let bytes =
                    std::fs::read(&path).map_err(|_| "Could not read local timer recovery.")?;
                let plain = database_protection::dpapi(&bytes, false).map_err(
                    |_| "Could not unlock local timer recovery. Use the original Windows account.",
                )?;
                serde_json::from_slice(&plain)
                    .map_err(|_| "Local timer recovery is unreadable; no data was overwritten.")?
            } else {
                State::default()
            })
        })();
        let (state, recovery_error) = match loaded {
            Ok(state) => (state, None),
            Err(error) => (State::default(), Some(error)),
        };
        Ok(Self {
            state: tokio::sync::Mutex::new(state),
            path,
            recovery_error,
        })
    }
    fn persist(&self, state: &State) -> Result<(), String> {
        let plain = zeroize::Zeroizing::new(
            serde_json::to_vec(state).map_err(|_| "Could not prepare timer recovery.")?,
        );
        let protected = database_protection::dpapi(&plain, true)
            .map_err(|_| "Could not protect timer recovery.")?;
        let folder = self
            .path
            .parent()
            .ok_or("Local timer directory is unavailable.")?;
        std::fs::create_dir_all(folder)
            .map_err(|_| "Could not create local timer recovery directory.")?;
        let mut file = tempfile::NamedTempFile::new_in(folder)
            .map_err(|_| "Could not prepare protected timer recovery.")?;
        file.write_all(&protected)
            .and_then(|_| file.as_file().sync_all())
            .map_err(|_| "Could not save protected timer recovery.")?;
        file.persist(&self.path)
            .map_err(|_| "Could not replace protected timer recovery.")?;
        Ok(())
    }
    pub(crate) async fn blocked(&self) -> bool {
        self.state.lock().await.occupied()
    }
    pub(crate) async fn update(
        &self,
        client: &crate::workspace::Client,
        kind: String,
        action: Option<Value>,
        days: [i64; 8],
        page: i64,
        server_id: String,
        generation: u64,
    ) -> Result<Value, String> {
        if let Some(error) = &self.recovery_error {
            return Err(error.clone());
        }
        if !matches!(kind.as_str(), "focus" | "meditation") {
            return Err("Unsupported local timer.".into());
        }
        let mut state = self.state.lock().await;
        if state.server_id.as_ref() != Some(&server_id) {
            if state.occupied() {
                return Err(
                    "Finish or discard the previous workspace's timer before switching.".into(),
                );
            }
            *state = State {
                server_id: Some(server_id),
                ..State::default()
            };
        }
        let mut next = state.clone();
        let now = crate::storage::now().map_err(crate::storage::StorageError::for_ui)?;
        let mut completion = Value::Null;
        let mut just_finished = false;
        if kind == "focus" {
            if let Some((id, phase, record)) = focus::finish_local(&mut next.focus, now) {
                if let Some(record) = record {
                    next.focus_pending = Some(record);
                    just_finished = true;
                } else {
                    completion = json!({"timerId":id,"phase":phase});
                }
            }
        } else if let Some((active, end)) = meditation::take_finished(&mut next.meditation, now) {
            next.meditation_pending = Some(Completed {
                kind: kind.clone(),
                id: active.id,
                duration_minutes: active.duration_minutes,
                started_at: active.started_at,
                completed_at: end,
                task_id: None,
                subject_id: None,
                topic_id: None,
                skill_id: None,
            });
            just_finished = true;
        }
        let request = action
            .as_ref()
            .and_then(|a| a["type"].as_str())
            .unwrap_or("");
        if request == "discardPending" {
            *next.pending(&kind) = None;
        } else if let Some(action) = action.clone().filter(|_| request != "retryPending") {
            if request == "start"
                && next.pending(&kind).is_some()
                && !(kind == "focus" && action["phase"] == "break")
            {
                return Err("Save or explicitly discard the pending completion before starting another session.".into());
            }
            if kind == "focus" {
                let parsed = serde_json::from_value::<focus::Action>(action)
                    .map_err(|_| "Invalid local focus action.")?;
                focus::apply_local(&mut next.focus, parsed, now)
                    .map_err(crate::storage::StorageError::for_ui)?;
            } else {
                let parsed = serde_json::from_value::<meditation::Action>(action.clone())
                    .map_err(|_| "Invalid local meditation action.")?;
                match parsed {
                    meditation::Action::Start{mood_before:Some(_),..}|meditation::Action::MoodAfter{..}|meditation::Action::Reminder{..}=>return Err("Private check-ins and meditation reminder edits are not shared. Use Reminder Center for ordinary schedules.".into()),
                    meditation::Action::Preferences{input}=>{
                        if !(1..=180).contains(&input.default_minutes)||!(3..=10).contains(&input.breath_seconds) {return Err("Choose valid meditation preferences.".into());}
                        next.preferences=Some(serde_json::to_value(input).map_err(|_|"Could not prepare preferences.")?);
                    },
                    meditation::Action::Sound{tracks,muted}=>{
                        let names=["rain","forest","ocean","wind","night"];
                        if !names.iter().all(|name|tracks.iter().any(|t|t.sound==*name))||tracks.iter().any(|t|!(0..=100).contains(&t.volume)){return Err("Choose valid ambient sound levels.".into());}
                        next.sound=Some(json!({"tracks":tracks,"muted":muted}));
                    },
                    other=>meditation::apply_active(&mut next.meditation,other,now).map_err(crate::storage::StorageError::for_ui)?,
                }
            }
        }
        // Persist the inactive timer and bounded pending record before the network
        // attempt. A crash cannot restart the timer and mint a second identity.
        self.persist(&next)?;
        *state = next;
        let pending = state.pending(&kind).clone();
        drop(state); // Network latency must not hold the local timer-control lock.
        let mut sync_error = None;
        let mut confirmed_id = None;
        if client.request_generation() != generation {
            sync_error = Some(
                "The connected request was canceled. Check shared history before retrying."
                    .to_string(),
            );
        }
        if client.request_generation() == generation && (just_finished || request == "retryPending")
        {
            if let Some(record) = pending {
                match client
                    .call(json!({"command":"session_complete","args":{"record":record}}))
                    .await
                {
                    Ok(reply) if reply["id"] == record.id && reply["confirmed"] == true => {
                        confirmed_id = Some(record.id);
                    }
                    Ok(_) => {
                        sync_error = Some(
                            "The server did not confirm this completion. Retry explicitly."
                                .to_string(),
                        )
                    }
                    Err(error) => sync_error = Some(error),
                }
            }
        }
        let history = if client.request_generation() == generation
            && (action.is_none() || request == "retryPending" || just_finished)
        {
            Some(client.call(json!({"command":"session_data","args":{"kind":kind,"days":days,"historyPage":page}})).await)
        } else {
            if (action.is_none() || request == "retryPending" || just_finished)
                && sync_error.is_none()
            {
                sync_error = Some(
                    "The connected request was canceled. Check shared history before retrying."
                        .to_string(),
                );
            }
            None
        };
        let mut state = self.state.lock().await;
        if let Some(id) = confirmed_id {
            if state.pending(&kind).as_ref().is_some_and(|r| r.id == id) {
                let mut confirmed = state.clone();
                *confirmed.pending(&kind) = None;
                self.persist(&confirmed)?;
                *state = confirmed;
                if kind == "focus" {
                    completion = json!({"timerId":id,"phase":"focus"});
                }
            }
        }
        if let Some(history) = history {
            match history {
                Ok(data) => {
                    state.cache.insert(kind.clone(), data);
                }
                Err(error) => sync_error = Some(error),
            }
        }
        let unavailable = !state.cache.contains_key(&kind);
        let mut result = state.cache.get(&kind).cloned().unwrap_or_else(|| {
            if kind == "focus" {
                json!({"history":[],"historyPage":0,"stars":0,"dailyMinutes":[0,0,0,0,0,0,0]})
            } else {
                json!({"sessions":[]})
            }
        });
        if kind == "focus" {
            result["timer"] =
                serde_json::to_value(&state.focus).map_err(|_| "Could not read local timer.")?;
            result["completion"] = completion;
        } else {
            result["active"] = serde_json::to_value(&state.meditation)
                .map_err(|_| "Could not read local timer.")?;
            result["preferences"] = state.preferences.clone().unwrap_or(
                json!({"defaultMinutes":5,"breathSeconds":4,"animate":true,"celebrate":true}),
            );
            let sound=state.sound.clone().unwrap_or(json!({"tracks":[{"sound":"rain","enabled":false,"volume":50},{"sound":"forest","enabled":false,"volume":50},{"sound":"ocean","enabled":false,"volume":50},{"sound":"wind","enabled":false,"volume":50},{"sound":"night","enabled":false,"volume":50}],"muted":false}));
            result["tracks"] = sound["tracks"].clone();
            result["muted"] = sound["muted"].clone();
            result["reminder"] = json!({"id":null,"minute":1200,"nextAt":null});
        }
        result["pendingCompletion"] = state
            .pending(&kind)
            .as_ref()
            .map(|r| json!({"id":r.id,"durationMinutes":r.duration_minutes}))
            .unwrap_or(Value::Null);
        result["historyUnavailable"] = unavailable.into();
        result["syncError"] = sync_error.into();
        Ok(result)
    }
}
