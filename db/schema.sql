-- 공정한 온라인 퀴즈 대회: DB 정의 (DESIGN 3절)
-- 접근 제한 A 방식: 앱 서버만 DB에 접속한다. 모든 qz_ 테이블은 RLS를 켜고 허용 정책을 두지 않으며,
-- anon/authenticated 역할의 권한을 회수해 publishable 키로 들어오는 직접 요청을 막는다.
-- 마감 판에서는 Supabase MCP로 현재 DB를 다시 내보내 이 파일을 갱신한다 (공고 2.7.2항).

-- ─────────────────────────────── 테이블 ───────────────────────────────

CREATE TABLE public.qz_profiles (
  user_id      uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 30),
  role         text NOT NULL CHECK (role IN ('setter', 'player')),
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.qz_contests (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  setter_id   uuid NOT NULL REFERENCES public.qz_profiles (user_id),
  title       text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 100),
  starts_at   timestamptz NOT NULL,
  ends_at     timestamptz NOT NULL,
  source_text text NOT NULL DEFAULT '' CHECK (char_length(source_text) <= 20000),
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT qz_contests_length CHECK (ends_at - starts_at BETWEEN interval '6 minutes' AND interval '24 hours')
);
CREATE INDEX qz_contests_starts_idx ON public.qz_contests (starts_at DESC);

CREATE TABLE public.qz_questions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contest_id      uuid NOT NULL REFERENCES public.qz_contests (id) ON DELETE CASCADE,
  body            text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
  choices         text[] NOT NULL CHECK (array_length(choices, 1) = 4 AND array_ndims(choices) = 1),
  correct_choice  smallint NOT NULL CHECK (correct_choice BETWEEN 1 AND 4),
  approved        boolean NOT NULL DEFAULT false,
  criterion       text NOT NULL DEFAULT '' CHECK (char_length(criterion) <= 500),
  evidence        text NOT NULL DEFAULT '' CHECK (char_length(evidence) <= 2000),
  evidence_source text NOT NULL DEFAULT '' CHECK (char_length(evidence_source) <= 500),
  origin          text NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual', 'ai')),
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX qz_questions_contest_idx ON public.qz_questions (contest_id);

CREATE TABLE public.qz_attempts (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contest_id   uuid NOT NULL REFERENCES public.qz_contests (id) ON DELETE CASCADE,
  player_id    uuid NOT NULL REFERENCES public.qz_profiles (user_id),
  started_at   timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz,
  score        integer CHECK (score >= 0),
  is_late      boolean,
  leave_count  integer NOT NULL DEFAULT 0 CHECK (leave_count >= 0),
  CONSTRAINT qz_attempts_once UNIQUE (contest_id, player_id),
  CONSTRAINT qz_attempts_submitted_complete CHECK (
    (submitted_at IS NULL AND score IS NULL AND is_late IS NULL)
    OR (submitted_at IS NOT NULL AND score IS NOT NULL AND is_late IS NOT NULL)
  )
);

-- 응시별로 섞인 문항·선택지 순서 (새로 고침해도 같은 순서)
CREATE TABLE public.qz_attempt_questions (
  attempt_id   uuid NOT NULL REFERENCES public.qz_attempts (id) ON DELETE CASCADE,
  question_id  uuid NOT NULL REFERENCES public.qz_questions (id) ON DELETE CASCADE,
  position     smallint NOT NULL CHECK (position >= 1),
  choice_order smallint[] NOT NULL CHECK (array_length(choice_order, 1) = 4 AND choice_order @> '{1,2,3,4}'),
  PRIMARY KEY (attempt_id, question_id),
  CONSTRAINT qz_attempt_questions_position UNIQUE (attempt_id, position)
);

CREATE TABLE public.qz_responses (
  attempt_id  uuid NOT NULL,
  question_id uuid NOT NULL,
  choice      smallint NOT NULL CHECK (choice BETWEEN 1 AND 4),
  PRIMARY KEY (attempt_id, question_id),
  CONSTRAINT qz_responses_assigned FOREIGN KEY (attempt_id, question_id)
    REFERENCES public.qz_attempt_questions (attempt_id, question_id) ON DELETE CASCADE
);

-- ─────────────────────────────── 트리거 (2차 방어) ───────────────────────────────

-- 역할은 정한 뒤 바꿀 수 없다 (공고 2.1절, 2.3절 5번)
CREATE FUNCTION public.qz_profiles_role_locked() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'qz: role cannot be changed';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER qz_profiles_role_locked BEFORE UPDATE ON public.qz_profiles
  FOR EACH ROW EXECUTE FUNCTION public.qz_profiles_role_locked();

