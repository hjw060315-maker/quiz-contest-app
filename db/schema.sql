-- 공정한 온라인 퀴즈 대회 웹 앱: DB 정의 (공고 2.7.2항)
-- 2026-12-08 Supabase MCP(execute_sql)로 운영 DB(프로젝트 lyddplsjntmxaxsplqqq)의 현재 상태를 내보내 만들었다.
--   내보낸 것: qz_ 테이블 7개의 열·제약(pg_get_constraintdef), 색인, 함수(pg_get_functiondef),
--   트리거(pg_get_triggerdef), RLS 상태, 정책, anon·authenticated 권한.
-- 내보낸 결과 요약
--   RLS: qz_ 테이블 7개 모두 켜짐. 정책: 7개 (테이블마다 anon·authenticated를 막는 RESTRICTIVE 거부 정책 1개, 허용 정책은 0개).
--   anon·authenticated의 테이블 권한: 0개. qz_ 함수 실행 권한: 없음.
-- 접근 제한 방식: 강의 7장 방식. 모든 DB 읽기·쓰기는 Next.js 서버 코드가 하고(DATABASE_URL),
-- 브라우저가 publishable 키로 Supabase에 직접 요청하면 아무것도 읽거나 쓸 수 없다.
-- 2.7.3항 목록에 없는 테이블·열은 README.md 「DB 구조」에 적었다.

-- ─────────────────────────────── 테이블 ───────────────────────────────

CREATE TABLE public.qz_profiles (
  user_id uuid NOT NULL,
  display_name text NOT NULL,
  role text NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT qz_profiles_pkey PRIMARY KEY (user_id),
  CONSTRAINT qz_profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE,
  CONSTRAINT qz_profiles_display_name_check CHECK (((char_length(display_name) >= 1) AND (char_length(display_name) <= 30))),
  CONSTRAINT qz_profiles_role_check CHECK ((role = ANY (ARRAY['setter'::text, 'player'::text])))
);

CREATE TABLE public.qz_contests (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  setter_id uuid NOT NULL,
  title text NOT NULL,
  starts_at timestamp with time zone NOT NULL,
  ends_at timestamp with time zone NOT NULL,
  source_text text NOT NULL DEFAULT ''::text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT qz_contests_pkey PRIMARY KEY (id),
  CONSTRAINT qz_contests_setter_id_fkey FOREIGN KEY (setter_id) REFERENCES qz_profiles(user_id),
  CONSTRAINT qz_contests_length CHECK ((((ends_at - starts_at) >= '00:06:00'::interval) AND ((ends_at - starts_at) <= '24:00:00'::interval))),
  CONSTRAINT qz_contests_source_text_check CHECK ((char_length(source_text) <= 20000)),
  CONSTRAINT qz_contests_title_check CHECK (((char_length(title) >= 1) AND (char_length(title) <= 100)))
);
CREATE INDEX qz_contests_starts_idx ON public.qz_contests USING btree (starts_at DESC);

CREATE TABLE public.qz_questions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  contest_id uuid NOT NULL,
  body text NOT NULL,
  choices text[] NOT NULL,
  correct_choice smallint NOT NULL,
  approved boolean NOT NULL DEFAULT false,
  criterion text NOT NULL DEFAULT ''::text,
  evidence text NOT NULL DEFAULT ''::text,
  evidence_source text NOT NULL DEFAULT ''::text,
  origin text NOT NULL DEFAULT 'manual'::text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT qz_questions_pkey PRIMARY KEY (id),
  CONSTRAINT qz_questions_contest_id_fkey FOREIGN KEY (contest_id) REFERENCES qz_contests(id) ON DELETE CASCADE,
  CONSTRAINT qz_questions_body_check CHECK (((char_length(body) >= 1) AND (char_length(body) <= 1000))),
  CONSTRAINT qz_questions_choices_check CHECK (((array_length(choices, 1) = 4) AND (array_ndims(choices) = 1))),
  CONSTRAINT qz_questions_correct_choice_check CHECK (((correct_choice >= 1) AND (correct_choice <= 4))),
  CONSTRAINT qz_questions_criterion_check CHECK ((char_length(criterion) <= 500)),
  CONSTRAINT qz_questions_evidence_check CHECK ((char_length(evidence) <= 2000)),
  CONSTRAINT qz_questions_evidence_source_check CHECK ((char_length(evidence_source) <= 500)),
  CONSTRAINT qz_questions_origin_check CHECK ((origin = ANY (ARRAY['manual'::text, 'ai'::text])))
);
CREATE INDEX qz_questions_contest_idx ON public.qz_questions USING btree (contest_id);

