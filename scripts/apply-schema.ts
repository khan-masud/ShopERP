import { connect } from "./db-connection";
import { migrateDatabase } from "../lib/server/schema/migrate";

async function run() {
  const connection = await connect({ multipleStatements: true });

  try {
    await migrateDatabase(connection, console.log);
    console.log("Database is up to date.");
  } finally {
    await connection.end();
  }
}

run().catch((error) => {
  console.error("Failed to update the database.", error);
  process.exit(1);
});
