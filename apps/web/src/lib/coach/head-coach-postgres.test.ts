import { it } from "vitest";
import { rehearseHeadCoach } from "../../../../../packages/db/integration-tests/head-coach-rehearsal";

const url = process.env.HEAD_COACH_REHEARSAL_URL;
const directory = process.env.HEAD_COACH_REHEARSAL_DIRECTORY;

it.skipIf(!url || !directory)("verifies the journal and rollback in a fresh, local PostgreSQL cluster", async () => {
  await rehearseHeadCoach(url!, directory!);
}, 120_000);
