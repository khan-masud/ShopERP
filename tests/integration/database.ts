import type { Connection, RowDataPacket } from "mysql2/promise";

/** Only for a database whose name ends in "_test". The connection must allow multiple statements. */
export async function dropAllTables(connection: Connection) {
  const [[{ name }]] = await connection.query<RowDataPacket[]>("SELECT DATABASE() AS name");
  if (!String(name).endsWith("_test")) {
    throw new Error("Refusing to delete the tables of a database that is not for tests.");
  }

  const [tables] = await connection.query<RowDataPacket[]>("SHOW TABLES");
  if (tables.length === 0) return;
  const names = tables.map((row) => `\`${Object.values(row)[0]}\``).join(", ");
  await connection.query(`SET FOREIGN_KEY_CHECKS = 0; DROP TABLE ${names}; SET FOREIGN_KEY_CHECKS = 1`);
}
