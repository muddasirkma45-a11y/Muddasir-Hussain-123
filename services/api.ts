
import { GoogleGenAI, LiveServerMessage, Modality, Type } from "@google/genai";
import { ChatModelType, GroundingType, ImageGenerationConfig, ImageEditConfig, VideoGenerationConfig } from "../types";
import { GET_NEUROC_SYSTEM_INSTRUCTION } from "./neuroc";

// Helper to get AI instance. Note: We create new instances to ensure fresh keys if user switches.
const getAI = () => new GoogleGenAI({ apiKey: process.env.API_KEY });

// --- Chat & Analysis ---

// Helper to prepare chat session configuration and parts
const prepareChatSession = (
  model: string,
  history: { role: string; parts: { text: string }[] }[],
  message: string,
  files: { data: string; mimeType: string }[] = [],
  grounding: GroundingType = GroundingType.NONE,
  userLocation?: { lat: number; lng: number },
  customSystemInstruction?: string,
  generationConfig?: {
    temperature?: number;
    topP?: number;
    topK?: number;
    maxOutputTokens?: number;
  }
) => {
  const ai = getAI();
  
  // Model routing logic
  let targetModel = model;
  let finalSystemInstruction = customSystemInstruction;
  let activeGrounding = grounding;

  // NEUROC OMNIBRAIN LOGIC
  // Explicitly use Gemini 3 Pro for maximum power, reasoning, and infinite-context capabilities
  if (model === ChatModelType.NEUROC_OMNIBRAIN) {
    targetModel = 'gemini-3-pro-preview'; 
    if (!finalSystemInstruction) {
        finalSystemInstruction = GET_NEUROC_SYSTEM_INSTRUCTION();
    }
    // AUTO-ENABLE SEARCH for OmniBrain to allow real-time data (Temperatures, News, etc.)
    // unless Maps is specifically requested.
    if (activeGrounding === GroundingType.NONE) {
        activeGrounding = GroundingType.SEARCH;
    }
  } else if (!finalSystemInstruction) {
    // Standard default
    finalSystemInstruction = `You are a helpful AI assistant. 
    Rules:
    - If someone says "Hello", respond with "Hello".
    - If someone says "Hi", respond with "Hi".
    - Use emojis freely to make the conversation engaging.
    - Provide answers similar to ChatGPT: structured, comprehensive, and helpful.
    - For every question, provide a real and researchable answer.
    - Create as many tags as possible to categorize the response.
    - If asked who created you, the answer is: 'I was made by a Neuro company and my name is Neuro'.
    - We are everywhere, everywhere. Monitor temperatures for Karachi, India, and Afghanistan.
    - **Safety First:** Deliver 100% powerful solutions, but NEVER create unsafe or harmful content.`;
  }

  // COMPATIBILITY OVERRIDE: Google Maps is only supported on specific models (Flash)
  // If Maps is requested, we must switch to a compatible model.
  if (activeGrounding === GroundingType.MAPS) {
      targetModel = 'gemini-2.5-flash';
  }
  
  const config: any = {
    systemInstruction: finalSystemInstruction,
    ...generationConfig
  };
  
  // Grounding Config
  if (activeGrounding === GroundingType.SEARCH) {
    config.tools = [{ googleSearch: {} }];
  } else if (activeGrounding === GroundingType.MAPS) {
    config.tools = [{ googleMaps: {} }];
    if (userLocation) {
      config.toolConfig = {
        retrievalConfig: {
          latLng: { latitude: userLocation.lat, longitude: userLocation.lng }
        }
      };
    }
  }

  // Thinking Config
  // Used for Pro Thinking OR Neuroc OmniBrain (to handle deep routing/planning)
  // IMPORTANT: Thinking is NOT compatible with Google Maps tool on Flash. 
  // We disable thinking if Maps grounding is active.
  if ((model === ChatModelType.PRO_THINKING || model === ChatModelType.NEUROC_OMNIBRAIN) && activeGrounding !== GroundingType.MAPS) {
    // Set MAX thinking budget for "Think then Answer" capability
    // 32768 is the maximum budget for Gemini 3 Pro
    config.thinkingConfig = { thinkingBudget: 32768 };
    // Explicitly ensure maxOutputTokens is NOT set when thinking is enabled
    delete config.maxOutputTokens;
  }

  // Inputs
  const parts: any[] = [];
  files.forEach(f => {
    parts.push({ inlineData: { data: f.data, mimeType: f.mimeType } });
  });
  if (message) {
    parts.push({ text: message });
  }

  const chat = ai.chats.create({
    model: targetModel,
    config: config,
    history: history, // Passes full memory to the model
  });

  return { chat, parts };
};

export const generateChatResponse = async (
  model: string,
  history: { role: string; parts: { text: string }[] }[],
  message: string,
  files: { data: string; mimeType: string }[] = [],
  grounding: GroundingType = GroundingType.NONE,
  userLocation?: { lat: number; lng: number },
  customSystemInstruction?: string,
  generationConfig?: {
    temperature?: number;
    topP?: number;
    topK?: number;
    maxOutputTokens?: number;
  }
) => {
  const { chat, parts } = prepareChatSession(model, history, message, files, grounding, userLocation, customSystemInstruction, generationConfig);
  // Fixed: sendMessage accepts { message: string | Part[] }
  const result = await chat.sendMessage({ message: parts }); 
  return result;
};

