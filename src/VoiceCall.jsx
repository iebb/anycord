import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { HeadphoneOff, Headphones, Mic, MicOff, PhoneOff, Video, VideoOff } from 'lucide-react';
import { ConnectionState, Room, RoomEvent, Track, VideoPresets } from 'livekit-client';
import { Avatar, ErrorText, IconButton, Modal } from './ui.jsx';
import { defaultPreferences } from '../server/preferences.js';

const roomOptions = {
  adaptiveStream: true,
  dynacast: true,
  publishDefaults: {
    audioPreset: { maxBitrate: 64_000 },
    forceStereo: false,
    dtx: true,
    red: true,
    simulcast: true,
    videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360],
  },
};

const roomEvents = [
  RoomEvent.ConnectionStateChanged,
  RoomEvent.ParticipantConnected,
  RoomEvent.ParticipantDisconnected,
  RoomEvent.ParticipantNameChanged,
  RoomEvent.TrackSubscribed,
  RoomEvent.TrackUnsubscribed,
  RoomEvent.TrackMuted,
  RoomEvent.TrackUnmuted,
  RoomEvent.LocalTrackPublished,
  RoomEvent.LocalTrackUnpublished,
  RoomEvent.ActiveSpeakersChanged,
  RoomEvent.AudioPlaybackStatusChanged,
];

function snapshot(room) {
  return [room.localParticipant, ...room.remoteParticipants.values()].map((participant, index) => {
    const microphone = participant.getTrackPublication(Track.Source.Microphone);
    const camera = participant.getTrackPublication(Track.Source.Camera);
    return {
      id: participant.identity,
      name: participant.name || 'Participant',
      local: index === 0,
      speaking: participant.isSpeaking,
      microphoneOn: Boolean(microphone && !microphone.isMuted),
      cameraOn: Boolean(camera && !camera.isMuted),
      audio: index > 0 ? microphone?.audioTrack : undefined,
      video: camera && !camera.isMuted ? camera.videoTrack : undefined,
    };
  });
}

function Media({ track, label, video = false, muted = false }) {
  const ref = useRef(null);
  useEffect(() => {
    const element = ref.current;
    track.attach(element);
    return () => track.detach(element);
  }, [track]);

  return video ? <video ref={ref} autoPlay muted playsInline aria-label={label} /> :
    <audio ref={ref} autoPlay muted={muted} aria-label={label} />;
}

