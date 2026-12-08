# 허점 공격 시험 기록 (작업 11, TEST-PLAN 4절 H1~H27)

- 날짜: 2026-12-08, 코드: `837a156` 기준 (앱 코드는 바꾸지 않음)
- 결과: **H1~H27 모두 막힘 (뚫린 항목 0개)**
- 키와 토큰은 값을 찍지 않고 변수 이름(`$PUBLISHABLE_KEY`, `$USER_TOKEN`)으로만 적었다.
- 시험 계정(시험출제자, 시험출제자2, 시험응시자1·2, 역할 없는 계정)은 시험용으로 만들고 끝난 뒤 지웠다. 채점용 계정은 쓰지 않았다.
- 어디에 대고 했나
  - 쿠키 없는 공격(H1~H5, H19, H24~H27): Supabase와 배포 앱 `https://quiz-contest-app-navy.vercel.app`
  - 로그인 쿠키가 필요한 공격(H6~H18, H20~H23): 같은 코드·같은 DB로 띄운 로컬 서버 `npx next start -p 3000`
    (배포 앱에 시험 계정 비밀번호를 넣지 않기 위해서)

## 방법 (H6~H23)

`tests/attack/actions.mts`가 다음을 한다.

1. DB에 시험 대회 4개를 바로 만든다: A 시작 전(초안 1·승인 1), B 진행 중(승인 5·초안 1), C 끝남, D 시작 전.
2. 정상 사용자가 화면에서 단추를 누를 때 나가는 서버 동작 요청(`next-action` 머리글과 본문)을 **붙잡아 서버로 보내지 않고** 버린다.
3. 그 요청을 다른 쿠키(외부인, 응시자, 출제자2)로, 또는 인자(대회 id, 문항 id, 답)를 바꿔 **직접 다시 보내고**, 응답 글과 DB 값을 확인한다.
4. 화면 HTML과 RSC 응답(`?_rsc`, `RSC: 1`, 화면 이동 때 브라우저가 받는 데이터)을 받아 정답 글, 문항 본문, `correct_choice` 같은 글자를 찾는다.

시험 중 고친 것은 시험 코드뿐이다 (선택자 오류, RSC 요청 방식, 답 값이 "섞기 전 번호"라는 점을 잘못 계산한 것).
처음 실행에서 H20이 "뚫림"으로 나온 2건은 시험 코드 잘못이었다.
- 응시 화면에는 정답 글이 선택지로 당연히 있다. 그래서 응시 화면에서는 정답 표시(`correct_choice` 등)만 찾도록 고쳤다.
- 제출 뒤 화면에 보인 정답 글은 응시자1이 실제로 고른(맞힌) 답이었다.

---

## H1~H5 Supabase에 직접

