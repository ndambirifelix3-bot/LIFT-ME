// The voice part of an in-app call (web browsers): WebRTC between the two phones.
//
// The two phones swap connection details ("offer", "answer", network candidates) on a private
// Supabase Realtime channel `call:<id>` that only the two people on the call can join.
// Audio then flows phone-to-phone, or through Cloudflare's relay when networks block a direct link.
//
// Steps: the callee answers and says "hello" → the caller sends an offer → the callee sends an answer.
import type { RealtimeChannel } from '@supabase/supabase-js';
import { callFunction, supabase } from '@/lib/supabase';

export type Signal =
  | { t: 'hello' }
  | { t: 'offer'; sdp: RTCSessionDescriptionInit }
  | { t: 'answer'; sdp: RTCSessionDescriptionInit }
  | { t: 'ice'; c: RTCIceCandidateInit }
  | { t: 'bye' };

export type MediaState = 'idle' | 'mic' | 'connecting' | 'connected' | 'reconnecting' | 'failed' | 'closed';

export function callsSupported(): boolean {
  return typeof globalThis.RTCPeerConnection !== 'undefined' && !!globalThis.navigator?.mediaDevices?.getUserMedia;
}

export class CallSession {
  private pc: RTCPeerConnection | null = null;
  private channel: RealtimeChannel | null = null;
  private mic: MediaStream | null = null;
  private audio: HTMLAudioElement | null = null;
  private pendingIce: RTCIceCandidateInit[] = [];
  private helloTimer: ReturnType<typeof setInterval> | null = null;
  private dropTimer: ReturnType<typeof setTimeout> | null = null;
  private stateTimer: ReturnType<typeof setInterval> | null = null;
  private connected = false;
  private iceServers: RTCIceServer[] | null = null;
  private gotOffer = false;
  private closed = false;

  constructor(
    private callId: string,
    private role: 'caller' | 'callee',
    private onState: (s: MediaState) => void,
    private onRemoteBye: () => void,
  ) {}

  /** Caller: right after starting the call (the microphone prompt shows while it rings). */
  async prepareCaller() {
    await this.getMic();
    this.onState('idle'); // microphone allowed: the screen shows "Ringing…"
    await this.join();
  }

  /** Callee: after tapping Answer. */
  async answer() {
    await this.getMic();
    await this.join();
    this.onState('connecting');
    // Say hello until the caller's offer arrives (the caller may still be joining the channel).
    this.send({ t: 'hello' });
    let tries = 0;
    this.helloTimer = setInterval(() => {
      if (this.gotOffer || ++tries > 15) return this.stopHello();
      this.send({ t: 'hello' });
    }, 2000);
  }

  setMuted(muted: boolean) {
    this.mic?.getAudioTracks().forEach((t) => (t.enabled = !muted));
  }

  /** Stop everything (tells the other phone too). */
  close(tellOther = true) {
    if (this.closed) return;
    this.closed = true;
    if (tellOther) this.send({ t: 'bye' });
    this.stopHello();
    if (this.dropTimer) clearTimeout(this.dropTimer);
    if (this.stateTimer) clearInterval(this.stateTimer);
    this.mic?.getTracks().forEach((t) => t.stop());
    this.pc?.close();
    if (this.audio) {
      this.audio.srcObject = null;
      this.audio.remove();
    }
    const ch = this.channel;
    // Give the "bye" a moment to leave before closing the channel.
    if (ch) setTimeout(() => supabase.removeChannel(ch), 500);
    this.onState('closed');
  }

  private stopHello() {
    if (this.helloTimer) clearInterval(this.helloTimer);
    this.helloTimer = null;
  }

  private async getMic() {
    this.onState('mic');
    this.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
    if (this.closed) this.mic.getTracks().forEach((t) => t.stop());
  }

  private async join() {
    await supabase.realtime.setAuth(); // private channel: send the user's login with the join
    const ready = new Promise<void>((resolve, reject) => {
      this.channel = supabase
        .channel(`call:${this.callId}`, { config: { private: true, broadcast: { self: false } } })
        .on('broadcast', { event: 'signal' }, ({ payload }) => {
          this.onSignal(payload as Signal).catch(() => this.fail());
        })
        .subscribe((status, err) => {
          if (status === 'SUBSCRIBED') resolve();
          else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') reject(err ?? new Error('call_channel_error'));
        });
    });
    await ready;
  }

  private send(s: Signal) {
    this.channel?.send({ type: 'broadcast', event: 'signal', payload: s });
  }

