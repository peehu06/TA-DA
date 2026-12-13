CREATE TABLE desktop_preferences (
    id INTEGER PRIMARY KEY CHECK(id=1),
    close_to_tray INTEGER NOT NULL DEFAULT 1 CHECK(close_to_tray IN (0,1)),
    minimize_to_tray INTEGER NOT NULL DEFAULT 0 CHECK(minimize_to_tray IN (0,1)),
    remember_size INTEGER NOT NULL DEFAULT 0 CHECK(remember_size IN (0,1)),
    remember_position INTEGER NOT NULL DEFAULT 0 CHECK(remember_position IN (0,1)),
    start_in_tray INTEGER NOT NULL DEFAULT 0 CHECK(start_in_tray IN (0,1)),
    width INTEGER,
    height INTEGER,
    left_px INTEGER,
    top_px INTEGER
);
INSERT INTO desktop_preferences(id) VALUES(1);
