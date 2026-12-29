import { withUser } from "@/lib/db";
import { ApiError, pathId, route } from "@/lib/http";

export const DELETE = route(async (c) => {
  const id = pathId(c);
  const { rowCount } = await withUser(c.at, (db) => db.query("delete from settlements where id = $1", [id]));
  if (!rowCount) throw new ApiError(404, "not_found", "That was already undone.");
  return null;
});
