import { z } from 'zod';
import { insertUserSchema, insertMoodSchema, insertGroupSchema, users, moods, groups } from './schema';

export const errorSchemas = {
  validation: z.object({
    message: z.string(),
    field: z.string().optional(),
  }),
  notFound: z.object({
    message: z.string(),
  }),
  unauthorized: z.object({
    message: z.string(),
  }),
  forbidden: z.object({
    message: z.string(),
  }),
  internal: z.object({
    message: z.string(),
  }),
};

export const api = {
  auth: {
    google: {
      method: 'POST' as const,
      path: '/api/auth/google',
      input: z.object({
        idToken: z.string(),
      }),
      responses: {
        200: z.object({
          accessToken: z.string(),
          refreshToken: z.string(),
          user: z.custom<typeof users.$inferSelect>(),
        }),
        400: errorSchemas.validation,
        401: errorSchemas.unauthorized,
      },
    },
    refresh: {
      method: 'POST' as const,
      path: '/api/auth/refresh',
      input: z.object({
        refreshToken: z.string(),
      }),
      responses: {
        200: z.object({
          accessToken: z.string(),
        }),
        401: errorSchemas.unauthorized,
      },
    },
    logout: {
      method: 'POST' as const,
      path: '/api/auth/logout',
      input: z.object({
        refreshToken: z.string(),
      }),
      responses: {
        200: z.object({ message: z.string() }),
      },
    },
    me: {
      method: 'GET' as const,
      path: '/api/auth/me',
      responses: {
        200: z.custom<typeof users.$inferSelect>(),
        401: errorSchemas.unauthorized,
      },
    }
  },
  moods: {
    create: {
      method: 'POST' as const,
      path: '/api/moods',
      input: z.object({
        score: z.number().min(1).max(5),
        comment: z.string().optional(),
      }),
      responses: {
        201: z.custom<typeof moods.$inferSelect>(),
        401: errorSchemas.unauthorized,
      },
    },
    list: {
      method: 'GET' as const,
      path: '/api/moods',
      responses: {
        200: z.array(z.custom<typeof moods.$inferSelect>()),
        401: errorSchemas.unauthorized,
      },
    },
  },
  groups: {
    create: {
      method: 'POST' as const,
      path: '/api/groups',
      input: z.object({
        name: z.string().min(1),
      }),
      responses: {
        201: z.custom<typeof groups.$inferSelect>(),
        401: errorSchemas.unauthorized,
        403: errorSchemas.forbidden,
      },
    },
    list: {
      method: 'GET' as const,
      path: '/api/groups',
      responses: {
        200: z.array(z.custom<typeof groups.$inferSelect>()),
        401: errorSchemas.unauthorized,
      },
    }
  }
};

export function buildUrl(path: string, params?: Record<string, string | number>): string {
  let url = path;
  if (params) {
    Object.entries(params).forEach(([key, value]) => {
      if (url.includes(`:${key}`)) {
        url = url.replace(`:${key}`, String(value));
      }
    });
  }
  return url;
}
