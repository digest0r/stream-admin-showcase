/** The media server's REST API as the Worker's adapter reads it and the local simulator serves it. */

export type MediaFile = { fileId: string; name: string };

export type MediaOutput = {
  id: string;
  url: string;
  label: string | null;
  previewUrl: string | null;
  enabled: boolean;
};

export type MediaRestream = {
  id: string;
  key: string;
  /** The looped file shown while the main input is down. */
  failover: { id: string; fileId: string; enabled: boolean } | null;
  playlist: MediaFile[];
  playing: MediaFile | null;
  outputs: MediaOutput[];
};
