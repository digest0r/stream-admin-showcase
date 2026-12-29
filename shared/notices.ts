/**
 * Notices: what the Worker tells people (API errors, stream day reasons, run log lines) as a code with params.
 * The English text below is stored next to the code and used in the archived logs, in alerts and by the English
 * dashboard; other languages render the code from their own catalogue, typed against this one. A param may itself be
 * a notice, for reasons composed of a cause. Upstream texts (Hetzner, the media server, Google, exceptions) travel as
 * an untranslated `detail`.
 */
type Text = string | number;

type Catalog = typeof EN;
export type NoticeCode = keyof Catalog;
export type Param = Text | Notice;
export type Notice = { code: NoticeCode; params?: Record<string, Param> };

/** A catalogue entry's params, where any text may also be a nested notice. */
type ParamsOf<C extends NoticeCode> =
  Parameters<Catalog[C]> extends [infer P] ? { [K in keyof P]: P[K] | Notice } : never;

const EN = {
  // HTTP and configuration
  "http.too_large": () => "Request body is too large",
  "http.bad_json": () => "Invalid JSON body",
  "http.internal": () => "Internal error",
  "http.not_found": () => "Not found",
  "http.access_unconfigured": () => "Access is not configured",
  "http.auth_required": () => "Cloudflare Access authentication required",
  "auth.login_required": () => "Application login required",
  "auth.invalid_credentials": () => "Invalid email or password",
  "auth.forbidden": () => "You do not have permission to do that",
  "auth.invalid_password": () => "Password must be between 12 and 256 characters",
  "auth.invalid_user": () => "Invalid user account",
  "auth.setup_unavailable": () => "Password setup is no longer available. Reload the page to continue.",
  "auth.pending_promotion": () => "Set a password for this account before promoting it to admin",
  "auth.last_admin": () => "The last active admin cannot be disabled or demoted",
  "http.secret_not_string": () => "Secret must be a string",
  "http.invalid_date": () => "Invalid date",
  "http.invalid_month": () => "Invalid month",
  "http.invalid_override": () => "Invalid override",
  "http.drive_ids": () => "Drive IDs must be 10-200 letters, digits, - or _",
  "http.media_rejected": () => "The restream server did not accept the request",
  "http.today_has_run": () => "Today already has a server run; tear it down instead",
  "http.reset_has_run": () => "A server run is active; delete the server before starting the day over",
  "http.reset_not_ended": () => "Today is not decided yet or is still in progress",
  "http.auto_off": () => "Automatic mode is off; turn it on first",
  "http.already_decided": () => "Today is already decided",
  "http.no_sheet": () => "The playlist sheet ID and tab name are not set",
  "http.playlist_check_failed": () => "Could not read the playlist. Check the Google service account and sheet access.",
  "http.schedule_check_failed": () => "Could not read the built-in schedule.",
  "video.invalid_name": () => "Enter a video name between 1 and 250 characters.",
  "video.invalid_duration": () => "Enter a positive duration in whole seconds.",
  "video.invalid_link": () => "Enter a Google Drive link or ID for each file, or leave it empty.",
  "video.invalid_note": () => "Enter a plain-text note of up to 500 characters, or leave it empty.",
  "video.invalid_visibility": () => "Choose whether the video is hidden or visible.",
  "schedule.invalid_video": () => "Choose a visible video from the video library.",
  "config.unreadable": () => "Secrets cannot be decrypted: check MASTER_KEY",
  "config.missing": (p: { names: Text; secrets: Text }) => `Set in Settings first: ${p.names}`,
  "config.master_key": () => "MASTER_KEY is missing or invalid",
  "config.unknown_setting": (p: { key: Text }) => `Unknown setting ${p.key}`,
  "config.invalid_setting": (p: { key: Text; detail: Text }) => `${p.key}: ${p.detail}`,
  "config.unknown_secret": (p: { name: Text }) => `Unknown secret ${p.name}`,
  "config.invalid_secret": (p: { name: Text; detail: Text }) => `${p.name}: ${p.detail}`,
  "keys.locked": () => "Used or purged keys are read-only",
  "keys.unavailable": () => "This stream key is no longer available.",
  "hetzner.token_first": () => "Set the Hetzner API token first",
  "hetzner.error": (p: { detail: Text }) => `Hetzner: ${p.detail}`,

  // Messenger alerts. These messages never contain upstream response text.
  "alert.test": () => "Stream Admin: test alert. This destination can receive alerts.",
  "alert.unconfigured": () => "Save the destination credentials first.",
  "alert.delivery_failed": () => "The test alert could not be delivered. Check the credentials and destination.",
  "alert.schedule_failed": () => "Could not read the schedule. Check the selected schedule source in Setup.",
  "alert.create_failed": (p: { code: Text }) => `Could not create the restream server (${p.code}).`,
  "alert.day_failed": (p: { code: Text }) => `The automatic stream day failed (${p.code}). Check Today for details.`,
  "alert.step_failed": (p: { step: Text }) => `The automation step “${p.step}” failed. Check the run log.`,
  "alert.outputs_failed": (p: { count: Text }) => `${p.count} restream outputs could not be synced. Check the run log.`,
  "alert.watch_failed": () => "The automation could not verify playback status on the restream server.",
  "alert.teardown_failed": () => "Could not confirm deletion of the restream server. Check the run and Hetzner.",
  "alert.sweep_failed": (p: { reason: Text }) =>
    `Could not check for expired servers after two attempts (${p.reason}). Check Hetzner manually.`,
  "alert.sweep_delete_failed": (p: { id: Text; reason: Text }) =>
    `Could not confirm deletion of expired server ${p.id} (${p.reason}). Check Hetzner now.`,
  "alert.sweep_update_failed": (p: { id: Text }) =>
    `Hetzner accepted deletion of server ${p.id}, but updating the run failed. Check the run log.`,
  "alert.tick_failed": () => "The automation tick failed. Check the Worker logs.",

  // Server runs
  "run.not_found": () => "Run not found",
  "run.invalid_override": () => "Invalid server type or location",
  "run.no_locations": () => "Choose at least one location in Settings → Server",
  "run.provision_invalid": (p: { detail: Text }) => p.detail.toString(),
  "run.already_active": () => "A server run is already active. Tear it down first.",
  "run.created": (p: { user: Text; date: Text }) => `Run created by ${p.user} for ${p.date}`,
  "run.not_offered": () => "None of the chosen server types is offered in the chosen locations",
  "run.attempt_failed": (p: { type: Text; location: Text; detail: Text }) =>
    `${p.type} in ${p.location} failed: ${p.detail}`,
  "run.no_server": () => "Hetzner could not create a server for any chosen type and location",
  "run.server_created": (p: { id: Text; type: Text; location: Text }) =>
    `Server ${p.id} (${p.type}, ${p.location}) created; the media server is installing`,
  "run.create_unexpected": () => "Unexpected error while creating the server",
  "run.ready": () => "The restream server answers through the tunnel: ready",
  "run.no_token": () => "Hetzner API token is not available, so the server cannot be deleted",
  "run.still_running": (p: { id: Text; status: Text }) =>
    `Server ${p.id} still ${p.status} after delete; retry teardown`,
  "run.shutting_down": () => "The server is still shutting down; try again in a moment",
  "run.delete_unexpected": () => "Unexpected error while deleting the server",
  "run.deleted": (p: { reason: Text }) => `Server deleted (${p.reason})`,
  "teardown.manual": () => "manual teardown",
  "teardown.expired": () => "expired (hard stop)",
  "teardown.finished": () => "stream finished",

  // Restream
  "media.not_ready": (p: { state: Text }) => `The restream server is not ready (server: ${p.state})`,
  "media.no_password": () => "The media server password is not available",
  "restream.not_set_up": () => "Restream not set up yet",
  "restream.not_found": () => "Restream not found",
  "restream.found": (p: { key: Text }) => `Restream "${p.key}" found`,
  "restream.created": (p: { key: Text }) => `Restream "${p.key}" created`,
  "restream.failover_set": () => "Failover file set",
  "restream.playlist_requested": () => "Playlist download requested",
  "restream.output_failed": (p: { label: Text; detail: Text }) => `Output ${p.label} failed: ${p.detail}`,
  "restream.key_unreadable": (p: { network: Text; account: Text }) =>
    `Skipped ${p.network} key for ${p.account}: unreadable`,
  "restream.no_keys": (p: { date: Text }) => `No active stream keys for ${p.date}`,
  "restream.synced": (p: { added: Text; updated: Text; skipped: Text; removed: Text; failed: Text }) =>
    `Outputs synced: ${p.added} added, ${p.updated} updated, ${p.skipped} already live, ${p.removed} removed, ${p.failed} failed`,
  "restream.outputs_enabled": () => "All outputs enabled",
  "restream.outputs_disabled": () => "All outputs disabled",
  "restream.output_removed": (p: { label: Text }) => `Output ${p.label} removed from the server`,
  "restream.output_not_found": () => "That output is not on the server",
  "restream.output_has_key": () => "That output belongs to one of the day's keys: change the key instead",
  "restream.playlist_empty": () => "The playlist is empty",
  "restream.not_in_playlist": () => "That file is not in the playlist",
  "restream.play_refused": (p: { cause: Text }) => `Play refused: ${p.cause}`,
  "restream.nothing_playing": () => "The server accepted the play command, but nothing is playing yet",
  "restream.play_verified": () => "Playback verified",
  "restream.playing": () => "Playing",
  "restream.failover_disabled": (p: { count: Text }) => `${p.count} failover input(s) disabled`,
  "restream.removed": () => "Restream removed",
  "restream.gone": () => "Restream already gone",

  // Stream day and automation
  "day.no_row": (p: { label: Text }) => `no row for ${p.label}`,
  "day.no_scheduled_video": () => "No video is scheduled for this date.",
  "day.hidden_video": () => "The scheduled video is hidden. Choose a different video or unhide it in the library.",
  "day.incomplete_video": () =>
    "The scheduled video needs a duration, a video link and a failover link before it can stream.",
  "day.no_playlist": (p: { label: Text }) => `the row for ${p.label} has no video link`,
  "day.no_failover": () => "The failover link is missing; cannot start the stream",
  "day.bad_drive_id": () => "Cannot extract a Google Drive ID from the link",
  "day.late_decision": () => "Decision came after the start time; create the server by hand",
  "day.missed_start": (p: { cause: Text }) => `The server was not created before the start time. ${p.cause}`.trim(),
  "day.create_gave_up": (p: { max: Text; cause: Text }) =>
    `The server could not be created in ${p.max} attempts. ${p.cause}`.trim(),
  "day.not_created_yet": (p: { cause: Text }) => `Server not created yet: ${p.cause}`,
  "day.run_ended": (p: { outcome: Text }) => `The server run ended (${p.outcome}) before the stream finished`,
  "day.server_not_ready": (p: { step: Text; state: Text }) =>
    `The restream server was not ready for step ${p.step} (server: ${p.state})`,
  "day.play_gave_up": (p: { max: Text }) =>
    `The video did not start after ${p.max} attempts; the server stays up until its hard stop`,
  "day.skipped": () => "Skipped by an admin",
  "auto.hard_stop": (p: { id: Text }) => `Hard stop: server ${p.id} passed its expiry and was deleted`,
  "auto.day_started": (p: { date: Text; time: Text }) => `Automation: stream day ${p.date}, start ${p.time}`,
  "auto.video_finished": () => "The playlist video finished: starting the shutdown sequence",
  "auto.watch_missed": (p: { detail: Text }) => `Playback check got no answer, trying again: ${p.detail}`,
  "auto.watch_failing": (p: { count: Text; detail: Text }) =>
    `Playback checks are failing (${p.count} in a row): ${p.detail}`,
  "auto.watch_recovered": (p: { count: Text }) => `Playback checks work again after ${p.count} missed`,
  "auto.step": (p: { step: Text; text: Text }) => `Automation ${p.step}: ${p.text}`,
  "auto.keys_purged": (p: { count: Text }) => `${p.count} stream key(s) purged`,
  "auto.synced": (p: { added: Text; updated: Text; failed: Text }) =>
    `${p.added} added, ${p.updated} updated, ${p.failed} failed`,
  "auto.error": (p: { detail: Text }) => p.detail.toString(),
  "auto.play_unconfirmed": (p: { attempt: Text; max: Text; cause: Text }) =>
    `Play not confirmed (attempt ${p.attempt}/${p.max}): ${p.cause}`,
  "auto.archive_skipped": () => "Log archive skipped: no Shared Drive folder in Settings",
  "auto.archived": () => "Run events archived to Google Drive",
} satisfies Record<string, (params: never) => string>;

/** Whether `code` is in this version's catalogue: a stored notice may be older or newer than the reader. */
export const isNoticeCode = (code: string): code is NoticeCode => Object.hasOwn(EN, code);

export function notice<C extends NoticeCode>(
  code: C,
  ...params: Parameters<Catalog[C]> extends [] ? [] : [ParamsOf<C>]
): Notice {
  return params[0] ? { code, params: params[0] as Record<string, Param> } : { code };
}

/** The English text. */
export function noticeText(item: Notice): string {
  const params = Object.fromEntries(
    Object.entries(item.params ?? {}).map(([key, value]) => [
      key,
      typeof value === "object" ? noticeText(value) : value,
    ]),
  );

  return (EN[item.code] as (params: Record<string, Text>) => string)(params);
}
