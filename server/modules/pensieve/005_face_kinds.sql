-- FACES, FIVE WAYS (feat/faces-five-ways, approved mockup var/mockup-faces.html).
--
-- A person's face is now one of: the face the photo library knows them by
-- (`person_id`, as before), a picture the Burrow keeps (`media_id`: a square
-- crop of an Immich photo, `asset_id` naming that photo, or an upload with no
-- `asset_id`), a character the Burrow ships (`character`, on a `tint`), or no
-- row's face at all, which is their letter. At most one way at a time.
--
-- `media_id` is a media row's id (its bytes' sha256). It carries no foreign
-- key, so a restore may write the faces before or after the media table; the
-- media sweep keeps it through `referencedMedia`.
CREATE TABLE pensieve_faces_next (
  user_id   TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  person_id TEXT CHECK (person_id IS NULL OR (
    length(person_id) = 36
    AND person_id NOT GLOB '*[^0-9a-f-]*'
    AND substr(person_id, 9, 1) = '-' AND substr(person_id, 14, 1) = '-'
    AND substr(person_id, 19, 1) = '-' AND substr(person_id, 24, 1) = '-'
    AND length(replace(person_id, '-', '')) = 32
  )),
  media_id  TEXT CHECK (media_id IS NULL OR (length(media_id) = 64 AND media_id NOT GLOB '*[^0-9a-f]*')),
  asset_id  TEXT CHECK (asset_id IS NULL OR (
    length(asset_id) = 36
    AND asset_id NOT GLOB '*[^0-9a-f-]*'
    AND length(replace(asset_id, '-', '')) = 32
  )),
  character TEXT CHECK (character IS NULL OR (length(character) BETWEEN 1 AND 24 AND character NOT GLOB '*[^a-z-]*')),
  tint      TEXT CHECK (tint IS NULL OR tint IN ('sky', 'cream', 'gold', 'paper')),
  names     TEXT NOT NULL DEFAULT '[]' CHECK (
    json_valid(names) AND json_type(names) = 'array' AND json_array_length(names) <= 8
  ),
  -- One way at a time.
  CHECK ((person_id IS NOT NULL) + (media_id IS NOT NULL) + (character IS NOT NULL) <= 1),
  -- A photo's id belongs to a kept picture; a tint to a character, which always has one.
  CHECK (asset_id IS NULL OR media_id IS NOT NULL),
  CHECK ((character IS NULL) = (tint IS NULL)),
  -- A row always says something: a face, or at least one name.
  CHECK (person_id IS NOT NULL OR media_id IS NOT NULL OR character IS NOT NULL OR json_array_length(names) > 0)
);

INSERT INTO pensieve_faces_next (user_id, person_id, names)
  SELECT user_id, person_id, names FROM pensieve_faces;

DROP TABLE pensieve_faces;
ALTER TABLE pensieve_faces_next RENAME TO pensieve_faces;