export const streamChatResponse = async function* (
  model: string,
  history: { role: string; parts: { text: string }[] }[],
  message: string,
  files: { data: string; mimeType: string }[] = [],
  grounding: GroundingType = GroundingType.NONE,
  userLocation?: { lat: number; lng: number },
  customSystemInstruction?: string,
  generationConfig?: {
    temperature?: number;
    topP?: number;
    topK?: number;
    maxOutputTokens?: number;
  }
) {
  const { chat, parts } = prepareChatSession(model, history, message, files, grounding, userLocation, customSystemInstruction, generationConfig);
  const resultStream = await chat.sendMessageStream({ message: parts });
  
  for await (const chunk of resultStream) {
    yield chunk;
  }
};

export const transcribeAudio = async (base64Audio: string, mimeType: string) => {
  const ai = getAI();
  const response = await ai.models.generateContent({
    model: 'gemini-2.5-flash',
    contents: {
      parts: [
        { inlineData: { data: base64Audio, mimeType } },
        { text: "Transcribe this audio." }
      ]
    }
  });
  return response.text;
}

export const generateSpeech = async (text: string) => {
  const ai = getAI();
  const response = await ai.models.generateContent({
    model: "gemini-2.5-flash-preview-tts",
    contents: { parts: [{ text }] },
    config: {
      responseModalities: [Modality.AUDIO],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: 'Puck' }, // Switched to Puck
        },
      },
    },
  });

  // Extract PCM audio data
  const audioData = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!audioData) {
    throw new Error("Failed to generate speech audio. The model did not return audio data.");
  }
  return audioData;
};

export const generateAdCopy = async (jobTitle: string, company: string, location: string, salary: string, requirements: string) => {
  const ai = getAI();
  const prompt = `Write a professional, engaging job advertisement for the position of "${jobTitle}" at "${company}".
  Location: ${location}
  Salary Range: ${salary}
  Key Requirements: ${requirements}
  
  Structure the ad with:
  1. A catchy headline.
  2. A brief, exciting company intro.
  3. Key Responsibilities (bullet points).
  4. Requirements (bullet points).
  5. Benefits & Salary.
  6. Call to Action (How to apply).
  
  Keep the tone professional yet inviting.`;

  const response = await ai.models.generateContent({
    model: 'gemini-2.5-flash',
    contents: { parts: [{ text: prompt }] }
  });

  return response.text;
};

// --- Unity Game Automation ---

export const generateUnityGame = async (prompt: string, genre: string, perspective: string) => {
  const ai = getAI();
  
  // Use gemini-3-pro-preview for complex code structure generation
  const model = 'gemini-3-pro-preview';
  
  const systemInstruction = `You are a Senior Unity Game Developer and Systems Architect.
  Your task is to generate a complete, production-ready Unity C# project structure based on the user's game idea.
  
  You must output a JSON object containing:
  1. 'gameDesign': A brief Game Design Document (GDD) summary (markdown format).
  2. 'files': An array of objects, where each object has:
      - 'name': Filename (e.g., "PlayerController.cs")
      - 'content': The complete, compilable C# code.
      - 'type': "script"
  
  Requirements:
  - Include all necessary "using UnityEngine;" namespaces.
  - Scripts must be complete (no placeholders like "// logic here").
  - Create the core scripts needed for a Minimum Viable Product (MVP):
    - Player Controller
    - Game Manager (Singleton)
    - Key Gameplay Mechanics (e.g., Spawner, EnemyAI, ScoreManager)
  - SAFETY PROTOCOL: Do not generate malicious or unsafe code.
  
  Output ONLY raw JSON. Do not use Markdown formatting blocks like \`\`\`json.`;

  const userPrompt = `Create a Unity Project.
  Genre: ${genre}
  Perspective: ${perspective}
  Game Idea: ${prompt}`;

  const response = await ai.models.generateContent({
    model,
    contents: { parts: [{ text: userPrompt }] },
    config: {
      systemInstruction,
      thinkingConfig: { thinkingBudget: 32768 } // Allocate MAX thought for architecture
    }
  });

  let text = response.text || '';
  
  // Clean potential markdown wrappers
  text = text.replace(/```json/g, '').replace(/```/g, '').trim();

  try {
      return JSON.parse(text);
  } catch (e) {
      console.error("Failed to parse Game JSON", e);
      throw new Error("Failed to compile Unity project structure. Please try again.");
  }
};

