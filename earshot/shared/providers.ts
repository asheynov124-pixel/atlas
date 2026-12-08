// Every AI service Earshot can use, in one place. The server reads the
// technical fields; the Settings page reads the human ones.

export type ProviderId =
  | 'gateway'
  | 'anthropic'
  | 'openai'
  | 'google'
  | 'groq'
  | 'xai'
  | 'mistral'
  | 'deepseek'
  | 'openrouter'
  | 'deepgram'
  | 'assemblyai'
  | 'elevenlabs'
  | 'custom';

export interface Provider {
  id: ProviderId;
  name: string;
  /** What the key unlocks, in a few words. */
  blurb: string;
  writes: boolean;
  transcribes: boolean;
  /** Where to create a key. */
  keyUrl: string;
  /** Environment variable the server also accepts. */
  env: string[];
  /** OpenAI-compatible base URL, when the provider has one. */
  baseUrl?: string;
  defaultModel?: string;
  defaultSttModel?: string;
  /** Speech models to offer when the provider has no list endpoint for them. */
  sttModels?: string[];
  /** Adds speaker labels to transcripts. */
  speakers?: boolean;
}

export const PROVIDERS: Provider[] = [
  {
    id: 'gateway',
    name: 'Vercel AI Gateway',
    blurb: 'One account for hundreds of models. On Vercel it works without a key once AI Gateway billing is turned on. No speaker labels.',
    writes: true,
    transcribes: true,
    keyUrl: 'https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai-gateway%2Fapi-keys',
    env: ['AI_GATEWAY_API_KEY'],
    baseUrl: 'https://ai-gateway.vercel.sh/v1',
    defaultModel: 'anthropic/claude-sonnet-5.5',
    defaultSttModel: 'elevenlabs/scribe-v2',
    sttModels: ['elevenlabs/scribe-v2', 'assemblyai/stt-3.7', 'openai/gpt-transcribe', 'openai/whisper-1', 'google/gemini-3.5-transcribe', 'mistral/voxtral-mini-transcribe-3'],
  },
  {
    id: 'anthropic',
    name: 'Anthropic (Claude)',
    blurb: 'Claude models for documents and questions.',
    writes: true,
    transcribes: false,
    keyUrl: 'https://console.anthropic.com/settings/keys',
    env: ['ANTHROPIC_API_KEY'],
    defaultModel: 'claude-sonnet-5-5',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    blurb: 'GPT models for writing; Whisper and GPT Transcribe for speech.',
    writes: true,
    transcribes: true,
    keyUrl: 'https://platform.openai.com/api-keys',
    env: ['OPENAI_API_KEY'],
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-5.5',
    defaultSttModel: 'whisper-1',
    sttModels: ['whisper-1', 'gpt-4o-transcribe-diarize', 'gpt-transcribe', 'gpt-4o-transcribe', 'gpt-4o-mini-transcribe'],
  },
  {
    id: 'google',
    name: 'Google Gemini',
    blurb: 'Gemini models for writing and for transcribing with speaker labels.',
    writes: true,
    transcribes: true,
    keyUrl: 'https://aistudio.google.com/apikey',
    env: ['GEMINI_API_KEY', 'GOOGLE_GENERATIVE_AI_API_KEY'],
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-3.5-flash',
    defaultSttModel: 'gemini-3.5-flash',
    speakers: true,
  },
  {
    id: 'groq',
    name: 'Groq',
    blurb: 'Very fast Whisper transcription and open models.',
    writes: true,
    transcribes: true,
    keyUrl: 'https://console.groq.com/keys',
    env: ['GROQ_API_KEY'],
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'openai/gpt-oss-120b',
    defaultSttModel: 'whisper-large-v3-turbo',
    sttModels: ['whisper-large-v3-turbo', 'whisper-large-v3'],
  },
  {
    id: 'xai',
    name: 'xAI (Grok)',
    blurb: 'Grok models for writing.',
    writes: true,
    transcribes: false,
    keyUrl: 'https://console.x.ai',
    env: ['XAI_API_KEY'],
    baseUrl: 'https://api.x.ai/v1',
  },
  {
    id: 'mistral',
    name: 'Mistral',
    blurb: 'Mistral models for writing; Voxtral for speech.',
    writes: true,
    transcribes: true,
    keyUrl: 'https://console.mistral.ai/api-keys',
    env: ['MISTRAL_API_KEY'],
    baseUrl: 'https://api.mistral.ai/v1',
    defaultModel: 'mistral-large-latest',
    defaultSttModel: 'voxtral-mini-latest',
    sttModels: ['voxtral-mini-latest', 'voxtral-small-latest'],
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    blurb: 'Low-cost models for writing.',
    writes: true,
    transcribes: false,
    keyUrl: 'https://platform.deepseek.com/api_keys',
    env: ['DEEPSEEK_API_KEY'],
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    blurb: 'One key for most hosted models.',
    writes: true,
    transcribes: false,
    keyUrl: 'https://openrouter.ai/keys',
    env: ['OPENROUTER_API_KEY'],
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openrouter/auto',
  },
  {
    id: 'deepgram',
    name: 'Deepgram',
    blurb: 'Fast, accurate transcription with speaker labels. Handles long recordings in one pass.',
    writes: false,
    transcribes: true,
    keyUrl: 'https://console.deepgram.com',
    env: ['DEEPGRAM_API_KEY'],
    defaultSttModel: 'nova-3',
    sttModels: ['nova-3', 'nova-3-medical', 'nova-2'],
    speakers: true,
  },
  {
    id: 'assemblyai',
    name: 'AssemblyAI',
    blurb: 'Transcription with speaker labels for long recordings.',
    writes: false,
    transcribes: true,
    keyUrl: 'https://www.assemblyai.com/app/api-keys',
    env: ['ASSEMBLYAI_API_KEY'],
    defaultSttModel: 'best',
    sttModels: ['best', 'universal', 'slam-1'],
    speakers: true,
  },
  {
    id: 'elevenlabs',
    name: 'ElevenLabs',
    blurb: 'Scribe transcription with speaker labels and sound tags.',
    writes: false,
    transcribes: true,
    keyUrl: 'https://elevenlabs.io/app/settings/api-keys',
    env: ['ELEVENLABS_API_KEY'],
    defaultSttModel: 'scribe_v2',
    sttModels: ['scribe_v2', 'scribe_v1'],
    speakers: true,
  },
  {
    id: 'custom',
    name: 'Other (OpenAI-compatible)',
    blurb: 'Any OpenAI-compatible server: Together, Fireworks, Cerebras, Perplexity, LM Studio, Ollama behind a tunnel.',
    writes: true,
    transcribes: false,
    keyUrl: '',
    env: ['CUSTOM_LLM_API_KEY'],
  },
];

