/** What the app and the Garmin relay agree on. No imports: the relay is bundled and deployed on its own. */

/** The header that carries the relay's secret. */
export const RELAY_SECRET_HEADER = "x-relay-secret";
/** The ray id of Garmin's edge, which the relay gives back, since its own response carries the relay's. */
export const UPSTREAM_RAY_HEADER = "x-upstream-ray";
/** What the relay answers to a request without its secret, or when it has none. It is not a status Garmin gives, so that a refused secret is not read as a refused key. */
export const RELAY_DENIED_STATUS = 511;
/** What it answers when Garmin could not be reached from it. */
export const RELAY_UNREACHED_STATUS = 502;
export const GARMIN_HOST = "personal.connectapi.garmin.com";
/** The only paths it passes on: the token exchange and the reads the sync makes. */
export const RELAYED_PATHS: readonly RegExp[] = [
  /^\/personalapitoken-service\/personal-api\/personal-api-key\/token$/,
  /^\/activitylist-service\/activities\/search\/activities$/,
  /^\/activity-service\/activity\/\d+$/,
  /^\/activity-service\/activity\/\d+\/workouts$/,
];
