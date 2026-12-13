use crate::storage::{Result, StorageError};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Studio {
    preset: Preset,
    follow_system: bool,
    accent: Option<String>,
    profile_color: String,
    greeting: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    show_greeting: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    dashboard: Option<DashboardLayout>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    garden: Option<GardenPreferences>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    meditation_scene: Option<MeditationScene>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    welcome_complete: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    mascot_visible: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    genie_launcher_visible: Option<bool>,
    week_start: WeekStart,
    date_style: DateStyle,
    clock: Clock,
    text_size: TextSize,
    contrast: bool,
    background: Background,
    effects: Effects,
    audio: Audio,
    focus_defaults: Option<FocusDefaults>,
}

#[derive(Deserialize, Serialize, Debug)]
#[serde(deny_unknown_fields)]
struct GardenPreferences {
    scene: GardenScene,
    flower: GardenFlower,
    decorations: bool,
    motion: bool,
}

#[derive(Deserialize, Serialize, Debug)]
#[serde(rename_all = "lowercase")]
enum GardenScene {
    Lavender,
    Woodland,
    Twilight,
}

#[derive(Deserialize, Serialize, Debug)]
#[serde(rename_all = "lowercase")]
enum GardenFlower {
    Starlight,
    Daisy,
    Blossom,
}

#[derive(Deserialize, Serialize, Debug)]
#[serde(rename_all = "lowercase")]
enum MeditationScene {
    Lake,
    Cloudscape,
    Forest,
}

#[derive(Deserialize, Serialize, Debug)]
#[serde(deny_unknown_fields)]
struct DashboardLayout {
    order: Vec<DashboardWidget>,
    hidden: Vec<DashboardWidget>,
}

#[derive(Deserialize, Serialize, Debug, PartialEq, Eq, Hash)]
#[serde(rename_all = "lowercase")]
enum DashboardWidget {
    Priorities,
    Reminders,
    Habits,
    Focus,
    Reading,
    Meditation,
    Learning,
    Plans,
    Achievements,
    Weekly,
    Activity,
}

#[derive(Deserialize, Serialize, Debug)]
#[serde(rename_all = "lowercase")]
enum Preset {
    Midnight,
    Lavender,
    Forest,
    Peach,
}
#[derive(Deserialize, Serialize, Debug)]
#[serde(rename_all = "lowercase")]
enum WeekStart {
    Monday,
    Sunday,
}
#[derive(Deserialize, Serialize, Debug)]
#[serde(rename_all = "lowercase")]
enum DateStyle {
    Long,
    Short,
    Numeric,
}
#[derive(Deserialize, Serialize, Debug)]
#[serde(rename_all = "lowercase")]
enum Clock {
    System,
    Twelve,
    Twentyfour,
}
#[derive(Deserialize, Serialize, Debug)]
#[serde(rename_all = "lowercase")]
enum TextSize {
    Standard,
    Large,
    Larger,
}
#[derive(Deserialize, Serialize, Debug)]
#[serde(rename_all = "lowercase")]
enum Background {
    Celestial,
    Plain,
    Image,
}
#[derive(Deserialize, Serialize, Debug)]
#[serde(rename_all = "lowercase")]
enum Intensity {
    Off,
    Subtle,
    Enhanced,
}

#[derive(Deserialize, Serialize, Debug)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Effects {
    intensity: Intensity,
    starfield: bool,
    twinkle: bool,
    shooting: bool,
    stickers: bool,
    artwork: bool,
    cursor: Cursor,
    hover: bool,
    celebration: bool,
    transitions: bool,
}

#[derive(Deserialize, Serialize, Debug)]
#[serde(untagged)]
enum Cursor {
    Settings(CursorSettings),
    Legacy(bool),
}

#[derive(Deserialize, Serialize, Debug)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CursorSettings {
    preset: CursorPreset,
    size: u8,
    intensity: u8,
    length: u8,
    click_sparkle: bool,
    glow: u8,
    theme_colors: bool,
    color: String,
}

#[derive(Deserialize, Serialize, Debug)]
#[serde(rename_all = "lowercase")]
enum CursorPreset {
    Off,
    Glitter,
    Stardust,
    Galaxy,
}

