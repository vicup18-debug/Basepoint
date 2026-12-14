import { BadRequestException, type PipeTransform } from "@nestjs/common";
import type { ZodType, ZodTypeDef } from "zod";

/** Validates a request body or query against a zod schema; 400 with field errors otherwise. */
export class ZodPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T, ZodTypeDef, unknown>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      // Our schemas phrase shopper-facing messages as sentences ("Enter your full name.");
      // zod's own defaults aren't, so those fall back to a generic message.
      const custom = result.error.issues.find((issue) => issue.message.endsWith("."));
      throw new BadRequestException({
        message: custom?.message ?? "Invalid request",
        errors: result.error.flatten().fieldErrors,
      });
    }
    return result.data;
  }
}