export const providerById = (id: string): Provider | undefined => PROVIDERS.find((p) => p.id === id);

/** Order tried when the engine is set to Automatic. Best-quality transcripts first. */
export const AUTO_STT: ProviderId[] = ['deepgram', 'elevenlabs', 'assemblyai', 'google', 'openai', 'groq', 'mistral', 'gateway'];
export const AUTO_LLM: ProviderId[] = ['anthropic', 'openai', 'google', 'openrouter', 'xai', 'mistral', 'groq', 'deepseek', 'custom', 'gateway'];

/** Language choices offered for recordings and documents. */
export const LANGUAGES: [string, string][] = [
  ['', 'Detect automatically'],
  ['en', 'English'],
  ['es', 'Spanish'],
  ['fr', 'French'],
  ['de', 'German'],
  ['it', 'Italian'],
  ['pt', 'Portuguese'],
  ['nl', 'Dutch'],
  ['pl', 'Polish'],
  ['ru', 'Russian'],
  ['uk', 'Ukrainian'],
  ['bg', 'Bulgarian'],
  ['ro', 'Romanian'],
  ['el', 'Greek'],
  ['tr', 'Turkish'],
  ['ar', 'Arabic'],
  ['he', 'Hebrew'],
  ['hi', 'Hindi'],
  ['zh', 'Chinese'],
  ['ja', 'Japanese'],
  ['ko', 'Korean'],
  ['vi', 'Vietnamese'],
  ['tl', 'Tagalog'],
  ['ht', 'Haitian Creole'],
];

export const languageName = (code: string): string => LANGUAGES.find(([c]) => c === code)?.[1] ?? code;
