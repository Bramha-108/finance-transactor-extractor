import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { jwt, organization, bearer } from "better-auth/plugins";
import { prisma } from "./db.js";

/**
 * Central Better Auth instance.
 *
 * - email/password auth (passwords hashed by Better Auth's scrypt-based hasher)
 * - `bearer` plugin so the frontend (Auth.js) can forward a bearer token to the
 *   API instead of relying on cookies cross-origin
 * - `jwt` plugin issues short-lived signed JWTs (verified by our middleware)
 *   backed by a 7-day session as required by the spec
 * - `organization` plugin gives us multi-tenant teams: every user gets a
 *   personal organization on sign-up, and all transaction data is scoped to
 *   `session.activeOrganizationId`, never just `userId` alone.
 */
export const auth = betterAuth({
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  secret: process.env.BETTER_AUTH_SECRET ?? "dev-secret-change-me",
  baseURL: process.env.BETTER_AUTH_URL ?? "http://localhost:4000",

  advanced: {
    disableOriginCheck: true,
  },

  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    autoSignIn: true,
  },

  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 days, per spec
    updateAge: 60 * 60 * 24, // refresh the rolling expiry once a day of activity
  },

  trustedOrigins: (process.env.TRUSTED_ORIGINS ?? "http://localhost:3000").split(","),

  plugins: [
    bearer(),
    jwt({
      jwt: {
        expirationTime: "15m", // short-lived access token; session cookie/bearer covers the 7d window
      },
    }),
    organization({
      // Every new user automatically gets their own organization so that
      // "personal" data is still tenant-scoped from day one, and they can
      // later invite teammates into the same org for shared visibility.
      allowUserToCreateOrganization: true,
      organizationLimit: 5,
      creatorRole: "owner",
    }),
  ],

  databaseHooks: {
    user: {
      create: {
        after: async (user) => {
          // Provision a default personal organization for data isolation
          // immediately on sign-up, and make this user its owner.
          const org = await prisma.organization.create({
            data: {
              name: `${user.name || user.email}'s Workspace`,
              slug: `${user.id}-workspace`,
            },
          });
          await prisma.member.create({
            data: { organizationId: org.id, userId: user.id, role: "owner" },
          });
        },
      },
    },
  },
});

export type Auth = typeof auth;
