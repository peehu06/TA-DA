
CREATE TABLE comfort_settings (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    scene TEXT NOT NULL CHECK (scene IN ('moonlit','dusk','midnight')),
    animation TEXT NOT NULL CHECK (animation IN ('soft','subtle','still')),
    reduced_motion INTEGER NOT NULL CHECK (reduced_motion IN (0,1)),
    ambience TEXT NOT NULL CHECK (ambience IN ('none','rain','forest','ocean','wind','night')),
    volume INTEGER NOT NULL CHECK (volume BETWEEN 0 AND 100),
    breath_seconds INTEGER NOT NULL CHECK (breath_seconds BETWEEN 3 AND 10),
    breath_cues INTEGER NOT NULL CHECK (breath_cues IN (0,1)),
    comfort_messages INTEGER NOT NULL CHECK (comfort_messages IN (0,1)),
    personal_message TEXT NOT NULL CHECK (length(personal_message) <= 240),
    retain_journal INTEGER NOT NULL CHECK (retain_journal IN (0,1)),
    journal_previews INTEGER NOT NULL CHECK (journal_previews IN (0,1))
);
INSERT INTO comfort_settings VALUES (1,'moonlit','soft',0,'none',35,4,0,1,'',1,0);

CREATE TABLE comfort_journal (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL CHECK (length(title) <= 120),
    body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 4000),
    mood TEXT CHECK (mood IN ('calm','steady','restless','tired','low','bright')),
    source TEXT NOT NULL CHECK (source IN ('journal','thought')),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE INDEX comfort_journal_recent ON comfort_journal(updated_at DESC,id);

CREATE TABLE comfort_shelf (
    id TEXT PRIMARY KEY NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('affirmation','message','note','quote','activity')),
    title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
    body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
    attribution TEXT NOT NULL CHECK (length(attribution) <= 120),
    favorite INTEGER NOT NULL CHECK (favorite IN (0,1)),
    created_at INTEGER,
    updated_at INTEGER
);
CREATE INDEX comfort_shelf_favorites ON comfort_shelf(favorite DESC,updated_at DESC,id);

INSERT INTO comfort_shelf (id,kind,title,body,attribution,favorite) VALUES
    ('6b59887e-2133-4080-b736-525ae89a6ab1','affirmation','At my own pace','I can take this moment at my own pace.','',0),
    ('6b59887e-2133-4080-b736-525ae89a6ab2','affirmation','A small pause','A small pause can be all I choose to do right now.','',0),
    ('6b59887e-2133-4080-b736-525ae89a6ab3','activity','Notice a little light','Pick a nearby patch of light or shadow. Spend a moment noticing its shape.','',0);
