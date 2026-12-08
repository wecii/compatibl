export const JOB_SCHEMA_VERSION = 1;
export const MATCH_SCHEMA_VERSION = 1;
/** Bump when scoring logic / default weights change; part of every match cache key. */
export const MATCH_CONFIG_VERSION = 2;
export const PROTOCOL_VERSION = 1;
export const NATIVE_HOST_NAME = 'com.jobmatch.local_host';
export const PROVIDER_IDS = ['claude', 'codex'] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];
