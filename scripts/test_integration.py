"""Run Go integration/race tests against disposable PostgreSQL; never accepts a DSN."""
import argparse
import json
import os
from pathlib import Path
import secrets
import shutil
import signal
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
SUITES = [
    ("TASKFLOW_TEST_DATABASE_URL", 12, 17),
    ("TASKFLOW_SESSION_TEST_DATABASE_URL", 13, 17),
    ("TASKFLOW_TASK_TEST_DATABASE_URL", 14, 17),
    ("TASKFLOW_PAGINATION_TEST_DATABASE_URL", 15, 17),
    ("TASKFLOW_PROJECT_TEST_DATABASE_URL", 16, 17),
    ("TASKFLOW_API_TEST_DATABASE_URL", 17, 28),
    ("TASKFLOW_SHARING_TEST_DATABASE_URL", 20, 17),
    ("TASKFLOW_RELIABILITY_TEST_DATABASE_URL", 21, 17),
    ("TASKFLOW_TODAY_TEST_DATABASE_URL", 29, 17),
    ("TASKFLOW_RECURRENCE_TEST_DATABASE_URL", 31, 17),
    ("TASKFLOW_SCHEDULER_TEST_DATABASE_URL", 32, 17),
    ("TASKFLOW_DISCORD_TEST_DATABASE_URL", 33, 28),
    ("TASKFLOW_NOTIFICATION_TEST_DATABASE_URL", 34, 28),
    ("TASKFLOW_FLOW_TEST_DATABASE_URL", 35, 28),
    ("TASKFLOW_BROWSER_TEST_DATABASE_URL", 37, 28),
    ("TASKFLOW_CACHE_INVALIDATION_TEST_DATABASE_URL", 40, 17),
    ("TASKFLOW_BROWSER_SESSION_TEST_DATABASE_URL", 45, 17),
    ("TASKFLOW_ACCOUNT_TEST_DATABASE_URL", 47, 17),
    ("TASKFLOW_WORKSPACE_TEST_DATABASE_URL", 48, 28),
    ("TASKFLOW_CHANNEL_TEST_DATABASE_URL", 49, 28),
]


def run(args, *, env=None, capture=False, input=None, timeout=180):
    # Errors deliberately omit command arguments: migrate receives a temporary DSN.
    result = subprocess.run(args, cwd=ROOT, env=env, text=True, input=input,
                            stdout=subprocess.PIPE if capture else None,
                            stderr=subprocess.PIPE if capture else None, timeout=timeout)
    if result.returncode:
        raise RuntimeError(f"{args[0]} failed (exit {result.returncode}); credentials omitted")
    return result.stdout.strip() if capture else ""


