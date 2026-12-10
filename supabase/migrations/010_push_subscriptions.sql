-- Migration 010: Web Push Subscriptions for background notifications (Students & Staff)

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  scope text NOT NULL CHECK (scope IN ('student', 'staff')),
  registration_id uuid NULL REFERENCES public.registrations(id) ON DELETE CASCADE,
  staff_user_id uuid NULL REFERENCES public.staff_profiles(user_id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_scope
  ON public.push_subscriptions (scope);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_registration_id
  ON public.push_subscriptions (registration_id)
  WHERE registration_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_staff_user_id
  ON public.push_subscriptions (staff_user_id)
  WHERE staff_user_id IS NOT NULL;

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
-- Zero public RLS policies: accessed strictly via server-side service role client.