export default function VoiceCall({ api, call, visible, hide, leave, onSessionError }) {
  const currentRoom = useRef(null);
  const busy = useRef(false);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState(ConnectionState.Connecting);
  const [members, setMembers] = useState([]);
  const [canPublish, setCanPublish] = useState(false);
  const [canHear, setCanHear] = useState(true);
  const [deafened, setDeafened] = useState(call.deafened);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const self = members[0];
  const connected = status === ConnectionState.Connected;

  useEffect(() => {
    let active = true;
    const media = call.media || defaultPreferences;
    const room = new Room({
      ...roomOptions,
      ...(media.speaker && 'setSinkId' in HTMLMediaElement.prototype && { audioOutput: { deviceId: media.speaker } }),
      audioCaptureDefaults: {
        channelCount: { ideal: 1 }, echoCancellation: media.echoCancellation,
        noiseSuppression: media.noiseSuppression, autoGainControl: media.autoGainControl,
        ...(media.microphone && { deviceId: { ideal: media.microphone } }),
      },
      videoCaptureDefaults: {
        resolution: VideoPresets['h' + media.videoQuality].resolution,
        ...(media.camera ? { deviceId: { ideal: media.camera } } : { facingMode: 'user' }),
      },
    });
    currentRoom.current = room;
    const refresh = () => {
      if (!active) return;
      setStatus(room.state);
      setMembers(snapshot(room));
      setCanHear(room.canPlaybackAudio);
    };
    roomEvents.forEach(event => room.on(event, refresh));

    async function connect() {
      try {
        const grant = await api.joinCall(call.groupId, call.topicId);
        if (!active) return;
        setCanPublish(grant.canPublish);
        await room.connect(grant.url, grant.token);
        if (active) {
          refresh();
          if (call.microphone && !call.deafened && grant.canPublish) {
            try { await room.localParticipant.setMicrophoneEnabled(true); }
            catch { if (active) setError('Could not enable the microphone.'); }
          }
        }
        else await room.disconnect();
      } catch (problem) {
        if (!active) return;
        setStatus(ConnectionState.Disconnected);
        if (problem.status === 401) onSessionError();
        else setError(problem.status ? problem.message : 'Could not connect to the call.');
      }
    }

    void connect();
    return () => {
      active = false;
      currentRoom.current = null;
      roomEvents.forEach(event => room.off(event, refresh));
      void room.disconnect().catch(() => {});
    };
  }, [api, call, attempt, onSessionError]);

  async function update(operation, message) {
    const room = currentRoom.current;
    if (!room || busy.current) return;
    busy.current = true;
    setPending(true);
    setError('');
    try {
      await operation(room);
      if (currentRoom.current === room) {
        setMembers(snapshot(room));
        setCanHear(room.canPlaybackAudio);
      }
    } catch {
      if (currentRoom.current === room) setError(message);
    } finally {
      busy.current = false;
      if (currentRoom.current === room) setPending(false);
    }
  }

  function toggleDeafen() {
    void update(async room => {
      if (deafened) await room.startAudio();
      else if (self?.microphoneOn) await room.localParticipant.setMicrophoneEnabled(false);
      if (currentRoom.current === room) setDeafened(!deafened);
    }, deafened ? 'Could not enable incoming audio.' : 'Could not mute the microphone.');
  }
  const toggleMic = () => update(room => room.localParticipant.setMicrophoneEnabled(!self?.microphoneOn), 'Could not change microphone access.');
  const dock = document.getElementById('voice-controls');

  const stateLabel = connected ? (canPublish ? 'Connected' : 'Connected · Listen only') :
    status === ConnectionState.Disconnected ? 'Disconnected' :
      status === ConnectionState.Reconnecting ? 'Reconnecting…' : 'Connecting…';

  return <>
    {dock && createPortal(<>
      <IconButton label={self?.microphoneOn ? 'Mute call microphone' : 'Unmute call microphone'} className={self?.microphoneOn ? '' : 'voice-off'}
        disabled={!connected || !canPublish || pending || deafened} onClick={toggleMic}>{self?.microphoneOn ? <Mic /> : <MicOff />}</IconButton>
      <IconButton label={deafened ? 'Undeafen call' : 'Deafen call'} className={deafened ? 'voice-off' : ''}
        disabled={!connected || pending} onClick={toggleDeafen}>{deafened ? <HeadphoneOff /> : <Headphones />}</IconButton>
    </>, dock)}
    {members.filter(member => member.audio).map(member =>
      <Media key={member.id} track={member.audio} label={`Audio from ${member.name}`} muted={deafened} />)}
    {visible && <Modal title={`Call in ${call.regular ? '' : '#'}${call.topicName}`} wide close={hide}>
      <p className="call-state" role="status"><i className={connected ? 'connected' : ''} />{stateLabel}</p>
      <ErrorText>{error}</ErrorText>
      {!!members.length && <div className="call-grid" aria-label="Call participants">
        {members.map(member => <div className={`call-member${member.speaking ? ' speaking' : ''}`} key={member.id}>
          {member.video ? <Media track={member.video} label={`Video from ${member.name}`} video /> :
            <div className="call-avatar"><Avatar user={member} /></div>}
          <div className="call-name">
            <span>{member.name}{member.local ? ' (you)' : ''}</span>
            {!member.microphoneOn && <MicOff size={14} aria-label="Microphone muted" />}
          </div>
        </div>)}
      </div>}
      {connected && !canHear && !deafened && <button className="secondary" onClick={() => update(room => room.startAudio(), 'Could not enable audio playback.')}>Enable audio</button>}
      <div className="dialog-actions call-actions">
        {status === ConnectionState.Disconnected && <button className="secondary" disabled={pending} onClick={() => {
          setStatus(ConnectionState.Connecting); setMembers([]); setError(''); setAttempt(value => value + 1);
        }}>Reconnect</button>}
        {connected && <>
          {canPublish && <>
            <button className={self?.microphoneOn ? 'secondary' : 'secondary call-muted'}
              disabled={pending || deafened}
              onClick={toggleMic}>
              {self?.microphoneOn ? <Mic size={16} /> : <MicOff size={16} />}
              {self?.microphoneOn ? 'Mute microphone' : 'Turn on microphone'}
            </button>
            <button className="secondary" disabled={pending}
              onClick={() => update(room => room.localParticipant.setCameraEnabled(!self?.cameraOn), 'Could not change camera access.')}>
              {self?.cameraOn ? <Video size={16} /> : <VideoOff size={16} />}
              {self?.cameraOn ? 'Turn off camera' : 'Turn on camera'}
            </button>
          </>}
          <button className="secondary" disabled={pending} onClick={toggleDeafen}>
            {deafened ? <HeadphoneOff size={16} /> : <Headphones size={16} />}
            {deafened ? 'Undeafen' : 'Deafen'}
          </button>
        </>}
        <button className="danger" onClick={leave}><PhoneOff size={16} /> Leave call</button>
      </div>
    </Modal>}
  </>;
}
