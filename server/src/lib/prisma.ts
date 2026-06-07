import { PrismaClient } from '@prisma/client';
import { sanitizeActivityEventData } from '../services/workflow.js';

const prisma = new PrismaClient().$extends({
  query: {
    activityEvent: {
      create({ args, query }: any) {
        if (args?.data) {
          args.data = {
            ...args.data,
            data: sanitizeActivityEventData(args.data.data ?? null),
          };
        }
        return query(args);
      },
      createMany({ args, query }: any) {
        const rows = Array.isArray(args?.data) ? args.data : args?.data ? [args.data] : [];
        args.data = rows.map((row: any) => ({
          ...row,
          data: sanitizeActivityEventData(row.data ?? null),
        }));
        return query(args);
      },
    },
  },
}) as any;

export { prisma };
