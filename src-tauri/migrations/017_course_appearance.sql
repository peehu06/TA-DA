ALTER TABLE courses ADD COLUMN accent TEXT NOT NULL DEFAULT 'lavender'
    CHECK (accent IN ('lavender','pink','sage','peach','gold','blue'));
ALTER TABLE courses ADD COLUMN icon TEXT NOT NULL DEFAULT 'lucide:book'
    CHECK (icon IN (
        'lucide:book','lucide:moon','lucide:sparkles','lucide:atom',
        'lucide:code','lucide:globe','lucide:music','lucide:palette',
        'sticker:open-book','sticker:shooting-star','sticker:constellation',
        'sticker:rose-planet','sticker:observatory'
    ));
ALTER TABLE courses ADD COLUMN emblem TEXT NOT NULL DEFAULT 'shooting-star'
    CHECK (emblem IN (
        'none','sleepy-moon','smiling-star','lavender-sprig','daisy',
        'lilac-butterfly','gold-moth','moon-book','open-book','telescope',
        'observatory','constellation','rose-planet','shooting-star'
    ));
