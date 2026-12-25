import "./load-env";
import { createServerSnapshot, pruneSnapshots } from "../lib/server/backup-service";
import { getPool } from "../lib/server/db";

const LABEL = "scheduled";

/** Saves a snapshot and keeps the newest ones. Meant for cron or Task Scheduler. */
async function run() {
  const keep = Number(process.env.BACKUP_KEEP || 14);
  if (!Number.isInteger(keep) || keep < 1) {
    throw new Error("BACKUP_KEEP must be a whole number of 1 or more.");
  }

  try {
    const snapshot = await createServerSnapshot(undefined, LABEL);
    console.log(`Saved ${snapshot.filename} (${snapshot.totalRecords} records, ${snapshot.formattedSize})`);

    for (const filename of await pruneSnapshots(LABEL, keep)) {
      console.log(`Deleted old backup ${filename}`);
    }
  } finally {
    await getPool().end();
  }
}

run().catch((error) => {
  console.error("Backup failed.", error);
  process.exit(1);
});
