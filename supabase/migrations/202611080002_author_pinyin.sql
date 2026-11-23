alter table public.authors
  add column if not exists pinyin text check (char_length(pinyin) <= 200);
