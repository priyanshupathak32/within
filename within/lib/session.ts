import { cookies } from "next/headers";
import { cookieName, findSession } from "./auth";

/** The signed-in user, for server-rendered pages. */
export const currentUser = async () => findSession((await cookies()).get(cookieName())?.value);