#[derive(Deserialize, Serialize, Debug)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Audio {
    volume: u8,
    mute: bool,
    notifications: bool,
    focus: bool,
    ambience: bool,
    breathing: bool,
    tasks: bool,
}

#[derive(Deserialize, Serialize, Debug)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct FocusDefaults {
    focus: u16,
    short_break: u16,
    long_break: u16,
}

impl Studio {
    #[cfg(all(feature = "desktop", windows))]
    pub(crate) fn notification_audio(&self) -> bool {
        self.audio.notifications && !self.audio.mute && self.audio.volume > 0
    }

    pub(crate) fn validate(&mut self) -> Result<()> {
        fn hex(value: &str) -> bool {
            value.len() == 7
                && value.starts_with('#')
                && value.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
        }
        if let Cursor::Settings(cursor) = &self.effects.cursor
            && ([cursor.size, cursor.intensity, cursor.length, cursor.glow]
                .iter()
                .any(|value| *value > 100)
                || !hex(&cursor.color))
        {
            return Err(StorageError::Message("Check the Magical Cursor settings."));
        }
        self.greeting = self.greeting.trim().to_owned();
        if let Some(layout) = &self.dashboard {
            for widgets in [&layout.order, &layout.hidden] {
                let unique: std::collections::HashSet<_> = widgets.iter().collect();
                if unique.len() != widgets.len() {
                    return Err(StorageError::Message(
                        "The dashboard contains duplicate widgets.",
                    ));
                }
            }
        }
        if self.greeting.chars().count() > 100
            || self.greeting.chars().any(char::is_control)
            || !hex(&self.profile_color)
            || self.accent.as_deref().is_some_and(|value| !hex(value))
            || self.audio.volume > 100
            || self.focus_defaults.as_ref().is_some_and(|focus| {
                !(1..=180).contains(&focus.focus)
                    || !(1..=60).contains(&focus.short_break)
                    || !(1..=60).contains(&focus.long_break)
            })
        {
            return Err(StorageError::Message(
                "Check your greeting, colors, volume, and timer durations.",
            ));
        }
        Ok(())
    }
}

