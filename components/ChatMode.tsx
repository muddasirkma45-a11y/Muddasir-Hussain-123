

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { streamChatResponse, generateSpeech, transcribeAudio } from '../services/api';
import { ChatModelType, GroundingType, Message } from '../types';
import { blobToBase64, base64ToBytes, decodeAudioData } from '../services/audio';

// --- Sub-components ---

const CodeBlock: React.FC<{ code: string; language: string; isDarkMode: boolean }> = ({ code, language, isDarkMode }) => {
  const [copied, setCopied] = useState(false);
  const codeRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (window.Prism && codeRef.current) {
      window.Prism.highlightElement(codeRef.current);
    }
  }, [code, language]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy!', err);
    }
  };

  return (
    <div className={`relative my-4 rounded-xl overflow-hidden border group shadow-lg ${isDarkMode ? 'border-white/10 bg-[#1e1e1e]' : 'border-gray-200 bg-gray-50'}`}>
      <div className={`flex items-center justify-between px-4 py-2 border-b ${isDarkMode ? 'bg-white/5 border-white/5' : 'bg-gray-100 border-gray-200'}`}>
        <span className={`text-[10px] uppercase font-bold tracking-wider font-mono ${isDarkMode ? 'text-gray-500' : 'text-gray-600'}`}>
          {language || 'Code'}
        </span>
        <button
          onClick={handleCopy}
          className={`flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider transition-colors ${copied ? 'text-green-500' : (isDarkMode ? 'text-gray-400 hover:text-white' : 'text-gray-500 hover:text-gray-900')}`}
        >
          <span className="material-icons text-[14px]">
            {copied ? 'check' : 'content_copy'}
          </span>
          {copied ? 'Copied!' : 'Copy'}
        </button>
      </div>
      <div className="p-4 overflow-x-auto custom-scrollbar">
        <pre className={`!m-0 !p-0 !bg-transparent text-sm font-mono leading-relaxed ${isDarkMode ? '' : '!text-gray-800'}`}>
          <code ref={codeRef} className={`language-${language || 'text'}`}>
            {code}
          </code>
        </pre>
      </div>
    </div>
  );
};

const AudioProgress: React.FC<{
  current: number;
  total: number;
  onSeek: (time: number) => void;
  isDarkMode: boolean;
}> = ({ current, total, onSeek, isDarkMode }) => {
  const [val, setVal] = useState(current);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    if (!isDragging) setVal(current);
  }, [current, isDragging]);

  const format = (t: number) => {
    if (!t) return "0:00";
    const m = Math.floor(t / 60);
    const s = Math.floor(t % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setIsDragging(true);
    setVal(parseFloat(e.target.value));
  };

  const handleCommit = () => {
    setIsDragging(false);
    onSeek(val);
  };

  // Memoize random bars for visualizer effect
  const bars = React.useMemo(() => Array.from({ length: 40 }).map(() => Math.random() * 60 + 20), []);

  return (
    <div className={`flex items-center gap-3 w-full max-w-md border rounded-full px-4 py-2 mt-2 transition-all shadow-inner ${isDarkMode ? 'bg-black/40 border-white/5 hover:bg-black/60' : 'bg-gray-100 border-gray-200 hover:bg-gray-200'}`}>
        <span className={`text-[10px] font-mono w-8 text-right ${isDarkMode ? 'text-blue-300' : 'text-blue-600'}`}>{format(val)}</span>
        <div className="relative flex-1 h-8 flex items-center group cursor-pointer select-none">
             {/* Visualizer bars */}
             <div className="absolute inset-0 flex items-center justify-between px-1 pointer-events-none gap-[2px]">
                {bars.map((height, i) => (
                    <div key={i} className={`flex-1 rounded-full transition-all duration-300 ${isDarkMode ? 'bg-white' : 'bg-gray-800'}`} style={{ 
                        height: `${height}%`,
                        opacity: (i / 40) < (val / (total || 1)) ? 0.9 : 0.15,
                        transform: `scaleY(${(i / 40) < (val / (total || 1)) ? 1 : 0.8})`
                    }}></div>
                ))}
             </div>
             
             {/* Slider Input (Invisible but interactive) */}
             <input 
                type="range" 
                min="0" 
                max={total || 0.1} 
                step="0.01"
                value={val}
                onChange={handleChange}
                onMouseUp={handleCommit}
                onTouchEnd={handleCommit}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
             />
             
             {/* Progress Overlay (Background Fill) */}
             <div className="absolute left-0 right-0 h-full overflow-hidden pointer-events-none rounded-full">
                 <div 
                    className={`h-full ${isDarkMode ? 'bg-blue-500/10' : 'bg-blue-500/10'}`} 
                    style={{ width: `${(val / (total || 1)) * 100}%` }}
                 ></div>
             </div>
        </div>
        <span className={`text-[10px] font-mono w-8 ${isDarkMode ? 'text-gray-500' : 'text-gray-500'}`}>{format(total)}</span>
    </div>
  );
};

