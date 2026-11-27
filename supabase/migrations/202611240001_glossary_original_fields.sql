alter table public.glossary_terms
  add column if not exists original_text text check (char_length(original_text) <= 300),
  add column if not exists original_language text check (char_length(original_language) <= 80);
