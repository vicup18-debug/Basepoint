import { cookies } from "next/headers";
import { createStoreApi } from "./api";

/**
 * For server components and layouts: forwards the shopper's sign-in cookie to the API,
 * so pages render as the signed-in shopper. Import only from server code.
 */
export const serverApi = createStoreApi(async (): Promise<HeadersInit> => {
  const jar = await cookies();
  const session = jar.get("sidi_session");
  return session ? { cookie: `sidi_session=${session.value}` } : {};
});
