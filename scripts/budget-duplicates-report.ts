// Lists what the one_live_row_per_category migration would do to a database:
// the duplicate budget rows and categories it would keep and remove, the rows it
// would move to their category's section, and the groups it would stop on
// because the owner has to choose. Changes nothing:
// the query runs in a READ ONLY transaction, which Postgres itself enforces.
//
//   read -rs DIRECT_URL && export DIRECT_URL   # paste the URL; nothing echoes
//   pnpm report:budget-duplicates
//   unset DIRECT_URL
//
// Exits 1 when a group needs a decision, so "safe to merge" is exit 0.

import { readFileSync } from "node:fs";
import { Client } from "pg";

type Line = {
  action: "keep" | "remove" | "move" | "leave" | "YOU DECIDE";
  what: string;
  place: string;
  name: string;
  type: string | null;
  section: string | null;
  new_section: string | null;
  holds: string;
  created: string;
  account: string;
};

async function main() {
  const connectionString = process.env.DIRECT_URL;
  if (!connectionString) {
    throw new Error("Set DIRECT_URL to the database to report on.");
  }

  // Encrypted for anything but a local database. Supabase signs its own
  // certificate, so it is not checked against the public list: the same as
  // psql and Prisma do by default. An sslmode in the URL would overrule this.
  const url = new URL(connectionString);
  url.searchParams.delete("sslmode");
  const isLocal = ["localhost", "127.0.0.1"].includes(url.hostname);
  const client = new Client({
    connectionString: url.toString(),
    ssl: isLocal ? undefined : { rejectUnauthorized: false },
  });
  await client.connect();
  try {
    await client.query("BEGIN TRANSACTION READ ONLY");
    const { rows } = await client.query<Line>(
      readFileSync("prisma/reports/budget-duplicates.sql", "utf8"),
    );
    await client.query("ROLLBACK");

    if (rows.length === 0) {
      console.log("Nothing to clean up. The migration would change no rows.");
      return;
    }
    console.table(rows);

    const count = (action: Line["action"]) =>
      rows.filter((row) => row.action === action).length;
    const moves = rows.filter(
      (row) => row.new_section !== null && row.action !== "YOU DECIDE",
    ).length;
    console.log(
      `Would remove ${count("remove")}, keep ${count("keep")} of their duplicates, ` +
        `and move ${moves} from "section" to "new_section".`,
    );
    if (count("leave") > 0) {
      console.log(
        `${count("leave")} rows are left as they are: their category has switched ` +
          "between income and expense, and moving them would change that month's totals.",
      );
    }
    if (count("YOU DECIDE") === 0) {
      console.log("Nothing needs your decision: safe to merge.");
      return;
    }
    console.log(
      `${count("YOU DECIDE")} rows need your decision. The migration will stop ` +
        "and change nothing until each group has one filled row.",
    );
    process.exitCode = 1;
  } finally {
    await client.end();
  }
}

// The message only: a connection error object can carry the URL's parts.
main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Report failed");
  process.exitCode = 2;
});
