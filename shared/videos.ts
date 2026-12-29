/** A video of the library, as the API returns it and the dashboard shows it. */
export type VideoFields = {
  name: string;
  durationSeconds: number | null;
  videoLink: string | null;
  /** The short loop shown while the main input is down. */
  failoverLink: string | null;
  note: string | null;
};

export type Video = VideoFields & { id: string; hidden: boolean };

/** Whether the video has everything a stream needs. */
export const isComplete = (video: Video) => !!(video.durationSeconds && video.videoLink && video.failoverLink);
