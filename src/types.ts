import { CONFIG } from './config/constants';

// Derive types from the configuration
export type StyleId = typeof CONFIG.styles[number]['id'];
export type UtilId = typeof CONFIG.utilities[number]['id'];

export interface BatchRequest {
  styleId: StyleId;
  utilIds: UtilId[];
  images: {
    imageId: string;
    imageUrl: string;
  }[];
}

export type ImageStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'ERROR';

export interface ImageItem {
  id: string;
  originalUrl: string;
  processedUrl?: string;
  status: ImageStatus;
  error?: string;
}

export interface BatchDocument {
  id: string;
  userId: string;
  styleId: StyleId;
  utilIds: UtilId[];
  status: 'PENDING' | 'COMPLETED' | 'PARTIAL_ERROR' | 'ERROR';
  images: { [imageId: string]: ImageItem };
  stats: {
    total: number;
    processed: number;
    failed: number;
  };
  createdAt: FirebaseFirestore.Timestamp;
  updatedAt: FirebaseFirestore.Timestamp;
}

// Task Payload
export interface ImageProcessingTaskPayload {
  batchId: string;
  imageId: string;
  imageUrl: string;
  userId: string;
  config: {
    styleId: StyleId;
    utilIds: UtilId[];
  };
}