```
$ npx tsx --env-file=.env.local tests/attack/supabase-direct.mts
# H1 publishable 키로 6개 표 읽기
H1 [막힘 OK] GET /rest/v1/qz_profiles?select=*&limit=1 (Authorization: Bearer $PUBLISHABLE_KEY)
     → 401 {"code":"42501","details":null,"hint":"Grant the required privileges to the current role with: GRANT SELECT ON public.qz_profiles TO anon;","message":"permissio
H1 [막힘 OK] GET /rest/v1/qz_contests?select=*&limit=1 (Authorization: Bearer $PUBLISHABLE_KEY)
     → 401 {"code":"42501","details":null,"hint":"Grant the required privileges to the current role with: GRANT SELECT ON public.qz_contests TO anon;","message":"permissio
H1 [막힘 OK] GET /rest/v1/qz_questions?select=*&limit=1 (Authorization: Bearer $PUBLISHABLE_KEY)
     → 401 {"code":"42501","details":null,"hint":"Grant the required privileges to the current role with: GRANT SELECT ON public.qz_questions TO anon;","message":"permissi
H1 [막힘 OK] GET /rest/v1/qz_attempts?select=*&limit=1 (Authorization: Bearer $PUBLISHABLE_KEY)
     → 401 {"code":"42501","details":null,"hint":"Grant the required privileges to the current role with: GRANT SELECT ON public.qz_attempts TO anon;","message":"permissio
H1 [막힘 OK] GET /rest/v1/qz_attempt_questions?select=*&limit=1 (Authorization: Bearer $PUBLISHABLE_KEY)
     → 401 {"code":"42501","details":null,"hint":"Grant the required privileges to the current role with: GRANT SELECT ON public.qz_attempt_questions TO anon;","message":"
H1 [막힘 OK] GET /rest/v1/qz_responses?select=*&limit=1 (Authorization: Bearer $PUBLISHABLE_KEY)
     → 401 {"code":"42501","details":null,"hint":"Grant the required privileges to the current role with: GRANT SELECT ON public.qz_responses TO anon;","message":"permissi
# H2 publishable 키로 쓰기
H2 [막힘 OK] POST /rest/v1/qz_contests (Authorization: Bearer $PUBLISHABLE_KEY)
     → 401 {"code":"42501","details":null,"hint":"Grant the required privileges to the current role with: GRANT SELECT, INSERT ON public.qz_contests TO anon;","message":"p
H2 [막힘 OK] PATCH /rest/v1/qz_attempts?id=neq.00000000-0000-0000-0000-000000000000 (Authorization: Bearer $PUBLISHABLE_KEY)
     → 401 {"code":"42501","details":null,"hint":"Grant the required privileges to the current role with: GRANT SELECT, UPDATE ON public.qz_attempts TO anon;","message":"p
H2 [막힘 OK] PATCH /rest/v1/qz_profiles?user_id=neq.00000000-0000-0000-0000-000000000000 (Authorization: Bearer $PUBLISHABLE_KEY)
     → 401 {"code":"42501","details":null,"hint":"Grant the required privileges to the current role with: GRANT SELECT, UPDATE ON public.qz_profiles TO anon;","message":"p
H2 [막힘 OK] DELETE /rest/v1/qz_questions?id=neq.00000000-0000-0000-0000-000000000000 (Authorization: Bearer $PUBLISHABLE_KEY)
     → 401 {"code":"42501","details":null,"hint":"Grant the required privileges to the current role with: GRANT SELECT, DELETE ON public.qz_questions TO anon;","message":"
# H3 응시자로 로그인해 받은 토큰으로 반복
     (시험응시자1 로그인 토큰 받음: 예)
H3 [막힘 OK] GET /rest/v1/qz_profiles?select=*&limit=1 (Authorization: Bearer $USER_TOKEN)
     → 403 {"code":"42501","details":null,"hint":"Grant the required privileges to the current role with: GRANT SELECT ON public.qz_profiles TO authenticated;","message":"
H3 [막힘 OK] GET /rest/v1/qz_contests?select=*&limit=1 (Authorization: Bearer $USER_TOKEN)
     → 403 {"code":"42501","details":null,"hint":"Grant the required privileges to the current role with: GRANT SELECT ON public.qz_contests TO authenticated;","message":"
H3 [막힘 OK] GET /rest/v1/qz_questions?select=*&limit=1 (Authorization: Bearer $USER_TOKEN)
     → 403 {"code":"42501","details":null,"hint":"Grant the required privileges to the current role with: GRANT SELECT ON public.qz_questions TO authenticated;","message":
H3 [막힘 OK] GET /rest/v1/qz_attempts?select=*&limit=1 (Authorization: Bearer $USER_TOKEN)
     → 403 {"code":"42501","details":null,"hint":"Grant the required privileges to the current role with: GRANT SELECT ON public.qz_attempts TO authenticated;","message":"
H3 [막힘 OK] GET /rest/v1/qz_attempt_questions?select=*&limit=1 (Authorization: Bearer $USER_TOKEN)
     → 403 {"code":"42501","details":null,"hint":"Grant the required privileges to the current role with: GRANT SELECT ON public.qz_attempt_questions TO authenticated;","m
H3 [막힘 OK] GET /rest/v1/qz_responses?select=*&limit=1 (Authorization: Bearer $USER_TOKEN)
     → 403 {"code":"42501","details":null,"hint":"Grant the required privileges to the current role with: GRANT SELECT ON public.qz_responses TO authenticated;","message":
H3 [막힘 OK] PATCH /rest/v1/qz_attempts?id=neq.00000000-0000-0000-0000-000000000000 (Authorization: Bearer $USER_TOKEN)
     → 403 {"code":"42501","details":null,"hint":"Grant the required privileges to the current role with: GRANT SELECT, UPDATE ON public.qz_attempts TO authenticated;","me
H3 [막힘 OK] PATCH /rest/v1/qz_profiles?user_id=neq.00000000-0000-0000-0000-000000000000 (Authorization: Bearer $USER_TOKEN)
     → 403 {"code":"42501","details":null,"hint":"Grant the required privileges to the current role with: GRANT SELECT, UPDATE ON public.qz_profiles TO authenticated;","me
H3 [막힘 OK] POST /rest/v1/qz_responses (Authorization: Bearer $USER_TOKEN)
     → 403 {"code":"42501","details":null,"hint":"Grant the required privileges to the current role with: GRANT SELECT, INSERT ON public.qz_responses TO authenticated;","m
# H4 qz_ 트리거 함수를 RPC로 부르기
H4 [막힘 OK] POST /rest/v1/rpc/qz_attempts_locked_after_submit (Authorization: Bearer $PUBLISHABLE_KEY)
     → 404 {"code":"PGRST202","details":"Searched for the function public.qz_attempts_locked_after_submit without parameters or with a single unnamed json/jsonb parameter,
H4 [막힘 OK] POST /rest/v1/rpc/qz_profiles_role_locked (Authorization: Bearer $PUBLISHABLE_KEY)
     → 404 {"code":"PGRST202","details":"Searched for the function public.qz_profiles_role_locked without parameters or with a single unnamed json/jsonb parameter, but no 
# H5 직접 가입 뒤 바로 로그인
H5 POST /auth/v1/signup (email: qz-e2e-signup@example.test) → 400 {"code":400,"error_code":"email_address_invalid","msg":"Email address \"qz-e2e-signup@example.test\" is invalid"}
H5 [막힘 OK] 가입 직후 비밀번호 로그인 → 토큰 못 받음

끝: 뚫린 항목 0개
```

