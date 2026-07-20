import NextAuth from "next-auth";
import GitHub from "next-auth/providers/github";

/**
 * GitHub OAuth via Auth.js. Use the GitHub App's Client ID / Client Secret so
 * the resulting user-to-server token can call GET /user/installations and
 * scope dashboard data to repos covered by that App.
 */
export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [
    GitHub({
      clientId: process.env.AUTH_GITHUB_ID ?? "",
      clientSecret: process.env.AUTH_GITHUB_SECRET ?? "",
      authorization: {
        params: {
          // read:user is enough for /user/installations with a GitHub App
          // user-to-server token issued from the App's OAuth credentials.
          scope: "read:user user:email",
        },
      },
    }),
  ],
  pages: {
    signIn: "/login",
  },
  callbacks: {
    async jwt({ token, account }) {
      if (account?.access_token) {
        token.accessToken = account.access_token;
      }
      return token;
    },
    async session({ session, token }) {
      session.accessToken =
        typeof token.accessToken === "string" ? token.accessToken : undefined;
      return session;
    },
  },
  trustHost: true,
});