pub(crate) fn initialize_new_workspace(db: &Connection) -> Result<()> {
    let defaults = serde_json::json!({
        "preset": "midnight",
        "followSystem": false,
        "accent": null,
        "profileColor": "#9670b8",
        "greeting": "",
        "weekStart": "monday",
        "dateStyle": "long",
        "clock": "system",
        "textSize": "standard",
        "contrast": false,
        "background": "celestial",
        "effects": {
            "intensity": "subtle",
            "starfield": true,
            "twinkle": true,
            "shooting": false,
            "stickers": true,
            "artwork": true,
            "cursor": {
                "preset": "stardust",
                "size": 55,
                "intensity": 55,
                "length": 60,
                "glow": 45,
                "clickSparkle": true,
                "themeColors": true,
                "color": "#dec0f8"
            },
            "hover": true,
            "celebration": true,
            "transitions": true
        },
        "audio": {
            "volume": 100,
            "mute": false,
            "notifications": true,
            "focus": true,
            "ambience": true,
            "breathing": false,
            "tasks": false
        },
        "focusDefaults": null,
        "welcomeComplete": false,
        "mascotVisible": true,
        "genieLauncherVisible": true
    });
    let mut studio: Studio = serde_json::from_value(defaults)
        .map_err(|_| StorageError::Message("Could not prepare the welcome settings."))?;
    studio.validate()?;
    let encoded = serde_json::to_string(&studio)
        .map_err(|_| StorageError::Message("Could not prepare the welcome settings."))?;
    db.execute(
        "UPDATE preferences SET studio_json=?1 WHERE id=1 AND studio_json IS NULL",
        [encoded],
    )?;
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum ImageKind {
    Avatar,
    Background,
}

impl ImageKind {
    fn parameters(&self) -> (&'static str, u32) {
        match self {
            Self::Avatar => ("avatar", 256),
            Self::Background => ("background", 1280),
        }
    }
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
pub(crate) enum ImageAction {
    Save {
        kind: ImageKind,
        name: String,
        payload: String,
    },
    Remove {
        kind: ImageKind,
    },
}

pub(crate) fn update_image(
    db: &Connection,
    action: ImageAction,
) -> Result<crate::storage::Preferences> {
    match action {
        ImageAction::Save {
            kind,
            name,
            payload,
        } => {
            let (kind, max_dimension) = kind.parameters();
            let image = crate::dreamscape::personalization_image(&name, &payload, max_dimension)?;
            db.execute(
                "INSERT INTO preference_images(kind,id,png) VALUES(?1,?2,?3)
                 ON CONFLICT(kind) DO UPDATE SET id=excluded.id,png=excluded.png",
                params![kind, Uuid::new_v4().to_string(), image],
            )?;
        }
        ImageAction::Remove { kind } => {
            db.execute(
                "DELETE FROM preference_images WHERE kind=?1",
                [kind.parameters().0],
            )?;
        }
    }
    crate::storage::preferences(db)
}

pub(crate) fn image(db: &Connection, id: &str) -> Result<Vec<u8>> {
    Uuid::parse_str(id).map_err(|_| StorageError::Message("Invalid settings image identifier."))?;
    db.query_row("SELECT png FROM preference_images WHERE id=?1", [id], |r| {
        r.get(0)
    })
    .optional()?
    .ok_or(StorageError::Message("This settings image is unavailable."))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage;
    use base64::{Engine, engine::general_purpose::STANDARD};
    use serde_json::{Value, json};

    fn example() -> Value {
        json!({
            "displayName": "  River  ", "theme": "dark", "reducedMotion": true,
            "studio": {
                "preset":"forest", "followSystem":false, "accent":"#00aabc",
                "profileColor":"#883333", "greeting":"  Make space  ", "weekStart":"sunday",
                "dateStyle":"numeric", "clock":"twentyfour", "textSize":"larger",
                "contrast":true, "background":"plain",
                "effects":{"intensity":"off","starfield":false,"twinkle":false,"shooting":false,
                    "stickers":false,"artwork":false,"cursor":false,"hover":false,"celebration":false,"transitions":false},
                "audio":{"volume":38,"mute":true,"notifications":false,"focus":false,
                    "ambience":false,"breathing":true,"tasks":true},
                "focusDefaults":{"focus":32,"shortBreak":6,"longBreak":15}
            }
        })
    }

    #[test]
    fn saving_studio_validates_preferences_and_legacy_updates_preserve_them() {
        let db = storage::open(std::path::Path::new(":memory:")).unwrap();
        let initial = serde_json::to_value(storage::preferences(&db).unwrap()).unwrap();
        assert!(initial.get("studio").is_none());
        let input = serde_json::from_value(example()).unwrap();
        let saved = serde_json::to_value(storage::save_preferences(&db, input).unwrap()).unwrap();
        assert_eq!(saved["displayName"], "River");
        assert_eq!(saved["studio"]["greeting"], "Make space");
        assert_eq!(saved["studio"]["preset"], "forest");
        assert_eq!(saved["studio"]["audio"]["volume"], 38);
        assert_eq!(saved["studio"]["focusDefaults"]["focus"], 32);
        assert_eq!(saved["studio"]["effects"]["cursor"], false);
        let mut invalid = example();
        invalid["studio"]["focusDefaults"]["longBreak"] = json!(61);
        assert!(storage::save_preferences(&db, serde_json::from_value(invalid).unwrap()).is_err());
        let renamed = storage::save_preferences(
            &db,
            serde_json::from_value(json!({
                "displayName":"Sky", "theme":"dark", "reducedMotion":true
            }))
            .unwrap(),
        )
        .unwrap();
        let renamed = serde_json::to_value(renamed).unwrap();
        assert_eq!(renamed["studio"], saved["studio"]);
    }

    #[test]
    fn dashboard_layout_and_greeting_keep_existing_studio_preferences() {
        let db = storage::open(std::path::Path::new(":memory:")).unwrap();
        let mut input = example();
        input["studio"]["showGreeting"] = json!(false);
        input["studio"]["dashboard"] =
            json!({"order":["reminders","priorities"],"hidden":["reading"]});
        let saved =
            storage::save_preferences(&db, serde_json::from_value(input.clone()).unwrap()).unwrap();
        let saved = serde_json::to_value(saved).unwrap();
        assert_eq!(saved["studio"]["showGreeting"], false);
        assert_eq!(saved["studio"]["dashboard"], input["studio"]["dashboard"]);
        assert_eq!(saved["studio"]["greeting"], "Make space");
        input["studio"]["dashboard"]["order"] = json!(["focus", "focus"]);
        assert!(storage::save_preferences(&db, serde_json::from_value(input).unwrap()).is_err());
    }

    #[test]
    fn sanctuary_appearance_round_trips_and_rejects_unknown_scenes() {
        let db = storage::open(std::path::Path::new(":memory:")).unwrap();
        let mut input = example();
        input["studio"]["garden"] =
            json!({"scene":"woodland","flower":"daisy","decorations":true,"motion":false});
        input["studio"]["meditationScene"] = json!("forest");
        storage::save_preferences(&db, serde_json::from_value(input.clone()).unwrap()).unwrap();
        let saved = serde_json::to_value(storage::preferences(&db).unwrap()).unwrap();
        assert_eq!(saved["studio"]["garden"], input["studio"]["garden"]);
        assert_eq!(saved["studio"]["meditationScene"], "forest");
        input["studio"]["meditationScene"] = json!("unknown");
        assert!(serde_json::from_value::<storage::Preferences>(input).is_err());
    }

    #[test]
    fn genie_launcher_preference_round_trips_without_changing_legacy_defaults() {
        let db = storage::open(std::path::Path::new(":memory:")).unwrap();
        let legacy =
            storage::save_preferences(&db, serde_json::from_value(example()).unwrap()).unwrap();
        let legacy = serde_json::to_value(legacy).unwrap();
        assert!(legacy["studio"].get("genieLauncherVisible").is_none());

        let mut input = example();
        input["studio"]["genieLauncherVisible"] = json!(false);
        let saved = storage::save_preferences(&db, serde_json::from_value(input).unwrap()).unwrap();
        let saved = serde_json::to_value(saved).unwrap();
        assert_eq!(saved["studio"]["genieLauncherVisible"], false);
    }

    #[test]
    fn magical_cursor_settings_round_trip_and_reject_invalid_values() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("cursor.sqlite3");
        let db = storage::open(&path).unwrap();
        let mut input = example();
        let settings = json!({
            "preset":"galaxy", "size":61, "intensity":81, "length":17, "glow":43,
            "clickSparkle":false, "themeColors":false, "color":"#ffd8a3"
        });
        input["studio"]["effects"]["cursor"] = settings.clone();
        storage::save_preferences(&db, serde_json::from_value(input.clone()).unwrap()).unwrap();
        for (field, value) in [("glow", json!(101)), ("color", json!("white"))] {
            let mut invalid = input.clone();
            invalid["studio"]["effects"]["cursor"][field] = value;
            assert!(
                storage::save_preferences(&db, serde_json::from_value(invalid).unwrap()).is_err()
            );
        }
        input["studio"]["effects"]["cursor"]["preset"] = json!("unknown");
        assert!(serde_json::from_value::<storage::Preferences>(input).is_err());
        drop(db);
        let db = storage::open(&path).unwrap();
        let saved = serde_json::to_value(storage::preferences(&db).unwrap()).unwrap();
        assert_eq!(saved["studio"]["effects"]["cursor"], settings);
    }

    #[test]
    fn avatar_bytes_are_validated_resized_and_removed() {
        let db = storage::open(std::path::Path::new(":memory:")).unwrap();
        let make = |name: &str, bytes: String| ImageAction::Save {
            kind: ImageKind::Avatar,
            name: name.into(),
            payload: bytes,
        };
        let mut png = std::io::Cursor::new(Vec::new());
        image::DynamicImage::new_rgba8(300, 40)
            .write_to(&mut png, image::ImageFormat::Png)
            .unwrap();
        let payload = STANDARD.encode(png.into_inner());
        assert!(update_image(&db, make("test.jpg", payload.clone())).is_err());
        assert!(update_image(&db, make("test.png", "invalid*data".into())).is_err());
        let saved = update_image(&db, make("test.png", payload)).unwrap();
        let id = serde_json::to_value(saved).unwrap()["avatarId"]
            .as_str()
            .unwrap()
            .to_owned();
        let png = image(&db, &id).unwrap();
        assert_eq!(image::load_from_memory(&png).unwrap().width(), 256);
        update_image(
            &db,
            ImageAction::Remove {
                kind: ImageKind::Avatar,
            },
        )
        .unwrap();
        assert!(image(&db, &id).is_err());
    }
}