CREATE TABLE public.qz_attempts (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  contest_id uuid NOT NULL,
  player_id uuid NOT NULL,
  started_at timestamp with time zone NOT NULL DEFAULT now(),
  submitted_at timestamp with time zone,
  score integer,
  is_late boolean,
  leave_count integer NOT NULL DEFAULT 0,
  CONSTRAINT qz_attempts_once UNIQUE (contest_id, player_id),
  CONSTRAINT qz_attempts_pkey PRIMARY KEY (id),
  CONSTRAINT qz_attempts_contest_id_fkey FOREIGN KEY (contest_id) REFERENCES qz_contests(id) ON DELETE CASCADE,
  CONSTRAINT qz_attempts_player_id_fkey FOREIGN KEY (player_id) REFERENCES qz_profiles(user_id),
  CONSTRAINT qz_attempts_leave_count_check CHECK ((leave_count >= 0)),
  CONSTRAINT qz_attempts_score_check CHECK ((score >= 0)),
  CONSTRAINT qz_attempts_submitted_complete CHECK ((((submitted_at IS NULL) AND (score IS NULL) AND (is_late IS NULL)) OR ((submitted_at IS NOT NULL) AND (score IS NOT NULL) AND (is_late IS NOT NULL))))
);

-- 응시마다 배정한 문항과 섞은 순서 (추가한 테이블)
CREATE TABLE public.qz_attempt_questions (
  attempt_id uuid NOT NULL,
  question_id uuid NOT NULL,
  "position" smallint NOT NULL,
  choice_order smallint[] NOT NULL,
  CONSTRAINT qz_attempt_questions_position UNIQUE (attempt_id, "position"),
  CONSTRAINT qz_attempt_questions_pkey PRIMARY KEY (attempt_id, question_id),
  CONSTRAINT qz_attempt_questions_attempt_id_fkey FOREIGN KEY (attempt_id) REFERENCES qz_attempts(id) ON DELETE CASCADE,
  CONSTRAINT qz_attempt_questions_question_id_fkey FOREIGN KEY (question_id) REFERENCES qz_questions(id) ON DELETE CASCADE,
  CONSTRAINT qz_attempt_questions_choice_order_check CHECK (((array_length(choice_order, 1) = 4) AND (choice_order @> '{1,2,3,4}'::smallint[]))),
  CONSTRAINT qz_attempt_questions_position_check CHECK (("position" >= 1))
);

CREATE TABLE public.qz_responses (
  attempt_id uuid NOT NULL,
  question_id uuid NOT NULL,
  choice smallint NOT NULL,
  CONSTRAINT qz_responses_pkey PRIMARY KEY (attempt_id, question_id),
  CONSTRAINT qz_responses_assigned FOREIGN KEY (attempt_id, question_id) REFERENCES qz_attempt_questions(attempt_id, question_id) ON DELETE CASCADE,
  CONSTRAINT qz_responses_choice_check CHECK (((choice >= 1) AND (choice <= 4)))
);

-- AI 초안 요청 기록 (추가한 테이블): 같은 출제자의 요청이 겹치지 않게 한다. 횟수는 제한하지 않음 (공고 2.5절 2번)
CREATE TABLE public.qz_ai_requests (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  setter_id uuid NOT NULL,
  contest_id uuid NOT NULL,
  requested_at timestamp with time zone NOT NULL DEFAULT now(),
  finished_at timestamp with time zone,
  CONSTRAINT qz_ai_requests_pkey PRIMARY KEY (id),
  CONSTRAINT qz_ai_requests_contest_id_fkey FOREIGN KEY (contest_id) REFERENCES qz_contests(id) ON DELETE CASCADE,
  CONSTRAINT qz_ai_requests_setter_id_fkey FOREIGN KEY (setter_id) REFERENCES qz_profiles(user_id) ON DELETE CASCADE
);
CREATE INDEX qz_ai_requests_setter_idx ON public.qz_ai_requests USING btree (setter_id, requested_at DESC);