  private async servers(): Promise<RTCIceServer[]> {
    if (!this.iceServers) {
      const r = await callFunction<{ iceServers: RTCIceServer[] }>('call-ice', { call_id: this.callId });
      this.iceServers = r.iceServers;
    }
    return this.iceServers;
  }

  private async makePeer() {
    this.pc?.close();
    const pc = new RTCPeerConnection({ iceServers: await this.servers() });
    this.pc = pc;
    this.mic?.getTracks().forEach((t) => pc.addTrack(t, this.mic!));
    pc.onicecandidate = (e) => e.candidate && this.send({ t: 'ice', c: e.candidate.toJSON() });
    pc.ontrack = (e) => {
      if (!this.audio) {
        this.audio = document.createElement('audio');
        this.audio.autoplay = true;
        this.audio.setAttribute('playsinline', '');
        document.body.appendChild(this.audio);
      }
      this.audio.srcObject = e.streams[0] ?? new MediaStream([e.track]);
      this.audio.play().catch(() => undefined);
    };
    // Some Android browsers report "connected" late (or only on the ICE state), so watch both,
    // and check once a second as a backstop.
    const check = () => this.checkState(pc);
    pc.onconnectionstatechange = check;
    pc.oniceconnectionstatechange = check;
    if (this.stateTimer) clearInterval(this.stateTimer);
    this.stateTimer = setInterval(check, 1000);
    return pc;
  }

  private checkState(pc: RTCPeerConnection) {
    if (this.pc !== pc || this.closed) return;
    const ice = pc.iceConnectionState;
    const conn = pc.connectionState;
    const up = conn === 'connected' || ice === 'connected' || ice === 'completed';
    if (up) {
      if (this.dropTimer) clearTimeout(this.dropTimer);
      this.dropTimer = null;
      if (!this.connected) {
        this.connected = true;
        this.onState('connected');
      }
    } else if (conn === 'failed' || ice === 'failed') {
      this.fail();
    } else if (this.connected && (conn === 'disconnected' || ice === 'disconnected')) {
      // Usually a short network hiccup; give it 15 s to come back.
      this.connected = false;
      this.onState('reconnecting');
      if (this.dropTimer) clearTimeout(this.dropTimer);
      this.dropTimer = setTimeout(() => {
        const st = pc.iceConnectionState;
        if (!(pc.connectionState === 'connected' || st === 'connected' || st === 'completed')) this.fail();
      }, 15_000);
    }
  }

  private fail() {
    if (!this.closed) this.onState('failed');
  }

  private async addIce(c: RTCIceCandidateInit) {
    if (this.pc?.remoteDescription) await this.pc.addIceCandidate(c).catch(() => undefined);
    else this.pendingIce.push(c);
  }

  private async flushIce() {
    const list = this.pendingIce.splice(0);
    for (const c of list) await this.pc?.addIceCandidate(c).catch(() => undefined);
  }

  private async onSignal(s: Signal) {
    if (this.closed) return;
    if (s.t === 'bye') return this.onRemoteBye();
    if (s.t === 'ice') return this.addIce(s.c);

    if (this.role === 'caller') {
      if (s.t === 'hello') {
        // A repeated hello: re-send the same offer, never start a second connection.
        const cur = this.pc;
        if (cur && cur.connectionState !== 'failed' && cur.connectionState !== 'closed') {
          if (cur.signalingState === 'have-local-offer' && cur.localDescription) this.send({ t: 'offer', sdp: cur.localDescription.toJSON() });
          return;
        }
        this.onState('connecting');
        const pc = await this.makePeer();
        const offer = await pc.createOffer({ offerToReceiveAudio: true });
        await pc.setLocalDescription(offer);
        this.send({ t: 'offer', sdp: pc.localDescription!.toJSON() });
      } else if (s.t === 'answer' && this.pc?.signalingState === 'have-local-offer') {
        await this.pc.setRemoteDescription(s.sdp);
        await this.flushIce();
      }
    } else if (s.t === 'offer') {
      this.gotOffer = true;
      this.stopHello();
      // The same offer again (our answer got lost): answer again on the same connection.
      const cur = this.pc;
      if (cur && cur.remoteDescription?.sdp === s.sdp.sdp) {
        if (cur.localDescription) this.send({ t: 'answer', sdp: cur.localDescription.toJSON() });
        return;
      }
      const pc = await this.makePeer();
      await pc.setRemoteDescription(s.sdp);
      await this.flushIce();
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      this.send({ t: 'answer', sdp: pc.localDescription!.toJSON() });
    }
  }
}