def round_tests(number, output, browser=False):
    marker = secrets.token_hex(16)
    name = "taskflow-tests-" + marker
    password = secrets.token_hex(24)
    env = {k: v for k, v in os.environ.items()
           if not k.startswith("PG") and not k.startswith("TASKFLOW_") and k != "DATABASE_URL"}
    env["TASKFLOW_INTEGRATION_RUN_ID"] = marker
    if browser:
        env["TASKFLOW_BROWSER_E2E"] = "1"
    # --rm and finally provide cleanup for success, test failure and interruption.
    try:
        run(["docker", "run", "--rm", "-d", "--name", name,
             "--label", "taskflow.test-run=" + marker,
             "-e", "POSTGRES_USER=taskflow", "-e", "POSTGRES_PASSWORD=" + password,
             "-p", "127.0.0.1::5432", "postgres:17"], capture=True)
        for _ in range(120):
            ready = subprocess.run(["docker", "exec", name, "pg_isready", "-h", "127.0.0.1", "-U", "taskflow"],
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=5)
            if ready.returncode == 0:
                break
            time.sleep(.25)
        else:
            raise RuntimeError("isolated PostgreSQL startup timeout")
        details = json.loads(run(["docker", "inspect", name], capture=True))[0]
        port = details["NetworkSettings"]["Ports"]["5432/tcp"][0]["HostPort"]
        for key, lesson, version in SUITES:
            db = f"taskflow_lesson{lesson}_test"
            run(["docker", "exec", name, "createdb", "-U", "taskflow", db], capture=True)
            url = f"postgres://taskflow:{password}@127.0.0.1:{port}/{db}?sslmode=disable"
            run(["migrate", "-path", "migrations", "-database", url, "goto", str(9 if lesson in (29, 35) else 10 if lesson == 31 else 12 if lesson == 34 else 13 if lesson == 45 else 14 if lesson == 47 else version)], capture=True, env=env)
            def sql(query):
                return run(["docker", "exec", "-i", name, "psql", "-X", "-U", "taskflow", "-d", db,
                            "-At", "-v", "ON_ERROR_STOP=1"], capture=True, input=query)
            if lesson == 48:
                for target in (17, 18, 19, 20, 19, 20, 22, 20, 22, 23, 22, 23, 24, 23, 24):
                    run(["migrate", "-path", "migrations", "-database", url, "goto", str(target)], capture=True, env=env)
                    if target in (23, 24):
                        present = sql("SELECT count(*) FROM information_schema.columns "
                                      "WHERE table_schema='public' AND table_name='workspace_tasks' "
                                      "AND column_name IN ('estimate_min','scheduled_date','scheduled_start_min','scheduled_duration_min');")
                        if present != ("4" if target == 24 else "0"):
                            raise RuntimeError(f"unexpected timeboxing columns at migration {target}")
                    if target in (22, 23):
                        present = sql("SELECT count(*) FROM information_schema.columns "
                                      "WHERE table_schema='public' AND table_name='workspace_tasks' AND column_name='priority';")
                        if present != ("1" if target == 23 else "0"):
                            raise RuntimeError(f"unexpected priority column at migration {target}")
                for target in (25, 24, 25):
                    run(["migrate", "-path", "migrations", "-database", url, "goto", str(target)], capture=True, env=env)
                    present = sql("SELECT count(*) FROM information_schema.columns "
                                  "WHERE table_schema='public' AND table_name='user_prefs' AND "
                                  "(column_name='prefs_version' OR (column_name='prefs' AND data_type='jsonb' AND is_nullable='NO'));")
                    if present != ("2" if target == 25 else "0"):
                        raise RuntimeError(f"unexpected preference columns at migration {target}")
                for target in (26, 25, 26, 27, 26, 27, 28, 27, 28):
                    run(["migrate", "-path", "migrations", "-database", url, "goto", str(target)], capture=True, env=env)
            if lesson in (29, 35):
                # Upgrade a nonempty v9 database, not just a clean current-schema installation.
                sql("""
                    INSERT INTO users(id,email,password_hash) VALUES
                      ('00000000-0000-4000-8000-000000000090','upgrade@example.com','fixture-only');
                    INSERT INTO projects(id,owner_id,name) VALUES
                      ('00000000-0000-4000-8000-000000000091','00000000-0000-4000-8000-000000000090','Preserved project');
                    INSERT INTO tasks(id,title,priority,owner_id,project_id) VALUES
                      ('upgrade-task','Preserved task',2,'00000000-0000-4000-8000-000000000090','00000000-0000-4000-8000-000000000091');
                    INSERT INTO sessions(id,user_id,token_hash,expires_at) VALUES
                      ('00000000-0000-4000-8000-000000000092','00000000-0000-4000-8000-000000000090',decode(repeat('ab',32),'hex'),now()+interval '1 day');
                """)
                snapshot_query = """SELECT json_build_object(
                    'users',(SELECT json_agg(u ORDER BY id) FROM (SELECT id,email,password_hash,created_at FROM users) u),
                    'projects',(SELECT json_agg(p ORDER BY id) FROM projects p),
                    'sessions',(SELECT json_agg(s ORDER BY id) FROM (SELECT id,user_id,token_hash,created_at,expires_at,revoked_at FROM sessions) s),
                    'tasks',(SELECT json_agg(t ORDER BY id) FROM
                      (SELECT id,title,description,completed,priority,created_at,due_date,version,owner_id,project_id FROM tasks) t));"""
                before = sql(snapshot_query)
                run(["migrate", "-path", "migrations", "-database", url, "goto", str(version)], capture=True, env=env)
                if before != sql(snapshot_query):
                    raise RuntimeError("v9 upgrade changed existing business data")
                if sql("SELECT count(*) FROM tasks WHERE plan_date IS NOT NULL;") != "0":
                    raise RuntimeError("v9 upgrade unexpectedly assigned historical plans")
                print("PASS: v9 -> current schema preserves task/project/user/session data", flush=True)
            if lesson == 31:
                sql("""
                    INSERT INTO users(id,email,password_hash) VALUES
                      ('00000000-0000-4000-8000-000000000090','upgrade31@example.com','fixture-only');
                    INSERT INTO tasks(id,title,priority,owner_id,plan_date) VALUES
                      ('upgrade-planned','Preserved planned task',2,'00000000-0000-4000-8000-000000000090','2026-11-04');
                """)
                before = sql("SELECT row_to_json(t) FROM tasks t WHERE id='upgrade-planned';")
                run(["migrate", "-path", "migrations", "-database", url, "goto", str(version)], capture=True, env=env)
                after = sql("SELECT (to_jsonb(t)-'recurrence_id')::text FROM tasks t WHERE id='upgrade-planned';")
                if json.loads(before) != json.loads(after):
                    raise RuntimeError("v10 upgrade changed planned task")
                if sql("SELECT count(*) FROM tasks WHERE recurrence_id IS NOT NULL;") != "0":
                    raise RuntimeError("v10 upgrade assigned recurrence sources")
                sql("DELETE FROM tasks WHERE id='upgrade-planned'; DELETE FROM users WHERE email='upgrade31@example.com';")
                print("PASS: v10 -> current preserves planned task and leaves recurrence source null", flush=True)
            if lesson == 34:
                sql("""
                    INSERT INTO users(id,email,password_hash) VALUES
                      ('00000000-0000-4000-8000-000000000090','upgrade34@example.com','fixture-only');
                    INSERT INTO recurrence_rules(id,owner_id,title,priority,anchor_date,interval_days,next_run_date) VALUES
                      ('00000000-0000-4000-8000-000000000091','00000000-0000-4000-8000-000000000090','Preserved rule',2,'2026-11-05',3,'2026-11-05');
                    INSERT INTO discord_bindings(owner_id,guild_id,channel_id,channel_name,discord_user_id,bound_at) VALUES
                      ('00000000-0000-4000-8000-000000000090','111','222','test','333',now());
                """)
                before = sql("""SELECT jsonb_build_object(
                    'rule',(SELECT to_jsonb(r) FROM recurrence_rules r WHERE id='00000000-0000-4000-8000-000000000091'),
                    'binding',(SELECT to_jsonb(b) FROM discord_bindings b WHERE owner_id='00000000-0000-4000-8000-000000000090'));""")
                run(["migrate", "-path", "migrations", "-database", url, "goto", str(version)], capture=True, env=env)
                after = sql("""SELECT jsonb_build_object(
                    'rule',(SELECT to_jsonb(r)-'reminder_enabled' FROM recurrence_rules r WHERE id='00000000-0000-4000-8000-000000000091'),
                    'binding',(SELECT to_jsonb(b) FROM discord_bindings b WHERE owner_id='00000000-0000-4000-8000-000000000090'));""")
                expected = json.loads(before)
                expected["binding"]["enabled"] = True
                if expected != json.loads(after) or sql("SELECT count(*) FROM recurrence_rules WHERE reminder_enabled;") != "0":
                    raise RuntimeError("v12 upgrade changed existing rule or binding")
                if sql("SELECT count(*) FROM notification_outbox;") != "0":
                    raise RuntimeError("v12 upgrade generated notifications")
                sql("DELETE FROM discord_bindings WHERE owner_id='00000000-0000-4000-8000-000000000090'; DELETE FROM recurrence_rules WHERE id='00000000-0000-4000-8000-000000000091'; DELETE FROM users WHERE id='00000000-0000-4000-8000-000000000090';")
                print("PASS: v12 -> current preserves binding and recurrence; reminders default off", flush=True)
            if lesson == 45:
                sql("""
                    INSERT INTO users(id,email,password_hash) VALUES
                      ('00000000-0000-4000-8000-000000000045','upgrade45@example.com','fixture-only');
                    INSERT INTO sessions(id,user_id,token_hash,expires_at) VALUES
                      ('00000000-0000-4000-8000-000000000046','00000000-0000-4000-8000-000000000045',decode(repeat('ab',32),'hex'),now()+interval '1 day');
                """)
                snapshot = "SELECT row_to_json(s)::text FROM sessions s WHERE id='00000000-0000-4000-8000-000000000046';"
                before = json.loads(sql(snapshot))
                run(["migrate", "-path", "migrations", "-database", url, "goto", str(version)], capture=True, env=env)
                after = json.loads(sql(snapshot))
                if after.pop("credential_kind") != "bearer" or after.pop("csrf_secret") is not None or before != after:
                    raise RuntimeError("v13 upgrade changed legacy session data or credential kind")
                print("PASS: v13 -> current preserves the legacy session, defaulting to bearer without CSRF", flush=True)
            if lesson == 47:
                sql("""
                    INSERT INTO users(id,email,password_hash) VALUES
                      ('00000000-0000-4000-8000-000000000047','upgrade47@example.com','fixture-only');
                    INSERT INTO sessions(id,user_id,token_hash,expires_at) VALUES
                      ('00000000-0000-4000-8000-000000000048','00000000-0000-4000-8000-000000000047',decode(repeat('ac',32),'hex'),now()+interval '1 day');
                """)
                before_user = json.loads(sql("SELECT to_jsonb(u) FROM users u WHERE email='upgrade47@example.com';"))
                before_sessions = sql("SELECT jsonb_agg(to_jsonb(s) ORDER BY id) FROM sessions s;")
                run(["migrate", "-path", "migrations", "-database", url, "goto", "16"], capture=True, env=env)
                sql("""INSERT INTO email_tokens(token_hash,user_id,purpose,expires_at)
                    VALUES(decode(repeat('ed',32),'hex'),'00000000-0000-4000-8000-000000000047','verify_email',now()+interval '1 day');
                    INSERT INTO email_outbox(id,token_hash,recipient,link,expires_at)
                    VALUES('00000000-0000-4000-8000-000000000049',decode(repeat('ed',32),'hex'),'upgrade47@example.com','fixture-only',now()+interval '1 day');""")
                token_before = json.loads(sql("SELECT to_jsonb(t) FROM email_tokens t;"))
                outbox_before = sql("SELECT to_jsonb(o) FROM email_outbox o;")
                run(["migrate", "-path", "migrations", "-database", url, "goto", str(version)], capture=True, env=env)
                token_after = json.loads(sql("SELECT to_jsonb(t) FROM email_tokens t;"))
                if token_after.pop("credentials_version") is not None or token_after != token_before or outbox_before != sql("SELECT to_jsonb(o) FROM email_outbox o;"):
                    raise RuntimeError("v16 upgrade changed verification token/outbox data")
                print("PASS: v16 -> current preserves pending verification tokens and delivery materials", flush=True)
                after_user = json.loads(sql("SELECT to_jsonb(u) FROM users u WHERE email='upgrade47@example.com';"))
                if after_user.pop("email_verified_at") is not None or after_user.pop("credentials_version") != 0 or before_user != after_user or before_sessions != sql("SELECT jsonb_agg(to_jsonb(s) ORDER BY id) FROM sessions s;"):
                    raise RuntimeError("v14 upgrade changed existing user/session data")
                print("PASS: v14 -> current preserves users/sessions; credential version is zero and email remains unverified", flush=True)
            if sql("SELECT version::text || ':' || dirty::text FROM schema_migrations;") != f"{version}:false":
                raise RuntimeError("migration did not reach a clean expected version")
            sql("CREATE TABLE taskflow_test_lease(run_id text NOT NULL); "
                f"INSERT INTO taskflow_test_lease VALUES ('{marker}');")
            env[key] = url
        print(f"Round {number}: {len(SUITES)} fresh migrated databases; running race/coverage tests", flush=True)
        profile = output / f"coverage-{number}.out"
        run(["go", "test", "-race", "-shuffle=on", "-count=1", "-timeout=120s", "-covermode=atomic",
             "-coverpkg=./internal/...", "-coverprofile=" + str(profile), "./internal/...", "./cmd/...", "./test/..."], env=env, timeout=300)
        report = run(["go", "tool", "cover", "-func=" + str(profile)], capture=True)
        (output / f"coverage-{number}.txt").write_text(report + "\n")
        print(report.splitlines()[-1], flush=True)
    finally:
        # Only the unique container name generated by this invocation is removed.
        subprocess.run(["docker", "rm", "-f", name], stdout=subprocess.DEVNULL,
                       stderr=subprocess.DEVNULL, timeout=30)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repeat", type=int, default=3, help="fresh database rounds (default: 3)")
    parser.add_argument("--browser-e2e", action="store_true", help="also run the isolated browser-to-stubbed-Discord flow")
    args = parser.parse_args()
    if not 1 <= args.repeat <= 20:
        parser.error("--repeat must be between 1 and 20")
    for tool in ("docker", "go", "migrate"):
        if not shutil.which(tool):
            parser.error(f"missing required tool: {tool}")
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))
    context_endpoint = run(
        ["docker", "context", "inspect", "--format", '{{.Endpoints.docker.Host}}'], capture=True)
    # Docker gives DOCKER_CONTEXT precedence over DOCKER_HOST.
    endpoint = context_endpoint if os.environ.get("DOCKER_CONTEXT") else (
        os.environ.get("DOCKER_HOST") or context_endpoint)
    if not endpoint.startswith("unix://"):
        parser.error("requires a local Docker Unix socket; remote Docker endpoints are refused")
    output = ROOT / "artifacts" / "lesson21" / secrets.token_hex(8)
    output.mkdir(parents=True, exist_ok=True)
    for number in range(1, args.repeat + 1):
        round_tests(number, output, args.browser_e2e)
    print(f"All {args.repeat} isolated rounds passed. Coverage: {output.relative_to(ROOT)}/")


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, subprocess.TimeoutExpired) as error:
        # TimeoutExpired contains command arguments; never print it verbatim.
        print(str(error) if isinstance(error, RuntimeError) else "test command timed out", file=sys.stderr)
        sys.exit(1)
