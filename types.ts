

export enum AppMode {
  CHAT = 'CHAT',
  LIVE = 'LIVE',
  STUDIO = 'STUDIO', // Images and Video
  ANALYSIS = 'ANALYSIS'
}

export enum ChatModelType {
  NEUROC_OMNIBRAIN = 'neuroc-omnibrain',
  PRO_THINKING = 'gemini-3-pro-preview',
  FLASH_LITE = 'gemini-2.5-flash-lite',
  FLASH_GROUNDING = 'gemini-2.5-flash'
}

export interface Message {
  id: string;
  role: 'user' | 'model';
  text?: string;
  image?: string; // base64
  audio?: string; // base64
  video?: string; // url
  isThinking?: boolean;
  groundingMetadata?: any;
}

export interface VideoGenerationConfig {
  prompt: string;
  image?: string; // base64
  imageMimeType?: string;
  model: 'veo-3.1-fast-generate-preview';
  aspectRatio: '16:9' | '9:16';
  resolution: '720p' | '1080p';
}

export interface ImageGenerationConfig {
  prompt: string;
  model: 'gemini-3-pro-image-preview';
  aspectRatio: '1:1' | '3:4' | '4:3' | '9:16' | '16:9' | '2:3' | '3:2' | '21:9';
  imageSize: '1K' | '2K' | '4K';
}

export interface ImageEditConfig {
  prompt: string;
  image: string; // base64
  model: 'gemini-2.5-flash-image';
}

export enum GroundingType {
  NONE = 'NONE',
  SEARCH = 'SEARCH',
  MAPS = 'MAPS'
}

// Global Type Definitions
declare global {
  interface AIStudio {
    openSelectKey: () => Promise<void>;
    hasSelectedApiKey: () => Promise<boolean>;
  }

  interface Window {
    aistudio?: AIStudio;
    Prism?: any;
  }
}