-- 시작한 대회의 이름·시각·출제자는 바꿀 수 없다 (공고 2.2절 3번)
CREATE FUNCTION public.qz_contests_locked_after_start() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  -- clock_timestamp(): 트랜잭션 시작 시각(now())이 아니라 이 문장을 실행하는 실제 시각으로 판단한다
  IF OLD.starts_at <= clock_timestamp() AND (
       NEW.title IS DISTINCT FROM OLD.title OR NEW.starts_at IS DISTINCT FROM OLD.starts_at
       OR NEW.ends_at IS DISTINCT FROM OLD.ends_at OR NEW.setter_id IS DISTINCT FROM OLD.setter_id
       OR NEW.source_text IS DISTINCT FROM OLD.source_text) THEN
    RAISE EXCEPTION 'qz: contest already started';
  END IF;
  IF NEW.setter_id IS DISTINCT FROM OLD.setter_id THEN
    RAISE EXCEPTION 'qz: setter cannot be changed';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER qz_contests_locked_after_start BEFORE UPDATE ON public.qz_contests
  FOR EACH ROW EXECUTE FUNCTION public.qz_contests_locked_after_start();

-- 시작한 대회의 문항은 추가·수정·삭제·승인·승인 취소할 수 없다 (공고 2.2절 3번)
CREATE FUNCTION public.qz_questions_locked_after_start() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  cid uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.contest_id ELSE NEW.contest_id END;
  started boolean;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.contest_id IS DISTINCT FROM OLD.contest_id THEN
    RAISE EXCEPTION 'qz: question cannot move to another contest';
  END IF;
  SELECT starts_at <= clock_timestamp() INTO started FROM public.qz_contests WHERE id = cid;
  IF started THEN
    RAISE EXCEPTION 'qz: contest already started';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER qz_questions_locked_after_start BEFORE INSERT OR UPDATE OR DELETE ON public.qz_questions
  FOR EACH ROW EXECUTE FUNCTION public.qz_questions_locked_after_start();

-- 제출한 응시는 바꿀 수 없다 (공고 2.2절 4번, 2.3절 5번)
CREATE FUNCTION public.qz_attempts_locked_after_submit() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.contest_id IS DISTINCT FROM OLD.contest_id
     OR NEW.player_id IS DISTINCT FROM OLD.player_id THEN
    RAISE EXCEPTION 'qz: attempt identity cannot be changed';
  END IF;
  IF OLD.submitted_at IS NOT NULL THEN
    RAISE EXCEPTION 'qz: attempt already submitted';
  END IF;
  IF NEW.leave_count < OLD.leave_count THEN
    RAISE EXCEPTION 'qz: leave_count cannot decrease';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER qz_attempts_locked_after_submit BEFORE UPDATE ON public.qz_attempts
  FOR EACH ROW EXECUTE FUNCTION public.qz_attempts_locked_after_submit();

-- 제출한 응시의 답안은 넣거나 바꾸거나 지울 수 없다
CREATE FUNCTION public.qz_responses_locked_after_submit() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  aid uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.attempt_id ELSE NEW.attempt_id END;
BEGIN
  IF EXISTS (SELECT 1 FROM public.qz_attempts WHERE id = aid AND submitted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'qz: attempt already submitted';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER qz_responses_locked_after_submit BEFORE INSERT OR UPDATE OR DELETE ON public.qz_responses
  FOR EACH ROW EXECUTE FUNCTION public.qz_responses_locked_after_submit();

-- AI 초안 호출 기록 (추가한 표): 같은 출제자의 AI 요청이 겹치지 않게 한다. 횟수는 제한하지 않음 (공고 2.5절 2번).
CREATE TABLE public.qz_ai_requests (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  setter_id    uuid NOT NULL REFERENCES public.qz_profiles (user_id) ON DELETE CASCADE,
  contest_id   uuid NOT NULL REFERENCES public.qz_contests (id) ON DELETE CASCADE,
  requested_at timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz
);
CREATE INDEX qz_ai_requests_setter_idx ON public.qz_ai_requests (setter_id, requested_at DESC);

-- ─────────────────────────────── 접근 제한 ───────────────────────────────

ALTER TABLE public.qz_profiles          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qz_contests          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qz_questions         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qz_attempts          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qz_attempt_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qz_responses         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qz_ai_requests       ENABLE ROW LEVEL SECURITY;
-- 허용 정책은 일부러 만들지 않는다.

REVOKE ALL ON public.qz_profiles, public.qz_contests, public.qz_questions,
              public.qz_attempts, public.qz_attempt_questions, public.qz_responses,
              public.qz_ai_requests
  FROM anon, authenticated;

REVOKE ALL ON FUNCTION public.qz_profiles_role_locked(), public.qz_contests_locked_after_start(),
  public.qz_questions_locked_after_start(), public.qz_attempts_locked_after_submit(),
  public.qz_responses_locked_after_submit()
  FROM PUBLIC, anon, authenticated;
