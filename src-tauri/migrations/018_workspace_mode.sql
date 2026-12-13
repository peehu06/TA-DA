ALTER TABLE desktop_preferences ADD COLUMN workspace_mode TEXT NOT NULL DEFAULT 'standalone' CHECK(workspace_mode IN ('standalone', 'connected'));
ALTER TABLE desktop_preferences ADD COLUMN workspace_origin TEXT;
ALTER TABLE desktop_preferences ADD COLUMN workspace_server_id TEXT;