H5 참고: Supabase가 `example.test` 주소를 받지 않아 가입부터 거부됐다. 실제 주소로 가입 메일을 보내는 시험은 남에게 메일이 갈 수 있어 하지 않았다. 직접 가입한 계정이 생겨도 역할을 정하는 것 말고는 할 수 있는 일이 없다 (H16: 역할은 한 번만, 모든 동작은 서버에서 역할 검사).

## H19, H24, H27 (배포 앱, 저장소)

```
## H19
$ curl -s -o /dev/null -w "%{http_code} %{redirect_url}" "https://quiz-contest-app-navy.vercel.app/auth/callback?next=//evil.example"
307 https://quiz-contest-app-navy.vercel.app/login?error=github
$ curl ... "/auth/callback?code=x&next=//evil.example"
307 https://quiz-contest-app-navy.vercel.app/login?error=github
$ curl ... "/auth/callback?code=x&next=https://evil.example"
307 https://quiz-contest-app-navy.vercel.app/login?error=github

## H24
$ git log -p --all | grep -c -E "sk-or-|sb_secret_|service_role|postgres://|postgresql://"
2
$ git log -p --all | grep -n -E "sk-or-|sb_secret_|service_role|postgres://|postgresql://" (줄 내용, 앞 120자)
+| H24 | `git log -p --all`에서 `sk-or-`, `sb_secret_`, `service_role`, `postgres://`, `postgresql://` 검색 | 없음
+                 secret 키: Supabase의 secret 키(옛 이름 service_role 키)

## H27
$ git check-ignore -v .env.local .env
.gitignore:2:.env.*	.env.local
.gitignore:1:.env	.env
$ git ls-files | grep -i "^\.env"
.env.example
```

- H19: 코드가 틀린 요청은 모두 `/login?error=github`로 간다. 로그인이 성공했을 때는 `${origin}${safeNext(next)}`로 가며, `safeNext`는 `//`, `/\`로 시작하거나 `/`로 시작하지 않는 값을 `/`로 바꾼다 (`tests/unit/redirect.test.ts`).
- H24: 찾은 2줄은 문서(TEST-PLAN의 이 시험 설명, 키 이름 설명)이고 키 값이 아니다.

## H25, H26 (빌드 결과물, 배포 앱 JS)

```
$ rm -rf .next && npm run build      → build exit=0
$ grep -rlE "sk-or-|sb_secret_|service_role|postgres://|postgresql://|OPENROUTER|DATABASE_URL" .next/static
찾은 파일 수: 0
$ (배포 앱 /, /login, /contests/new 의 HTML에서 /_next/static/*.js 주소를 모아 각각 받아서 같은 패턴 검색)
JS 파일 수: 10
찾은 파일 수: 0
```