-- ─────────────────────────────── 트리거 (DB 안전장치) ───────────────────────────────

-- 역할은 처음 정한 뒤 바꿀 수 없다 (공고 2.1절)
CREATE OR REPLACE FUNCTION public.qz_profiles_role_locked()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'qz: role cannot be changed';
  END IF;
  RETURN NEW;
END $function$
;
CREATE TRIGGER qz_profiles_role_locked BEFORE UPDATE ON public.qz_profiles FOR EACH ROW EXECUTE FUNCTION qz_profiles_role_locked();

-- 시작한 대회의 이름·시각·자료·출제자는 바꿀 수 없다 (공고 2.2절 3번)
CREATE OR REPLACE FUNCTION public.qz_contests_locked_after_start()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
END $function$
;
CREATE TRIGGER qz_contests_locked_after_start BEFORE UPDATE ON public.qz_contests FOR EACH ROW EXECUTE FUNCTION qz_contests_locked_after_start();

-- 시작한 대회의 문항은 추가·수정·삭제·승인·승인 취소할 수 없다 (공고 2.2절 3번)
CREATE OR REPLACE FUNCTION public.qz_questions_locked_after_start()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
END $function$
;
CREATE TRIGGER qz_questions_locked_after_start BEFORE INSERT OR DELETE OR UPDATE ON public.qz_questions FOR EACH ROW EXECUTE FUNCTION qz_questions_locked_after_start();

-- 제출한 응시는 바꿀 수 없다 (공고 2.2절 4번, 2.3절 5번)
CREATE OR REPLACE FUNCTION public.qz_attempts_locked_after_submit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
END $function$
;
CREATE TRIGGER qz_attempts_locked_after_submit BEFORE UPDATE ON public.qz_attempts FOR EACH ROW EXECUTE FUNCTION qz_attempts_locked_after_submit();

-- 제출한 응시의 답안은 넣거나 바꾸거나 지울 수 없다
CREATE OR REPLACE FUNCTION public.qz_responses_locked_after_submit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  aid uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.attempt_id ELSE NEW.attempt_id END;
BEGIN
  IF EXISTS (SELECT 1 FROM public.qz_attempts WHERE id = aid AND submitted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'qz: attempt already submitted';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $function$
;
CREATE TRIGGER qz_responses_locked_after_submit BEFORE INSERT OR DELETE OR UPDATE ON public.qz_responses FOR EACH ROW EXECUTE FUNCTION qz_responses_locked_after_submit();

-- ─────────────────────────────── 접근 제한 (RLS, 권한) ───────────────────────────────

ALTER TABLE public.qz_profiles          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qz_contests          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qz_questions         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qz_attempts          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qz_attempt_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qz_responses         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qz_ai_requests       ENABLE ROW LEVEL SECURITY;
-- 허용(PERMISSIVE) 정책은 일부러 만들지 않는다: anon·authenticated는 아무 행도 읽거나 쓸 수 없다.
-- 그 뜻을 RESTRICTIVE 거부 정책으로 명시한다(2026-12-08, Supabase MCP apply_migration qz_explicit_deny_policies).
-- 나중에 실수로 허용 정책을 더해도 이 정책과 AND로 묶여 계속 막힌다. 앱 서버(postgres, 테이블 소유자)는 RLS를 거치지 않는다.
CREATE POLICY qz_profiles_deny_client ON public.qz_profiles AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY qz_contests_deny_client ON public.qz_contests AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY qz_questions_deny_client ON public.qz_questions AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY qz_attempts_deny_client ON public.qz_attempts AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY qz_attempt_questions_deny_client ON public.qz_attempt_questions AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY qz_responses_deny_client ON public.qz_responses AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY qz_ai_requests_deny_client ON public.qz_ai_requests AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

REVOKE ALL ON public.qz_profiles, public.qz_contests, public.qz_questions,
              public.qz_attempts, public.qz_attempt_questions, public.qz_responses,
              public.qz_ai_requests
  FROM anon, authenticated;

REVOKE ALL ON FUNCTION public.qz_profiles_role_locked(), public.qz_contests_locked_after_start(),
  public.qz_questions_locked_after_start(), public.qz_attempts_locked_after_submit(),
  public.qz_responses_locked_after_submit()
  FROM PUBLIC, anon, authenticated;
