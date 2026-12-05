/** Privacy policy versions (users.policy). Safe for client code; the server side is lib/policy.ts. */
export type Policy = 1 | 2;
/** The version the site shows now. New cards are saved under it. */
export const CURRENT_POLICY: Policy = 2;
