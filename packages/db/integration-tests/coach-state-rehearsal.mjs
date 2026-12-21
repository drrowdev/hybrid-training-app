// Run only on a freshly initialized disposable local cluster:
// node integration-tests/coach-state-rehearsal.mjs <port>
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import postgres from "postgres";

const port = Number(process.argv[2]);
assert(Number.isInteger(port) && port > 1024 && port <= 65535);
const db = postgres({ host: "127.0.0.1", port, database: "postgres", user: "postgres", max: 2, onnotice: () => {} });
const sql = (path) => readFileSync(new URL(`../${path}.sql`, import.meta.url), "utf8");
const user = randomUUID(), run = randomUUID(), proposal = randomUUID();
const active = { roadmap: { revisions: [{ id: "r2" }] }, assumptions: ["held"] };
const prefix = [{ id: "r1", facts: { measured: 4 }, warnings: ["kept"] }];
const state = async () => (await db`SELECT updated_at::text AS version, intake, roadmap, revision_archive FROM coach_state WHERE user_id = ${user}`)[0];
// Pass the timestamp as text so postgres-js doesn't round it to JS milliseconds.
const service = (query) => db.begin(async (tx) => {
  await tx`SET LOCAL ROLE service_role`;
  return query(tx);
});
const finish = (version, cost = 1) => service((tx) => tx`SELECT coach_finish_note(${run}, ${user}, '{}', ${cost}, ${tx.json(active)}, ${tx.json(prefix)}, ${version}::text::timestamptz) AS ok`);
const change = (version, undo = false, intake = {}) => service((tx) => tx`SELECT coach_keep_change(${user}, ${version}::text::timestamptz, ${tx.json(intake)}, null, null, ${proposal}, ${undo}, null) AS ok`);
const replace = (version, archive) => service((tx) => tx`SELECT coach_replace_plan(${user}, ${version}::text::timestamptz, NULL, ${tx.json(active)}, ${tx.json(archive)})::text AS version`);
const legacy = (id) => service((tx) => tx`SELECT coach_finish_note(${id}, ${user}, '{}', 0, '{"legacy":true}')`);
const rollback = () => db.begin((tx) => tx.unsafe(sql("rollbacks/0178_coach_state_transactions.down")));
try {
  await db.begin(async (tx) => {
    // Refuse any populated cluster. No migrations, roles or tables are removed on startup.
    assert.equal((await tx`SELECT count(*)::int AS n FROM pg_class WHERE relnamespace = 'public'::regnamespace`)[0].n, 0);
    await tx.unsafe(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
      CREATE ROLE coach_migrator NOSUPERUSER;
      GRANT USAGE, CREATE ON SCHEMA public TO coach_migrator;
      CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT current_setting('test.uid')::uuid $$;
      GRANT USAGE ON SCHEMA auth TO authenticated, coach_migrator;
      GRANT REFERENCES ON auth.users TO coach_migrator;
      SET LOCAL ROLE coach_migrator;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO service_role;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated;`);
    for (const tag of ["0171_coach_memory", "0175_coach_state", "0178_coach_state_transactions", "0179_coach_reviews"]) await tx.unsafe(sql(`drizzle/${tag}`));
    await tx`RESET ROLE`;
    await tx`INSERT INTO auth.users VALUES (${user})`;
    await tx`INSERT INTO coach_state(user_id) VALUES (${user})`;
    await tx`INSERT INTO coach_runs(id, user_id, kind, for_day) VALUES (${run}, ${user}, 'week_note', '2026-12-01')`;
    await tx`INSERT INTO coach_proposals(id, user_id, digest, basis, items) VALUES (${proposal}, ${user}, repeat('a',64), 'basis', '[]')`;
  });
  await service((tx) => tx`INSERT INTO coach_reviews(user_id, status, checkpoint) VALUES (${user}, 'queued', '{}')`);
  await db.begin(async (tx) => {
    await tx`SET LOCAL ROLE authenticated`;
    await tx`SELECT set_config('test.uid', ${randomUUID()}, true)`;
    assert.equal((await tx`SELECT status FROM coach_reviews`).length, 0);
    await tx`SELECT set_config('test.uid', ${user}, true)`;
    assert.equal((await tx`SELECT status FROM coach_reviews`)[0].status, "queued");
    assert.equal((await tx`SELECT has_column_privilege('coach_reviews','checkpoint','SELECT') AS allowed`)[0].allowed, false);
    assert.equal((await tx`SELECT has_table_privilege('coach_reviews','UPDATE') AS allowed`)[0].allowed, false);
  });
  const claim = () => service((tx) => tx`UPDATE coach_reviews SET status = 'running' WHERE user_id = ${user} AND status = 'queued' RETURNING id`);
  assert.equal((await Promise.all([claim(), claim()])).flat().length, 1);
  const dropReviews = () => db.begin((tx) => tx.unsafe(sql("rollbacks/0179_coach_reviews.down")));
  await assert.rejects(dropReviews(), { code: "P0001" });
  await service((tx) => tx`DELETE FROM coach_reviews WHERE user_id = ${user}`);
  await dropReviews();
  const grants = await db`SELECT proname, has_function_privilege('authenticated', oid, 'EXECUTE') AS athlete,
    has_function_privilege('anon', oid, 'EXECUTE') AS anon, has_function_privilege('service_role', oid, 'EXECUTE') AS server
    FROM pg_proc WHERE proname IN ('coach_finish_note','coach_keep_change','coach_replace_plan')`;
  assert.equal(grants.length, 4);
  for (const grant of grants) assert(grant.server && !grant.athlete && !grant.anon);

  const oldRun = randomUUID();
  await db`INSERT INTO coach_runs(id, user_id, kind, for_day) VALUES (${oldRun}, ${user}, 'week_note', '2026-11-30')`;
  await legacy(oldRun);
  assert.deepEqual((await state()).roadmap, { legacy: true });
  const before = await state();
  // Hold an intervening edit open until the other connection is actually waiting on it.
  let waiting;
  await db.begin(async (tx) => {
    await tx`UPDATE coach_state SET intake = '{"other":true}', updated_at = ${before.version} WHERE user_id = ${user}`;
    waiting = finish(before.version);
    const deadline = Date.now() + 5000;
    while (!(await tx`SELECT EXISTS (SELECT 1 FROM pg_locks WHERE NOT granted AND pid <> pg_backend_pid()) AS blocked`)[0].blocked) {
      assert(Date.now() < deadline, "note never waited for the edit");
      await tx`SELECT pg_sleep(0.01)`;
    }
  });
  assert.equal((await waiting)[0].ok, false);
  assert.equal((await change(before.version))[0].ok, false);
  const edited = await state();
  assert.deepEqual(edited.intake, { other: true });
  assert.equal((await db`SELECT status FROM coach_runs WHERE id = ${run}`)[0].status, "running");
  await assert.rejects(finish(edited.version, -1), { code: "23514" });
  assert.deepEqual(await state(), edited);
  assert((await finish(edited.version))[0].ok);
  const noted = await state();
  const lateRun = randomUUID();
  await db`INSERT INTO coach_runs(id, user_id, kind, for_day) VALUES (${lateRun}, ${user}, 'week_note', '2026-12-02')`;
  await assert.rejects(legacy(lateRun), { code: "55000" });
  assert.equal((await db`SELECT status FROM coach_runs WHERE id = ${lateRun}`)[0].status, "running");
  await assert.rejects(service((tx) => tx`UPDATE coach_state SET intake = '{}', roadmap = '{}' WHERE user_id = ${user}`), { code: "55000" });
  assert.deepEqual(await state(), noted);
  await assert.rejects(change(noted.version, false, []), { code: "23514" });
  assert.equal((await db`SELECT status FROM coach_proposals`)[0].status, "pending");
  const results = await Promise.all([change(noted.version), change(noted.version)]);
  assert.equal(results.filter(([row]) => row.ok).length, 1);
  const approved = await state();
  assert.deepEqual(approved.revision_archive, prefix);
  assert.equal((await change(approved.version))[0].ok, false);
  assert.equal((await change(noted.version, true))[0].ok, false);
  await assert.rejects(change(approved.version, true, []), { code: "23514" });
  assert.equal((await db`SELECT * FROM coach_memory`).length, 0);
  assert((await change(approved.version, true))[0].ok);
  assert.equal((await change((await state()).version, true))[0].ok, false);
  assert.equal((await db`SELECT * FROM coach_memory WHERE topic = 'coach-undone'`).length, 1);

  const erased = new Error("Roll back test erasure");
  await assert.rejects(db.begin(async (tx) => {
    await tx`SET LOCAL ROLE authenticated`;
    await tx`SELECT set_config('test.uid', ${randomUUID()}, true)`;
    assert.equal((await tx`SELECT revision_archive FROM coach_state`).length, 0);
    await tx`SELECT set_config('test.uid', ${user}, true)`;
    assert.deepEqual((await tx`SELECT revision_archive FROM coach_state`)[0].revision_archive, prefix);
    await tx`DELETE FROM coach_state`;
    assert.equal((await tx`SELECT * FROM coach_state`).length, 0);
    throw erased;
  }), (error) => error === erased);
  await service((tx) => tx`UPDATE coach_state SET shared = true WHERE user_id = ${user}`);
  assert.equal((await replace(noted.version, []))[0].version, null);
  const [large] = await replace((await state()).version, ["x".repeat(4194305)]);
  assert.equal(large.version, (await state()).version);
  await assert.rejects(rollback(), /Cannot restore 0175/);
  assert.equal((await state()).revision_archive[0].length, 4194305);
  await replace(large.version, prefix);
  await rollback();
  const restored = (await db`SELECT roadmap FROM coach_state`)[0].roadmap;
  assert.deepEqual(restored, { ...active, roadmap: { revisions: [...prefix, ...active.roadmap.revisions] } });
  assert.equal((await db`SELECT pronargs FROM pg_proc WHERE proname = 'coach_finish_note'`)[0].pronargs, 5);
  await legacy(lateRun);
  assert.deepEqual((await db`SELECT roadmap FROM coach_state WHERE user_id = ${user}`)[0].roadmap, { legacy: true });
  console.log("Coach state: legacy compatibility, concurrent writes, rollback, history, owner access and erasure passed.");
} finally {
  await db.end();
}
