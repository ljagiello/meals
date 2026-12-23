// Signs a browser in as a sample adult of the local stack, without Google and without any login code in the app.
// Cookies belong to a host, not to a port, so this small server on 127.0.0.1 can set them for the app on port 3000.
//   node scripts/sign-in.ts            then open http://127.0.0.1:3999/?as=sample.1
import { createServer } from "node:http";
import { signIn } from "../tests/support/local.ts";

const APP = "http://127.0.0.1:3000";
createServer(async (request, response) => {
  const { pathname, searchParams } = new URL(request.url ?? "/", APP);
  // Browsers also ask for an icon. That must not sign anybody in: a second link would cancel the first.
  if (pathname !== "/") return response.writeHead(404).end();
  const as = searchParams.get("as") ?? "sample.1";
  const [household, adult] = as.split(".");
  try {
    const { cookies } = await signIn(household, adult === "2" ? 2 : 1);
    response.writeHead(302, {
      location: APP,
      "set-cookie": cookies.map(
        ({ name, value }) => `${name}=${value}; Path=/; SameSite=Lax`,
      ),
    });
    response.end();
  } catch (error) {
    response.writeHead(500, { "content-type": "text/plain" });
    response.end(error instanceof Error ? error.message : "Could not sign in");
  }
}).listen(3999, "127.0.0.1", () =>
  console.log(`Sign in: http://127.0.0.1:3999/?as=sample.1 (or sample.2)`),
);