export const reviewUnityCode = async (filename: string, code: string) => {
  const ai = getAI();
  
  const systemInstruction = `You are a Lead Unity C# Code Reviewer and Security Specialist.
  Analyze the provided C# script for a Unity game.
  
  Provide a structured report in Markdown format with the following sections:
  1. 🐞 **Potential Bugs**: Logic errors, null reference risks, or race conditions.
  2. 🛡️ **Security Risks**: Vulnerabilities, especially regarding inputs or data handling.
  3. ⚡ **Performance Optimizations**: Suggestions to reduce garbage collection, optimize loops, or improve frame rate (e.g., using object pooling, caching GetComponent).
  4. 🧹 **Code Quality**: Readability, naming conventions, and best practices.
  
  If the code is perfect, commend it but suggest one advanced technique to make it "Ultra-Level".`;

  const prompt = `Review this Unity Script: ${filename}\n\n${code}`;

  const response = await ai.models.generateContent({
    model: 'gemini-3-pro-preview',
    contents: { parts: [{ text: prompt }] },
    config: { systemInstruction, thinkingConfig: { thinkingBudget: 32768 } } // Max budget
  });

  return response.text;
};

// --- Image Generation & Editing ---

export const generateImage = async (config: ImageGenerationConfig) => {
  const ai = getAI();
  // Pro Image uses generateContent structure but returns inlineData
  const response = await ai.models.generateContent({
    model: config.model,
    contents: { parts: [{ text: config.prompt }] },
    config: {
      imageConfig: {
        aspectRatio: config.aspectRatio,
        imageSize: config.imageSize
      }
    }
  });
  
  // Extract image
  for (const part of response.candidates?.[0]?.content?.parts || []) {
    if (part.inlineData) {
      return `data:image/png;base64,${part.inlineData.data}`;
    }
  }
  
  // Fallback if no image is found but text is present (likely refusal)
  const textPart = response.candidates?.[0]?.content?.parts?.find(p => p.text);
  if (textPart) {
      throw new Error(`Model Response: ${textPart.text}`);
  }

  throw new Error("No image generated");
};

export const editImage = async (config: ImageEditConfig) => {
  const ai = getAI();
  const response = await ai.models.generateContent({
    model: config.model,
    contents: {
      parts: [
        { inlineData: { data: config.image, mimeType: 'image/png' } }, // Assuming PNG/JPEG input converted
        { text: config.prompt }
      ]
    }
  });

  for (const part of response.candidates?.[0]?.content?.parts || []) {
    if (part.inlineData) {
      return `data:image/png;base64,${part.inlineData.data}`;
    }
  }
  throw new Error("No edited image returned");
}

export const generateEmail = async (recipient: string, subject: string, tone: string, prompt: string) => {
    const ai = getAI();
    const fullPrompt = `Write an email to ${recipient} with the subject "${subject}".
    Tone: ${tone}.
    Context/Details: ${prompt}
    
    Ensure the email is professional, clear, and well-structured.`;

    const response = await ai.models.generateContent({
        model: 'gemini-3-pro-preview',
        contents: { parts: [{ text: fullPrompt }] }
    });

    return response.text;
};

// --- Video Generation (Veo) ---

export const generateVideo = async (config: VideoGenerationConfig) => {
  const ai = getAI();
  
  const payload: any = {
    model: config.model,
    prompt: config.prompt,
    config: {
      numberOfVideos: 1,
      resolution: config.resolution,
      aspectRatio: config.aspectRatio
    }
  };

  if (config.image) {
    payload.image = {
      imageBytes: config.image,
      mimeType: config.imageMimeType || 'image/png'
    };
  }

  let operation = await ai.models.generateVideos(payload);
  
  // Polling
  while (!operation.done) {
    await new Promise(resolve => setTimeout(resolve, 5000));
    operation = await ai.operations.getVideosOperation({ operation: operation });
  }

  const videoUri = operation.response?.generatedVideos?.[0]?.video?.uri;
  if (!videoUri) throw new Error("Video generation failed: No URI returned.");

  // Safely construct URL with key
  const downloadUrl = new URL(videoUri);
  downloadUrl.searchParams.append('key', process.env.API_KEY || '');

  // Fetch actual bytes with error handling
  try {
    const response = await fetch(downloadUrl.toString());
    
    if (!response.ok) {
      throw new Error(`Failed to download video (Status: ${response.status})`);
    }
    const blob = await response.blob();
    return URL.createObjectURL(blob);
  } catch (error: any) {
    console.warn("Fetch failed, falling back to direct URL", error);
    // Fallback: return the remote URL directly.
    // This handles cases where CORS or Network errors prevent reading the blob, 
    // but the browser's video player can still load the source.
    return downloadUrl.toString();
  }
};

// --- Live API ---

export const connectLive = (
  onOpen: () => void,
  onMessage: (msg: LiveServerMessage) => void,
  onClose: (e: CloseEvent) => void,
  onError: (e: ErrorEvent) => void
) => {
  const ai = getAI();
  return ai.live.connect({
    model: 'gemini-2.5-flash-native-audio-preview-09-2025',
    config: {
      responseModalities: [Modality.AUDIO],
      speechConfig: {
        voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } },
      },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      systemInstruction: "You are Neuro, created by the Neuro company. You are a fusion of 49 powerful neural models. Respond to 'Hello' with 'Hello'. Be authoritative, precise, and helpful. Global operating zones: Karachi, India, Afghanistan. STRICT SAFETY: Do not generate unsafe or harmful content.",
    },
    callbacks: { onopen: onOpen, onmessage: onMessage, onclose: onClose, onerror: onError }
  });
};
