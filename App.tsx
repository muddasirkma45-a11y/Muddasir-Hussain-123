
import React, { useState, useEffect } from 'react';
import { AppMode } from './types';
import LiveMode from './components/LiveMode';
import GenStudio from './components/GenStudio';
import ChatMode from './components/ChatMode';
import AdBanner from './components/AdBanner';

const App: React.FC = () => {
  const [mode, setMode] = useState<AppMode>(AppMode.STUDIO);
  const [hasKey, setHasKey] = useState(false);
  const [keyCheckLoading, setKeyCheckLoading] = useState(true);

  useEffect(() => {
    const checkKey = async () => {
      try {
        if (window.aistudio && window.aistudio.hasSelectedApiKey) {
          const has = await window.aistudio.hasSelectedApiKey();
          setHasKey(has);
        } else {
          // Fallback if not running in AI Studio environment or API missing
          setHasKey(true);
        }
      } catch (e) {
        console.error("Failed to check API key", e);
        setHasKey(false);
      } finally {
        setKeyCheckLoading(false);
      }
    };
    checkKey();
  }, []);

  const handleSelectKey = async () => {
    try {
      if (window.aistudio && window.aistudio.openSelectKey) {
        await window.aistudio.openSelectKey();
        // Assume success after dialog interaction as per guidelines
        setHasKey(true);
      }
    } catch (e) {
      console.error("Failed to select key", e);
    }
  };

  const NavItem = ({ m, icon, label, activeIcon }: { m: AppMode; icon: any; label: string; activeIcon?: any }) => {
    const isActive = mode === m;
    return (
        <button
        onClick={() => setMode(m)}
        className={`group relative flex items-center space-x-3 px-4 py-3 w-full rounded-xl transition-all duration-300 mb-1 ${
            isActive
            ? 'bg-gradient-to-r from-white/10 to-transparent text-white border-l-2 border-blue-400' 
            : 'text-gray-400 hover:bg-white/5 hover:text-white border-l-2 border-transparent'
        }`}
        >
        <span className={`material-icons text-xl transition-all duration-300 ${isActive ? 'text-blue-400 drop-shadow-[0_0_8px_rgba(96,165,250,0.5)]' : 'group-hover:text-gray-200'}`}>
            {isActive && activeIcon ? activeIcon : icon}
        </span>
        <span className="font-medium tracking-wide text-sm">{label}</span>
        </button>
    );
  };

  if (keyCheckLoading) {
    return <div className="h-screen bg-black flex items-center justify-center text-gray-500 font-mono text-xs">INITIALIZING SECURE LINK...</div>;
  }

  if (!hasKey) {
    return (
      <div className="h-screen bg-[#050505] flex flex-col items-center justify-center text-white relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-b from-blue-900/10 to-black pointer-events-none"></div>
        <div className="z-10 text-center space-y-6 max-w-md px-6">
          <div className="w-16 h-16 bg-white/5 rounded-2xl flex items-center justify-center mx-auto border border-white/10 shadow-[0_0_30px_rgba(59,130,246,0.2)]">
            <span className="material-icons text-3xl text-blue-400">vpn_key</span>
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Authentication Required</h1>
            <p className="text-gray-400 text-sm mt-3 leading-relaxed">
              To access Neuroc Omni and generate high-fidelity media, you must select a valid paid API key.
            </p>
          </div>
          <button 
            onClick={handleSelectKey}
            className="px-8 py-3 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl transition-all shadow-lg hover:shadow-blue-500/20 flex items-center gap-2 mx-auto"
          >
            <span className="material-icons text-sm">login</span>
            Select API Key
          </button>
          <div className="pt-8 border-t border-white/5">
             <a href="https://ai.google.dev/gemini-api/docs/billing" target="_blank" rel="noopener noreferrer" className="text-xs text-blue-400 hover:text-blue-300 flex items-center justify-center gap-1">
               <span className="material-icons text-[10px]">open_in_new</span>
               Billing Documentation
             </a>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen bg-[#050505] text-white font-sans overflow-hidden relative selection:bg-blue-500/30">
      
      {/* Background - Technical Dark Mode */}
      <div className="absolute inset-0 w-full h-full overflow-hidden pointer-events-none z-0">
          <div className="absolute inset-0 bg-gradient-to-b from-[#0B0B15] to-black"></div>
          {/* Subtle Grid Texture */}
          <div className="absolute inset-0 bg-[url('https://grainy-gradients.vercel.app/noise.svg')] opacity-5 mix-blend-overlay"></div>
          <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-blue-900/50 to-transparent"></div>
      </div>

      {/* Floating Glass Sidebar */}
      <div className="w-20 lg:w-64 relative z-50 flex flex-col p-4 border-r border-white/5 bg-black/40 backdrop-blur-xl transition-all duration-300">
        <div className="flex items-center gap-3 mb-10 px-2 mt-4 lg:mt-2 justify-center lg:justify-start">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-white/10 to-white/5 border border-white/10 flex items-center justify-center shadow-lg backdrop-blur-md">
            <span className="material-icons text-transparent bg-clip-text bg-gradient-to-tr from-blue-400 to-purple-400 text-xl">all_inclusive</span>
          </div>
          <div className="hidden lg:block">
              <h1 className="text-lg font-bold tracking-tight text-white">Neuroc Omni</h1>
              <p className="text-[10px] text-blue-400/80 tracking-widest uppercase font-semibold">OmniBrain 3.0 Pro</p>
          </div>
        </div>

        <div className="space-y-2 flex-1 flex flex-col items-center lg:items-stretch">
          <NavItem 
            m={AppMode.STUDIO} 
            icon="palette"
            activeIcon="auto_fix_high"
            label="Studio" 
          />
          <NavItem 
            m={AppMode.CHAT} 
            icon="forum"
            activeIcon="chat_bubble"
            label="Neuroc Chat" 
          />
          <NavItem 
            m={AppMode.LIVE} 
            icon="graphic_eq"
            activeIcon="mic"
            label="Live Core" 
          />
        </div>

        <div className="mt-auto pt-6 border-t border-white/5 hidden lg:block">
             <div className="flex items-center gap-3 px-3 py-3 rounded-xl bg-white/5 border border-white/5 hover:bg-white/10 transition-colors cursor-pointer group">
                <div className="w-2 h-2 rounded-full bg-emerald-500 shadow-[0_0_8px_#10b981] animate-pulse"></div>
                <div className="flex flex-col">
                    <span className="text-xs text-gray-200 font-medium group-hover:text-white">System Online</span>
                    <span className="text-[10px] text-gray-500">v3.0.0-PRO</span>
                </div>
             </div>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 relative overflow-hidden flex flex-col z-10 bg-transparent">
        <div className="absolute inset-0 bg-gradient-to-b from-transparent via-black/20 to-black/60 pointer-events-none"></div>
        
        {/* Workspace Viewport */}
        <div className="flex-1 w-full overflow-hidden relative pb-[90px]">
            {mode === AppMode.STUDIO && <GenStudio />}
            {mode === AppMode.CHAT && <ChatMode />}
            {mode === AppMode.LIVE && <LiveMode />}
        </div>
        
        {/* Ad Banner Fixed at Bottom */}
        <div className="absolute bottom-0 left-0 right-0 z-50">
            <AdBanner />
        </div>
      </div>
    </div>
  );
};

export default App;
