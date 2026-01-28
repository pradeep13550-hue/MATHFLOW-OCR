
export interface ProcessingResult {
  content: string; // Markdown with LaTeX
  images: string[]; // Base64 strings of processed images
}

export enum AppStatus {
  IDLE = 'IDLE',
  PROCESSING = 'PROCESSING',
  SUCCESS = 'SUCCESS',
  ERROR = 'ERROR'
}

export interface HistoryItem {
  id: string;
  timestamp: number;
  content: string;
  fileName: string;
}