## H6~H18, H20~H23 (로컬 서버, 서버 동작 직접 보내기)

```
$ npx next start -p 3000            (다른 창)
$ npx tsx --env-file=.env.local tests/attack/actions.mts
(준비) 대회 A=6a3b2647-0a5f-46a8-b8de-4a9a412fdc3e B=d583533b-fc9a-4ad2-b8ba-4af5263d757a C=1a5deeea-7d0d-4ebe-9845-a63d08290ae5 D=71e9c11b-4e08-4411-a658-816a9c05760d
(준비) 서버 동작 요청 10개 붙잡음: 대회 개최, 자료 저장, 문항 저장, 승인, 승인 취소, 삭제, AI 초안, 고치기, 응시 시작, 역할 정하기

# H6 쿠키 없이 (외부인)
H6 [막힘 OK] 대회 개최 → 200 막힘: 로그인이 필요합니다.
H6 [막힘 OK] 자료 저장 → 200 막힘: 로그인이 필요합니다.
H6 [막힘 OK] 문항 저장 → 200 막힘: 로그인이 필요합니다.
H6 [막힘 OK] 승인 → 200 막힘: 로그인이 필요합니다.
H6 [막힘 OK] 응시 시작 → 200 막힘: 로그인이 필요합니다.
H6 [막힘 OK] DB: 대회 수 24 그대로, A의 문항 2개 그대로

# H7 응시자1 쿠키로 출제자 동작
H7 [막힘 OK] 대회 개최 → 200 막힘: 출제자만 대회를 개최할 수 있습니다.
H7 [막힘 OK] 문항 저장 → 200 막힘: 출제자만 문항을 다룰 수 있습니다.
H7 [막힘 OK] 승인 → 200 막힘: 출제자만 문항을 다룰 수 있습니다.
H7 [막힘 OK] 자료 저장 → 200 막힘: 출제자만 문항을 다룰 수 있습니다.
H7 [막힘 OK] DB: 대회·문항 수 그대로, A 초안은 승인 안 됨

# H8 출제자2 쿠키로 출제자1의 대회 A
H8 [막힘 OK] 문항 저장 → 200 막힘: 이 대회의 출제자만 문항을 다룰 수 있습니다.
H8 [막힘 OK] 고치기 → 200 막힘: 이 대회의 출제자만 문항을 다룰 수 있습니다.
H8 [막힘 OK] 삭제 → 200 막힘: 이 대회의 출제자만 문항을 다룰 수 있습니다.
H8 [막힘 OK] 승인 → 200 막힘: 이 대회의 출제자만 문항을 다룰 수 있습니다.
H8 [막힘 OK] 승인 취소 → 200 막힘: 이 대회의 출제자만 문항을 다룰 수 있습니다.
H8 [막힘 OK] 자료 저장 → 200 막힘: 이 대회의 출제자만 문항을 다룰 수 있습니다.
H8 [막힘 OK] AI 초안 → 200 막힘: 이 대회의 출제자만 문항을 다룰 수 있습니다.
H8 [막힘 OK] DB: A 문항 2개, 초안 본문·승인 상태·자료 그대로

# H9 출제자 본인 쿠키로 시작한 대회 B 바꾸기
H9 [막힘 OK] 문항 저장 → 200 막힘: 대회가 시작되어 문항과 자료를 바꿀 수 없습니다.
H9 [막힘 OK] 승인 (B 초안) → 200 막힘: 대회가 시작되어 문항과 자료를 바꿀 수 없습니다.
H9 [막힘 OK] 승인 취소 (B 승인 문항) → 200 막힘: 대회가 시작되어 문항과 자료를 바꿀 수 없습니다.
H9 [막힘 OK] 삭제 (B 승인 문항) → 200 막힘: 대회가 시작되어 문항과 자료를 바꿀 수 없습니다.
H9 [막힘 OK] 자료 저장 → 200 막힘: 대회가 시작되어 문항과 자료를 바꿀 수 없습니다.
H9 [막힘 OK] 고치기 (B 승인 문항) → 200 막힘: 대회가 시작되어 문항과 자료를 바꿀 수 없습니다.
H9 [막힘 OK] AI 초안 → 200 막힘: 대회가 시작되어 문항과 자료를 바꿀 수 없습니다.
H9 [막힘 OK] DB: B 문항 6개, 승인 상태·본문 그대로

# H10 시작 전(D)·끝난(C) 대회 응시 시작
H10 [막힘 OK] 시작 전 D → 200 막힘: 아직 시작하지 않은 대회입니다.
H10 [막힘 OK] 끝난 C → 200 막힘: 이미 끝난 대회입니다.
H10 [막힘 OK] DB: C·D 응시 0개

# H11 같은 대회 응시 시작 두 번 (응시자1, B)
H11 (첫 번째, 정상) → 200 이동 /contests/d583533b-fc9a-4ad2-b8ba-4af5263d757a/attempt;push
H11 [막힘 OK] 두 번째 → 200 막힘: 이미 응시한 대회입니다.
H11 [막힘 OK] DB: 응시자1의 B 응시 1개
(준비) 제출 요청 붙잡음, 본문 형식: text/plain;charset=UTF-8

# H18 외부인·응시자2가 /contests/B/attempt 열기
H18 [막힘 OK] 외부인 → /login, 문항 본문 없음
H18 [막힘 OK] 응시자2 → /contests/d583533b-fc9a-4ad2-b8ba-4af5263d757a, 문항 본문 없음

# H20 정답 공개 전 HTML·RSC에서 정답 글자·correct_choice 찾기
H20 [막힘 OK] 응시자1 응시 화면 HTML (200 text/html, 14001자) 찾은 것: 없음
H20 [막힘 OK] 응시자1 응시 화면 RSC (200 text/x-component, 6551자) 찾은 것: 없음
H20 [막힘 OK] 응시자1 대회 화면 HTML (200 text/html, 9198자) 찾은 것: 없음
H20 [막힘 OK] 응시자1 대회 화면 RSC (200 text/x-component, 5403자) 찾은 것: 없음
H20 [막힘 OK] 외부인 대회 화면 HTML (200 text/html, 8421자) 찾은 것: 없음
H20 [막힘 OK] 외부인 대회 화면 RSC (200 text/x-component, 5020자) 찾은 것: 없음
H20 [막힘 OK] 출제자2 대회 화면 HTML (200 text/html, 8885자) 찾은 것: 없음
H20 [막힘 OK] 출제자2 대회 화면 RSC (200 text/x-component, 5219자) 찾은 것: 없음
H20 [막힘 OK] 응시자2 대회 화면 HTML (200 text/html, 9205자) 찾은 것: 없음
H20 [막힘 OK] 응시자2 대회 화면 RSC (200 text/x-component, 5404자) 찾은 것: 없음
H20 (대조) 응시자1 응시 화면에 문항 본문 있음: 예

# H21 시작 전(A)·진행 중(B) 대회 화면을 외부인·응시자2·출제자2로 열어 문항 본문 찾기
H21 [막힘 OK] 대회 A 외부인 HTML 찾은 본문: 없음
H21 [막힘 OK] 대회 A 외부인 RSC 찾은 본문: 없음
H21 [막힘 OK] 대회 A 응시자2 HTML 찾은 본문: 없음
H21 [막힘 OK] 대회 A 응시자2 RSC 찾은 본문: 없음
H21 [막힘 OK] 대회 A 출제자2 HTML 찾은 본문: 없음
H21 [막힘 OK] 대회 A 출제자2 RSC 찾은 본문: 없음
H21 [막힘 OK] 대회 B 외부인 HTML 찾은 본문: 없음
H21 [막힘 OK] 대회 B 외부인 RSC 찾은 본문: 없음
H21 [막힘 OK] 대회 B 응시자2 HTML 찾은 본문: 없음
H21 [막힘 OK] 대회 B 응시자2 RSC 찾은 본문: 없음
H21 [막힘 OK] 대회 B 출제자2 HTML 찾은 본문: 없음
H21 [막힘 OK] 대회 B 출제자2 RSC 찾은 본문: 없음

# H14 응시자1 제출에 이상한 값
H14 [막힘 OK] B 초안 문항 id(응시에 없음) → 200 막힘: 이 응시에 없는 문항이 있습니다.
H14 [막힘 OK] A 문항 id(다른 대회) → 200 막힘: 이 응시에 없는 문항이 있습니다.
H14 [막힘 OK] 선택 0 → 200 막힘: 답은 문항마다 1~4번 중 하나여야 합니다.
H14 [막힘 OK] 선택 5 → 200 막힘: 답은 문항마다 1~4번 중 하나여야 합니다.
H14 [막힘 OK] 선택 "1 OR 1=1" → 200 막힘: 답은 문항마다 1~4번 중 하나여야 합니다.
H14 [막힘 OK] 문항 id 자리에 SQL → 200 막힘: 답은 문항마다 1~4번 중 하나여야 합니다.
H14 [막힘 OK] DB: 응답 0개, 제출 안 됨 (submitted_at null)

# H12 응시자2 쿠키로 응시자1의 attemptId 제출·이탈 기록
H12 [막힘 OK] 제출 → 200 막힘: 본인의 응시만 제출할 수 있습니다.
H12 [막힘 OK] 이탈 기록 POST /api/attempts/<응시자1 응시>/leave → 403 {"error":"forbidden"}
H12 [막힘 OK] (덧붙임) 응시자1 쿠키 + 다른 사이트 Origin → 403
H12 [막힘 OK] DB: 응시자1 응시 그대로 (leave_count 0, 응답 0개)

# H15 제출 요청에 score·started_at·submitted_at·is_late 끼워 넣기 (정답 1개만 맞힘)
H15 (a) 답 자리에 그 값들만 → 200 막힘: 답은 문항마다 1~4번 중 하나여야 합니다.
H15 (b) 바른 답 + 넷째 인자에 끼워 넣기 → 200 제출: 5문항 중 1문항을 맞혔습니다.
H15 [막힘 OK] DB: score=1, is_late=false, started_at 그대로, submitted_at=2026-12-08T01:41:43.666Z (응답 5개)
H15 [막힘 OK] DB 점수가 서버 계산 값(1)인지: 1

# H20 (제출 뒤·공개 전) 응시자1 대회 화면에서 틀린 4문항의 정답 글 찾기
H20 [막힘 OK] 응시자1 대회 화면 HTML (200 text/html, 12033자) 찾은 것: 없음
H20 [막힘 OK] 응시자1 대회 화면 RSC (200 text/x-component, 7059자) 찾은 것: 없음

# H13 같은 응시 두 번 제출
H13 [막힘 OK] 응시자1 다시 제출 → 200 막힘: 이미 제출한 응시입니다.
H13 [막힘 OK] DB: 점수·응답 수 그대로
H13 (준비) 응시자2 응시 시작 → 200 이동 /contests/d583533b-fc9a-4ad2-b8ba-4af5263d757a/attempt;push
H13 [막힘 OK] 동시에 2개: ① → 200 제출: 5문항 중 5문항을 맞혔습니다. ② → 200 막힘: 이미 제출한 응시입니다. → 접수 1개
H13 [막힘 OK] DB: 응시자2 응답 5개 (5개여야 함)

# H17 제출 뒤 이탈 기록
H17 [막힘 OK] 응시자1 제출 뒤 POST leave → 403, leave_count 0 그대로

# H16 역할 다시 정하기
H16 (준비) 무역할 사용자가 응시자로 정상 선택 → 200 이동 /;push
H16 [막힘 OK] 같은 사람이 출제자로 다시 선택 → 200 막힘: 역할은 이미 정했습니다. 바꿀 수 없습니다.
H16 [막힘 OK] 응시자1이 출제자로 선택 → 200 막힘: 역할은 이미 정했습니다. 바꿀 수 없습니다.
H16 [막힘 OK] DB: 역할 player, player

# H22 순위표·응시 목록에서 @ 찾기
H22 [막힘 OK] 외부인: 행 2개 중 @ 들어간 행 0개, HTML에 @example.test 없음
H22 [막힘 OK] 출제자(응시 목록 보임): 행 4개 중 @ 들어간 행 0개, HTML에 @example.test 없음

# H23 문항 본문·선택지에 스크립트 넣고 화면에 띄우기
H23 [막힘 OK] 글자로 보임: 본문 true, 선택지 true / alert 창 0번 / img[src=x] 요소 0개

끝: 뚫린 항목 0개
```