// Markdown Renderer Component
const MarkdownRenderer: React.FC<{ content: string; isDarkMode: boolean }> = ({ content, isDarkMode }) => {
  const renderContent = () => {
    const parts = [];
    // Regex to split code blocks (```language ... ```) - handling incomplete blocks too
    const codeBlockRegex = /```(\w*)([\s\S]*?)(```|$)/g;
    let lastIndex = 0;
    let match;

    while ((match = codeBlockRegex.exec(content)) !== null) {
      // Add text before code block
      if (match.index > lastIndex) {
        parts.push(
          <div key={lastIndex} className={`whitespace-pre-wrap mb-2 leading-7 ${isDarkMode ? 'text-gray-200' : 'text-gray-800'}`}>
            {content.slice(lastIndex, match.index)}
          </div>
        );
      }

      // Add code block
      const language = match[1] || 'text';
      const code = match[2].trim();
      parts.push(<CodeBlock key={match.index} code={code} language={language} isDarkMode={isDarkMode} />);

      lastIndex = match.index + match[0].length;
    }

    // Add remaining text
    if (lastIndex < content.length) {
      parts.push(
        <div key={lastIndex} className={`whitespace-pre-wrap mb-2 leading-7 ${isDarkMode ? 'text-gray-200' : 'text-gray-800'}`}>
          {content.slice(lastIndex)}
        </div>
      );
    }

    return parts;
  };

  return <div className="text-sm font-light">{renderContent()}</div>;
};

// --- Main Chat Component ---

