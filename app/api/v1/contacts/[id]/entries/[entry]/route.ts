import { withUser } from "@/lib/db";
import { ApiError, pathId, route } from "@/lib/http";

export const DELETE = route(async (c) => {
  const id = pathId(c), entry = pathId(c, "entry");
  const { rowCount } = await withUser(c.at, (db) => db.query("delete from contact_entries where id = $1 and contact_id = $2", [entry, id]));
  if (!rowCount) throw new ApiError(404, "not_found", "That entry was already removed.");
  return null;
});
