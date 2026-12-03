import { z } from 'zod';
import { badRequest } from './errors.ts';

export function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data ?? {});
  if (!r.success) {
    const first = r.error.issues[0];
    const field = first?.path.join('.');
    throw badRequest(first ? `${field ? `${field}: ` : ''}${first.message}` : 'Invalid request.', 'validation_error', r.error.issues);
  }
  return r.data;
}

export { z };
