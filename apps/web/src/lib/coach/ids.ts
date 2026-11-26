/** A run, a note or a proposal is named by its id; anything else is not one, and is never stored or trusted. */
export const isRunId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9-]{1,64}$/.test(value);
