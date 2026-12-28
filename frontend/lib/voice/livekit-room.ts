"use client";

import { Room, RoomEvent, Track, type Participant, type TrackPublication } from "livekit-client";
import type { MediaRoom } from "./controller";

/** No provider REST/BYOL credentials belong here. Only a short-lived scoped room token. */
export function createLiveKitRoom(audioContainer: HTMLElement): MediaRoom {
  const room = new Room({
    adaptiveStream: false,
    dynacast: false,
    // Vaani's deployed server returned 404 for LiveKit's v1 RTC path.
    // Use its supported legacy dual-peer-connection signaling directly.
    singlePeerConnection: false,
    reconnectPolicy: { nextRetryDelayInMs: ({ retryCount }) => retryCount < 4 ? Math.min(1000 * 2 ** retryCount, 8000) : null },
  });
  const audioElements = new Set<HTMLMediaElement>();
  let microphoneRequested = false;
  const attached = (track: Track) => {
    if (track.kind !== Track.Kind.Audio) return;
    const element = track.attach();
    element.setAttribute("aria-label", "Disclosed AI voice audio");
    audioContainer.appendChild(element); audioElements.add(element);
  };
  const detached = (track: Track) => {
    track.detach().forEach(element => { element.remove(); audioElements.delete(element); });
  };
  room.on(RoomEvent.TrackSubscribed, attached);
  room.on(RoomEvent.TrackUnsubscribed, detached);
  return {
    connect: (url, token) => room.connect(url, token, { autoSubscribe: true }),
    disconnect: async () => {
      try { await room.disconnect(true); }
      finally {
        room.removeAllListeners();
        audioElements.forEach(element => { element.pause(); element.srcObject = null; element.remove(); });
        audioElements.clear();
      }
    },
    // LiveKit requests microphone permission only when enabled; camera/screen never requested.
    microphone: async enabled => {
      microphoneRequested = enabled;
      const publication = await room.localParticipant.setMicrophoneEnabled(enabled);
      if (enabled) {
        const track = publication?.audioTrack?.mediaStreamTrack;
        if (!publication || !track || track.readyState !== "live" || !track.enabled || publication.isMuted || publication.isUpstreamPaused) {
          const error = new Error("A live microphone publication is unavailable.");
          error.name = "MicrophonePublicationError";
          throw error;
        }
      }
    },
    startAudio: () => room.startAudio(),
    subscribe: listener => {
      const connected = () => listener("connected");
      const reconnecting = () => listener("reconnecting");
      const disconnected = () => listener("disconnected");
      const playback = () => { if (!room.canPlaybackAudio) listener("playback-blocked"); };
      const quality = (value: string, participant: { isLocal: boolean }) => { if (participant.isLocal) listener("quality", value); };
      const syncRemote = () => {
        const audible = room.canPlaybackAudio && room.activeSpeakers.some(p =>
          !p.isLocal && [...p.audioTrackPublications.values()].some(track => track.isSubscribed && !track.isMuted)
        );
        listener("remote-activity", audible ? "speaking" : "quiet");
      };
      const activeSpeakers = (participants: Participant[]) => {
        syncRemote();
        if (microphoneRequested && participants.includes(room.localParticipant)) listener("microphone-activity");
      };
      const microphoneLost = (publication: TrackPublication, participant: Participant) => {
        if (!microphoneRequested || participant !== room.localParticipant || publication.source !== Track.Source.Microphone) return;
        microphoneRequested = false;
        listener("microphone-lost");
      };
      room.on(RoomEvent.Connected, connected).on(RoomEvent.Reconnected, connected)
        .on(RoomEvent.Reconnecting, reconnecting).on(RoomEvent.Disconnected, disconnected)
        .on(RoomEvent.AudioPlaybackStatusChanged, playback).on(RoomEvent.ConnectionQualityChanged, quality)
        .on(RoomEvent.ActiveSpeakersChanged, activeSpeakers)
        .on(RoomEvent.TrackSubscribed, syncRemote).on(RoomEvent.TrackUnsubscribed, syncRemote)
        .on(RoomEvent.TrackMuted, syncRemote).on(RoomEvent.TrackUnmuted, syncRemote)
        .on(RoomEvent.TrackMuted, microphoneLost).on(RoomEvent.LocalTrackUnpublished, microphoneLost);
      return () => {
        room.off(RoomEvent.Connected, connected).off(RoomEvent.Reconnected, connected)
          .off(RoomEvent.Reconnecting, reconnecting).off(RoomEvent.Disconnected, disconnected)
          .off(RoomEvent.AudioPlaybackStatusChanged, playback).off(RoomEvent.ConnectionQualityChanged, quality)
          .off(RoomEvent.ActiveSpeakersChanged, activeSpeakers)
        .off(RoomEvent.TrackSubscribed, syncRemote).off(RoomEvent.TrackUnsubscribed, syncRemote)
        .off(RoomEvent.TrackMuted, syncRemote).off(RoomEvent.TrackUnmuted, syncRemote)
          .off(RoomEvent.TrackMuted, microphoneLost).off(RoomEvent.LocalTrackUnpublished, microphoneLost);
      };
    },
  };
}
