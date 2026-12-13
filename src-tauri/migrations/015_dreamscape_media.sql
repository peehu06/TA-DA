CREATE TABLE dream_asset_blobs (
    asset_id TEXT PRIMARY KEY REFERENCES dream_assets(id) ON DELETE CASCADE,
    png BLOB NOT NULL CHECK(length(png) BETWEEN 1 AND 73400320)
);
