/**
 * Resolves which GitHub App installations the bearer token's user can access,
 * then intersects with our APP_ID so dashboard data stays scoped to repos this
 * Intentry installation covers.
 */
export async function resolveAccessibleInstallationIds(
  accessToken: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<bigint[]> {
  const appId = env.APP_ID ? Number.parseInt(env.APP_ID, 10) : undefined;
  const ids: bigint[] = [];
  let page = 1;

  for (;;) {
    const url = new URL("https://api.github.com/user/installations");
    url.searchParams.set("per_page", "100");
    url.searchParams.set("page", String(page));

    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "intentry-api",
      },
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(
        `GitHub /user/installations failed (${response.status}): ${body}`,
      );
    }

    const payload = (await response.json()) as {
      total_count: number;
      installations: Array<{ id: number; app_id: number }>;
    };

    for (const installation of payload.installations) {
      if (
        appId === undefined ||
        Number.isNaN(appId) ||
        installation.app_id === appId
      ) {
        ids.push(BigInt(installation.id));
      }
    }

    if (page * 100 >= payload.total_count) {
      break;
    }
    page += 1;
  }

  return ids;
}

export function bearerTokenFromRequest(
  authorization: string | undefined,
): string | null {
  if (!authorization) {
    return null;
  }
  const match = /^Bearer\s+(\S+)/i.exec(authorization);
  return match?.[1] ?? null;
}
