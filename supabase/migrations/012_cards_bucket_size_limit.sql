-- Migration 012: Raise `cards` storage bucket file size limit to 25 MiB
-- High-DPI 4K (3200x4800) pass PNGs with ornate background textures regularly exceed 5 MiB (~5.24 MiB+).

update storage.buckets
set file_size_limit = 26214400
where id = 'cards'
  and (file_size_limit is null or file_size_limit < 26214400);
