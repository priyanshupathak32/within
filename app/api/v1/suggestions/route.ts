import { withUser } from "@/lib/db";
import { route } from "@/lib/http";

/** The category last used for each note, newest first, for guessing the next one. */
export const GET = route(async (c) =>
  withUser(c.user.id, async (db) => ({
    notes: (
      await db.query(
        `select lower(t.note) as note, (array_agg(t.category_id order by t.spent_on desc, t.created_at desc))[1] as "categoryId"
           from transactions t join categories c on c.id = t.category_id and c.archived_at is null
          where t.note <> '' group by lower(t.note) order by max(t.spent_on) desc limit 500`,
      )
    ).rows,
  })),
);
