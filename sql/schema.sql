-- Run this in Supabase SQL Editor

create table if not exists games (
  id text primary key,
  player1 text not null,
  player2 text,
  state text not null default 'waiting',  -- waiting | active | finished
  pot_lamports bigint not null default 0,
  clips text not null default '[]',        -- JSON-encoded ChartClip[]
  p1_score int not null default 0,
  p2_score int not null default 0,
  winner text,
  created_at timestamptz not null default now()
);

create table if not exists game_moves (
  id uuid primary key default gen_random_uuid(),
  game_id text not null references games(id) on delete cascade,
  player text not null,
  round int not null,
  guess text not null,   -- 'up' | 'down'
  correct boolean not null default false,
  created_at timestamptz not null default now()
);

-- Indexes
create index if not exists games_state_pot on games(state, pot_lamports) where player2 is null;
create index if not exists moves_game_round on game_moves(game_id, round);

-- Enable Realtime on both tables
alter publication supabase_realtime add table games;
alter publication supabase_realtime add table game_moves;

-- RLS (open for hackathon — tighten before prod)
alter table games enable row level security;
alter table game_moves enable row level security;

create policy "public read games" on games for select using (true);
create policy "public insert games" on games for insert with check (true);
create policy "public update games" on games for update using (true);
create policy "public delete games" on games for delete using (true);

create policy "public read moves" on game_moves for select using (true);
create policy "public insert moves" on game_moves for insert with check (true);
