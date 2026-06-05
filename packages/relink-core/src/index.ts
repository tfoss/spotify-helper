/**
 * @spotify-helper/relink-core
 *
 * Pure, client-agnostic logic for relinking grayed-out and local Spotify tracks
 * to playable equivalents. Shared by the `tools/relink` CLI and the web app —
 * the only thing each side provides is a client satisfying {@link RelinkReadClient}
 * / {@link RelinkWriteClient}.
 */

export * from './types';
export * from './detect';
export * from './match';
export * from './relink';
export * from './apply';
export * from './report';
