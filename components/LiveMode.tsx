import React, { useEffect, useRef, useState } from 'react';
import { LiveServerMessage } from '@google/genai';
import { connectLive } from '../services/api';
import { createPcmBlob, decodeAudioData, base64ToBytes } from '../services/audio';

interface AudioSegment {
  buffer: AudioBuffer;
  startTime: number; // Relative to session start (0)
  duration: number;
}

interface TranscriptItem {
  role: 'user' | 'model';
  text: string;
}

const LiveMode: React.FC = () => {
  const [isConnected, setIsConnected] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [status, setStatus] = useState('Initialize Session');
  
  // Audio Controls
  const [micVolume, setMicVolume] = useState(0); // Input visualization
  const [playbackVolume, setPlaybackVolume] = useState(0.8); // Output Gain
  const [isLive, setIsLive] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [totalDuration, setTotalDuration] = useState(0);
  
  // Transcript State
  const [transcript, setTranscript] = useState<TranscriptItem[]>([]);
  const [showTranscript, setShowTranscript] = useState(true);
  const transcriptEndRef = useRef<HTMLDivElement>(null);
  
  const audioContextRef = useRef<AudioContext | null>(null);
  const inputContextRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const sessionRef = useRef<Promise<any> | null>(null);
  const sourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  
  // Playback Refs
  const nextScheduleTimeRef = useRef<number>(0); // AudioContext time for next chunk (Live)
  const audioHistoryRef = useRef<AudioSegment[]>([]);
  const isScrubbingRef = useRef(false);
  const startTimeRef = useRef<number>(0); // AudioContext time when session started

  // Recording Refs
  const recordingDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);

  // Helper to safely close contexts
  const safelyCloseContext = async (ctx: AudioContext | null, name: string) => {
    if (ctx) {
      try {
        if (ctx.state !== 'closed') {
          await ctx.close();
        }
      } catch (e) {
        // Ignore errors if already closed or invalid state during teardown
        console.warn(`Error closing ${name} context:`, e);
      }
    }
  };

  const cleanup = () => {
    // Stop recorder if active
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
    recordingDestRef.current = null;
    mediaRecorderRef.current = null;

    // Capture and nullify refs immediately to prevent race conditions
    const inputCtx = inputContextRef.current;
    const outputCtx = audioContextRef.current;
    const currentSession = sessionRef.current;

    inputContextRef.current = null;
    audioContextRef.current = null;
    gainNodeRef.current = null;
    sessionRef.current = null;
    audioHistoryRef.current = [];
    nextScheduleTimeRef.current = 0;
    setCurrentTime(0);
    setTotalDuration(0);
    setIsLive(true);
    setTranscript([]);

    // Safely close input context
    safelyCloseContext(inputCtx, 'input');

    // Safely close output context
    safelyCloseContext(outputCtx, 'output');

    // Cleanup sources
    stopAllSources();

    // Close session
    if (currentSession) {
        currentSession.then(s => {
            try { s.close(); } catch (e) {}
        }).catch(() => {});
    }
    
    setIsConnected(false);
    setMicVolume(0);
  };

  const stopAllSources = () => {
      sourcesRef.current.forEach(s => {
          try { s.stop(); s.onended = null; } catch (e) {}
      });
      sourcesRef.current.clear();
  };

  // Play audio segment at a specific context time
  const playSegment = (ctx: AudioContext, segment: AudioSegment, when: number, offset: number = 0) => {
      if (ctx.state === 'closed') return;
      
      const source = ctx.createBufferSource();
      source.buffer = segment.buffer;
      
      if (gainNodeRef.current) {
          source.connect(gainNodeRef.current);
      } else {
          source.connect(ctx.destination);
      }
      
      // Also connect to recorder
      if (recordingDestRef.current) {
          source.connect(recordingDestRef.current);
      }

      source.addEventListener('ended', () => sourcesRef.current.delete(source));
      source.start(when, offset);
      sourcesRef.current.add(source);
  };

  const startSession = async () => {
    // Ensure clean state before starting
    cleanup();

    try {
      setStatus('Establishing Uplink...');
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          throw new Error("Audio input is not supported.");
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      setStatus('Connecting to Core...');
      
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      inputContextRef.current = new AudioContextClass({ sampleRate: 16000 });
      audioContextRef.current = new AudioContextClass({ sampleRate: 24000 });
      startTimeRef.current = audioContextRef.current.currentTime;
      nextScheduleTimeRef.current = startTimeRef.current;

      // Setup Volume Control
      const gainNode = audioContextRef.current.createGain();
      gainNode.gain.value = playbackVolume;
      gainNode.connect(audioContextRef.current.destination);
      gainNodeRef.current = gainNode;

      // --- Setup Recording Mix ---
      const dest = audioContextRef.current.createMediaStreamDestination();
      recordingDestRef.current = dest;

      // Add Microphone to Recording Mix
      const micSourceForRecord = audioContextRef.current.createMediaStreamSource(stream);
      micSourceForRecord.connect(dest);
      // ---------------------------

      const source = inputContextRef.current.createMediaStreamSource(stream);
      const processor = inputContextRef.current.createScriptProcessor(4096, 1, 1);
      
      processor.onaudioprocess = (e) => {
        const inputData = e.inputBuffer.getChannelData(0);
        let sum = 0;
        for(let i = 0; i < inputData.length; i++) sum += Math.abs(inputData[i]);
        setMicVolume(Math.min(100, (sum / inputData.length) * 5000));
        const pcmBlob = createPcmBlob(inputData);
        
        sessionRef.current?.then(session => {
            try { session.sendRealtimeInput({ media: pcmBlob }); } catch(e) {}
        });
      };

      source.connect(processor);
      processor.connect(inputContextRef.current.destination);

      sessionRef.current = connectLive(
        () => {
          setIsConnected(true);
          setStatus('Live Connection Active');
        },
        async (msg: LiveServerMessage) => {
          // --- Handle Audio ---
          const audioData = msg.serverContent?.modelTurn?.parts?.[0]?.inlineData?.data;
          
          if (audioData && audioContextRef.current && audioContextRef.current.state !== 'closed') {
             const ctx = audioContextRef.current;
             try {
                // Decode audio data
                const buffer = await decodeAudioData(base64ToBytes(audioData), ctx);
                if (ctx.state === 'closed') return;

                // 1. Add to History
                const segmentDuration = buffer.duration;
                // Determine logic start time in session timeline
                // If history is empty, start at 0. Else, starts at end of last segment.
                const lastSegment = audioHistoryRef.current[audioHistoryRef.current.length - 1];
                const segmentStart = lastSegment ? (lastSegment.startTime + lastSegment.duration) : 0;
                
                const segment: AudioSegment = {
                    buffer,
                    startTime: segmentStart,
                    duration: segmentDuration
                };
                audioHistoryRef.current.push(segment);
                setTotalDuration(d => d + segmentDuration);

                // 2. Play if Live
                if (isLive && !isScrubbingRef.current) {
                    const now = ctx.currentTime;
                    // Schedule slightly in future if we fell behind, or at next slot
                    nextScheduleTimeRef.current = Math.max(nextScheduleTimeRef.current, now);
                    
                    playSegment(ctx, segment, nextScheduleTimeRef.current);
                    
                    nextScheduleTimeRef.current += segmentDuration;
                }

             } catch (e) {
                 // Ignore decoding errors
             }
          }
          if (msg.serverContent?.interrupted) {
             if (isLive) {
                 stopAllSources();
                 nextScheduleTimeRef.current = audioContextRef.current?.currentTime || 0;
             }
          }

          // --- Handle Transcription ---
          const content = msg.serverContent;
          if (content) {
             if (content.outputTranscription?.text) {
                 const text = content.outputTranscription.text;
                 setTranscript(prev => {
                     const last = prev[prev.length - 1];
                     if (last && last.role === 'model') {
                         return [...prev.slice(0, -1), { ...last, text: last.text + text }];
                     }
                     return [...prev, { role: 'model', text }];
                 });
             }
             if (content.inputTranscription?.text) {
                 const text = content.inputTranscription.text;
                 setTranscript(prev => {
                     const last = prev[prev.length - 1];
                     if (last && last.role === 'user') {
                         return [...prev.slice(0, -1), { ...last, text: last.text + text }];
                     }
                     return [...prev, { role: 'user', text }];
                 });
             }
          }
        },
        () => { setIsConnected(false); setStatus('Disconnected'); cleanup(); },
        (e) => { console.error(e); setStatus('Connection Failed'); setIsConnected(false); cleanup(); }
      );
    } catch (e: any) {
      console.error(e);
      setStatus(e.message || 'Error connecting');
      cleanup();
    }
  };

  // Timeline Update Loop
  useEffect(() => {
      let raf: number;
      const updateTime = () => {
          if (isConnected && audioContextRef.current && !isScrubbingRef.current) {
              const ctx = audioContextRef.current;
              if (isLive) {
                  setCurrentTime(totalDuration); 
              } else {
                  // If not live, user controls seek manually via UI
              }
          }
          raf = requestAnimationFrame(updateTime);
      };
      raf = requestAnimationFrame(updateTime);
      return () => cancelAnimationFrame(raf);
  }, [isConnected, isLive, totalDuration]);

  // Auto-scroll transcript
  useEffect(() => {
      if (showTranscript) {
          transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      }
  }, [transcript, showTranscript]);

  // Volume Control
  useEffect(() => {
      if (gainNodeRef.current) {
          gainNodeRef.current.gain.setTargetAtTime(playbackVolume, audioContextRef.current!.currentTime, 0.1);
      }
  }, [playbackVolume]);

  const toggleRecording = () => {
    if (isRecording) {
        mediaRecorderRef.current?.stop();
        setIsRecording(false);
    } else {
        if (!recordingDestRef.current) return;
        recordedChunksRef.current = [];
        try {
            const recorder = new MediaRecorder(recordingDestRef.current.stream);
            recorder.ondataavailable = (e) => {
                if (e.data.size > 0) recordedChunksRef.current.push(e.data);
            };
            recorder.onstop = () => {
                if (recordedChunksRef.current.length === 0) return;
                const blob = new Blob(recordedChunksRef.current, { type: 'audio/webm' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `gemini-live-session-${new Date().toISOString()}.webm`;
                a.click();
                window.URL.revokeObjectURL(url);
            };
            recorder.start();
            setIsRecording(true);
        } catch (e) {
            console.error("Failed to start recorder", e);
        }
    }
  };

  const handleSeek = (newTime: number) => {
      if (!audioContextRef.current) return;
      setCurrentTime(newTime);
      setIsLive(false);
      stopAllSources();
      
      const ctx = audioContextRef.current;
      const now = ctx.currentTime;
      let scheduleTime = now;

      audioHistoryRef.current.forEach(seg => {
          const segEnd = seg.startTime + seg.duration;
          if (segEnd > newTime) {
              const offset = Math.max(0, newTime - seg.startTime);
              playSegment(ctx, seg, scheduleTime, offset);
              scheduleTime += (seg.duration - offset);
              newTime = segEnd; 
          }
      });
  };

  const handleGoLive = () => {
      setIsLive(true);
      setCurrentTime(totalDuration);
      stopAllSources();
      nextScheduleTimeRef.current = audioContextRef.current?.currentTime || 0;
  };

  const stopSession = () => { cleanup(); setStatus('Session Terminated'); };
  useEffect(() => { return () => cleanup(); }, []);

  const formatTime = (s: number) => {
      const mins = Math.floor(s / 60);
      const secs = Math.floor(s % 60);
      return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  return (
    <div className="flex flex-col items-center justify-center h-full w-full relative overflow-hidden">
      
      {/* Background Pulse */}
      {isConnected && (
         <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
             <div className="w-[600px] h-[600px] bg-blue-500/10 rounded-full animate-pulse blur-[100px]" style={{ transform: `scale(${1 + micVolume/200})` }}></div>
             <div className="absolute w-[400px] h-[400px] bg-purple-500/10 rounded-full animate-pulse-slow blur-[80px]"></div>
         </div>
      )}

      {/* Floating Transcript Panel */}
      {isConnected && showTranscript && (
          <div className="absolute top-20 right-6 z-20 w-80 max-h-[50vh] flex flex-col bg-black/40 backdrop-blur-xl border border-white/10 rounded-2xl shadow-2xl animate-fade-in-up">
              <div className="p-3 border-b border-white/5 flex justify-between items-center">
                  <span className="text-[10px] uppercase font-bold text-gray-400 tracking-wider">Live Transcript</span>
                  <div className="flex gap-1">
                      <div className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse"></div>
                      <span className="text-[9px] text-red-400 font-mono">REC</span>
                  </div>
              </div>
              <div className="flex-1 overflow-y-auto p-4 space-y-3 custom-scrollbar">
                  {transcript.length === 0 && (
                      <p className="text-center text-xs text-gray-500 italic py-4">Waiting for speech...</p>
                  )}
                  {transcript.map((item, idx) => (
                      <div key={idx} className={`flex flex-col ${item.role === 'user' ? 'items-end' : 'items-start'}`}>
                          <div className={`max-w-[85%] rounded-xl px-3 py-2 text-xs leading-relaxed ${
                              item.role === 'user' 
                              ? 'bg-blue-600/20 text-blue-100 border border-blue-500/20 rounded-tr-sm' 
                              : 'bg-white/10 text-gray-200 border border-white/5 rounded-tl-sm'
                          }`}>
                              {item.text}
                          </div>
                          <span className="text-[8px] text-gray-500 mt-1 uppercase tracking-wide px-1">
                              {item.role === 'user' ? 'You' : 'Gemini'}
                          </span>
                      </div>
                  ))}
                  <div ref={transcriptEndRef} />
              </div>
          </div>
      )}

      {/* Main Core Visualizer */}
      <div className="relative z-10 mb-10 scale-125 transition-all duration-500">
        <div className={`relative w-80 h-80 rounded-full flex items-center justify-center transition-all duration-1000 ${isConnected ? 'shadow-[0_0_150px_rgba(59,130,246,0.3)]' : 'shadow-none'}`}>
            <div className={`absolute inset-0 border border-blue-500/20 rounded-full ${isConnected ? 'animate-[spin_20s_linear_infinite]' : ''}`}></div>
            <div className={`absolute inset-8 border border-purple-500/20 rounded-full ${isConnected ? 'animate-[spin_15s_linear_infinite_reverse]' : ''}`}></div>
            <div 
                className={`w-48 h-48 rounded-full flex items-center justify-center backdrop-blur-md border border-white/10 transition-all duration-500 ${
                    isConnected 
                    ? 'bg-gradient-to-br from-blue-600/80 via-indigo-600/80 to-purple-600/80 shadow-[inset_0_0_50px_rgba(255,255,255,0.2)]' 
                    : 'bg-black/60 shadow-inner'
                }`}
                style={{ 
                    transform: isConnected ? `scale(${1 + micVolume/100})` : 'scale(1)',
                    boxShadow: isConnected ? `0 0 ${micVolume * 2}px rgba(99, 102, 241, 0.6)` : 'none'
                }}
            >
                 <span className={`material-icons text-7xl transition-all duration-500 ${isConnected ? 'text-white drop-shadow-[0_0_10px_rgba(255,255,255,0.8)]' : 'text-gray-600'}`}>
                    {isConnected ? 'graphic_eq' : 'mic_off'}
                 </span>
            </div>
        </div>
      </div>

      <div className="z-10 text-center space-y-6 w-full max-w-lg px-6">
        <div>
            <h2 className="text-4xl font-thin text-white tracking-[0.2em] uppercase">{isConnected ? 'Uplink Active' : 'Voice Interface'}</h2>
            <p className={`text-sm mt-3 font-mono tracking-widest ${isConnected ? 'text-blue-400 animate-pulse' : 'text-gray-500'}`}>
                SYSTEM STATUS: {status.toUpperCase()}
            </p>
        </div>

        {isConnected && (
            <div className="w-full bg-black/40 backdrop-blur-lg border border-white/10 rounded-2xl p-4 animate-fade-in-up space-y-4">
                {/* Timeline / Scrubber */}
                <div className="space-y-1">
                    <div className="flex justify-between text-[10px] text-gray-400 font-mono">
                        <span>{formatTime(currentTime)}</span>
                        <div className="flex items-center gap-2">
                             {!isLive && (
                                 <button onClick={handleGoLive} className="text-blue-400 hover:text-white uppercase font-bold tracking-wider text-[9px] flex items-center gap-1 animate-pulse">
                                     <span className="w-1.5 h-1.5 rounded-full bg-blue-500"></span>
                                     Go Live
                                 </button>
                             )}
                             <span>{formatTime(totalDuration)}</span>
                        </div>
                    </div>
                    <input 
                        type="range" 
                        min="0" 
                        max={totalDuration || 1} 
                        step="0.1"
                        value={currentTime}
                        onChange={(e) => {
                             isScrubbingRef.current = true;
                             handleSeek(parseFloat(e.target.value));
                        }}
                        onMouseUp={() => { isScrubbingRef.current = false; }}
                        onTouchEnd={() => { isScrubbingRef.current = false; }}
                        className="w-full h-1 bg-gray-700 rounded-lg appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:bg-blue-500 [&::-webkit-slider-thumb]:rounded-full"
                    />
                </div>

                {/* Controls Row */}
                <div className="flex items-center justify-between gap-4">
                     {/* Volume */}
                     <div className="flex items-center gap-2 w-1/3">
                         <span className="material-icons text-gray-400 text-sm">{playbackVolume === 0 ? 'volume_off' : 'volume_up'}</span>
                         <input 
                            type="range" min="0" max="1.5" step="0.05"
                            value={playbackVolume}
                            onChange={(e) => setPlaybackVolume(parseFloat(e.target.value))}
                            className="w-full h-1 bg-gray-700 rounded-lg appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:rounded-full"
                         />
                     </div>
                     
                     <div className="flex items-center gap-2">
                         {/* Transcript Toggle */}
                         <button
                            onClick={() => setShowTranscript(!showTranscript)}
                            className={`flex items-center gap-2 px-3 py-2 rounded-full text-[9px] font-bold tracking-widest transition-all ${
                                showTranscript
                                ? 'bg-blue-500/20 text-blue-400 border border-blue-500/50'
                                : 'bg-white/5 text-gray-400 border border-white/10 hover:bg-white/10 hover:text-white'
                            }`}
                        >
                            <span className="material-icons text-[12px]">{showTranscript ? 'chat_bubble' : 'chat_bubble_outline'}</span>
                            {showTranscript ? 'HIDE' : 'SHOW'}
                        </button>

                         {/* Recording Toggle */}
                         <button
                            onClick={toggleRecording}
                            className={`flex items-center gap-2 px-3 py-2 rounded-full text-[9px] font-bold tracking-widest transition-all ${
                                isRecording 
                                ? 'bg-red-500/20 text-red-400 border border-red-500/50 animate-pulse' 
                                : 'bg-white/5 text-gray-400 border border-white/10 hover:bg-white/10 hover:text-white'
                            }`}
                        >
                            <span className={`material-icons text-[12px] ${isRecording ? 'animate-pulse' : ''}`}>
                                {isRecording ? 'fiber_manual_record' : 'radio_button_checked'}
                            </span>
                            {isRecording ? 'STOP' : 'REC'}
                        </button>
                     </div>
                </div>
            </div>
        )}

        <div className="flex justify-center">
            <button
                onClick={isConnected ? stopSession : startSession}
                className={`group relative px-12 py-5 rounded-full font-bold tracking-widest text-sm transition-all duration-500 overflow-hidden ${
                    isConnected 
                    ? 'bg-red-500/10 text-red-400 hover:bg-red-500/20 border border-red-500/30 shadow-[0_0_30px_rgba(239,68,68,0.2)]' 
                    : 'bg-white/10 text-white hover:bg-white/20 border border-white/20 hover:border-white/40 shadow-lg'
                }`}
            >
                <span className="relative z-10 flex items-center gap-3">
                    <span className="material-icons text-xl">{isConnected ? 'call_end' : 'power_settings_new'}</span>
                    {isConnected ? 'TERMINATE SESSION' : 'INITIATE UPLINK'}
                </span>
                {isConnected && <div className="absolute inset-0 bg-red-500/5 w-full h-full animate-pulse"></div>}
            </button>
        </div>
        
        <div className="flex flex-col items-center gap-1 opacity-40 mt-4">
            <span className="text-[10px] text-gray-400 font-mono tracking-widest">GEMINI NATIVE AUDIO PROTOCOL</span>
            <div className="flex gap-1">
                <div className="w-1 h-1 bg-white rounded-full"></div>
                <div className="w-1 h-1 bg-white rounded-full"></div>
                <div className="w-1 h-1 bg-white rounded-full"></div>
            </div>
        </div>
      </div>
    </div>
  );
};

export default LiveMode;