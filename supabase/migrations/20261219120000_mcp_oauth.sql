-- OAuth 2.1 authorization for the MCP connector (for example ChatGPT).
-- Only SHA-256 hashes of authorization codes, access and refresh tokens are
-- stored. Like every app table, these are reachable only by the server's
-- service role; client JWTs and the publishable key have no access.
create table public.ops_oauth_clients (
  id text primary key,
  name text not null check (length(name) between 1 and 100),
  redirect_uris jsonb not null check (jsonb_typeof(redirect_uris) = 'array'),
  auth_method text not null check (auth_method in ('none','client_secret_post','client_secret_basic')),
  secret_hash text,
  created_at bigint not null
);
create index ops_oauth_clients_created_idx on public.ops_oauth_clients(created_at);

create table public.ops_oauth_codes (
  code_hash text primary key,
  client_id text not null references public.ops_oauth_clients(id) on delete cascade,
  user_id text not null,
  email text not null check (email = lower(trim(email))),
  name text not null,
  redirect_uri text not null,
  code_challenge text not null,
  scope text not null,
  resource text not null,
  expires_at bigint not null
);

create table public.ops_oauth_tokens (
  token_hash text primary key,
  kind text not null check (kind in ('access','refresh')),
  client_id text not null references public.ops_oauth_clients(id) on delete cascade,
  user_id text not null,
  email text not null check (email = lower(trim(email))),
  name text not null,
  scope text not null,
  resource text not null,
  family_id text not null,
  expires_at bigint not null,
  revoked_at bigint,
  created_at bigint not null
);
create index ops_oauth_tokens_email_idx on public.ops_oauth_tokens(email);
create index ops_oauth_tokens_family_idx on public.ops_oauth_tokens(family_id);

alter table public.ops_oauth_clients enable row level security;
alter table public.ops_oauth_codes enable row level security;
alter table public.ops_oauth_tokens enable row level security;
revoke all on public.ops_oauth_clients, public.ops_oauth_codes, public.ops_oauth_tokens from public, anon, authenticated;
grant select, insert, update, delete on public.ops_oauth_clients, public.ops_oauth_codes, public.ops_oauth_tokens to service_role;
