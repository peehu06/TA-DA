mod media;
pub(crate) use media::{
    check_backup_image, cleanup as cleanup_backup_media, personalization_image,
};
#[cfg(test)]
mod tests;

#[cfg(feature = "desktop")]
pub use media::export_png;
pub use media::{asset_bytes, import_image};

use crate::{
    academic, reminders,
    storage::{self, Result, StorageError},
};
use chrono::{Local, NaiveDate, TimeZone};
use rusqlite::{Connection, OptionalExtension, Row, Transaction, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{collections::HashSet, path::Path};
use uuid::Uuid;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Appearance {
    background: String,
    accent: String,
    gradient: bool,
    stars: bool,
    guides: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
enum Content {
    Image {
        asset_id: String,
        zoom: f64,
        crop_x: f64,
        crop_y: f64,
    },
    Text {
        text: String,
        font: String,
        size: u32,
        color: String,
        align: String,
    },
    Sticker {
        sticker: String,
        color: String,
    },
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
enum LinkKind {
    Task,
    Subject,
    Skill,
    Goal,
    MonthlyPlan,
    MonthlyGoal,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
struct Link {
    kind: LinkKind,
    id: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
struct Item {
    id: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    rotation: f64,
    content: Content,
    link: Option<Link>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Layout {
    appearance: Appearance,
    items: Vec<Item>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Asset {
    id: String,
    name: String,
    width: u32,
    height: u32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Board {
    id: String,
    title: String,
    description: String,
    archived_at: Option<i64>,
    cover_asset_id: Option<String>,
    revision: i64,
    favorite: bool,
    updated_at: i64,
    layout: Layout,
    assets: Vec<Asset>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Letter {
    id: String,
    title: String,
    body: String,
    written_on: String,
    read_on: Option<String>,
    reminder_minute: Option<u32>,
    reminder_id: Option<String>,
}

#[derive(Serialize)]
struct Target {
    kind: LinkKind,
    id: String,
    title: String,
}

#[derive(Serialize)]
pub struct Snapshot {
    boards: Vec<Board>,
    letters: Vec<Letter>,
    targets: Vec<Target>,
}

#[derive(Serialize)]
pub struct ResultSnapshot {
    data: Snapshot,
    selected: Option<String>,
}

#[derive(Serialize)]
pub struct LayoutResult {
    revision: i64,
    layout: Layout,
}

#[derive(Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Action {
    CreateBoard {
        #[serde(default)]
        id: Option<String>,
        title: String,
        description: String,
        template: String,
    },
    EditBoard {
        id: String,
        title: String,
        description: String,
    },
    Duplicate {
        id: String,
        #[serde(default)]
        new_id: Option<String>,
    },
    Archive {
        id: String,
        archived: bool,
    },
    Favorite {
        id: String,
        favorite: bool,
    },
    DeleteBoard {
        id: String,
    },
    Cover {
        id: String,
        asset_id: Option<String>,
    },
    RemoveAsset {
        id: String,
        asset_id: String,
    },
    SaveLetter {
        id: Option<String>,
        title: String,
        body: String,
        written_on: String,
        read_on: Option<String>,
        reminder_minute: Option<u32>,
    },
    DeleteLetter {
        id: String,
    },
}

fn err(message: &'static str) -> StorageError {
    StorageError::Message(message)
}

fn identifier(id: &str) -> Result<()> {
    if Uuid::parse_str(id)
        .ok()
        .is_none_or(|value| value.to_string() != id)
    {
        return Err(err("Invalid Dreamscape record identifier."));
    }
    Ok(())
}

fn text(value: &str, limit: usize, required: bool, multiline: bool) -> bool {
    (!required || !value.trim().is_empty())
        && value.chars().count() <= limit
        && !value
            .chars()
            .any(|c| c.is_control() && !(multiline && matches!(c, '\n' | '\r' | '\t')))
}

fn color(value: &str) -> bool {
    value.len() == 7
        && value.as_bytes()[0] == b'#'
        && value.as_bytes()[1..].iter().all(|c| c.is_ascii_hexdigit())
}

fn range(value: f64, min: f64, max: f64) -> bool {
    (min..=max).contains(&value)
}

fn read_asset(r: &Row<'_>) -> rusqlite::Result<Asset> {
    Ok(Asset {
        id: r.get(0)?,
        name: r.get(1)?,
        width: r.get(2)?,
        height: r.get(3)?,
    })
}

fn json_value<T: serde::de::DeserializeOwned>(row: &Row<'_>, index: usize) -> rusqlite::Result<T> {
    serde_json::from_str(&row.get::<_, String>(index)?).map_err(|e| {
        rusqlite::Error::FromSqlConversionFailure(index, rusqlite::types::Type::Text, Box::new(e))
    })
}

fn read_link(r: &Row<'_>) -> rusqlite::Result<Option<Link>> {
    for (column, kind) in [
        (7, LinkKind::Task),
        (8, LinkKind::Subject),
        (9, LinkKind::Skill),
        (10, LinkKind::Goal),
        (11, LinkKind::MonthlyPlan),
        (12, LinkKind::MonthlyGoal),
    ] {
        if let Some(id) = r.get::<_, Option<String>>(column)? {
            return Ok(Some(Link { kind, id }));
        }
    }
    Ok(None)
}

fn read_items(db: &Connection, id: &str) -> Result<Vec<Item>> {
    Ok(db
        .prepare(
            "SELECT i.id,i.x,i.y,i.width,i.height,i.rotation,i.content,
        i.task_id,i.subject_id,i.skill_id,CASE WHEN length(trim(s.goal))>0 THEN i.goal_skill_id END,i.monthly_plan_id,i.monthly_goal_id
        FROM dream_items i LEFT JOIN skills s ON s.id=i.goal_skill_id
        WHERE i.board_id=?1 ORDER BY i.position",
        )?
        .query_map([id], |r| {
            Ok(Item {
                id: r.get(0)?,
                x: r.get(1)?,
                y: r.get(2)?,
                width: r.get(3)?,
                height: r.get(4)?,
                rotation: r.get(5)?,
                content: json_value(r, 6)?,
                link: read_link(r)?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?)
}

fn read_board(r: &Row<'_>) -> rusqlite::Result<Board> {
    Ok(Board {
        id: r.get(0)?,
        title: r.get(1)?,
        description: r.get(2)?,
        archived_at: r.get(3)?,
        cover_asset_id: r.get(4)?,
        revision: r.get(5)?,
        favorite: r.get(11)?,
        updated_at: r.get(12)?,
        layout: Layout {
            appearance: Appearance {
                background: r.get(6)?,
                accent: r.get(7)?,
                gradient: r.get(8)?,
                stars: r.get(9)?,
                guides: r.get(10)?,
            },
            items: vec![],
        },
        assets: vec![],
    })
}
const BOARD_FIELDS: &str = "id,title,description,archived_at,cover_asset_id,revision,background,accent,gradient,stars,guides,favorite,updated_at";

fn board(db: &Connection, id: &str) -> Result<Board> {
    identifier(id)?;
    db.query_row(
        &format!("SELECT {BOARD_FIELDS} FROM dream_boards WHERE id=?1"),
        [id],
        read_board,
    )
    .optional()?
    .ok_or(err("This board no longer exists."))
}

fn editable(db: &Connection, id: &str) -> Result<Board> {
    let board = board(db, id)?;
    if board.archived_at.is_some() {
        return Err(err("Restore this archived board to edit it."));
    }
    Ok(board)
}

pub(crate) fn snapshot(db: &Connection) -> Result<Snapshot> {
    let mut boards = db
        .prepare(&format!(
            "SELECT {BOARD_FIELDS} FROM dream_boards ORDER BY updated_at DESC,id"
        ))?
        .query_map([], read_board)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    for row in &mut boards {
        row.layout.items = read_items(db, &row.id)?;
        row.assets=db.prepare("SELECT a.id,a.name,a.width,a.height FROM dream_assets a JOIN dream_board_assets b ON a.id=b.asset_id
            WHERE b.board_id=?1 ORDER BY a.created_at DESC,a.id")?.query_map([&row.id],read_asset)?
            .collect::<rusqlite::Result<_>>()?;
    }
    let letters=db.prepare("SELECT id,title,body,written_on,read_on,reminder_minute,reminder_id FROM dream_letters ORDER BY updated_at DESC,id")?
        .query_map([],|r|Ok(Letter{id:r.get(0)?,title:r.get(1)?,body:r.get(2)?,written_on:r.get(3)?,read_on:r.get(4)?,
            reminder_minute:r.get(5)?,reminder_id:r.get(6)?}))?.collect::<rusqlite::Result<_>>()?;
    let mut targets = Vec::new();
    for (kind, sql) in [
        (
            LinkKind::Task,
            "SELECT id,title FROM tasks ORDER BY title,id",
        ),
        (
            LinkKind::Subject,
            "SELECT id,title FROM subjects ORDER BY title,id",
        ),
        (
            LinkKind::Skill,
            "SELECT id,title FROM skills ORDER BY title,id",
        ),
        (
            LinkKind::Goal,
            "SELECT id,title || ' · ' || substr(goal,1,90) FROM skills WHERE length(trim(goal))>0 ORDER BY title,id",
        ),
        (
            LinkKind::MonthlyPlan,
            "SELECT id,title FROM monthly_plans ORDER BY title,id",
        ),
        (
            LinkKind::MonthlyGoal,
            "SELECT g.id,p.title || ' · ' || g.title FROM plan_goals g JOIN monthly_plans p ON p.id=g.plan_id ORDER BY p.title,g.title,g.id",
        ),
    ] {
        let mut query = db.prepare(sql)?;
        targets.extend(
            query
                .query_map([], |r| {
                    Ok(Target {
                        kind: kind.clone(),
                        id: r.get(0)?,
                        title: r.get(1)?,
                    })
                })?
                .collect::<rusqlite::Result<Vec<_>>>()?,
        );
    }
    Ok(Snapshot {
        boards,
        letters,
        targets,
    })
}

/// Connected Workspace exposes only the shared board library. Future-self
/// letters remain in the local workspace and never enter the remote payload.
pub(crate) fn connected_snapshot(db: &Connection) -> Result<Value> {
    let mut data = serde_json::to_value(snapshot(db)?)
        .map_err(|_| err("Could not read shared Dreamscape boards."))?;
    data["letters"] = json!([]);
    let mut basis = data.clone();
    if let Some(object) = basis.as_object_mut() {
        object.remove("targets");
    }
    let revision = academic::hash(&basis)?;
    data["revision"] = json!(revision);
    Ok(data)
}

pub(crate) fn validate_connected_action(action: &Value) -> Result<()> {
    let parsed: Action = serde_json::from_value(action.clone())
        .map_err(|_| err("Invalid shared Dreamscape operation."))?;
    match parsed {
        Action::SaveLetter { .. } | Action::DeleteLetter { .. } => Err(err(
            "Future-self letters stay in this device’s private workspace and are not shared.",
        )),
        Action::CreateBoard { id: None, .. } | Action::Duplicate { new_id: None, .. } => {
            Err(err("Refresh Dreamscape before retrying this board action."))
        }
        _ => Ok(()),
    }
}

fn owns_asset(db: &Connection, board_id: &str, asset_id: &str) -> Result<()> {
    identifier(asset_id)?;
    if !db.query_row(
        "SELECT EXISTS(SELECT 1 FROM dream_board_assets WHERE board_id=?1 AND asset_id=?2)",
        params![board_id, asset_id],
        |r| r.get::<_, bool>(0),
    )? {
        return Err(err("Choose an image from this board’s media library."));
    }
    Ok(())
}

fn validate_item(db: &Connection, board_id: &str, item: &mut Item) -> Result<()> {
    identifier(&item.id)?;
    if !range(item.x, -1600., 1600.)
        || !range(item.y, -1000., 1000.)
        || !range(item.width, 24., 3200.)
        || !range(item.height, 24., 2000.)
        || !range(item.rotation, -180., 180.)
    {
        return Err(err(
            "Check the position, size, and rotation of this element.",
        ));
    }
    match &item.content {
        Content::Image {
            asset_id,
            zoom,
            crop_x,
            crop_y,
        } => {
            owns_asset(db, board_id, asset_id)?;
            if !range(*zoom, 1., 4.) || !range(*crop_x, 0., 1.) || !range(*crop_y, 0., 1.) {
                return Err(err("Check the image crop."));
            }
        }
        Content::Text {
            text: value,
            font,
            size,
            color: ink,
            align,
        } => {
            if !text(value, 1200, false, true)
                || !matches!(font.as_str(), "fraunces" | "sans" | "mono")
                || !(12..=220).contains(size)
                || !color(ink)
                || !matches!(align.as_str(), "left" | "center" | "right")
            {
                return Err(err("Check this text box’s content and styling."));
            }
        }
        Content::Sticker {
            sticker,
            color: ink,
        } => {
            if !matches!(
                sticker.as_str(),
                "star"
                    | "moon"
                    | "comet"
                    | "cloud"
                    | "planet"
                    | "flower"
                    | "sparkles"
                    | "book"
                    | "heart"
                    | "ribbon"
                    | "border"
                    | "polaroid"
                    | "tape"
                    | "sketchStar"
                    | "bow"
                    | "label"
                    | "desk"
                    | "graduation"
                    | "career"
                    | "woodland"
                    | "moonscape"
                    | "studio"
            ) || !color(ink)
            {
                return Err(err("Choose a listed sticker and a valid color."));
            }
        }
    }
    if let Some(link) = &item.link {
        identifier(&link.id)?;
        let sql = match link.kind {
            LinkKind::Task => "SELECT 1 FROM tasks WHERE id=?1",
            LinkKind::Subject => "SELECT 1 FROM subjects WHERE id=?1",
            LinkKind::Skill => "SELECT 1 FROM skills WHERE id=?1",
            LinkKind::Goal => "SELECT 1 FROM skills WHERE id=?1 AND length(trim(goal))>0",
            LinkKind::MonthlyPlan => "SELECT 1 FROM monthly_plans WHERE id=?1",
            LinkKind::MonthlyGoal => "SELECT 1 FROM plan_goals WHERE id=?1",
        };
        if db
            .query_row(sql, [&link.id], |r| r.get::<_, i64>(0))
            .optional()?
            .is_none()
        {
            item.link = None;
        }
    }
    Ok(())
}

fn insert_items(db: &Connection, id: &str, items: &[Item]) -> Result<()> {
    let mut insert=db.prepare("INSERT INTO dream_items(board_id,id,position,x,y,width,height,rotation,content,image_id,task_id,subject_id,skill_id,goal_skill_id,monthly_plan_id,monthly_goal_id)
        VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16)")?;
    for (position, item) in items.iter().enumerate() {
        let content = serde_json::to_string(&item.content)
            .map_err(|_| err("Could not save this element."))?;
        let asset = match &item.content {
            Content::Image { asset_id, .. } => Some(asset_id),
            _ => None,
        };
        let (mut task, mut subject, mut skill, mut goal) = (None, None, None, None);
        let (mut monthly_plan, mut monthly_goal) = (None, None);
        if let Some(link) = &item.link {
            match link.kind {
                LinkKind::Task => task = Some(&link.id),
                LinkKind::Subject => subject = Some(&link.id),
                LinkKind::Skill => skill = Some(&link.id),
                LinkKind::Goal => goal = Some(&link.id),
                LinkKind::MonthlyPlan => monthly_plan = Some(&link.id),
                LinkKind::MonthlyGoal => monthly_goal = Some(&link.id),
            }
        }
        insert.execute(params![
            id,
            item.id,
            position as i64,
            item.x,
            item.y,
            item.width,
            item.height,
            item.rotation,
            content,
            asset,
            task,
            subject,
            skill,
            goal,
            monthly_plan,
            monthly_goal
        ])?;
    }
    Ok(())
}

pub(crate) fn save_layout_in_transaction(
    tx: &Connection,
    id: &str,
    revision: i64,
    mut layout: Layout,
) -> Result<LayoutResult> {
    let current = editable(tx, id)?;
    if revision != current.revision {
        return Err(err(
            "This board changed on disk. Reopen Dreamscape to load its current version.",
        ));
    }
    let Appearance {
        background,
        accent,
        gradient,
        stars,
        guides,
    } = &layout.appearance;
    if !color(background) || !color(accent) || layout.items.len() > 400 {
        return Err(err(
            "Choose valid background colors and up to 400 elements.",
        ));
    }
    let mut ids = HashSet::new();
    for item in &mut layout.items {
        validate_item(tx, id, item)?;
        if !ids.insert(item.id.clone()) {
            return Err(err("A board cannot contain the same element twice."));
        }
    }
    let next = revision + 1;
    tx.execute("UPDATE dream_boards SET background=?2,accent=?3,gradient=?4,stars=?5,guides=?6,revision=?7,updated_at=?8 WHERE id=?1",
        params![id,background,accent,gradient,stars,guides,next,storage::now()?])?;
    tx.execute("DELETE FROM dream_items WHERE board_id=?1", [id])?;
    insert_items(tx, id, &layout.items)?;
    Ok(LayoutResult {
        revision: next,
        layout,
    })
}

pub fn save_layout(
    db: &Connection,
    id: &str,
    revision: i64,
    layout: Layout,
) -> Result<LayoutResult> {
    let tx = Transaction::new_unchecked(db, TransactionBehavior::Immediate)?;
    let result = save_layout_in_transaction(&tx, id, revision, layout)?;
    tx.commit()?;
    Ok(result)
}

fn starter(template: &str) -> Result<Layout> {
    let mut layout = Layout {
        appearance: Appearance {
            background: "#211832".into(),
            accent: "#634680".into(),
            gradient: true,
            stars: true,
            guides: false,
        },
        items: vec![],
    };
    let caption = |value: &str, y: f64, size: u32| Item {
        id: Uuid::new_v4().to_string(),
        x: 250.,
        y,
        width: 1100.,
        height: 180.,
        rotation: 0.,
        content: Content::Text {
            text: value.into(),
            font: "fraunces".into(),
            size,
            color: "#fff2ed".into(),
            align: "center".into(),
        },
        link: None,
    };
    let sticker = |name: &str, x: f64, y: f64, w: f64, h: f64| Item {
        id: Uuid::new_v4().to_string(),
        x,
        y,
        width: w,
        height: h,
        rotation: 0.,
        content: Content::Sticker {
            sticker: name.into(),
            color: "#dfc6ff".into(),
        },
        link: None,
    };
    layout.items = match template {
        "blank" => vec![],
        "futureEra" => vec![
            sticker("border", 70., 70., 1460., 860.),
            sticker("comet", 190., 310., 220., 220.),
            caption("My Future Era", 165., 82),
            caption("What would I like to make room for?", 485., 51),
            caption("One small step can be a beginning.", 645., 40),
        ],
        "academicDreams" => vec![
            sticker("book", 105., 320., 280., 280.),
            sticker("sparkles", 1215., 180., 210., 210.),
            caption("Academic Dreams", 135., 78),
            caption("A subject I want to understand", 490., 50),
            caption("Ideas, questions, and notes for later", 660., 38),
        ],
        "careerVision" => vec![
            sticker("career", 1115., 220., 300., 300.),
            sticker("ribbon", 170., 700., 175., 130.),
            caption("Career Vision", 155., 82),
            caption("Work that feels meaningful to me", 480., 48),
            caption("Curiosity · strengths · next steps", 645., 38),
        ],
        "littleThings" => vec![
            sticker("flower", 160., 230., 235., 235.),
            sticker("heart", 1210., 580., 210., 210.),
            caption("Little Things I Love", 130., 78),
            caption("Small joys worth keeping close", 480., 48),
            caption("This list can change whenever it needs to.", 650., 38),
        ],
        "peacefulLife" => vec![
            sticker("moon", 1130., 175., 270., 270.),
            sticker("cloud", 195., 565., 260., 200.),
            caption("My Peaceful Life", 140., 80),
            caption("What helps me feel at home?", 470., 50),
            caption("A gentle place to collect what matters.", 650., 38),
        ],
        "creativeGoals" => vec![
            sticker("studio", 1140., 235., 270., 270.),
            sticker("sketchStar", 190., 540., 235., 235.),
            caption("Creative Goals", 150., 82),
            caption("Things I would like to make, try, or learn", 450., 49),
            caption("Leave space for a fresh idea.", 640., 38),
        ],
        // Keep accepting older template identifiers for existing clients and tests.
        "moonlit" => vec![
            sticker("border", 70., 70., 1460., 860.),
            sticker("moon", 650., 160., 300., 300.),
            caption("Things I want to make room for", 505., 74),
            caption("One small step can be enough to begin.", 660., 43),
        ],
        "constellation" => vec![
            caption("What I’m working toward", 120., 76),
            sticker("sparkles", 180., 360., 200., 200.),
            sticker("planet", 700., 425., 200., 200.),
            sticker("heart", 1230., 360., 200., 200.),
            caption("Learn   •   Create   •   Grow", 770., 50),
        ],
        _ => return Err(err("Choose a listed board template.")),
    };
    Ok(layout)
}

fn insert_board(
    db: &Connection,
    requested_id: Option<String>,
    title: &str,
    description: &str,
    appearance: &Appearance,
    now: i64,
) -> Result<String> {
    if let Some(id) = &requested_id {
        identifier(id)?;
    }
    let id = requested_id.unwrap_or_else(|| Uuid::new_v4().to_string());
    db.execute("INSERT INTO dream_boards(id,title,description,background,accent,gradient,stars,guides,created_at,updated_at)
        VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?9)",params![id,title,description,appearance.background,appearance.accent,
        appearance.gradient,appearance.stars,appearance.guides,now])?;
    Ok(id)
}

fn check_meta(title: &str, description: &str) -> Result<()> {
    if !text(title.trim(), 120, true, false) || !text(description.trim(), 1600, false, true) {
        return Err(err(
            "Enter a board name of 1–120 characters and a description up to 1,600 characters.",
        ));
    }
    Ok(())
}

fn date(value: &str) -> Result<NaiveDate> {
    value
        .parse::<NaiveDate>()
        .ok()
        .filter(|day| day.to_string() == value && ("1970-01-01"..="9998-12-31").contains(&value))
        .ok_or(err("Choose a valid calendar date."))
}

fn save_letter<T: TimeZone>(
    db: &Connection,
    prior: Option<String>,
    letter: Letter,
    tz: &T,
    now: i64,
) -> Result<()> {
    if !text(letter.title.trim(), 120, true, false) || !text(letter.body.trim(), 20000, true, true)
    {
        return Err(err(
            "Enter a letter title of 1–120 characters and a letter up to 20,000 characters.",
        ));
    }
    let written = date(&letter.written_on)?;
    let read = letter.read_on.as_deref().map(date).transpose()?;
    if read.is_some_and(|day| day < written) {
        return Err(err("Choose a reading date on or after the written date."));
    }
    let previous = if let Some(id) = &prior {
        identifier(id)?;
        db.query_row(
            "SELECT reminder_id FROM dream_letters WHERE id=?1",
            [id],
            |r| r.get::<_, Option<String>>(0),
        )
        .optional()?
        .ok_or(err("This letter no longer exists."))?
    } else {
        None
    };
    let requested = match (letter.reminder_minute, letter.read_on.as_deref()) {
        (Some(minute), Some(day)) if minute < 1440 => Some((minute, day)),
        (Some(_), _) => return Err(err("Choose a reading date and valid reminder time.")),
        _ => None,
    };
    let same = if let (Some(id), Some((minute, day))) = (&previous, requested) {
        db.query_row("SELECT EXISTS(SELECT 1 FROM reminders WHERE id=?1 AND repeat='once' AND local_date=?2 AND local_minute=?3)",
            params![id,day,minute],|r|r.get::<_,bool>(0))?
    } else {
        false
    };
    let reminder_id = if same {
        previous
    } else {
        let next = if let Some((minute, day)) = requested {
            Some(reminders::save_learning(
                db,
                None,
                "Revisit a Dreamscape letter".into(),
                "once".into(),
                day.into(),
                minute,
                0,
                tz,
                now,
            )?)
        } else {
            None
        };
        if let Some(id) = previous {
            reminders::cancel_schedule(db, &id, now)?;
        }
        next
    };
    let id = prior.unwrap_or_else(|| Uuid::new_v4().to_string());
    db.execute("INSERT INTO dream_letters(id,title,body,written_on,read_on,reminder_minute,reminder_id,updated_at)
        VALUES(?1,?2,?3,?4,?5,?6,?7,?8) ON CONFLICT(id) DO UPDATE SET title=excluded.title,body=excluded.body,
        written_on=excluded.written_on,read_on=excluded.read_on,reminder_minute=excluded.reminder_minute,
        reminder_id=excluded.reminder_id,updated_at=excluded.updated_at",params![id,letter.title.trim(),letter.body.trim(),
        letter.written_on,letter.read_on,letter.reminder_minute,reminder_id,now])?;
    Ok(())
}

pub(crate) fn mutate<T: TimeZone>(
    db: &Connection,
    action: Action,
    tz: &T,
    now: i64,
) -> Result<Option<String>> {
    match action {
        Action::CreateBoard {
            id: requested_id,
            title,
            description,
            template,
        } => {
            check_meta(&title, &description)?;
            let layout = starter(&template)?;
            let id = insert_board(
                db,
                requested_id,
                title.trim(),
                description.trim(),
                &layout.appearance,
                now,
            )?;
            insert_items(db, &id, &layout.items)?;
            return Ok(Some(id));
        }
        Action::EditBoard {
            id,
            title,
            description,
        } => {
            editable(db, &id)?;
            check_meta(&title, &description)?;
            db.execute(
                "UPDATE dream_boards SET title=?2,description=?3,updated_at=?4 WHERE id=?1",
                params![id, title.trim(), description.trim(), now],
            )?;
        }
        Action::Duplicate { id, new_id } => {
            let source = board(db, &id)?;
            let title = format!(
                "{} copy",
                source.title.chars().take(115).collect::<String>()
            );
            let new = insert_board(
                db,
                new_id,
                &title,
                &source.description,
                &source.layout.appearance,
                now,
            )?;
            db.execute("INSERT INTO dream_board_assets SELECT ?2,asset_id FROM dream_board_assets WHERE board_id=?1",params![id,new])?;
            db.execute(
                "UPDATE dream_boards SET cover_asset_id=?2 WHERE id=?1",
                params![new, source.cover_asset_id],
            )?;
            let mut items = read_items(db, &id)?;
            for item in &mut items {
                item.id = Uuid::new_v4().to_string();
            }
            insert_items(db, &new, &items)?;
            return Ok(Some(new));
        }
        Action::Archive { id, archived } => {
            board(db, &id)?;
            db.execute(
                "UPDATE dream_boards SET archived_at=?2,updated_at=?3 WHERE id=?1",
                params![id, archived.then_some(now), now],
            )?;
        }
        Action::Favorite { id, favorite } => {
            board(db, &id)?;
            db.execute(
                "UPDATE dream_boards SET favorite=?2 WHERE id=?1",
                params![id, favorite],
            )?;
        }
        Action::DeleteBoard { id } => {
            board(db, &id)?;
            db.execute("DELETE FROM dream_items WHERE board_id=?1", [&id])?;
            db.execute("DELETE FROM dream_boards WHERE id=?1", [id])?;
        }
        Action::Cover { id, asset_id } => {
            editable(db, &id)?;
            if let Some(asset) = &asset_id {
                owns_asset(db, &id, asset)?;
            }
            db.execute(
                "UPDATE dream_boards SET cover_asset_id=?2,updated_at=?3 WHERE id=?1",
                params![id, asset_id, now],
            )?;
        }
        Action::RemoveAsset { id, asset_id } => {
            let row = editable(db, &id)?;
            owns_asset(db, &id, &asset_id)?;
            if row.cover_asset_id.as_deref() == Some(&asset_id)
                || db.query_row(
                    "SELECT EXISTS(SELECT 1 FROM dream_items WHERE board_id=?1 AND image_id=?2)",
                    params![id, asset_id],
                    |r| r.get::<_, bool>(0),
                )?
            {
                return Err(err(
                    "Remove this image from the layout and cover before removing it from the library.",
                ));
            }
            db.execute(
                "DELETE FROM dream_board_assets WHERE board_id=?1 AND asset_id=?2",
                params![id, asset_id],
            )?;
        }
        Action::SaveLetter {
            id,
            title,
            body,
            written_on,
            read_on,
            reminder_minute,
        } => {
            save_letter(
                db,
                id,
                Letter {
                    id: String::new(),
                    title,
                    body,
                    written_on,
                    read_on,
                    reminder_minute,
                    reminder_id: None,
                },
                tz,
                now,
            )?;
        }
        Action::DeleteLetter { id } => {
            identifier(&id)?;
            let reminder = db
                .query_row(
                    "SELECT reminder_id FROM dream_letters WHERE id=?1",
                    [&id],
                    |r| r.get::<_, Option<String>>(0),
                )
                .optional()?
                .ok_or(err("This letter no longer exists."))?;
            if let Some(reminder) = reminder {
                reminders::cancel_schedule(db, &reminder, now)?;
            }
            db.execute("DELETE FROM dream_letters WHERE id=?1", [id])?;
        }
    }
    Ok(None)
}

pub fn update(db: &Connection, folder: &Path, action: Option<Action>) -> Result<ResultSnapshot> {
    let cleanup = matches!(
        &action,
        None | Some(Action::DeleteBoard { .. } | Action::RemoveAsset { .. })
    );
    let selected = if let Some(action) = action {
        let tx = Transaction::new_unchecked(db, TransactionBehavior::Immediate)?;
        let selected = mutate(&tx, action, &Local, storage::now()?)?;
        tx.commit()?;
        selected
    } else {
        None
    };
    if cleanup {
        media::cleanup(db, folder)?;
    }
    Ok(ResultSnapshot {
        data: snapshot(db)?,
        selected,
    })
}

pub(crate) fn connected_update(
    db: &Connection,
    action: Value,
    expected_revision: String,
    request_id: String,
) -> Result<Value> {
    let parsed: Action = serde_json::from_value(action.clone())
        .map_err(|_| err("Invalid shared Dreamscape operation."))?;
    validate_connected_action(&action)?;
    let selected_hint = match &parsed {
        Action::CreateBoard { id, .. } => id.clone(),
        Action::Duplicate { new_id, .. } => new_id.clone(),
        _ => None,
    };
    // Collect only media directly affected by this explicit user action.
    // A broad orphan sweep here could remove unrelated legacy media.
    let cleanup_assets = match &parsed {
        Action::DeleteBoard { id } => {
            let mut statement = db.prepare(
                "SELECT asset_id FROM dream_board_assets WHERE board_id=?1 \
                 UNION SELECT cover_asset_id FROM dream_boards \
                 WHERE id=?1 AND cover_asset_id IS NOT NULL",
            )?;
            statement
                .query_map([id], |row| row.get::<_, String>(0))?
                .collect::<std::result::Result<Vec<_>, _>>()?
        }
        Action::RemoveAsset { asset_id, .. } => vec![asset_id.clone()],
        _ => Vec::new(),
    };
    academic::checked(
        db,
        json!([action, expected_revision]),
        &expected_revision,
        &request_id,
        |db| {
            let data = connected_snapshot(db)?;
            Ok(json!({
                "revision": data["revision"],
                "data": data,
                "selected": selected_hint.clone(),
            }))
        },
        |tx| {
            let selected = mutate(tx, parsed, &Local, storage::now()?)?;
            // Remove only media made unreferenced by this explicit action,
            // inside the same transaction. Keep legacy filesystem media and
            // unrelated orphan rows for a separately reviewed cleanup path.
            for asset_id in &cleanup_assets {
                tx.execute(
                    "DELETE FROM dream_assets WHERE id=?1 \
                     AND NOT EXISTS (SELECT 1 FROM dream_board_assets b WHERE b.asset_id=dream_assets.id) \
                     AND NOT EXISTS (SELECT 1 FROM dream_boards b WHERE b.cover_asset_id=dream_assets.id)",
                    [asset_id],
                )?;
            }
            let data = connected_snapshot(tx)?;
            Ok(json!({
                "revision": data["revision"],
                "data": data,
                "selected": selected.or(selected_hint.clone()),
            }))
        },
    )
}

pub(crate) fn connected_save_layout(
    db: &Connection,
    id: &str,
    board_revision: i64,
    layout: Value,
    expected_revision: String,
    request_id: String,
) -> Result<Value> {
    let layout: Layout =
        serde_json::from_value(layout).map_err(|_| err("Invalid shared Dreamscape layout."))?;
    academic::checked(
        db,
        json!([id, board_revision, layout, expected_revision]),
        &expected_revision,
        &request_id,
        connected_snapshot,
        |tx| {
            save_layout_in_transaction(tx, id, board_revision, layout)?;
            connected_snapshot(tx)
        },
    )
}

fn connected_asset(db: &Connection, board_id: &str, asset_id: &str) -> Result<Asset> {
    owns_asset(db, board_id, asset_id)?;
    db.query_row(
        "SELECT id,name,width,height FROM dream_assets WHERE id=?1",
        [asset_id],
        read_asset,
    )
    .optional()?
    .ok_or(err("This image is unavailable."))
}

pub(crate) fn connected_import_image(
    db: &Connection,
    folder: &Path,
    board_id: &str,
    asset_id: &str,
    name: &str,
    payload: &str,
    expected_revision: String,
    request_id: String,
) -> Result<Value> {
    let asset_id = asset_id.to_owned();
    let board_id = board_id.to_owned();
    let name = name.to_owned();
    let payload = payload.to_owned();
    academic::checked(
        db,
        json!([board_id, asset_id, name, payload, expected_revision]),
        &expected_revision,
        &request_id,
        |db| {
            let revision = connected_snapshot(db)?["revision"].clone();
            let linked = db.query_row(
                "SELECT EXISTS(SELECT 1 FROM dream_board_assets WHERE board_id=?1 AND asset_id=?2)",
                params![board_id, asset_id],
                |row| row.get::<_, bool>(0),
            )?;
            let asset = linked
                .then(|| connected_asset(db, &board_id, &asset_id))
                .transpose()?;
            Ok(json!({"asset": asset, "revision": revision}))
        },
        |tx| {
            media::import_image_in_transaction(tx, folder, &board_id, &asset_id, &name, &payload)?;
            let asset = connected_asset(tx, &board_id, &asset_id)?;
            Ok(json!({"asset": asset, "revision": connected_snapshot(tx)?["revision"]}))
        },
    )
}

pub(crate) fn connected_asset_bytes(
    db: &Connection,
    folder: &Path,
    asset_id: &str,
) -> Result<Vec<u8>> {
    identifier(asset_id)?;
    if !db.query_row(
        "SELECT EXISTS(SELECT 1 FROM dream_board_assets WHERE asset_id=?1)",
        [asset_id],
        |row| row.get::<_, bool>(0),
    )? {
        return Err(err("This shared image is unavailable."));
    }
    let bytes = media::asset_bytes(db, folder, asset_id)?;
    if bytes.len() > 12 * 1024 * 1024
        || image::guess_format(&bytes).ok() != Some(image::ImageFormat::Png)
    {
        return Err(err(
            "This shared image exceeds the connected media limit or is invalid.",
        ));
    }
    Ok(bytes)
}

pub(crate) fn converted_image(name: &str, payload: &str) -> Result<Vec<u8>> {
    media::imported(name, payload).map(|(bytes, _, _)| bytes)
}
