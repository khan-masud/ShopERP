import "./load-env";
import mysql from "mysql2/promise";
import { buildDbConfig } from "../lib/server/db-config";

/** Connects with the same settings as the app. */
export async function connect(options: { multipleStatements?: boolean } = {}) {
  const connection = await mysql.createConnection({ ...buildDbConfig(process.env), ...options });
  await connection.query("SET time_zone = '+00:00'");
  return connection;
}