const ChatMode: React.FC = () => {
  // Chat State
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [selectedModel, setSelectedModel] = useState<ChatModelType>(ChatModelType.NEUROC_OMNIBRAIN);
  const [grounding, setGrounding] = useState<GroundingType>(GroundingType.NONE);
  const [files, setFiles] = useState<{ data: string; mimeType: string }[]>([]);
  
  // Settings State
  const [showSettings, setShowSettings] = useState(false);
  const [isDarkMode, setIsDarkMode] = useState(true);
  const [temperature, setTemperature] = useState(0.7);
  const [topP, setTopP] = useState(0.95);
  const [topK, setTopK] = useState(40);
  const [maxOutputTokens, setMaxOutputTokens] = useState(8192);

  // Dictation State
  const [isDictating, setIsDictating] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  // Audio Playback State
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(1.0);
  const [audioProgress, setAudioProgress] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  
  // Audio Refs
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const audioCacheRef = useRef<Map<string, AudioBuffer>>(new Map());
  const activeAudioIdRef = useRef<string | null>(null);
  const startTimeRef = useRef<number>(0);
  const pausedAtRef = useRef<number>(0);
  const animationFrameRef = useRef<number>(0);
  const playbackSpeedRef = useRef(1.0); // Use ref to avoid closure staleness in loop

  // Load History
  useEffect(() => {
    try {
      const saved = localStorage.getItem('chat_history');
      if (saved) setMessages(JSON.parse(saved));
      const savedTheme = localStorage.getItem('chat_theme');
      if (savedTheme) setIsDarkMode(savedTheme === 'dark');
    } catch (e) { console.error("Failed to load history", e); }
  }, []);

  // Save History
  useEffect(() => {
    localStorage.setItem('chat_history', JSON.stringify(messages));
  }, [messages]);

  // Save Theme
  useEffect(() => {
    localStorage.setItem('chat_theme', isDarkMode ? 'dark' : 'light');
  }, [isDarkMode]);

  // Cleanup Audio
  useEffect(() => {
    return () => {
      stopAudio();
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(console.error);
      }
    };
  }, []);

  const handleClearHistory = () => {
    setMessages([]);
    localStorage.removeItem('chat_history');
    stopAudio();
  };

  const handleDictation = async () => {
    if (isDictating) {
      mediaRecorderRef.current?.stop();
      setIsDictating(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];

      recorder.ondataavailable = (e) => audioChunksRef.current.push(e.data);
      recorder.onstop = async () => {
        setIsTranscribing(true);
        const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        const base64 = await blobToBase64(blob);
        try {
            const text = await transcribeAudio(base64, 'audio/webm');
            setInputText(prev => prev + (prev ? ' ' : '') + text);
        } catch (e) {
            console.error("Transcription failed", e);
        } finally {
            setIsTranscribing(false);
            stream.getTracks().forEach(t => t.stop());
        }
      };
      
      recorder.start();
      setIsDictating(true);
    } catch (e) {
      console.error("Mic permission denied", e);
    }
  };

  // --- Audio Player Logic ---

  const initAudioCtx = () => {
    if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      // Do not force sampleRate. Let browser decide (usually 44.1k or 48k).
      // Resampling happens automatically when playing a 24k buffer.
      audioCtxRef.current = new AudioContextClass();
    }
    return audioCtxRef.current;
  };

  const updateProgress = () => {
    if (!audioCtxRef.current || !activeAudioIdRef.current || isPaused) return;
    
    const ctx = audioCtxRef.current;
    const speed = playbackSpeedRef.current;
    const elapsed = (ctx.currentTime - startTimeRef.current) * speed;
    
    // Safety check on duration
    const duration = sourceNodeRef.current?.buffer?.duration || audioDuration;
    
    setAudioProgress(Math.min(elapsed, duration));

    if (elapsed < duration) {
      animationFrameRef.current = requestAnimationFrame(updateProgress);
    } else {
      // Finished
      setPlayingId(null);
      setIsPaused(false);
      setAudioProgress(duration);
    }
  };

  const playAudio = async (text: string, msgId: string, fromOffset: number = 0) => {
    // Stop any current audio
    if (playingId && playingId !== msgId) stopAudio();

    try {
      activeAudioIdRef.current = msgId;
      setPlayingId(msgId);
      setIsPaused(false);

      const ctx = initAudioCtx();
      let buffer = audioCacheRef.current.get(msgId);

      if (!buffer) {
         // Limit for TTS preview to avoid massive generation
         const audioDataBase64 = await generateSpeech(text.slice(0, 4000));
         buffer = await decodeAudioData(base64ToBytes(audioDataBase64), ctx);
         audioCacheRef.current.set(msgId, buffer);
      }

      if (activeAudioIdRef.current !== msgId) return; // Cancelled

      setAudioDuration(buffer.duration);

      // Stop existing source if any
      if (sourceNodeRef.current) try { sourceNodeRef.current.stop(); } catch(e){}
      
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const speed = playbackSpeedRef.current;
      source.playbackRate.value = speed;
      source.connect(ctx.destination);
      
      // Calculate start time logic
      // fromOffset is in "audio time" (seconds).
      // map to context time: start = now - (offset / speed)
      const startCtxTime = ctx.currentTime;
      startTimeRef.current = startCtxTime - (fromOffset / speed);

      source.start(startCtxTime, fromOffset);
      sourceNodeRef.current = source;

      // Start loop
      cancelAnimationFrame(animationFrameRef.current);
      updateProgress();

    } catch (e: any) {
      console.error("TTS Error", e);
      setPlayingId(null);
      alert(`Audio Playback Error: ${e.message || "Unknown error"}. Please check API Quota.`);
    }
  };

  const pauseAudio = () => {
    if (sourceNodeRef.current && audioCtxRef.current) {
      try { sourceNodeRef.current.stop(); } catch(e){}
      setIsPaused(true);
      cancelAnimationFrame(animationFrameRef.current);
      // Save where we paused
      const ctx = audioCtxRef.current;
      const speed = playbackSpeedRef.current;
      pausedAtRef.current = (ctx.currentTime - startTimeRef.current) * speed;
      setAudioProgress(pausedAtRef.current);
    }
  };

  const resumeAudio = (text: string, msgId: string) => {
    playAudio(text, msgId, pausedAtRef.current);
  };

  const stopAudio = () => {
    if (sourceNodeRef.current) {
        try { sourceNodeRef.current.stop(); } catch(e){}
        sourceNodeRef.current = null;
    }
    cancelAnimationFrame(animationFrameRef.current);
    setPlayingId(null);
    setIsPaused(false);
    activeAudioIdRef.current = null;
    setAudioProgress(0);
    pausedAtRef.current = 0;
  };

  const seekAudio = (text: string, msgId: string, time: number) => {
      // If we seek while paused, we just update progress visually and pausedAt
      if (isPaused && playingId === msgId) {
          setAudioProgress(time);
          pausedAtRef.current = time;
      } else {
          // If playing, restart at new time
          playAudio(text, msgId, time);
          setAudioProgress(time);
      }
  };

  const changeSpeed = (newSpeed: number, text: string, msgId: string) => {
      setPlaybackSpeed(newSpeed);
      playbackSpeedRef.current = newSpeed; // Update ref immediately
      
      if (playingId === msgId && !isPaused) {
          // Restart at current progress with new speed
          // We use the current progress visual value as the anchor
          const currentPos = audioProgress;
          if (sourceNodeRef.current) try { sourceNodeRef.current.stop(); } catch(e){}
          playAudio(text, msgId, currentPos);
      }
  };

  // --- Send Handler ---

  const handleSend = async () => {
    if (!inputText.trim() && files.length === 0) return;
    
    const newMessage: Message = {
      id: Date.now().toString(),
      role: 'user',
      text: inputText,
      image: files.length > 0 ? files[0].data : undefined 
    };

    const newHistory = [...messages, newMessage];
    setMessages(newHistory);
    setInputText('');
    setFiles([]);
    setIsLoading(true);

    try {
      const historyForApi = messages.map(m => ({
          role: m.role,
          parts: [{ text: m.text || '' }]
      }));

      // Prepare empty model message
      const modelMsgId = (Date.now() + 1).toString();
      const modelMessage: Message = {
          id: modelMsgId,
          role: 'model',
          text: '',
          isThinking: selectedModel === ChatModelType.NEUROC_OMNIBRAIN || selectedModel === ChatModelType.PRO_THINKING
      };
      
      setMessages(prev => [...prev, modelMessage]);

      // Generation Config
      const genConfig = selectedModel !== ChatModelType.NEUROC_OMNIBRAIN ? {
          temperature, topP, topK, maxOutputTokens
      } : undefined;

      const stream = streamChatResponse(
          selectedModel,
          historyForApi,
          newMessage.text || '',
          files,
          grounding,
          undefined, // Location not impl in UI yet
          undefined, // System Instruction
          genConfig
      );

      let fullText = '';
      
      for await (const chunk of stream) {
          const textChunk = chunk.text;
          if (textChunk) {
              fullText += textChunk;
              setMessages(prev => prev.map(m => 
                  m.id === modelMsgId 
                  ? { ...m, text: fullText, isThinking: false, groundingMetadata: chunk.candidates?.[0]?.groundingMetadata }
                  : m
              ));
          }
      }

    } catch (e: any) {
        console.error("Chat Error", e);
        setMessages(prev => [...prev, {
            id: Date.now().toString(),
            role: 'model',
            text: `Error: ${e.message || "Something went wrong. Please try again."}`
        }]);
    } finally {
        setIsLoading(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      if (e.target.files && e.target.files[0]) {
          const file = e.target.files[0];
          const reader = new FileReader();
          reader.onload = (ev) => {
              const base64 = (ev.target?.result as string).split(',')[1];
              setFiles([{ data: base64, mimeType: file.type }]);
          };
          reader.readAsDataURL(file);
      }
  };

  return (
    <div className={`flex flex-col h-full relative transition-colors duration-300 ${isDarkMode ? 'bg-[#050505]' : 'bg-gray-50'}`}>
      
      {/* Settings Panel Overlay */}
      {showSettings && selectedModel !== ChatModelType.NEUROC_OMNIBRAIN && (
          <div className={`absolute top-16 right-4 z-40 w-72 border rounded-xl p-4 shadow-2xl animate-fade-in-up ${isDarkMode ? 'bg-[#121212] border-white/10' : 'bg-white border-gray-200'}`}>
              <div className="flex justify-between items-center mb-4">
                  <h3 className={`text-xs font-bold uppercase tracking-wider ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>Model Parameters</h3>
                  <button onClick={() => setShowSettings(false)} className={`${isDarkMode ? 'text-gray-500 hover:text-white' : 'text-gray-400 hover:text-gray-800'}`}><span className="material-icons text-sm">close</span></button>
              </div>
              <div className="space-y-4">
                  <div className="space-y-1">
                      <div className={`flex justify-between text-[10px] ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}><span>Temperature</span><span>{temperature}</span></div>
                      <input type="range" min="0" max="2" step="0.1" value={temperature} onChange={(e) => setTemperature(parseFloat(e.target.value))} className="w-full h-1 bg-gray-700 rounded-lg appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:bg-blue-500 [&::-webkit-slider-thumb]:rounded-full" />
                  </div>
                  <div className="space-y-1">
                      <div className={`flex justify-between text-[10px] ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}><span>Top P</span><span>{topP}</span></div>
                      <input type="range" min="0" max="1" step="0.05" value={topP} onChange={(e) => setTopP(parseFloat(e.target.value))} className="w-full h-1 bg-gray-700 rounded-lg appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:bg-blue-500 [&::-webkit-slider-thumb]:rounded-full" />
                  </div>
                  <div className="space-y-1">
                      <div className={`flex justify-between text-[10px] ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}><span>Max Tokens</span><span>{maxOutputTokens}</span></div>
                      <input type="range" min="100" max="65536" step="100" value={maxOutputTokens} onChange={(e) => setMaxOutputTokens(parseInt(e.target.value))} className="w-full h-1 bg-gray-700 rounded-lg appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:bg-blue-500 [&::-webkit-slider-thumb]:rounded-full" />
                  </div>
              </div>
          </div>
      )}

      {/* Header */}
      <div className={`h-16 border-b flex items-center justify-between px-6 shrink-0 z-30 backdrop-blur-md transition-colors ${isDarkMode ? 'border-white/5 bg-black/40' : 'border-gray-200 bg-white/70'}`}>
        <div className="flex items-center gap-4">
            <div className="relative group">
                <select 
                    value={selectedModel} 
                    onChange={(e) => setSelectedModel(e.target.value as ChatModelType)}
                    className={`appearance-none border rounded-lg pl-4 pr-10 py-2 text-sm font-medium focus:outline-none focus:border-blue-500/50 transition-colors cursor-pointer ${isDarkMode ? 'bg-white/5 hover:bg-white/10 border-white/10 text-white' : 'bg-gray-100 hover:bg-gray-200 border-gray-200 text-gray-800'}`}
                >
                    <option value={ChatModelType.NEUROC_OMNIBRAIN}>Neuroc OmniBrain (49-Model Fusion)</option>
                    <option value={ChatModelType.PRO_THINKING}>Gemini 3 Pro (Thinking)</option>
                    <option value={ChatModelType.FLASH_LITE}>Gemini 2.5 Flash Lite</option>
                    <option value={ChatModelType.FLASH_GROUNDING}>Gemini 2.5 Flash</option>
                </select>
                <span className="material-icons absolute right-3 top-2.5 text-gray-400 pointer-events-none text-sm">expand_more</span>
            </div>
            
            {/* Grounding Toggle */}
            <div className={`flex rounded-lg p-1 border ${isDarkMode ? 'bg-black/30 border-white/5' : 'bg-gray-100 border-gray-200'}`}>
                <button 
                    onClick={() => setGrounding(GroundingType.NONE)}
                    className={`px-3 py-1.5 rounded-md text-[10px] font-bold uppercase transition-all ${grounding === GroundingType.NONE ? (isDarkMode ? 'bg-white/10 text-white shadow-sm' : 'bg-white text-gray-800 shadow-sm') : 'text-gray-500 hover:text-gray-400'}`}
                >
                    <span className="material-icons text-[14px] align-middle mr-1">cloud_off</span>
                    off
                </button>
                <button 
                    onClick={() => setGrounding(GroundingType.SEARCH)}
                    className={`px-3 py-1.5 rounded-md text-[10px] font-bold uppercase transition-all ${grounding === GroundingType.SEARCH ? 'bg-blue-500/20 text-blue-500 shadow-sm' : 'text-gray-500 hover:text-gray-400'}`}
                >
                    <span className="material-icons text-[14px] align-middle mr-1">travel_explore</span>
                    Web
                </button>
                <button 
                    onClick={() => setGrounding(GroundingType.MAPS)}
                    className={`px-3 py-1.5 rounded-md text-[10px] font-bold uppercase transition-all ${grounding === GroundingType.MAPS ? 'bg-green-500/20 text-green-500 shadow-sm' : 'text-gray-500 hover:text-gray-400'}`}
                >
                    <span className="material-icons text-[14px] align-middle mr-1">map</span>
                    Maps
                </button>
            </div>
        </div>

        <div className="flex items-center gap-2">
            <button 
                onClick={() => setIsDarkMode(!isDarkMode)}
                className={`p-2 rounded-lg transition-colors ${isDarkMode ? 'text-gray-400 hover:text-yellow-400 hover:bg-white/5' : 'text-gray-500 hover:text-purple-600 hover:bg-gray-100'}`}
                title={isDarkMode ? "Switch to Light Mode" : "Switch to Dark Mode"}
            >
                <span className="material-icons">{isDarkMode ? 'light_mode' : 'dark_mode'}</span>
            </button>
            {selectedModel !== ChatModelType.NEUROC_OMNIBRAIN && (
                <button 
                    onClick={() => setShowSettings(!showSettings)}
                    className={`p-2 rounded-lg transition-colors ${showSettings ? (isDarkMode ? 'bg-white/10 text-white' : 'bg-gray-200 text-gray-900') : (isDarkMode ? 'text-gray-400 hover:text-white hover:bg-white/5' : 'text-gray-500 hover:text-gray-900 hover:bg-gray-100')}`}
                >
                    <span className="material-icons">tune</span>
                </button>
            )}
            <button 
                onClick={handleClearHistory}
                className={`p-2 rounded-lg transition-colors ${isDarkMode ? 'text-gray-400 hover:text-red-400 hover:bg-red-500/10' : 'text-gray-500 hover:text-red-600 hover:bg-red-50'}`}
                title="Clear Chat History"
            >
                <span className="material-icons">delete_sweep</span>
            </button>
        </div>
      </div>

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto p-4 space-y-6 custom-scrollbar scroll-smooth">
         {messages.length === 0 && (
             <div className="h-full flex flex-col items-center justify-center opacity-30 pointer-events-none">
                 <span className={`material-icons text-6xl mb-4 ${isDarkMode ? 'text-gray-600' : 'text-gray-300'}`}>smart_toy</span>
                 <h2 className={`text-2xl font-light ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>Neuroc Omni-Studio</h2>
                 <p className={`text-sm mt-2 ${isDarkMode ? 'text-gray-600' : 'text-gray-400'}`}>Ready to initiate conversation.</p>
             </div>
         )}
         
         {messages.map((msg) => (
             <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'} animate-fade-in-up`}>
                 <div className={`max-w-[90%] lg:max-w-[75%] rounded-2xl p-6 ${
                     msg.role === 'user' 
                     ? (isDarkMode ? 'bg-[#1e1e1e] border border-white/10 text-white rounded-br-sm' : 'bg-white border border-gray-200 text-gray-900 shadow-sm rounded-br-sm')
                     : (isDarkMode 
                        ? (selectedModel === ChatModelType.NEUROC_OMNIBRAIN ? 'bg-gradient-to-br from-blue-900/20 to-purple-900/10 border border-blue-500/30 shadow-[0_0_15px_rgba(59,130,246,0.1)] text-gray-100' : 'bg-transparent text-gray-100') 
                        : 'bg-transparent text-gray-800')
                 }`}>
                     {/* Model Identity Badge for OmniBrain */}
                     {msg.role === 'model' && selectedModel === ChatModelType.NEUROC_OMNIBRAIN && !msg.isThinking && (
                         <div className="flex items-center gap-2 mb-3 pb-3 border-b border-white/5">
                             <span className="material-icons text-blue-400 text-sm">auto_awesome</span>
                             <span className="text-[10px] font-bold text-blue-400 uppercase tracking-widest">Neuroc OmniBrain Response</span>
                         </div>
                     )}

                     {msg.isThinking && (
                         <div className="flex items-center gap-2 text-xs text-blue-400 font-mono mb-3 animate-pulse">
                             <span className="material-icons text-sm">psychology</span>
                             Thinking...
                         </div>
                     )}
                     
                     {msg.image && (
                         <img src={`data:image/png;base64,${msg.image}`} alt="Attachment" className={`max-h-60 rounded-lg mb-3 border ${isDarkMode ? 'border-white/10' : 'border-gray-200'}`} />
                     )}
                     
                     {/* Markdown Render */}
                     <MarkdownRenderer content={msg.text || ''} isDarkMode={isDarkMode} />

                     {/* Grounding Metadata Cards */}
                     {msg.groundingMetadata?.groundingChunks && (
                         <div className={`mt-4 pt-4 border-t grid grid-cols-1 md:grid-cols-2 gap-2 ${isDarkMode ? 'border-white/5' : 'border-gray-200'}`}>
                             {msg.groundingMetadata.groundingChunks.map((chunk: any, i: number) => {
                                 if (chunk.web) {
                                     return (
                                         <a key={i} href={chunk.web.uri} target="_blank" rel="noopener noreferrer" className={`flex items-center gap-3 p-3 border rounded-xl transition-all group ${isDarkMode ? 'bg-black/20 hover:bg-blue-500/10 border-white/5 hover:border-blue-500/30' : 'bg-gray-50 hover:bg-blue-50 border-gray-200 hover:border-blue-200'}`}>
                                             <div className="w-8 h-8 rounded-full bg-blue-500/10 flex items-center justify-center shrink-0">
                                                 <span className="material-icons text-blue-400 text-sm">public</span>
                                             </div>
                                             <div className="overflow-hidden">
                                                 <h4 className={`text-xs font-bold truncate ${isDarkMode ? 'text-gray-300 group-hover:text-blue-300' : 'text-gray-700 group-hover:text-blue-600'}`}>{chunk.web.title}</h4>
                                                 <p className="text-[10px] text-gray-500 truncate">{new URL(chunk.web.uri).hostname}</p>
                                             </div>
                                         </a>
                                     );
                                 }
                                 return null;
                             })}
                             {msg.groundingMetadata.searchEntryPoint && (
                                 <div className="col-span-full mt-2">
                                     <div dangerouslySetInnerHTML={{__html: msg.groundingMetadata.searchEntryPoint.renderedContent}} />
                                 </div>
                             )}
                         </div>
                     )}

                     {/* Audio Controls (Model Only) */}
                     {msg.role === 'model' && !msg.isThinking && msg.text && (
                         <div className={`mt-4 pt-3 border-t flex flex-col gap-2 ${isDarkMode ? 'border-white/5' : 'border-gray-200'}`}>
                             <div className="flex items-center justify-between">
                                 <div className="flex items-center gap-2">
                                     <button 
                                         onClick={() => playingId === msg.id && !isPaused ? pauseAudio() : (playingId === msg.id && isPaused ? resumeAudio(msg.text!, msg.id) : playAudio(msg.text!, msg.id))}
                                         className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors ${playingId === msg.id && !isPaused ? 'bg-blue-500 text-white shadow-[0_0_10px_#3b82f6]' : (isDarkMode ? 'bg-white/10 text-gray-300 hover:bg-white/20' : 'bg-gray-200 text-gray-600 hover:bg-gray-300')}`}
                                     >
                                         <span className="material-icons text-sm">{playingId === msg.id && !isPaused ? 'pause' : 'play_arrow'}</span>
                                     </button>
                                     {playingId === msg.id && (
                                         <button onClick={stopAudio} className="w-8 h-8 rounded-full bg-red-500/20 text-red-400 hover:bg-red-500/30 flex items-center justify-center transition-colors">
                                             <span className="material-icons text-sm">stop</span>
                                         </button>
                                     )}
                                 </div>
                                 
                                 {/* Speed Toggle */}
                                 {(playingId === msg.id || audioCacheRef.current.has(msg.id)) && (
                                     <button 
                                        onClick={() => {
                                            const speeds = [0.75, 1, 1.25, 1.5];
                                            const idx = speeds.indexOf(playbackSpeed);
                                            const next = speeds[(idx + 1) % speeds.length];
                                            changeSpeed(next, msg.text!, msg.id);
                                        }}
                                        className={`text-[10px] font-bold px-2 py-1 rounded transition-colors ${isDarkMode ? 'text-gray-500 hover:text-white bg-white/5 hover:bg-white/10' : 'text-gray-500 hover:text-gray-900 bg-gray-200 hover:bg-gray-300'}`}
                                     >
                                         {playbackSpeed}x
                                     </button>
                                 )}
                             </div>
                             
                             {/* Visualizer & Scrubber */}
                             {playingId === msg.id && (
                                 <AudioProgress 
                                     current={audioProgress} 
                                     total={audioDuration} 
                                     onSeek={(t) => seekAudio(msg.text!, msg.id, t)}
                                     isDarkMode={isDarkMode}
                                 />
                             )}
                         </div>
                     )}
                 </div>
             </div>
         ))}
         {isLoading && (
             <div className="flex justify-start">
                  <div className="bg-transparent px-4 py-2 rounded-2xl flex items-center gap-2">
                       <div className="w-2 h-2 bg-blue-500 rounded-full animate-bounce"></div>
                       <div className="w-2 h-2 bg-purple-500 rounded-full animate-bounce animation-delay-200"></div>
                       <div className="w-2 h-2 bg-indigo-500 rounded-full animate-bounce animation-delay-400"></div>
                  </div>
             </div>
         )}
      </div>

      {/* Input Area */}
      <div className={`p-4 backdrop-blur-xl border-t shrink-0 z-40 transition-colors ${isDarkMode ? 'bg-black/40 border-white/5' : 'bg-white/80 border-gray-200'}`}>
        <div className="max-w-4xl mx-auto relative">
             <div className={`absolute bottom-full left-0 mb-2 transition-all ${files.length > 0 ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2 pointer-events-none'}`}>
                 <div className={`border rounded-lg p-2 flex items-center gap-3 shadow-lg ${isDarkMode ? 'bg-[#1e1e1e] border-white/10' : 'bg-white border-gray-200'}`}>
                     <span className="material-icons text-blue-400 text-sm">image</span>
                     <span className={`text-xs ${isDarkMode ? 'text-gray-300' : 'text-gray-700'}`}>Image attached</span>
                     <button onClick={() => setFiles([])} className={`${isDarkMode ? 'text-gray-500 hover:text-white' : 'text-gray-400 hover:text-gray-800'}`}><span className="material-icons text-sm">close</span></button>
                 </div>
             </div>

             <div className={`flex items-end gap-2 border rounded-2xl p-2 shadow-lg focus-within:border-blue-500/50 transition-colors ${isDarkMode ? 'bg-[#121212] border-white/10' : 'bg-white border-gray-200'}`}>
                 {/* Attach File */}
                 <div className="relative group shrink-0">
                     <input type="file" accept="image/*" onChange={handleFileChange} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
                     <button className={`p-3 rounded-xl transition-colors ${isDarkMode ? 'text-gray-400 hover:text-white hover:bg-white/5' : 'text-gray-500 hover:text-gray-900 hover:bg-gray-100'}`}>
                         <span className="material-icons">add_circle</span>
                     </button>
                 </div>
                 
                 {/* Dictation */}
                 <button 
                    onClick={handleDictation}
                    className={`p-3 rounded-xl transition-all shrink-0 ${isDictating ? 'bg-red-500 text-white animate-pulse' : (isDarkMode ? 'text-gray-400 hover:text-white hover:bg-white/5' : 'text-gray-500 hover:text-gray-900 hover:bg-gray-100')}`}
                 >
                     <span className="material-icons">{isTranscribing ? 'hourglass_empty' : 'keyboard_voice'}</span>
                 </button>

                 <textarea 
                     value={inputText}
                     onChange={(e) => setInputText(e.target.value)}
                     onKeyDown={(e) => {
                         if (e.key === 'Enter' && !e.shiftKey) {
                             e.preventDefault();
                             handleSend();
                         }
                     }}
                     placeholder={`Message ${selectedModel === ChatModelType.NEUROC_OMNIBRAIN ? 'OmniBrain' : 'Gemini'}...`}
                     className={`flex-1 bg-transparent border-none focus:ring-0 resize-none py-3 max-h-32 custom-scrollbar ${isDarkMode ? 'text-white placeholder-gray-600' : 'text-gray-900 placeholder-gray-400'}`}
                     rows={1}
                 />

                 <button 
                     onClick={handleSend}
                     disabled={!inputText.trim() && files.length === 0}
                     className={`p-3 rounded-xl transition-all shrink-0 ${
                         inputText.trim() || files.length > 0 
                         ? 'bg-blue-600 text-white hover:bg-blue-500 shadow-lg' 
                         : (isDarkMode ? 'bg-white/5 text-gray-600 cursor-not-allowed' : 'bg-gray-100 text-gray-300 cursor-not-allowed')
                     }`}
                 >
                     <span className="material-icons">arrow_upward</span>
                 </button>
             </div>
             <div className="text-center mt-2">
                <p className={`text-[10px] ${isDarkMode ? 'text-gray-600' : 'text-gray-400'}`}>
                    {selectedModel === ChatModelType.NEUROC_OMNIBRAIN 
                    ? "Neuroc OmniBrain routes your prompt to 49 coupled neural models." 
                    : "Gemini may display inaccurate info, including about people, so double-check its responses."}
                </p>
             </div>
        </div>
      </div>
    </div>
  );
};

export default ChatMode;
