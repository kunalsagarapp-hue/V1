-- 013_festival_intelligence_engine.sql
-- Additive schema for Varkyro Universal Global Festival Intelligence & Dynamic Brand Transformation Engine.
-- Preserves all existing tables, data, and RLS policies. Zero DROP/TRUNCATE statements.

CREATE TABLE IF NOT EXISTS public.festival_calendar_systems (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  computation_mode TEXT NOT NULL DEFAULT 'gregorian',
  supports_moon_sighting_offset BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.festival_regions (
  id TEXT PRIMARY KEY,
  country_code CHAR(2) NOT NULL,
  country_name TEXT NOT NULL,
  subdivision_code TEXT,
  subdivision_name TEXT,
  subdivision_type TEXT DEFAULT 'country',
  default_timezone TEXT NOT NULL DEFAULT 'UTC',
  cultural_group TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_festival_regions_country ON public.festival_regions (country_code);

CREATE TABLE IF NOT EXISTS public.festival_data_sources (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  source_type TEXT NOT NULL,
  url TEXT,
  authority_level TEXT NOT NULL DEFAULT 'established',
  last_synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.festival_themes (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  artwork_key TEXT NOT NULL,
  varkyro_brand_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  varkyro_email_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  motion_level TEXT NOT NULL DEFAULT 'subtle',
  reduced_motion_safe BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.festival_theme_assets (
  id TEXT PRIMARY KEY,
  theme_id TEXT NOT NULL REFERENCES public.festival_themes(id) ON DELETE CASCADE,
  asset_role TEXT NOT NULL,
  asset_type TEXT NOT NULL DEFAULT 'inline_svg',
  storage_url TEXT,
  alt_text TEXT NOT NULL DEFAULT '',
  checksum_sha256 TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_festival_theme_assets_theme ON public.festival_theme_assets (theme_id);

CREATE TABLE IF NOT EXISTS public.festivals (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  short_greeting TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL,
  calendar_system TEXT NOT NULL REFERENCES public.festival_calendar_systems(id),
  country_codes TEXT[] NOT NULL DEFAULT '{}',
  region_codes TEXT[] NOT NULL DEFAULT '{}',
  is_global BOOLEAN NOT NULL DEFAULT FALSE,
  priority INTEGER NOT NULL DEFAULT 50,
  theme_id TEXT NOT NULL REFERENCES public.festival_themes(id),
  recurrence_rule JSONB NOT NULL DEFAULT '{}'::jsonb,
  source_id TEXT REFERENCES public.festival_data_sources(id),
  source_note TEXT,
  verification_status TEXT NOT NULL DEFAULT 'needs_review',
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_festivals_category ON public.festivals (category);
CREATE INDEX IF NOT EXISTS idx_festivals_enabled ON public.festivals (enabled);
CREATE INDEX IF NOT EXISTS idx_festivals_countries ON public.festivals USING GIN (country_codes);
CREATE INDEX IF NOT EXISTS idx_festivals_regions ON public.festivals USING GIN (region_codes);

CREATE TABLE IF NOT EXISTS public.festival_occurrences (
  id TEXT PRIMARY KEY,
  festival_id TEXT NOT NULL REFERENCES public.festivals(id) ON DELETE CASCADE,
  calendar_year INTEGER NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  region_code TEXT,
  moon_sighting_offset_days INTEGER NOT NULL DEFAULT 0,
  verification_status TEXT NOT NULL DEFAULT 'needs_review',
  source_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (festival_id, calendar_year, region_code)
);
CREATE INDEX IF NOT EXISTS idx_festival_occurrences_dates ON public.festival_occurrences (start_date, end_date);

CREATE TABLE IF NOT EXISTS public.festival_verification_records (
  id TEXT PRIMARY KEY,
  festival_id TEXT NOT NULL REFERENCES public.festivals(id) ON DELETE CASCADE,
  occurrence_id TEXT REFERENCES public.festival_occurrences(id) ON DELETE SET NULL,
  status TEXT NOT NULL,
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.festival_activation_schedules (
  id TEXT PRIMARY KEY,
  festival_id TEXT NOT NULL REFERENCES public.festivals(id) ON DELETE CASCADE,
  region_code TEXT,
  lead_days INTEGER NOT NULL DEFAULT 0,
  trail_days INTEGER NOT NULL DEFAULT 0,
  priority_override INTEGER,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.user_festival_preferences (
  owner_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  country_code CHAR(2),
  state_region_code TEXT,
  preferred_calendars TEXT[] NOT NULL DEFAULT '{}',
  preferred_categories TEXT[] NOT NULL DEFAULT '{}',
  scope_mode TEXT NOT NULL DEFAULT 'local',
  disabled_festival_ids TEXT[] NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.festival_sync_logs (
  id TEXT PRIMARY KEY,
  source_id TEXT REFERENCES public.festival_data_sources(id) ON DELETE SET NULL,
  target_year INTEGER NOT NULL,
  festivals_processed INTEGER NOT NULL DEFAULT 0,
  occurrences_updated INTEGER NOT NULL DEFAULT 0,
  conflicts_flagged INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  summary TEXT,
  triggered_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.festival_admin_audit_logs (
  id TEXT PRIMARY KEY,
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_email TEXT,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  detail JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Enable Row-Level Security across all new festival tables
ALTER TABLE public.festival_calendar_systems ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.festival_regions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.festival_data_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.festival_themes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.festival_theme_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.festivals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.festival_occurrences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.festival_verification_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.festival_activation_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_festival_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.festival_sync_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.festival_admin_audit_logs ENABLE ROW LEVEL SECURITY;

-- Public read policies for non-sensitive reference tables
CREATE POLICY "festival_calendar_systems_read" ON public.festival_calendar_systems FOR SELECT USING (true);
CREATE POLICY "festival_regions_read" ON public.festival_regions FOR SELECT USING (true);
CREATE POLICY "festival_data_sources_read" ON public.festival_data_sources FOR SELECT USING (true);
CREATE POLICY "festival_themes_read" ON public.festival_themes FOR SELECT USING (true);
CREATE POLICY "festival_theme_assets_read" ON public.festival_theme_assets FOR SELECT USING (true);
CREATE POLICY "festivals_public_read" ON public.festivals FOR SELECT USING (enabled = true);
CREATE POLICY "festival_occurrences_public_read" ON public.festival_occurrences FOR SELECT USING (true);
CREATE POLICY "festival_activation_schedules_read" ON public.festival_activation_schedules FOR SELECT USING (active = true);

-- Strict owner-isolated RLS for user festival preferences
CREATE POLICY "user_festival_prefs_select_own" ON public.user_festival_preferences
  FOR SELECT USING (auth.uid() = owner_id);
CREATE POLICY "user_festival_prefs_upsert_own" ON public.user_festival_preferences
  FOR INSERT WITH CHECK (auth.uid() = owner_id);
CREATE POLICY "user_festival_prefs_update_own" ON public.user_festival_preferences
  FOR UPDATE USING (auth.uid() = owner_id);
