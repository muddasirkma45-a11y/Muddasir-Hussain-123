import React, { useState, useEffect, useRef } from 'react';
import { generateImage, editImage, generateVideo, generateAdCopy, generateUnityGame, reviewUnityCode } from '../services/api';
import { blobToBase64 } from '../services/audio';
import { ImageGenerationConfig, VideoGenerationConfig, ImageEditConfig } from '../types';

interface SavedConfig {
  id: string;
  name: string;
  type: 'create' | 'edit' | 'video' | 'employment' | 'game';
  prompt: string;
  aspectRatio: string;
  resolution?: string; // imgSize or veoRes
  timestamp: number;
}

interface GameFile {
    name: string;
    content: string;
    type: 'script';
}

const GenStudio: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'create' | 'edit' | 'video' | 'employment' | 'game'>('create');
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  // Employment Ad State
  const [jobTitle, setJobTitle] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [jobLocation, setJobLocation] = useState('');
  const [salaryRange, setSalaryRange] = useState('');
  const [generatedAdText, setGeneratedAdText] = useState('');

  // Game Automation State
  const [gameGenre, setGameGenre] = useState('Action');
  const [gamePerspective, setGamePerspective] = useState('3D');
  const [gameFiles, setGameFiles] = useState<GameFile[]>([]);
  const [gameDesignDoc, setGameDesignDoc] = useState('');
  const [selectedGameFile, setSelectedGameFile] = useState<GameFile | null>(null);
  const [reviewReport, setReviewReport] = useState<string | null>(null);

  // History Management for Undo/Redo
  const [history, setHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const resultMedia = historyIndex >= 0 ? history[historyIndex] : null;

  // Config States
  const [imgSize, setImgSize] = useState<'1K' | '2K' | '4K'>('1K');
  // Default to 16:9 Widescreen
  const [aspectRatio, setAspectRatio] = useState<any>('16:9'); 
  const [veoRes, setVeoRes] = useState<'720p' | '1080p'>('720p');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  // Masking States
  const [isMaskingMode, setIsMaskingMode] = useState(false);
  const [isMaskVisible, setIsMaskVisible] = useState(true);
  const [brushSize, setBrushSize] = useState(20);
  const maskCanvasRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [hasMask, setHasMask] = useState(false);
  const lastPosRef = useRef<{x: number, y: number} | null>(null);

  // Preset State
  const [showPresets, setShowPresets] = useState(false);
  const [presetName, setPresetName] = useState('');
  const [savedConfigs, setSavedConfigs] = useState<SavedConfig[]>(() => {
      try {
        const saved = localStorage.getItem('gemini_studio_configs');
        return saved ? JSON.parse(saved) : [];
      } catch (e) { return []; }
  });

  // Auto-save State
  const [showAutoSaveToast, setShowAutoSaveToast] = useState(false);
  const [hasAutoSave, setHasAutoSave] = useState(false);
  const lastAutoSaveRef = useRef<string>('');

  // Check for auto-save on mount
  useEffect(() => {
    const saved = localStorage.getItem('gemini_studio_autosave');
    if (saved) setHasAutoSave(true);
  }, []);

  // Auto-save Logic
  useEffect(() => {
    const interval = setInterval(() => {
        // Simple validation for auto-save
        const hasContent = prompt.trim() || (activeTab === 'employment' && jobTitle && companyName);
        if (!hasContent) return;

        const currentConfig = {
            activeTab,
            prompt,
            aspectRatio,
            resolution: activeTab === 'video' ? veoRes : imgSize,
        };
        const configString = JSON.stringify(currentConfig);

        // If changed since last check (or initial load)
        if (configString !== lastAutoSaveRef.current) {
            localStorage.setItem('gemini_studio_autosave', configString);
            lastAutoSaveRef.current = configString;
            setHasAutoSave(true);
            
            // Trigger prompt
            setShowAutoSaveToast(true);
            
            // Auto-hide after 6 seconds
            setTimeout(() => setShowAutoSaveToast(false), 6000);
        }
    }, 30000); // Check every 30 seconds

    return () => clearInterval(interval);
  }, [activeTab, prompt, aspectRatio, veoRes, imgSize, jobTitle, companyName]);

  // Syntax Highlighting for Game Code
  useEffect(() => {
      if (activeTab === 'game' && selectedGameFile && window.Prism) {
          window.Prism.highlightAll();
      }
  }, [activeTab, selectedGameFile]);

  const restoreSession = () => {
    try {
        const saved = localStorage.getItem('gemini_studio_autosave');
        if (saved) {
            const c = JSON.parse(saved);
            setActiveTab(c.activeTab);
            setPrompt(c.prompt);
            setAspectRatio(c.aspectRatio);
            if (c.activeTab === 'video') setVeoRes(c.resolution);
            else setImgSize(c.resolution);
            // Hide the button after restore
            setHasAutoSave(false);
        }
    } catch (e) { console.error("Failed to restore session", e); }
  };

  const handleToastSaveAction = () => {
    setShowPresets(true);
    setShowAutoSaveToast(false);
  };

  // Add new result to history
  const addToHistory = (media: string) => {
    const newHistory = history.slice(0, historyIndex + 1);
    newHistory.push(media);
    setHistory(newHistory);
    setHistoryIndex(newHistory.length - 1);
  };

  const handleUndo = () => {
    if (historyIndex > 0) setHistoryIndex(historyIndex - 1);
  };

  const handleRedo = () => {
    if (historyIndex < history.length - 1) setHistoryIndex(historyIndex + 1);
  };

  const handleClearHistory = () => {
    setHistory([]);
    setHistoryIndex(-1);
    setGeneratedAdText('');
    setGameFiles([]);
    setGameDesignDoc('');
    setReviewReport(null);
  };

  const handleTabChange = (tab: 'create' | 'edit' | 'video' | 'employment' | 'game') => {
    setActiveTab(tab);
    setError(null);
    setIsMaskingMode(false);
    clearMask();
    setGeneratedAdText('');
    setReviewReport(null);
    
    if (tab === 'video') {
        setAspectRatio('16:9');
    } else if (tab === 'employment') {
        setAspectRatio('1:1');
    } else if (tab === 'create') {
        setAspectRatio('16:9'); // Default to Widescreen
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setSelectedFile(e.target.files[0]);
      clearMask();
    }
  };

  // Masking Logic
  const clearMask = () => {
    const canvas = maskCanvasRef.current;
    if (canvas) {
        const ctx = canvas.getContext('2d');
        ctx?.clearRect(0, 0, canvas.width, canvas.height);
        setHasMask(false);
    }
  };

  const invertMask = () => {
    const canvas = maskCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const data = imageData.data;
    
    // Iterate pixels to invert alpha logic
    // We assume the mask color is Red (255, 0, 0)
    for (let i = 0; i < data.length; i += 4) {
        const alpha = data[i + 3];
        
        if (alpha > 20) {
            // Was masked -> Unmask
            data[i + 3] = 0;
        } else {
            // Was unmasked -> Mask
            data[i] = 255;   // R
            data[i + 1] = 0; // G
            data[i + 2] = 0; // B
            data[i + 3] = 128; // A (0.5 approx)
        }
    }
    
    ctx.putImageData(imageData, 0, 0);
    setHasMask(true); // Ensure state knows we have content now (if we inverted an empty mask, it's full)
  };

  const toggleMaskVisibility = () => {
    setIsMaskVisible(!isMaskVisible);
  };

  const startDrawing = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!isMaskingMode || !maskCanvasRef.current) return;
    setIsDrawing(true);
    
    const canvas = maskCanvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    
    const x = (e.clientX - rect.left) * scaleX;
    const y = (e.clientY - rect.top) * scaleY;
    
    lastPosRef.current = { x, y };

    // Draw initial dot for clicks
    const ctx = canvas.getContext('2d');
    if (ctx) {
        ctx.fillStyle = 'rgba(255, 0, 0, 0.5)';
        ctx.beginPath();
        ctx.arc(x, y, brushSize / 2, 0, Math.PI * 2);
        ctx.fill();
    }
    setHasMask(true);
  };

  const stopDrawing = () => {
    setIsDrawing(false);
    lastPosRef.current = null;
  };

  const draw = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!isDrawing || !isMaskingMode || !maskCanvasRef.current || !lastPosRef.current) return;
    
    const canvas = maskCanvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Calculate mouse position relative to canvas
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    
    const x = (e.clientX - rect.left) * scaleX;
    const y = (e.clientY - rect.top) * scaleY;

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = brushSize;
    ctx.strokeStyle = 'rgba(255, 0, 0, 0.5)';
    
    ctx.beginPath();
    ctx.moveTo(lastPosRef.current.x, lastPosRef.current.y);
    ctx.lineTo(x, y);
    ctx.stroke();
    
    lastPosRef.current = { x, y };
    setHasMask(true);
  };

  // Preset Logic
  const saveConfig = () => {
    const nameToUse = presetName.trim() || `Config ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    
    const config: SavedConfig = {
        id: Date.now().toString(),
        name: nameToUse,
        type: activeTab,
        prompt,
        aspectRatio,
        resolution: activeTab === 'video' ? veoRes : imgSize,
        timestamp: Date.now()
    };
    const updated = [config, ...savedConfigs];
    setSavedConfigs(updated);
    localStorage.setItem('gemini_studio_configs', JSON.stringify(updated));
    setPresetName('');
  };

  const loadConfig = (c: SavedConfig) => {
    setActiveTab(c.type);
    setPrompt(c.prompt);
    setAspectRatio(c.aspectRatio);
    if (c.type === 'video') {
        setVeoRes(c.resolution as any || '720p');
    } else {
        setImgSize(c.resolution as any || '1K');
    }
    setShowPresets(false);
  };

  const deleteConfig = (id: string) => {
    const updated = savedConfigs.filter(c => c.id !== id);
    setSavedConfigs(updated);
    localStorage.setItem('gemini_studio_configs', JSON.stringify(updated));
  };

  // Effect to sync canvas size with image
  useEffect(() => {
    const syncCanvas = () => {
        if (imageRef.current && maskCanvasRef.current) {
            maskCanvasRef.current.width = imageRef.current.naturalWidth;
            maskCanvasRef.current.height = imageRef.current.naturalHeight;
        }
    };
    if (imageRef.current?.complete) {
        syncCanvas();
    }
  }, [selectedFile, resultMedia, activeTab]);

  const handleCodeReview = async () => {
    if (!selectedGameFile || loading) return;
    setLoading(true);
    setError(null);
    setReviewReport(null);
    
    try {
        const report = await reviewUnityCode(selectedGameFile.name, selectedGameFile.content);
        setReviewReport(report || "No review generated.");
    } catch (e: any) {
        setError(e.message || "Failed to review code.");
    } finally {
        setLoading(false);
    }
  };

  const handleGenerate = async () => {
    setLoading(true);
    setError(null);
    setReviewReport(null);
    
    try {
        if (activeTab === 'game') {
            const result = await generateUnityGame(prompt, gameGenre, gamePerspective);
            setGameFiles(result.files);
            setGameDesignDoc(result.gameDesign);
            if (result.files.length > 0) {
                setSelectedGameFile(result.files[0]);
            }
        } else if (activeTab === 'employment') {
            // 1. Generate Ad Copy
            const adCopy = await generateAdCopy(jobTitle, companyName, jobLocation, salaryRange, prompt); // prompt contains reqs
            setGeneratedAdText(adCopy);

            // 2. Generate Recruiting Image
            const imgPrompt = `Professional corporate photography, recruiting poster style, modern office background, text-free, high quality, 4k. Context: ${companyName}, ${jobTitle}.`;
            const config: ImageGenerationConfig = {
                model: 'gemini-3-pro-image-preview',
                prompt: imgPrompt,
                imageSize: imgSize,
                aspectRatio: aspectRatio
            };
            const res = await generateImage(config);
            addToHistory(res);
        } else if (activeTab === 'create') {
            const config: ImageGenerationConfig = {
                model: 'gemini-3-pro-image-preview',
                prompt,
                imageSize: imgSize,
                aspectRatio: aspectRatio
            };
            const res = await generateImage(config);
            addToHistory(res);
        } else if (activeTab === 'edit') {
            let baseImage = '';
            
            // Handle Mask Compositing for Edit
            if (hasMask && imageRef.current && maskCanvasRef.current) {
                // Create composite of image + mask
                const compositeCanvas = document.createElement('canvas');
                compositeCanvas.width = imageRef.current.naturalWidth;
                compositeCanvas.height = imageRef.current.naturalHeight;
                const ctx = compositeCanvas.getContext('2d');
                if (ctx) {
                    // Draw original
                    ctx.drawImage(imageRef.current, 0, 0);
                    // Draw mask
                    ctx.drawImage(maskCanvasRef.current, 0, 0);
                    baseImage = compositeCanvas.toDataURL('image/png').split(',')[1];
                }
            } else {
                // Standard No-Mask handling
                if (selectedFile) {
                    baseImage = await blobToBase64(selectedFile);
                } else if (resultMedia && !selectedFile) {
                     baseImage = resultMedia.split(',')[1];
                } else {
                    throw new Error("Please upload an image or generate one to edit.");
                }
            }

            const finalPrompt = hasMask ? `${prompt} (Apply changes to the red highlighted area)` : prompt;

            const config: ImageEditConfig = {
                model: 'gemini-2.5-flash-image',
                prompt: finalPrompt,
                image: baseImage
            };
            const res = await editImage(config);
            addToHistory(res);
            clearMask(); // Clear mask after generation
        } else if (activeTab === 'video') {
            let imageBase64 = undefined;
            if (selectedFile) {
                imageBase64 = await blobToBase64(selectedFile);
            } else if (resultMedia) {
                 imageBase64 = resultMedia.split(',')[1];
            }
            
            const config: VideoGenerationConfig = {
                model: 'veo-3.1-fast-generate-preview',
                prompt,
                aspectRatio: aspectRatio === '9:16' ? '9:16' : '16:9', 
                resolution: veoRes,
                image: imageBase64,
                imageMimeType: 'image/png' 
            };
            const res = await generateVideo(config);
            addToHistory(res);
        }
    } catch (e: any) {
        let msg = e.message || "Generation failed";
        try {
            if (msg.trim().startsWith('{')) {
                const parsed = JSON.parse(msg);
                if (parsed.error && parsed.error.message) msg = parsed.error.message;
            }
        } catch (jsonErr) {}

        setError(msg);
    } finally {
        setLoading(false);
    }
  };

  const handleRemoveBackground = async () => {
    if ((!selectedFile && !resultMedia) || loading) return;
    setLoading(true);
    setError(null);

    try {
        let baseImage = '';
        
        // Get source image logic similar to handleGenerate but simpler (no mask)
        if (selectedFile) {
            baseImage = await blobToBase64(selectedFile);
        } else if (resultMedia && !selectedFile && activeTab === 'edit') {
             // If editing a generated result
             baseImage = resultMedia.split(',')[1];
        } else {
            throw new Error("No image available to process.");
        }

        const config: ImageEditConfig = {
            model: 'gemini-2.5-flash-image',
            prompt: "Remove the background from this image.",
            image: baseImage
        };
        const res = await editImage(config);
        addToHistory(res);
        setPrompt("Remove the background"); // Update UI to reflect action
    } catch (e: any) {
        let msg = e.message || "Background removal failed";
        try {
            if (msg.trim().startsWith('{')) {
                const parsed = JSON.parse(msg);
                if (parsed.error && parsed.error.message) msg = parsed.error.message;
            }
        } catch (jsonErr) {}
        setError(msg);
    } finally {
        setLoading(false);
    }
  };

  // Determine what image source to display
  const displayImageSrc = React.useMemo(() => {
      if (selectedFile) return URL.createObjectURL(selectedFile);
      if (resultMedia && !resultMedia.startsWith('blob:') && (activeTab === 'create' || activeTab === 'edit' || activeTab === 'employment')) return resultMedia;
      return null;
  }, [selectedFile, resultMedia, activeTab]);

  return (
    <div className="flex h-full w-full overflow-hidden">
      
      {/* Floating Glass Control Panel */}
      <div className="w-80 lg:w-96 flex flex-col p-6 border-r border-white/5 bg-black/20 backdrop-blur-2xl z-20 shadow-2xl">
        <div className="flex justify-between items-center mb-6">
            <h2 className="text-xl font-light text-white flex items-center gap-2 tracking-wide">
                <span className="material-icons text-blue-400">{showPresets ? 'bookmarks' : 'tune'}</span>
                {showPresets ? 'Saved Presets' : 'Settings'}
            </h2>
            <button 
                onClick={() => setShowPresets(!showPresets)}
                className={`p-2 rounded-lg transition-all duration-300 ${showPresets ? 'bg-white/10 text-white' : 'text-gray-400 hover:text-white hover:bg-white/5'}`}
                title={showPresets ? "Back to Controls" : "View Presets"}
            >
                <span className="material-icons">{showPresets ? 'close' : 'bookmarks'}</span>
            </button>
        </div>

        {showPresets ? (
             <div className="flex-1 flex flex-col space-y-4 animate-fade-in-up overflow-hidden">
                {/* Save New */}
                <div className="bg-gradient-to-br from-blue-900/20 to-purple-900/20 p-4 rounded-xl border border-blue-500/20 shrink-0">
                    <label className="text-[10px] font-bold text-blue-300 uppercase tracking-wider mb-2 block">Save Current Config</label>
                    <div className="flex gap-2">
                        <input 
                            value={presetName}
                            onChange={(e) => setPresetName(e.target.value)}
                            placeholder="Preset Name (Optional)"
                            className="flex-1 bg-black/40 border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500/50"
                            onKeyDown={(e) => e.key === 'Enter' && saveConfig()}
                        />
                        <button 
                            onClick={saveConfig}
                            className="bg-blue-600 hover:bg-blue-500 text-white p-2 rounded-lg transition-colors"
                        >
                            <span className="material-icons text-sm">save</span>
                        </button>
                    </div>
                </div>

                {/* List */}
                <div className="flex-1 overflow-y-auto space-y-2 pr-1 custom-scrollbar">
                    {savedConfigs.length === 0 && (
                        <div className="text-center mt-10 opacity-50">
                            <span className="material-icons text-4xl text-gray-600 mb-2">bookmark_border</span>
                            <p className="text-gray-500 text-xs">No saved presets found.</p>
                        </div>
                    )}
                    {savedConfigs.map(config => (
                        <div key={config.id} className="group bg-white/5 hover:bg-white/10 border border-white/5 rounded-xl p-3 transition-all flex items-center justify-between">
                            <div className="cursor-pointer flex-1" onClick={() => loadConfig(config)}>
                                <div className="flex items-center gap-2 mb-1">
                                    <span className={`w-2 h-2 rounded-full ${config.type === 'video' ? 'bg-purple-500' : 'bg-blue-500'} shadow-[0_0_5px_currentColor]`}></span>
                                    <span className="font-medium text-sm text-gray-200">{config.name}</span>
                                </div>
                                <div className="text-[10px] text-gray-500 flex gap-2 items-center">
                                    <span className="uppercase font-bold tracking-wider">{config.type}</span>
                                    <span className="w-0.5 h-0.5 bg-gray-600 rounded-full"></span>
                                    <span>{config.aspectRatio}</span>
                                    {config.resolution && (
                                        <>
                                            <span className="w-0.5 h-0.5 bg-gray-600 rounded-full"></span>
                                            <span>{config.resolution}</span>
                                        </>
                                    )}
                                </div>
                                <div className="text-[10px] text-gray-600 truncate mt-1 max-w-[180px]">
                                    {config.prompt}
                                </div>
                            </div>
                            <button 
                                onClick={(e) => { e.stopPropagation(); deleteConfig(config.id); }}
                                className="opacity-0 group-hover:opacity-100 p-2 hover:bg-red-500/20 rounded-lg text-gray-400 hover:text-red-400 transition-all"
                                title="Delete Preset"
                            >
                                <span className="material-icons text-sm">delete</span>
                            </button>
                        </div>
                    ))}
                </div>
            </div>
        ) : (
            <>
                {/* Mode Tabs */}
                <div className="flex flex-wrap bg-black/30 p-1 rounded-xl mb-6 border border-white/5 relative shrink-0">
                    {['create', 'edit', 'video', 'employment', 'game'].map(t => (
                        <button
                            key={t}
                            onClick={() => handleTabChange(t as any)}
                            className={`flex-1 py-2 px-1 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-all duration-300 z-10 ${activeTab === t ? 'text-white shadow-lg bg-white/10' : 'text-gray-500 hover:text-gray-300'}`}
                        >
                            {t}
                        </button>
                    ))}
                </div>

                <div className="space-y-6 flex-1 overflow-y-auto pr-1 custom-scrollbar">
                    
                    {activeTab === 'employment' ? (
                        <>
                            <div className="space-y-2">
                                <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider ml-1">Job Title</label>
                                <input 
                                    type="text"
                                    className="w-full bg-black/30 border border-white/10 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-blue-500/50"
                                    value={jobTitle}
                                    onChange={(e) => setJobTitle(e.target.value)}
                                    placeholder="e.g. Senior Frontend Engineer"
                                />
                            </div>
                            <div className="space-y-2">
                                <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider ml-1">Company</label>
                                <input 
                                    type="text"
                                    className="w-full bg-black/30 border border-white/10 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-blue-500/50"
                                    value={companyName}
                                    onChange={(e) => setCompanyName(e.target.value)}
                                    placeholder="e.g. Neuroc Corp"
                                />
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                                <div className="space-y-2">
                                    <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider ml-1">Location</label>
                                    <input 
                                        type="text"
                                        className="w-full bg-black/30 border border-white/10 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-blue-500/50"
                                        value={jobLocation}
                                        onChange={(e) => setJobLocation(e.target.value)}
                                        placeholder="Remote / NY"
                                    />
                                </div>
                                <div className="space-y-2">
                                    <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider ml-1">Salary</label>
                                    <input 
                                        type="text"
                                        className="w-full bg-black/30 border border-white/10 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-blue-500/50"
                                        value={salaryRange}
                                        onChange={(e) => setSalaryRange(e.target.value)}
                                        placeholder="$120k - $150k"
                                    />
                                </div>
                            </div>
                        </>
                    ) : null}

                    {activeTab === 'game' ? (
                        <>
                           <div className="grid grid-cols-2 gap-4">
                                <div className="space-y-2">
                                    <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider ml-1">Genre</label>
                                    <div className="relative group">
                                        <select value={gameGenre} onChange={(e) => setGameGenre(e.target.value)} className="w-full appearance-none bg-black/30 border border-white/10 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-blue-500/50 transition-colors cursor-pointer hover:bg-white/5">
                                            <option value="Action">Action</option>
                                            <option value="RPG">RPG</option>
                                            <option value="Puzzle">Puzzle</option>
                                            <option value="Simulation">Simulation</option>
                                            <option value="Strategy">Strategy</option>
                                        </select>
                                        <span className="material-icons absolute right-3 top-3 text-gray-500 text-sm pointer-events-none">expand_more</span>
                                    </div>
                                </div>
                                <div className="space-y-2">
                                    <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider ml-1">Perspective</label>
                                    <div className="relative group">
                                        <select value={gamePerspective} onChange={(e) => setGamePerspective(e.target.value)} className="w-full appearance-none bg-black/30 border border-white/10 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-blue-500/50 transition-colors cursor-pointer hover:bg-white/5">
                                            <option value="2D">2D</option>
                                            <option value="3D">3D</option>
                                            <option value="VR">VR</option>
                                        </select>
                                        <span className="material-icons absolute right-3 top-3 text-gray-500 text-sm pointer-events-none">expand_more</span>
                                    </div>
                                </div>
                            </div> 
                        </>
                    ) : null}

                    <div className="space-y-2">
                        <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider ml-1">
                            {activeTab === 'employment' ? 'Key Requirements & Description' : activeTab === 'game' ? 'Game Concept & Core Mechanics' : 'Prompt'}
                        </label>
                        <textarea 
                            className="w-full bg-black/30 border border-white/10 rounded-xl p-4 text-sm text-gray-200 focus:ring-1 focus:ring-blue-500 focus:border-blue-500/50 focus:outline-none resize-none transition-all placeholder-gray-600 shadow-inner"
                            rows={activeTab === 'employment' ? 6 : 5}
                            placeholder={activeTab === 'edit' ? "Describe changes..." : activeTab === 'employment' ? "List the key skills and requirements..." : activeTab === 'game' ? "Describe the gameplay loop, player abilities, and setting..." : "Describe your imagination..."}
                            value={prompt}
                            onChange={(e) => setPrompt(e.target.value)}
                        />
                    </div>

                    {/* Masking Controls (Edit Mode Only) */}
                    {activeTab === 'edit' && displayImageSrc && (
                        <div className="bg-white/5 rounded-xl p-4 border border-white/5 space-y-3">
                            <div className="flex items-center justify-between">
                                <label className="text-[10px] font-bold text-blue-300 uppercase tracking-wider flex items-center gap-1">
                                    <span className="material-icons text-xs">format_paint</span>
                                    Masking Tools
                                </label>
                                <button 
                                    onClick={() => {
                                        setIsMaskingMode(!isMaskingMode);
                                        // Auto-show mask if entering mode
                                        if(!isMaskingMode) setIsMaskVisible(true);
                                    }}
                                    className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${isMaskingMode ? 'bg-blue-600' : 'bg-gray-700'}`}
                                >
                                    <span className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${isMaskingMode ? 'translate-x-5' : 'translate-x-1'}`}/>
                                </button>
                            </div>
                            
                            {isMaskingMode && (
                                <div className="space-y-4 pt-2 animate-fade-in-up">
                                    <div className="space-y-1">
                                        <div className="flex justify-between text-[10px] text-gray-400">
                                            <span>Brush Size</span>
                                            <span>{brushSize}px</span>
                                        </div>
                                        <input 
                                            type="range" 
                                            min="5" 
                                            max="100" 
                                            value={brushSize} 
                                            onChange={(e) => setBrushSize(parseInt(e.target.value))}
                                            className="w-full h-1 bg-gray-700 rounded-lg appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:bg-blue-500 [&::-webkit-slider-thumb]:rounded-full"
                                        />
                                    </div>
                                    
                                    <div className="grid grid-cols-3 gap-2">
                                        <button 
                                            onClick={toggleMaskVisibility}
                                            className={`py-2 rounded-lg text-xs flex flex-col items-center justify-center gap-1 transition-colors ${!isMaskVisible ? 'bg-blue-500/20 text-blue-300' : 'bg-white/5 hover:bg-white/10 text-gray-400'}`}
                                            title="Toggle Mask Visibility"
                                        >
                                            <span className="material-icons text-sm">{isMaskVisible ? 'visibility' : 'visibility_off'}</span>
                                            <span className="text-[9px] uppercase">{isMaskVisible ? 'Hide' : 'Show'}</span>
                                        </button>
                                        <button 
                                            onClick={invertMask}
                                            className="py-2 bg-white/5 hover:bg-white/10 rounded-lg text-xs text-gray-400 flex flex-col items-center justify-center gap-1 transition-colors"
                                            title="Invert Selection"
                                        >
                                            <span className="material-icons text-sm">swap_horiz</span>
                                            <span className="text-[9px] uppercase">Invert</span>
                                        </button>
                                        <button 
                                            onClick={clearMask}
                                            className="py-2 bg-white/5 hover:bg-red-500/10 hover:text-red-400 rounded-lg text-xs text-gray-400 flex flex-col items-center justify-center gap-1 transition-colors"
                                            title="Clear Mask"
                                        >
                                            <span className="material-icons text-sm">restart_alt</span>
                                            <span className="text-[9px] uppercase">Clear</span>
                                        </button>
                                    </div>
                                    
                                    <div className="text-[10px] text-gray-500 text-center border-t border-white/5 pt-2">
                                        <p>Red area will be edited.</p>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Quick Actions (Remove Background) */}
                    {activeTab === 'edit' && displayImageSrc && (
                        <div className="pt-2">
                             <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider ml-1 mb-2 block">Quick Actions</label>
                             <button
                                onClick={handleRemoveBackground}
                                disabled={loading}
                                className="w-full py-3 bg-white/5 hover:bg-white/10 border border-white/5 hover:border-white/10 rounded-xl text-xs text-gray-300 flex items-center justify-center gap-2 transition-all group shadow-sm hover:shadow-md"
                            >
                                <span className="material-icons text-sm text-blue-400 group-hover:scale-110 transition-transform">remove_selection</span>
                                <span>Remove Background</span>
                            </button>
                        </div>
                    )}

                    {/* Dynamic Controls */}
                    {(activeTab === 'create' || activeTab === 'employment') && (
                        <div className="grid grid-cols-2 gap-4">
                            <div className="space-y-2">
                                <label className="text-[10px] font-bold text-gray-500 uppercase ml-1">Resolution</label>
                                <div className="relative group">
                                    <select value={imgSize} onChange={(e) => setImgSize(e.target.value as any)} className="w-full appearance-none bg-black/30 border border-white/10 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-blue-500/50 transition-colors cursor-pointer hover:bg-white/5">
                                        <option value="1K">1K (Standard)</option>
                                        <option value="2K">2K (High)</option>
                                        <option value="4K">4K (Ultra)</option>
                                    </select>
                                    <span className="material-icons absolute right-3 top-3 text-gray-500 text-sm pointer-events-none group-hover:text-white transition-colors">expand_more</span>
                                </div>
                            </div>
                            <div className="space-y-2">
                                <label className="text-[10px] font-bold text-gray-500 uppercase ml-1">Aspect Ratio</label>
                                <div className="relative group">
                                    <select value={aspectRatio} onChange={(e) => setAspectRatio(e.target.value)} className="w-full appearance-none bg-black/30 border border-white/10 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-blue-500/50 transition-colors cursor-pointer hover:bg-white/5">
                                        <option value="1:1">1:1 Square</option>
                                        <option value="16:9">16:9 Landscape</option>
                                        <option value="9:16">9:16 Portrait</option>
                                        <option value="3:4">3:4 Vertical</option>
                                        <option value="4:3">4:3 Standard</option>
                                    </select>
                                    <span className="material-icons absolute right-3 top-3 text-gray-500 text-sm pointer-events-none group-hover:text-white transition-colors">expand_more</span>
                                </div>
                            </div>
                        </div>
                    )}

                    {(activeTab === 'edit' || activeTab === 'video') && (
                        <div className="space-y-2">
                            <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider ml-1">
                                {activeTab === 'edit' ? 'Base Image' : 'Reference Image'}
                            </label>
                            <div className="relative group">
                                <input type="file" accept="image/*" onChange={handleFileChange} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"/>
                                <div className={`w-full bg-black/30 border border-dashed border-white/10 rounded-xl p-6 text-center transition-all group-hover:border-blue-500/50 group-hover:bg-blue-500/5 ${selectedFile ? 'border-blue-500/30 bg-blue-500/5' : ''}`}>
                                    {selectedFile ? (
                                        <div className="flex items-center justify-center gap-2 text-blue-400">
                                            <span className="material-icons text-sm">check_circle</span>
                                            <span className="text-xs truncate max-w-[150px] font-medium">{selectedFile.name}</span>
                                        </div>
                                    ) : (
                                        <div className="text-gray-500 group-hover:text-gray-400 transition-colors">
                                            <span className="material-icons block text-2xl mb-1">add_photo_alternate</span>
                                            <span className="text-[10px] uppercase tracking-wide">Upload File</span>
                                        </div>
                                    )}
                                </div>
                            </div>
                            {resultMedia && !selectedFile && (
                                <p className="text-[10px] text-blue-400/70 px-1 mt-1 flex items-center gap-1">
                                    <span className="material-icons text-[10px]">info</span>
                                    Using currently generated image
                                </p>
                            )}
                        </div>
                    )}

                    {activeTab === 'video' && (
                        <div className="grid grid-cols-2 gap-4">
                            <div className="space-y-2">
                                <label className="text-[10px] font-bold text-gray-500 uppercase ml-1">Quality</label>
                                <div className="relative group">
                                    <select value={veoRes} onChange={(e) => setVeoRes(e.target.value as any)} className="w-full appearance-none bg-black/30 border border-white/10 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-blue-500/50 cursor-pointer hover:bg-white/5">
                                        <option value="720p">720p HD</option>
                                        <option value="1080p">1080p FHD</option>
                                    </select>
                                    <span className="material-icons absolute right-3 top-3 text-gray-500 text-sm pointer-events-none group-hover:text-white">expand_more</span>
                                </div>
                            </div>
                            <div className="space-y-2">
                                <label className="text-[10px] font-bold text-gray-500 uppercase ml-1">Format</label>
                                <div className="relative group">
                                    <select value={aspectRatio} onChange={(e) => setAspectRatio(e.target.value)} className="w-full appearance-none bg-black/30 border border-white/10 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-blue-500/50 cursor-pointer hover:bg-white/5">
                                        <option value="16:9">16:9 Landscape</option>
                                        <option value="9:16">9:16 Portrait</option>
                                    </select>
                                    <span className="material-icons absolute right-3 top-3 text-gray-500 text-sm pointer-events-none group-hover:text-white">expand_more</span>
                                </div>
                            </div>
                        </div>
                    )}
                </div>

                {/* Generate Button & Errors */}
                <div className="mt-6 space-y-4 shrink-0">
                    <button
                        onClick={handleGenerate}
                        disabled={loading || (!prompt && activeTab !== 'employment')}
                        className={`w-full py-4 rounded-xl font-bold text-white shadow-xl transition-all duration-300 transform active:scale-[0.98] flex items-center justify-center gap-2 group ${
                            loading || (!prompt && activeTab !== 'employment')
                            ? 'bg-gray-800/50 text-gray-500 cursor-not-allowed' 
                            : 'bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 hover:shadow-blue-500/20'
                        }`}
                    >
                        {loading ? <span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></span> : <span className="material-icons group-hover:rotate-12 transition-transform">auto_awesome</span>}
                        {loading ? 'Processing...' : activeTab === 'employment' ? 'Generate Job Ad' : activeTab === 'game' ? 'Build Project' : 'Generate Asset'}
                    </button>

                    {error && (
                        <div className="p-4 bg-red-500/10 border border-red-500/20 rounded-xl backdrop-blur-md animate-fade-in-up">
                            <div className="flex items-start gap-3">
                                <span className="material-icons text-red-400 text-sm mt-0.5">warning</span>
                                <div>
                                    <p className="text-red-200 text-xs leading-relaxed font-mono">{error}</p>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </>
        )}
      </div>

      {/* Main Workspace Canvas */}
      <div className="flex-1 relative flex items-center justify-center p-8 lg:p-12 overflow-hidden bg-black/20">
         {/* Undo/Redo/Clear Controls - Floating */}
         <div className="absolute top-6 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 bg-black/40 backdrop-blur-xl border border-white/10 p-1.5 rounded-full shadow-2xl transition-opacity duration-300 hover:bg-black/60">
            <button 
                onClick={handleUndo} 
                disabled={historyIndex <= 0}
                className={`p-2 rounded-full transition-colors ${historyIndex > 0 ? 'hover:bg-white/10 text-white' : 'text-gray-600 cursor-not-allowed'}`}
                title="Undo"
            >
                <span className="material-icons text-lg">undo</span>
            </button>
            <div className="w-px h-4 bg-white/10"></div>
            <button 
                onClick={handleRedo} 
                disabled={historyIndex >= history.length - 1}
                className={`p-2 rounded-full transition-colors ${historyIndex < history.length - 1 ? 'hover:bg-white/10 text-white' : 'text-gray-600 cursor-not-allowed'}`}
                title="Redo"
            >
                <span className="material-icons text-lg">redo</span>
            </button>
            
            <div className="w-px h-4 bg-white/10 mx-1"></div>
            <button 
                onClick={handleClearHistory} 
                disabled={history.length === 0 && gameFiles.length === 0}
                className={`p-2 rounded-full transition-colors ${history.length > 0 || gameFiles.length > 0 ? 'hover:bg-red-500/20 text-red-400' : 'text-gray-600 cursor-not-allowed'}`}
                title="Clear History"
            >
                <span className="material-icons text-lg">delete_sweep</span>
            </button>
         </div>

         {!resultMedia && !displayImageSrc && !loading && gameFiles.length === 0 && (
             <div className="text-center space-y-4 max-w-md p-8 rounded-3xl bg-white/5 backdrop-blur-sm border border-white/5 shadow-2xl animate-float">
                 <div className="w-20 h-20 bg-gradient-to-br from-gray-800 to-black rounded-full mx-auto flex items-center justify-center border border-white/10 shadow-inner">
                    <span className="material-icons text-4xl text-gray-600">perm_media</span>
                 </div>
                 <div>
                    <h3 className="text-xl font-medium text-white tracking-wide">Empty Workspace</h3>
                    <p className="text-gray-500 text-sm mt-2 leading-relaxed">Describe your vision on the left to activate the generation engine.</p>
                 </div>
                 {hasAutoSave && (
                    <button 
                        onClick={restoreSession}
                        className="mt-4 px-6 py-2 bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 rounded-full text-xs font-bold uppercase tracking-widest border border-blue-500/30 transition-all hover:scale-105 active:scale-95"
                    >
                        Restore Last Session
                    </button>
                 )}
             </div>
         )}
         
         {loading && (
             <div className="flex flex-col items-center space-y-8 z-10">
                 <div className="relative w-32 h-32">
                     <div className="absolute inset-0 border-t-2 border-blue-500 rounded-full animate-spin"></div>
                     <div className="absolute inset-4 border-r-2 border-purple-500 rounded-full animate-spin-slow"></div>
                     <div className="absolute inset-0 flex items-center justify-center">
                        <div className="w-20 h-20 bg-white/5 rounded-full backdrop-blur-md flex items-center justify-center shadow-[0_0_30px_rgba(59,130,246,0.3)] animate-pulse">
                            <span className="material-icons text-white/80 text-3xl">auto_awesome</span>
                        </div>
                     </div>
                 </div>
                 <div className="text-center">
                    <p className="text-white text-lg font-light tracking-wide">Synthesizing Reality</p>
                    <p className="text-xs text-blue-400/80 mt-2 uppercase tracking-widest font-mono">Gemini Processing...</p>
                 </div>
             </div>
         )}

         {/* Image/Video Display Area with Masking Support */}
         <div className="relative group w-full h-full flex items-center justify-center" ref={containerRef}>
            {(resultMedia || displayImageSrc) && !loading && (
                <div className="relative z-10 max-w-full max-h-[85vh] flex gap-4">
                    {/* Visual Media Container */}
                    <div className="relative shadow-2xl rounded-lg overflow-hidden border border-white/10 bg-black/50 backdrop-blur-sm">
                        
                        {/* Video Player */}
                        {activeTab === 'video' || (resultMedia && resultMedia.startsWith('blob:') && !displayImageSrc) ? (
                            <video src={resultMedia || ''} controls autoPlay loop className="max-w-full max-h-[85vh] object-contain" />
                        ) : (
                            /* Image Editor with Masking Canvas */
                            <div className="relative">
                                {/* Base Image (Hidden visually if canvas matches perfectly, but needed for layout/source) */}
                                {displayImageSrc && (
                                    <img 
                                        ref={imageRef}
                                        src={displayImageSrc} 
                                        alt="Workspace" 
                                        className="max-w-full max-h-[85vh] object-contain block"
                                        onLoad={() => {
                                            if (imageRef.current && maskCanvasRef.current) {
                                                maskCanvasRef.current.width = imageRef.current.naturalWidth;
                                                maskCanvasRef.current.height = imageRef.current.naturalHeight;
                                            }
                                        }}
                                    />
                                )}

                                {/* Masking Overlay Canvas */}
                                {activeTab === 'edit' && displayImageSrc && (
                                    <canvas
                                        ref={maskCanvasRef}
                                        className={`absolute inset-0 w-full h-full cursor-crosshair transition-opacity duration-200 ${isMaskingMode && isMaskVisible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'}`}
                                        onMouseDown={startDrawing}
                                        onMouseMove={draw}
                                        onMouseUp={stopDrawing}
                                        onMouseLeave={stopDrawing}
                                    />
                                )}
                            </div>
                        )}
                    </div>
                    
                    {/* Generated Text Area (Employment Mode) */}
                    {activeTab === 'employment' && generatedAdText && (
                        <div className="w-80 bg-white/5 backdrop-blur-md border border-white/10 rounded-xl p-4 overflow-y-auto max-h-[85vh] custom-scrollbar shadow-2xl animate-fade-in-up">
                            <h3 className="text-sm font-bold text-white mb-3 uppercase tracking-wider flex items-center gap-2">
                                <span className="material-icons text-blue-400 text-sm">description</span>
                                Ad Copy
                            </h3>
                            <div className="text-xs text-gray-300 leading-relaxed whitespace-pre-wrap font-mono">
                                {generatedAdText}
                            </div>
                            <button 
                                onClick={() => navigator.clipboard.writeText(generatedAdText)}
                                className="mt-4 w-full py-2 bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 text-xs font-bold rounded-lg transition-colors flex items-center justify-center gap-2"
                            >
                                <span className="material-icons text-sm">content_copy</span>
                                Copy Text
                            </button>
                        </div>
                    )}
                </div>
            )}
            
            {/* Game Project Explorer */}
            {activeTab === 'game' && gameFiles.length > 0 && !loading && (
                <div className="absolute inset-4 z-10 flex gap-4 animate-fade-in-up">
                    {/* File Tree */}
                    <div className="w-64 bg-[#0d1117] border border-white/10 rounded-xl flex flex-col overflow-hidden shadow-2xl">
                        <div className="p-3 bg-white/5 border-b border-white/5 flex items-center gap-2">
                            <span className="material-icons text-blue-400 text-sm">folder_open</span>
                            <span className="text-xs font-bold text-gray-300 uppercase tracking-wider">Project Assets</span>
                        </div>
                        <div className="flex-1 overflow-y-auto p-2 space-y-1">
                            {gameFiles.map((file, idx) => (
                                <button
                                    key={idx}
                                    onClick={() => setSelectedGameFile(file)}
                                    className={`w-full text-left px-3 py-2 rounded-lg text-xs font-mono flex items-center gap-2 transition-colors ${selectedGameFile?.name === file.name ? 'bg-blue-500/20 text-blue-300 border border-blue-500/30' : 'text-gray-400 hover:bg-white/5 hover:text-white'}`}
                                >
                                    <span className="material-icons text-[14px] text-yellow-500/80">description</span>
                                    {file.name}
                                </button>
                            ))}
                        </div>
                        <div className="p-3 border-t border-white/5">
                            <button 
                                onClick={() => {
                                    // Download simple text file for now
                                    if(selectedGameFile) {
                                        const blob = new Blob([selectedGameFile.content], { type: 'text/plain' });
                                        const url = URL.createObjectURL(blob);
                                        const a = document.createElement('a');
                                        a.href = url;
                                        a.download = selectedGameFile.name;
                                        a.click();
                                    }
                                }}
                                className="w-full py-2 bg-white/5 hover:bg-white/10 rounded-lg text-xs text-gray-300 flex items-center justify-center gap-2 transition-colors"
                            >
                                <span className="material-icons text-sm">download</span>
                                Download File
                            </button>
                        </div>
                    </div>

                    {/* Code Editor Preview */}
                    <div className="flex-1 bg-[#1e1e1e] border border-white/10 rounded-xl overflow-hidden shadow-2xl flex flex-col relative">
                        <div className="p-3 bg-[#252526] border-b border-black flex justify-between items-center">
                            <div className="flex items-center gap-2">
                                <span className="material-icons text-blue-400 text-sm">code</span>
                                <span className="text-xs font-bold text-gray-300">{selectedGameFile?.name || 'Select a file'}</span>
                            </div>
                            <div className="flex items-center gap-3">
                                <button 
                                    onClick={handleCodeReview}
                                    className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 text-[10px] font-bold uppercase rounded-lg transition-colors border border-blue-500/20 hover:border-blue-500/40"
                                >
                                    <span className="material-icons text-[14px]">bug_report</span>
                                    Analyze Code
                                </button>
                                <div className="text-[10px] text-gray-500 font-mono">C# Script</div>
                            </div>
                        </div>
                        <div className="flex-1 overflow-auto relative custom-scrollbar bg-[#1e1e1e] p-4">
                             <pre className="!m-0 !p-0 !bg-transparent">
                                <code className="language-csharp text-sm font-mono leading-relaxed text-gray-300">
                                    {selectedGameFile?.content || '// Select a file to view code'}
                                </code>
                             </pre>
                        </div>
                        
                        {/* Code Review Report Overlay */}
                        {reviewReport && (
                            <div className="absolute right-0 top-10 bottom-0 w-1/3 bg-[#1e1e1e] border-l border-white/10 shadow-xl overflow-y-auto custom-scrollbar p-6 animate-fade-in-up z-20">
                                <div className="flex justify-between items-center mb-4 pb-4 border-b border-white/5">
                                    <h3 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
                                        <span className="material-icons text-yellow-500 text-sm">analytics</span>
                                        Code Analysis
                                    </h3>
                                    <button onClick={() => setReviewReport(null)} className="text-gray-500 hover:text-white">
                                        <span className="material-icons text-sm">close</span>
                                    </button>
                                </div>
                                <div className="text-xs text-gray-300 leading-relaxed font-mono whitespace-pre-wrap">
                                    {reviewReport}
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Floating Download/Action Buttons (only when not masking) */}
            {resultMedia && !isMaskingMode && (
                <div className="absolute bottom-8 flex gap-4 opacity-0 group-hover:opacity-100 transition-all duration-300 transform translate-y-4 group-hover:translate-y-0 z-40">
                    <a href={resultMedia} download={`gemini-${Date.now()}.${activeTab === 'video' ? 'mp4' : 'png'}`} className="bg-black/70 hover:bg-black/90 text-white px-6 py-3 rounded-full backdrop-blur-xl border border-white/10 flex items-center gap-2 shadow-lg transition-colors">
                        <span className="material-icons text-sm">download</span>
                        <span className="text-xs font-bold uppercase tracking-wide">Download</span>
                    </a>
                </div>
            )}
         </div>

         {/* Auto-save Toast Notification */}
         <div className={`absolute bottom-8 right-8 z-50 transition-all duration-500 transform ${showAutoSaveToast ? 'translate-y-0 opacity-100' : 'translate-y-10 opacity-0 pointer-events-none'}`}>
            <div className="bg-gray-900/90 backdrop-blur-xl border border-blue-500/30 p-4 rounded-xl shadow-2xl flex items-center gap-4 max-w-sm">
                <div className="w-10 h-10 rounded-full bg-blue-500/20 flex items-center justify-center border border-blue-500/30 shrink-0">
                    <span className="material-icons text-blue-400">save_as</span>
                </div>
                <div className="flex-1">
                    <h4 className="text-white text-sm font-medium">Workspace Auto-saved</h4>
                    <p className="text-gray-400 text-xs mt-0.5">Your configuration has been backed up locally.</p>
                </div>
                <button 
                    onClick={handleToastSaveAction}
                    className="bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold px-3 py-2 rounded-lg transition-colors whitespace-nowrap"
                >
                    Name & Save
                </button>
                <button 
                    onClick={() => setShowAutoSaveToast(false)}
                    className="text-gray-500 hover:text-white transition-colors"
                >
                    <span className="material-icons text-sm">close</span>
                </button>
            </div>
         </div>
      </div>
    </div>
  );
};

export default GenStudio;